/**
 * User service — CRUD operations for user management.
 * Extracted from routes/auth.ts to separate user lifecycle from auth flow.
 *
 * Driver profiles (`drivers` table) are managed alongside their linked user:
 * creating/updating/deleting a DRIVER-role user creates/upserts/soft-deletes
 * the linked `drivers` row in the same transaction. `listUsers` LEFT-JOINs the
 * driver profile so the /users page can render salary/truck inline.
 */
import bcrypt from 'bcryptjs';
import { db } from '../db';
import { users, drivers } from '../db/schema';
import { eq, isNull, sql, or, and, ne, ilike, asc, desc, type SQL } from 'drizzle-orm';
import { Role } from '@tingting/shared';
import type { UserCapLink } from '@tingting/shared';
import { ApiError } from '../errors';
import { getEnforcer } from '../casbin/enforcer';
import { applyCapLinks, getCapLinksByUserIds, hasCoInvestments } from './truck-cap-link.service';

export const USER_FIELDS = {
  id: users.id, username: users.username, email: users.email, phone: users.phone,
  role: users.role, status: users.status, fullName: users.fullName, createdAt: users.createdAt,
};

/** User fields + the linked driver profile (LEFT JOIN). Driver-* are null when no profile row. */
export const USER_WITH_DRIVER_FIELDS = {
  ...USER_FIELDS,
  driverId: drivers.id,
  driverName: drivers.name,
  driverPhone: drivers.phone,
  assignedTruckId: drivers.assignedTruckId,
  baseSalary: drivers.baseSalary,
  socialInsurance: drivers.socialInsurance,
  driverStatus: drivers.status,
};

/** Shared LEFT JOIN condition for linking a driver profile to a user. */
const driverJoin = () => and(eq(drivers.userId, users.id), isNull(drivers.deletedAt));

/** Select a user row with its optional driver profile, scoped by an extra where clause. */
function selectUserWithDriver(q: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0], extraWhere?: SQL | undefined) {
  return q.select(USER_WITH_DRIVER_FIELDS)
    .from(users)
    .leftJoin(drivers, driverJoin())
    .where(extraWhere);
}

/**
 * Attach each user row its linked contribution rows (lái xe chung xe).
 * One batched query per call — the list page must not go N+1.
 */
async function withCapLinks<T extends { id: number }>(
  q: typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0],
  rows: T[],
): Promise<(T & { capLinks: UserCapLink[] })[]> {
  const byUser = await getCapLinksByUserIds(q, rows.map(r => r.id));
  return rows.map(r => ({ ...r, capLinks: byUser.get(r.id) ?? [] }));
}

/** Verify a user's current password. Throws on failure. */
export async function verifyPassword(userId: number, password: string): Promise<void> {
  const [user] = await db.select({ passwordHash: users.passwordHash })
    .from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new ApiError(404, 'Không tìm thấy người dùng');
  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) throw new ApiError(401, 'Mật khẩu hiện tại không đúng');
}

/**
 * Authenticate a user by identifier (username, email, or phone) and password.
 * Returns the full user row (without passwordHash) on success, or throws ApiError(401) on failure.
 */
export async function authenticate(identifier: string, password: string) {
  // Identifiers are unique among LIVE rows only (schema.ts), so a soft-deleted
  // account can share one with an active account — always ignore the deleted row
  // or it could shadow the live login (kanban 101026095010).
  const [user] = await db.select().from(users).where(
    and(
      or(eq(users.username, identifier), eq(users.email, identifier), eq(users.phone, identifier)),
      isNull(users.deletedAt),
    )
  ).limit(1);

  if (!user || user.deletedAt || user.status !== 'ACTIVE') {
    throw new ApiError(401, 'Thông tin đăng nhập không hợp lệ');
  }

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) {
    throw new ApiError(401, 'Thông tin đăng nhập không hợp lệ');
  }

  const { passwordHash, deletedAt, ...userPublic } = user;
  void passwordHash; void deletedAt;
  return userPublic;
}

/** Query params for the paginated /users list (the admin users page). */
export interface ListUsersQuery {
  page?: number;
  limit?: number;
  search?: string;
  /** Role tab: a Role value, or 'all' (FilterKey on the frontend). */
  role?: string;
  sortBy?: 'name' | 'role' | 'status' | 'date';
  sortOrder?: 'asc' | 'desc';
}

/** KPI counts over the visibility-scoped user set (no role/search filter applied). */
export interface ListUsersCounts {
  total: number;
  staff: number;
  driver: number;
  inactive: number;
}

/** Sort columns whitelisted for /users — mirrors the old client-side sort keys. */
const USER_SORT_COLUMNS = {
  name: sql`lower(coalesce(${users.fullName}, ${users.username}))`,
  role: users.role,
  status: users.status,
  date: users.createdAt,
} as const;

/** List users, each joined with its optional driver profile. Non-ADMIN requesters cannot see ADMIN accounts.
 *  Server-side pagination + search + tab/sort so the users page never loads the full list. */
export async function listUsers(requesterRole?: string, query: ListUsersQuery = {}) {
  const baseWhere = requesterRole !== Role.ADMIN
    ? and(isNull(users.deletedAt), ne(users.role, Role.ADMIN))
    : isNull(users.deletedAt);

  const conditions: Array<SQL | undefined> = [baseWhere];
  if (query.role && query.role !== 'all') {
    conditions.push(eq(users.role, query.role as 'ADMIN' | 'MANAGER' | 'ACCOUNTANT' | 'DRIVER'));
  }
  if (query.search) {
    const escaped = `%${query.search.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    conditions.push(or(
      ilike(users.username, escaped),
      ilike(users.fullName, escaped),
      ilike(users.email, escaped),
      ilike(users.phone, escaped),
    ));
  }
  const where = and(...conditions);

  const page = Math.max(1, query.page ?? 1);
  const limit = Math.min(200, Math.max(1, query.limit ?? 50));

  const sortColumn = query.sortBy ? USER_SORT_COLUMNS[query.sortBy] : users.id;
  const direction = query.sortOrder === 'desc' ? desc(sortColumn) : asc(sortColumn);

  // `total` is the FILTERED count (drives the pagination footer); the KPI
  // `counts` aggregate over the unfiltered visibility set (old client math).
  const [items, [kpiRow], [filteredRow]] = await Promise.all([
    selectUserWithDriver(db, where)
      .orderBy(direction, asc(users.id))
      .limit(limit)
      .offset((page - 1) * limit),
    db.select({
      total: sql<number>`count(*)::int`,
      staff: sql<number>`count(*) filter (where ${users.role} in ('ADMIN', 'MANAGER', 'ACCOUNTANT'))::int`,
      driver: sql<number>`count(*) filter (where ${users.role} = 'DRIVER')::int`,
      inactive: sql<number>`count(*) filter (where ${users.status} <> 'ACTIVE')::int`,
    }).from(users).where(baseWhere),
    db.select({ count: sql<number>`count(*)::int` }).from(users).where(where),
  ]);

  const counts: ListUsersCounts = {
    total: kpiRow?.total ?? 0,
    staff: kpiRow?.staff ?? 0,
    driver: kpiRow?.driver ?? 0,
    inactive: kpiRow?.inactive ?? 0,
  };

  return { items: await withCapLinks(db, items), total: filteredRow?.count ?? 0, page, pageSize: limit, counts };
}

/**
 * A truck carries ONE active driver (unique index drivers_assigned_truck_active_unq,
 * kanban 101026003240 item f). Check before writing so a second claim fails with a
 * message naming the current holder instead of a raw unique-violation 409.
 */
async function assertTruckFree(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  truckId: number,
  keepDriverId?: number,
): Promise<void> {
  const [holder] = await tx.select({ id: drivers.id, name: drivers.name })
    .from(drivers)
    .where(and(eq(drivers.assignedTruckId, truckId), isNull(drivers.deletedAt)))
    .limit(1);
  if (holder && holder.id !== keepDriverId) {
    throw new ApiError(409, `Xe này đang gán cho ${holder.name}. Hãy bỏ gán ở người đó trước khi gán cho lái xe khác.`);
  }
}

type IdentifierColumn = Parameters<typeof eq>[0];

/**
 * A LIVE account owns its username/email/phone exclusively. A soft-deleted one does
 * not: the identifier is kept for history but is free to reuse (schema.ts partial
 * indexes). Check before writing so a collision answers with the field and the
 * account that holds it instead of a bare unique-violation "Dữ liệu đã tồn tại"
 * that looks like "creating a user is broken" (kanban 101026095010).
 */
async function assertIdentifierFree(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  column: IdentifierColumn,
  value: string | null | undefined,
  label: string,
  keepUserId?: number,
): Promise<void> {
  if (!value) return;
  const [holder] = await tx.select({ id: users.id, fullName: users.fullName, username: users.username })
    .from(users)
    .where(and(eq(column, value), isNull(users.deletedAt)))
    .limit(1);
  if (holder && holder.id !== keepUserId) {
    const who = holder.fullName || holder.username || `#${holder.id}`;
    throw new ApiError(409, `${label} "${value}" đang thuộc tài khoản ${who}. Hãy dùng giá trị khác.`);
  }
}

/** Create a new user with hashed password. DRIVER-role users also get a linked drivers row. */
export async function createUser(data: {
  username?: string;
  email?: string;
  phone?: string;
  fullName?: string;
  password: string;
  role: string;
  status?: string;
  baseSalary?: number;
  socialInsurance?: number;
  assignedTruckId?: number | null;
  /** Lái xe chung xe — contribution rows to link (role DRIVER only). */
  truckCapRowIds?: number[];
}, actorUserId: number) {
  // Linking rows is what MAKES an account "lái xe chung xe", so it only makes
  // sense for the DRIVER role — refuse other roles loudly instead of storing
  // links nobody can see.
  if (data.truckCapRowIds !== undefined && data.role !== Role.DRIVER) {
    throw new ApiError(400, 'Chỉ tài khoản lái xe mới được liên kết dòng góp vốn');
  }
  const passwordHash = await bcrypt.hash(data.password, 10);
  return db.transaction(async (tx) => {
    // Only an ADMIN may hand out the ADMIN role — a MANAGER assigns strictly
    // below it (kanban 101026003220). Enforced where the role is actually
    // written, not only in the route handler, so no caller can grant ADMIN past
    // the API layer; the actor's role is read fresh inside the transaction like
    // the ADMIN delete rule in deleteUser() below.
    if (data.role === Role.ADMIN) {
      const [actor] = await tx.select({ role: users.role }).from(users)
        .where(and(eq(users.id, actorUserId), isNull(users.deletedAt))).limit(1);
      if (actor?.role !== Role.ADMIN) {
        throw new ApiError(403, 'Chỉ quản trị viên mới có thể gán vai trò ADMIN');
      }
    }
    await assertIdentifierFree(tx, users.username, data.username, 'Username');
    await assertIdentifierFree(tx, users.email, data.email, 'Email');
    await assertIdentifierFree(tx, users.phone, data.phone, 'Số điện thoại');
    const [created] = await tx.insert(users).values({
      username: data.username || null,
      email: data.email || null,
      phone: data.phone || null,
      fullName: data.fullName || null,
      passwordHash,
      role: data.role as (typeof users.role.enumValues)[number],
      status: data.status ?? 'ACTIVE',
    }).returning(USER_FIELDS);

    if (data.role === Role.DRIVER) {
      if (data.assignedTruckId != null) await assertTruckFree(tx, data.assignedTruckId);
      await tx.insert(drivers).values(buildDriverValues(created.id, {
        fullName: data.fullName, username: data.username, phone: data.phone,
        baseSalary: data.baseSalary, socialInsurance: data.socialInsurance,
        assignedTruckId: data.assignedTruckId, status: data.status,
      }));
    }
    if (data.truckCapRowIds !== undefined) {
      await applyCapLinks(tx, created.id, data.truckCapRowIds);
    }
    // Return the full row including driver profile for a complete API response.
    const [withDriver] = await selectUserWithDriver(tx, eq(users.id, created.id)).limit(1);
    const [withLinks] = await withCapLinks(tx, [withDriver]);
    return withLinks;
  });
}

/** Build a driver-profile SET record from partial data. Returns empty object when no fields changed. */
function buildDriverUpdateSet(data: {
  fullName?: string; phone?: string;
  baseSalary?: number; socialInsurance?: number;
  assignedTruckId?: number | null; status?: string;
}): Record<string, unknown> {
  const set: Record<string, unknown> = { updatedAt: sql`now()` };
  if (data.fullName) set.name = data.fullName;
  if (data.phone !== undefined) set.phone = data.phone || null;
  if (data.baseSalary !== undefined) set.baseSalary = String(data.baseSalary);
  if (data.socialInsurance !== undefined) set.socialInsurance = String(data.socialInsurance);
  if (data.assignedTruckId !== undefined) set.assignedTruckId = data.assignedTruckId ?? null;
  if (data.status !== undefined) set.status = data.status;
  return Object.keys(set).length > 1 ? set : {};
}

/** Build driver-row values shared between createUser and updateUser create-if-missing paths. */
function buildDriverValues(userId: number, opts: {
  fullName?: string | null; username?: string | null; phone?: string | null;
  baseSalary?: number; socialInsurance?: number; assignedTruckId?: number | null;
  status?: string;
}) {
  return {
    userId,
    name: opts.fullName || opts.username || opts.phone || 'Lái xe',
    phone: opts.phone || null,
    baseSalary: opts.baseSalary != null ? String(opts.baseSalary) : null,
    socialInsurance: opts.socialInsurance != null ? String(opts.socialInsurance) : null,
    assignedTruckId: opts.assignedTruckId ?? null,
    status: (opts.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE') as 'ACTIVE' | 'INACTIVE',
  };
}

/** Update user fields. When the resulting role is DRIVER, upsert the linked drivers row. */
export async function updateUser(id: number, data: {
  role?: string;
  status?: string;
  password?: string;
  username?: string;
  fullName?: string;
  email?: string;
  phone?: string;
  baseSalary?: number;
  socialInsurance?: number;
  assignedTruckId?: number | null;
  /** Lái xe chung xe — REPLACE set of linked contribution rows (role DRIVER only). */
  truckCapRowIds?: number[];
  /** If true, throws 403 when target user is not DRIVER — used for accountant scoping. */
  requireDriverTarget?: boolean;
}, actorUserId: number) {
  // Hash password outside transaction — CPU-intensive work should not hold a DB connection.
  const passwordHash = data.password ? await bcrypt.hash(data.password, 10) : undefined;

  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ role: users.role }).from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt))).limit(1);
    if (!existing) throw new ApiError(404, 'Không tìm thấy người dùng');

    // Same grant rule as createUser (kanban 101026003220): only ADMIN may put an
    // account into the ADMIN role. Checked here, at the write, with the actor's
    // role as it is now rather than as the request was authorised.
    if (data.role === Role.ADMIN) {
      const [actor] = await tx.select({ role: users.role }).from(users)
        .where(and(eq(users.id, actorUserId), isNull(users.deletedAt))).limit(1);
      if (actor?.role !== Role.ADMIN) {
        throw new ApiError(403, 'Chỉ quản trị viên mới có thể gán vai trò ADMIN');
      }
    }

    // Driver-target check inside the transaction to avoid TOCTOU race.
    if (data.requireDriverTarget && existing.role !== Role.DRIVER) {
      throw new ApiError(403, 'Kế toán chỉ có thể chỉnh sửa lái xe');
    }

    const updates: Record<string, unknown> = { updatedAt: sql`now()` };
    if (data.role !== undefined) updates.role = data.role as (typeof users.role.enumValues)[number];
    if (data.status !== undefined) updates.status = data.status;
    if (passwordHash) updates.passwordHash = passwordHash;
    if (data.username !== undefined) {
      await assertIdentifierFree(tx, users.username, data.username, 'Username', id);
      updates.username = data.username;
    }
    if (data.fullName !== undefined) updates.fullName = data.fullName || null;
    if (data.email !== undefined) {
      await assertIdentifierFree(tx, users.email, data.email, 'Email', id);
      updates.email = data.email || null;
    }
    if (data.phone !== undefined) {
      await assertIdentifierFree(tx, users.phone, data.phone, 'Số điện thoại', id);
      updates.phone = data.phone || null;
    }

    const [updated] = await tx.update(users).set(updates)
      .where(eq(users.id, id)).returning(USER_FIELDS);

    // Upsert the linked driver profile when the resulting role is DRIVER.
    const effectiveRole = data.role ?? existing.role;
    if (effectiveRole === Role.DRIVER) {
      const [existingDriver] = await tx.select({ id: drivers.id })
        .from(drivers).where(and(eq(drivers.userId, id), isNull(drivers.deletedAt))).limit(1);

      if (data.assignedTruckId != null) await assertTruckFree(tx, data.assignedTruckId, existingDriver?.id);

      if (existingDriver) {
        const driverSet = buildDriverUpdateSet(data);
        if (Object.keys(driverSet).length > 0) {
          await tx.update(drivers).set(driverSet).where(eq(drivers.id, existingDriver.id));
        }
      } else {
        // Create-if-missing: legacy user without a profile, or role just changed to DRIVER.
        await tx.insert(drivers).values(buildDriverValues(id, {
          fullName: updated.fullName, username: updated.username, phone: updated.phone,
          baseSalary: data.baseSalary, socialInsurance: data.socialInsurance,
          assignedTruckId: data.assignedTruckId, status: updated.status,
        }));
      }
    } else if (data.role !== undefined && data.role !== existing.role) {
      // Role changed AWAY from DRIVER: soft-delete the orphaned driver row so it
      // no longer appears in dropdowns/catalogs. Salary history is preserved via
      // trip records and attendance tables which reference driverId directly.
      await tx.update(drivers).set({ deletedAt: sql`now()`, status: 'INACTIVE' })
        .where(and(eq(drivers.userId, id), isNull(drivers.deletedAt)));
    }

    // Lái xe chung xe links follow the same DRIVER-only rule as createUser.
    if (data.truckCapRowIds !== undefined) {
      if (effectiveRole !== Role.DRIVER) {
        throw new ApiError(400, 'Chỉ tài khoản lái xe mới được liên kết dòng góp vốn');
      }
      await applyCapLinks(tx, id, data.truckCapRowIds);
    }

    // Return the full row including driver profile for a complete API response.
    const [withDriver] = await selectUserWithDriver(tx, eq(users.id, id)).limit(1);
    const [withLinks] = await withCapLinks(tx, [withDriver]);
    return withLinks;
  });
}

/** Soft-delete a user and its linked driver profile (if any). */
export async function deleteUser(id: number, currentUserId: number) {
  if (id === currentUserId) throw new ApiError(400, 'Không thể xóa tài khoản đang đăng nhập');
  await db.transaction(async (tx) => {
    // Read the target's role inside the transaction: a MANAGER may delete other
    // accounts but never an ADMIN's, and the check has to see the role as it is
    // now rather than as it was when the request was authorised
    // (kanban 101026003000).
    const [target] = await tx.select({ role: users.role }).from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt))).limit(1);
    if (!target) throw new ApiError(404, 'Không tìm thấy người dùng');

    const [actor] = await tx.select({ role: users.role }).from(users)
      .where(and(eq(users.id, currentUserId), isNull(users.deletedAt))).limit(1);
    if (actor?.role !== Role.ADMIN && target.role === Role.ADMIN) {
      throw new ApiError(403, 'Chỉ quản trị viên mới có thể xóa tài khoản quản trị viên');
    }

    await tx.update(users).set({ deletedAt: sql`now()`, status: 'INACTIVE' }).where(eq(users.id, id));
    await tx.update(drivers).set({ deletedAt: sql`now()`, status: 'INACTIVE' })
      .where(and(eq(drivers.userId, id), isNull(drivers.deletedAt)));
  });
}

/** Get current user profile (including driver profile if DRIVER role). */
export async function getUserProfile(userId: number) {
  const [user] = await db.select(USER_FIELDS).from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new ApiError(404, 'Không tìm thấy người dùng');

  // "Lái xe chung xe" = DRIVER account with ≥1 linked contribution row. The
  // frontend hides the extra Giá cước / Chi phí screens on this flag; the data
  // itself is scoped again server-side (driver-co-invest.service.ts).
  const isSharedDriver = user.role === 'DRIVER' && await hasCoInvestments(userId);

  if (user.role === 'DRIVER') {
    const [driver] = await db.select().from(drivers)
      .where(and(eq(drivers.userId, user.id), isNull(drivers.deletedAt))).limit(1);
    return { ...user, isSharedDriver, driver: driver || null };
  }
  return { ...user, isSharedDriver };
}

/** Update current user's profile (username, fullName, email, phone). Syncs name/phone to linked driver. */
export async function updateProfile(
  userId: number,
  data: { username?: string; fullName?: string; email?: string; phone?: string },
) {
  const updates: Record<string, unknown> = { updatedAt: sql`now()` };

  if (data.username !== undefined) updates.username = data.username;

  if (data.fullName !== undefined) updates.fullName = data.fullName || null;
  if (data.email !== undefined) updates.email = data.email || null;
  if (data.phone !== undefined) updates.phone = data.phone || null;

  return db.transaction(async (tx) => {
    const [updated] = await tx.update(users).set(updates)
      .where(eq(users.id, userId))
      .returning(USER_FIELDS);

    if (!updated) throw new ApiError(404, 'Không tìm thấy người dùng');

    // Sync fullName/phone to linked driver profile so names stay consistent.
    const driverSet = buildDriverUpdateSet({ fullName: data.fullName, phone: data.phone });
    if (Object.keys(driverSet).length > 0) {
      await tx.update(drivers).set(driverSet)
        .where(and(eq(drivers.userId, userId), isNull(drivers.deletedAt)));
    }

    return updated;
  });
}

/** Change password for current user. */
export async function changePassword(userId: number, currentPassword: string, newPassword: string) {
  await verifyPassword(userId, currentPassword);
  const passwordHash = await bcrypt.hash(newPassword, 10);
  await db.update(users).set({ passwordHash, updatedAt: sql`now()` })
    .where(eq(users.id, userId));
}

/** Resolve display name for a user (prefers driver name for DRIVER role). */
export async function resolveDisplayName(user: { id: number; role: string; fullName: string | null; username: string | null }): Promise<string> {
  let displayName = user.fullName;
  if (user.role === 'DRIVER') {
    const [d] = await db.select({ name: drivers.name }).from(drivers).where(eq(drivers.userId, user.id)).limit(1);
    if (d?.name) displayName = d.name;
  }
  return displayName || user.username || 'Người dùng';
}

export async function getCapabilities(role: string): Promise<string[]> {
  const enforcer = getEnforcer();
  const capabilities: string[] = [];
  // 'manage_users' = full user management (ADMIN/MANAGER only). Accountants gain
  // limited users access (driver-only edits) via casbin, but must NOT receive the
  // manage_users capability — the frontend gates full management UI on it.
  if (role !== Role.ACCOUNTANT && await enforcer.enforce(role, 'users', 'write')) {
    capabilities.push('manage_users');
  }
  return capabilities;
}
