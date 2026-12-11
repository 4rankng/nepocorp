/**
 * Lái xe chung xe — the co-investor driver account type.
 *
 * The account type is the link set: a DRIVER account with ≥1 linked
 * truck_cap_table row ("dòng góp vốn") may additionally read the freight rates
 * ("giá cước") and recorded expenses ("chi phí") of the trucks it co-invests
 * in — and of NO other truck. Both directions are pinned here:
 *
 *   - a plain lái xe thường gets an empty scope (no menu data, 404 per truck);
 *   - a lái xe chung xe sees exactly its own trucks' rows — never another
 *     truck's trips/expenses, never profit, salary or cost columns;
 *   - linking is row-level, replace-on-write, DRIVER-only, and refuses rows
 *     already linked to another account.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { Role, TripStatus, type DriverTruckExpenseRow, type DriverTruckRateRow } from '@tingting/shared';
import { db, client } from '../db';
import * as s from '../db/schema';
import { createUser, updateUser, getUserProfile, listUsers } from '../services/user.service';
import { listCapLinkOptions, getCoInvestedTrucks, hasCoInvestments } from '../services/truck-cap-link.service';
import { getCoTruckRates, getCoTruckExpenses } from '../services/driver-co-invest.service';
import { ApiError } from '../errors';

const NS = `coinv${Date.now()}${Math.floor(Math.random() * 1000)}`;

const ids = {
  plainUserId: 0, coUserId: 0, otherUserId: 0,
  truck1: 0, truck2: 0,
  customerId: 0, routeId: 0, cargoTypeId: 0, supplierId: 0, categoryId: 0,
  capA1: 0, capA2: 0, capB: 0,
  trip1: 0, trip1Canceled: 0, trip2: 0,
  exp1: 0, exp1b: 0, exp2: 0, expTrailerTrap: 0,
};

before(async () => {
  const [truck1] = await db.insert(s.trucks).values({ licensePlate: `${NS.slice(0, 16)}-1` }).returning();
  const [truck2] = await db.insert(s.trucks).values({ licensePlate: `${NS.slice(0, 16)}-2` }).returning();
  ids.truck1 = truck1.id;
  ids.truck2 = truck2.id;

  const [customer] = await db.insert(s.customers).values({ name: `KH ${NS}` }).returning();
  const [route] = await db.insert(s.routes).values({ name: `Tuyến ${NS}` }).returning();
  const [cargoType] = await db.insert(s.cargoTypes).values({ name: `Loại ${NS}` }).returning();
  const [supplier] = await db.insert(s.suppliers).values({ name: `NCC ${NS}` }).returning();
  const [category] = await db.insert(s.expenseCategories).values({ name: `Nhóm chi phí ${NS}` }).returning();
  ids.customerId = customer.id;
  ids.routeId = route.id;
  ids.cargoTypeId = cargoType.id;
  ids.supplierId = supplier.id;
  ids.categoryId = category.id;

  // Two snapshot rows for partner "Nguyễn Văn A" on truck1 (history table —
  // one row per effectiveDate), one row for "Trần Thị B" on truck2.
  const capRows = await db.insert(s.truckCapTable).values([
    { truckId: truck1.id, partnerName: `Nguyễn Văn A ${NS}`, percentage: '60.00', role: 'DRIVER', effectiveDate: '2026-01-01' },
    { truckId: truck1.id, partnerName: `Nguyễn Văn A ${NS}`, percentage: '70.00', role: 'DRIVER', effectiveDate: '2026-06-01' },
    { truckId: truck2.id, partnerName: `Trần Thị B ${NS}`, percentage: '100.00', role: 'INVESTOR', effectiveDate: '2026-01-01' },
  ]).returning({ id: s.truckCapTable.id });
  ids.capA1 = capRows[0].id;
  ids.capA2 = capRows[1].id;
  ids.capB = capRows[2].id;

  const plain = await createUser({
    username: `${NS}-plain`, password: 'test1234', role: Role.DRIVER, fullName: `Lái xe thường ${NS}`,
  }, 0);
  const co = await createUser({
    username: `${NS}-co`, password: 'test1234', role: Role.DRIVER, fullName: `Nguyễn Văn A ${NS}`,
    truckCapRowIds: [ids.capA1, ids.capA2],
  }, 0);
  const other = await createUser({
    username: `${NS}-other`, password: 'test1234', role: Role.DRIVER, fullName: `Trần Thị B ${NS}`,
    truckCapRowIds: [ids.capB],
  }, 0);
  ids.plainUserId = plain.id;
  ids.coUserId = co.id;
  ids.otherUserId = other.id;

  const trips = await db.insert(s.trips).values([
    {
      tripCode: `${NS}-T1`, customerId: ids.customerId, routeId: ids.routeId, cargoTypeId: ids.cargoTypeId,
      truckId: truck1.id, status: TripStatus.COMPLETED, departureDate: '2026-07-04',
      carrierType: 'OWN', vatRate: '0.080', revenue: '8466120', totalCost: '5459525',
      grossProfit: '2379475', driverSalary: '900000',
    },
    {
      tripCode: `${NS}-T1X`, customerId: ids.customerId, routeId: ids.routeId, cargoTypeId: ids.cargoTypeId,
      truckId: truck1.id, status: TripStatus.CANCELED, departureDate: '2026-07-05',
      carrierType: 'OWN', vatRate: '0', revenue: '1000000',
    },
    {
      tripCode: `${NS}-T2`, customerId: ids.customerId, routeId: ids.routeId, cargoTypeId: ids.cargoTypeId,
      truckId: truck2.id, status: TripStatus.COMPLETED, departureDate: '2026-07-06',
      carrierType: 'OWN', vatRate: '0', revenue: '3000000',
    },
  ]).returning({ id: s.trips.id });
  ids.trip1 = trips[0].id;
  ids.trip1Canceled = trips[1].id;
  ids.trip2 = trips[2].id;

  const expenses = await db.insert(s.expenses).values([
    { expenseDate: '2026-07-01', supplierId: ids.supplierId, categoryId: ids.categoryId, truckId: truck1.id, vehicleComponent: 'TRUCK', amount: '1200000', paymentStatus: 'PAID', note: 'Nhớt máy' },
    { expenseDate: '2026-07-10', supplierId: ids.supplierId, categoryId: ids.categoryId, truckId: truck1.id, vehicleComponent: 'TRUCK', amount: '350000', paymentStatus: 'UNPAID', note: 'Sửa lốp' },
    { expenseDate: '2026-07-02', supplierId: ids.supplierId, categoryId: ids.categoryId, truckId: truck2.id, vehicleComponent: 'TRUCK', amount: '999000', paymentStatus: 'PAID', note: 'Xe khác' },
    // Polymorphic-truckId trap: truck_id holds a trailer id when the component
    // is TRAILER. Crafted with the SAME numeric id as truck1 — without the
    // vehicleComponent filter this row would leak into truck1's expenses.
    { expenseDate: '2026-07-03', supplierId: ids.supplierId, categoryId: ids.categoryId, truckId: truck1.id, vehicleComponent: 'TRAILER', amount: '777000', paymentStatus: 'PAID', note: 'Bẫy rơ-moóc' },
  ]).returning({ id: s.expenses.id });
  ids.exp1 = expenses[0].id;
  ids.exp1b = expenses[1].id;
  ids.exp2 = expenses[2].id;
  ids.expTrailerTrap = expenses[3].id;
});

after(async () => {
  for (const id of [ids.exp1, ids.exp1b, ids.exp2, ids.expTrailerTrap]) {
    if (id) await db.delete(s.expenses).where(eq(s.expenses.id, id));
  }
  for (const id of [ids.trip1, ids.trip1Canceled, ids.trip2]) {
    if (id) await db.delete(s.trips).where(eq(s.trips.id, id));
  }
  if (ids.capA1) await db.delete(s.truckCapTable).where(eq(s.truckCapTable.id, ids.capA1));
  if (ids.capA2) await db.delete(s.truckCapTable).where(eq(s.truckCapTable.id, ids.capA2));
  if (ids.capB) await db.delete(s.truckCapTable).where(eq(s.truckCapTable.id, ids.capB));
  for (const id of [ids.plainUserId, ids.coUserId, ids.otherUserId]) {
    if (id) await db.delete(s.drivers).where(eq(s.drivers.userId, id));
    if (id) await db.delete(s.users).where(eq(s.users.id, id));
  }
  if (ids.truck1) await db.delete(s.trucks).where(eq(s.trucks.id, ids.truck1));
  if (ids.truck2) await db.delete(s.trucks).where(eq(s.trucks.id, ids.truck2));
  if (ids.supplierId) await db.delete(s.suppliers).where(eq(s.suppliers.id, ids.supplierId));
  if (ids.customerId) await db.delete(s.customers).where(eq(s.customers.id, ids.customerId));
  if (ids.routeId) await db.delete(s.routes).where(eq(s.routes.id, ids.routeId));
  if (ids.cargoTypeId) await db.delete(s.cargoTypes).where(eq(s.cargoTypes.id, ids.cargoTypeId));
  if (ids.categoryId) await db.delete(s.expenseCategories).where(eq(s.expenseCategories.id, ids.categoryId));
  await client.end();
});

describe('liên kết tài khoản ↔ dòng góp vốn (loại tài khoản lái xe chung xe)', () => {
  test('gắn tài khoản vào dòng góp vốn ⇒ lái xe chung xe; không gắn ⇒ lái xe thường', async () => {
    assert.equal(await hasCoInvestments(ids.coUserId), true);
    assert.equal(await hasCoInvestments(ids.plainUserId), false);

    const coProfile = await getUserProfile(ids.coUserId);
    assert.equal(coProfile.isSharedDriver, true);
    const plainProfile = await getUserProfile(ids.plainUserId);
    assert.equal(plainProfile.isSharedDriver, false);

    const trucks = await getCoInvestedTrucks(ids.coUserId);
    assert.deepEqual(trucks.map(t => t.truckId), [ids.truck1], 'chỉ xe mình góp');
  });

  test('refuses links on a non-driver account instead of storing invisible state', async () => {
    await assert.rejects(
      createUser({ username: `${NS}-mgr`, password: 'test1234', role: Role.MANAGER, fullName: `QL ${NS}`, truckCapRowIds: [ids.capA1] }, 0),
      (e: unknown) => e instanceof ApiError && e.statusCode === 400,
    );
    await assert.rejects(
      updateUser(ids.plainUserId, { role: Role.FORWARDER, truckCapRowIds: [ids.capA1] }, 0),
      (e: unknown) => e instanceof ApiError && e.statusCode === 400,
    );
  });

  test('updateUser replaces the link set; [] clears it', async () => {
    await updateUser(ids.coUserId, { truckCapRowIds: [ids.capA1] }, 0);
    let rows = await db.select({ id: s.truckCapTable.id, userId: s.truckCapTable.userId })
      .from(s.truckCapTable).where(eq(s.truckCapTable.userId, ids.coUserId));
    assert.deepEqual(rows.map(r => r.id), [ids.capA1], 'replace: dòng bị bỏ khỏi tập bị nhả');

    await updateUser(ids.coUserId, { truckCapRowIds: [] }, 0);
    assert.equal(await hasCoInvestments(ids.coUserId), false, '[] nhả toàn bộ liên kết');

    // Restore the full link set for the scoping suites below.
    await updateUser(ids.coUserId, { truckCapRowIds: [ids.capA1, ids.capA2] }, 0);
    rows = await db.select({ id: s.truckCapTable.id, userId: s.truckCapTable.userId }).from(s.truckCapTable)
      .where(eq(s.truckCapTable.userId, ids.coUserId));
    assert.equal(rows.length, 2);
  });

  test('không cướp dòng góp vốn đã liên kết tài khoản khác', async () => {
    await assert.rejects(
      updateUser(ids.coUserId, { truckCapRowIds: [ids.capA1, ids.capB] }, 0),
      (e: unknown) => e instanceof ApiError && e.statusCode === 409,
    );
    // The refused write must not have moved anything.
    const [bRow] = await db.select({ userId: s.truckCapTable.userId })
      .from(s.truckCapTable).where(eq(s.truckCapTable.id, ids.capB));
    assert.equal(bRow.userId, ids.otherUserId);
  });

  test('options list groups by xe × đối tác and names the linked account', async () => {
    const { items } = await listCapLinkOptions();
    const groupA = items.find(g => g.truckId === ids.truck1 && g.partnerName === `Nguyễn Văn A ${NS}`);
    const groupB = items.find(g => g.truckId === ids.truck2 && g.partnerName === `Trần Thị B ${NS}`);
    assert.ok(groupA && groupB);
    assert.equal(groupA.rowIds.length, 2, 'hai snapshot của cùng đối tác × xe là một nhóm');
    assert.equal(groupA.latestEffectiveDate, '2026-06-01', 'snapshot mới nhất đứng đầu');
    assert.equal(groupA.linkedUserId, ids.coUserId);
    assert.ok(groupA.linkedUserName?.includes('Nguyễn Văn A'));
    assert.equal(groupB.linkedUserId, ids.otherUserId);
  });

  test('users list carries the links that define the account type', async () => {
    const page = await listUsers(Role.MANAGER, { search: NS });
    const coRow = page.items.find(u => u.id === ids.coUserId);
    assert.ok(coRow);
    assert.equal(coRow.capLinks.length, 2);
    assert.ok(coRow.capLinks.every(l => l.truckId === ids.truck1));
    const plainRow = page.items.find(u => u.id === ids.plainUserId);
    assert.ok(plainRow);
    assert.deepEqual(plainRow.capLinks, []);
  });
});

describe('giá cước các chuyến xe góp vốn — phạm vi + danh sách trắng', () => {
  test('chỉ thấy chuyến của xe mình góp, bỏ chuyến hủy', async () => {
    const { items } = await getCoTruckRates(ids.coUserId);
    const tripIds = items.map(i => i.id);
    assert.ok(tripIds.includes(ids.trip1), 'thấy chuyến xe mình góp');
    assert.ok(!tripIds.includes(ids.trip2), 'không thấy chuyến xe khác');
    assert.ok(!tripIds.includes(ids.trip1Canceled), 'chuyến đã hủy không phải chuyến chạy');
  });

  test('dòng dữ liệu chỉ mang cước — không lợi nhuận/lương/tổng chi phí', async () => {
    const { items } = await getCoTruckRates(ids.coUserId);
    const row = items.find(i => i.id === ids.trip1) as DriverTruckRateRow;
    assert.ok(row);
    assert.deepEqual(
      Object.keys(row).sort(),
      ['departureDate', 'id', 'revenue', 'routeName', 'status', 'tripCode', 'truckPlate', 'vatRate'],
    );
    assert.equal(row.revenue, '8466120', 'cước gốc gồm VAT đúng bằng bản ghi chuyến');
    for (const officeOnly of ['grossProfit', 'totalCost', 'driverSalary', 'fuelLiters', 'customerName']) {
      assert.ok(!(officeOnly in row), `${officeOnly} must never cross the co-investor boundary`);
    }
  });

  test('xe ngoài phạm vi góp vốn → 404; lái xe thường thấy danh sách rỗng', async () => {
    await assert.rejects(
      getCoTruckRates(ids.coUserId, ids.truck2),
      (e: unknown) => e instanceof ApiError && e.statusCode === 404,
    );
    await assert.rejects(
      getCoTruckRates(ids.plainUserId, ids.truck1),
      (e: unknown) => e instanceof ApiError && e.statusCode === 404,
    );
    const plain = await getCoTruckRates(ids.plainUserId);
    assert.deepEqual(plain.items, []);
  });
});

describe('chi phí xe góp vốn — toàn bộ chi phí đã ghi, không lọt dữ liệu khác', () => {
  test('thấy toàn bộ chi phí xe mình góp và không thấy xe khác', async () => {
    const { items } = await getCoTruckExpenses(ids.coUserId);
    const expIds = items.map(i => i.id);
    assert.ok(expIds.includes(ids.exp1) && expIds.includes(ids.exp1b), 'toàn bộ chi phí đã ghi của xe mình');
    assert.ok(!expIds.includes(ids.exp2), 'không thấy chi phí xe khác');
    assert.ok(!expIds.includes(ids.expTrailerTrap), 'chi phí rơ-moóc (truck_id đồng nhất định danh) không lọt');
  });

  test('dòng chi phí là danh sách trắng — không người tạo/không lợi nhuận', async () => {
    const { items } = await getCoTruckExpenses(ids.coUserId);
    const row = items.find(i => i.id === ids.exp1) as DriverTruckExpenseRow;
    assert.ok(row);
    assert.deepEqual(
      Object.keys(row).sort(),
      ['amount', 'categoryName', 'expenseDate', 'id', 'note', 'paymentStatus', 'supplierName', 'truckPlate'],
    );
    assert.equal(row.amount, '1200000');
  });

  test('xe ngoài phạm vi → 404; lái xe thường thấy danh sách rỗng', async () => {
    await assert.rejects(
      getCoTruckExpenses(ids.coUserId, ids.truck2),
      (e: unknown) => e instanceof ApiError && e.statusCode === 404,
    );
    await assert.rejects(
      getCoTruckExpenses(ids.plainUserId, ids.truck1),
      (e: unknown) => e instanceof ApiError && e.statusCode === 404,
    );
    const plain = await getCoTruckExpenses(ids.plainUserId);
    assert.deepEqual(plain.items, []);
  });
});
