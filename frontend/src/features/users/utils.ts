import { Role, ROLE_LABELS } from '@tingting/shared';
import type { UserCapLink } from '@tingting/shared';

export interface UserRow {
  id: number;
  username: string | null;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  role: Role;
  status: string;
  createdAt: string;
  // Linked driver profile (null for non-driver users or users without a profile row).
  driverId: number | null;
  assignedTruckId: number | null;
  baseSalary: string | null;
  socialInsurance: string | null;
  // Lái xe chung xe — linked truck_cap_table rows ("dòng góp vốn"). Non-empty
  // marks the account as a co-investor driver (extra Giá cước / Chi phí views).
  capLinks?: UserCapLink[];
}

export interface EditData {
  fullName: string;
  username: string;
  email: string;
  phone: string;
  role: Role;
  status: string;
  password: string;
  // Driver-profile fields — sent only when role === DRIVER.
  baseSalary?: string;
  socialInsurance?: string;
  assignedTruckId?: number | null;
  /** Lái xe chung xe — REPLACE set of linked contribution rows (DRIVER only). */
  truckCapRowIds?: number[];
}

export interface CreateData {
  username: string;
  email: string;
  phone: string;
  fullName: string;
  role: Role;
  password: string;
  // Driver-profile fields — sent only when role === DRIVER.
  baseSalary?: string;
  socialInsurance?: string;
  assignedTruckId?: number | null;
  /** Lái xe chung xe — contribution rows to link (DRIVER only). */
  truckCapRowIds?: number[];
}

export const ROLE_PILL: Record<Role, { cls: string; label: string }> = {
  [Role.ADMIN]:      { cls: 'pill pill--danger',  label: 'Quản trị' },
  [Role.MANAGER]:    { cls: 'pill pill--warn',    label: 'Quản lý' },
  [Role.ACCOUNTANT]: { cls: 'pill pill--neutral', label: 'Kế toán' },
  [Role.DRIVER]:     { cls: 'pill pill--success', label: 'Lái xe' },
  [Role.FORWARDER]:  { cls: 'pill pill--info',    label: 'Giao nhận' },
  [Role.DISPATCHER]: { cls: 'pill pill--neutral', label: 'Điều xe' },
};

/**
 * Lái xe chung xe — secondary pill shown beside the role pill on DRIVER rows
 * with linked contribution rows (the account type is the link set).
 */
export const SHARED_DRIVER_PILL = { cls: 'pill pill--info', label: 'Lái xe chung xe' };

export type FilterKey = 'all' | Role;

/**
 * Roles the given account is actually allowed to hand out.
 *
 * The API already refuses a non-ADMIN assigning ADMIN ("Chỉ quản trị viên mới
 * có thể gán vai trò ADMIN"), but the form offered every role to everyone, so a
 * MANAGER could pick "Quản trị viên", fill the whole form, and only be told on
 * save — after doing the work (kanban 101026003220).
 *
 * This mirrors the server rule exactly, so the dropdown only ever offers
 * choices that will succeed. Keep the two in step.
 */
export function assignableRoles(actorRole: Role | undefined): Role[] {
  const all = Object.values(Role);
  return actorRole === Role.ADMIN ? all : all.filter(r => r !== Role.ADMIN);
}

export { Role, ROLE_LABELS };
