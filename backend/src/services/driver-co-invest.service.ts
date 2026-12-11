/**
 * Lái xe chung xe — read models for the co-investor driver's two extra
 * screens: "Giá cước" (freight rates of the trips its trucks ran) and
 * "Chi phí" (the trucks' recorded company expenses).
 *
 * Scoping is absolute: only trucks returned by getCoInvestedTrucks(userId)
 * (the account's linked truck_cap_table rows) are ever readable; a truck
 * outside that set answers 404. Both DTOs are whitelists — no profit, cost
 * breakdown, salary or other people's fields cross this boundary
 * (pinned by src/tests/driver-co-invest.test.ts).
 */
import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import type { DriverTruckExpenseRow, DriverTruckRateRow } from '@tingting/shared';
import { db } from '../db';
import * as s from '../db/schema';
import { assertCoInvestedTruck, getCoInvestedTrucks } from './truck-cap-link.service';

async function resolveScope(userId: number, truckId?: number): Promise<number[]> {
  if (truckId != null) {
    await assertCoInvestedTruck(userId, truckId);
    return [truckId];
  }
  return (await getCoInvestedTrucks(userId)).map(t => t.truckId);
}

/**
 * Freight rates ("giá cước") of the trips the co-invested trucks ran —
 * any driver, every non-canceled trip. The row carries the cước only:
 * `revenue` is the VAT-inclusive contract value and `vatRate` lets the UI
 * derive the ex-VAT freight with the shared trip-revenue basis; cost, profit
 * and driver-salary columns are deliberately absent.
 */
export async function getCoTruckRates(userId: number, truckId?: number): Promise<{ items: DriverTruckRateRow[] }> {
  const truckIds = await resolveScope(userId, truckId);
  if (truckIds.length === 0) return { items: [] };

  const items = await db.select({
    id: s.trips.id,
    tripCode: s.trips.tripCode,
    departureDate: s.trips.departureDate,
    status: s.trips.status,
    routeName: s.routes.name,
    truckPlate: s.trucks.licensePlate,
    revenue: s.trips.revenue,
    vatRate: s.trips.vatRate,
  })
    .from(s.trips)
    .innerJoin(s.trucks, eq(s.trips.truckId, s.trucks.id))
    .leftJoin(s.routes, eq(s.trips.routeId, s.routes.id))
    .where(and(
      inArray(s.trips.truckId, truckIds),
      isNull(s.trips.deletedAt),
      ne(s.trips.status, 'CANCELED'),
    ))
    .orderBy(desc(s.trips.departureDate), desc(s.trips.id));
  return { items };
}

/**
 * All recorded company expenses ("toàn bộ chi phí đã ghi") of the
 * co-invested trucks. `expenses.truck_id` is polymorphic (trucks.id or
 * trailers.id), so the vehicleComponent='TRUCK' filter is mandatory — without
 * it a trailer whose id collides with a truck id would leak into the list.
 */
export async function getCoTruckExpenses(userId: number, truckId?: number): Promise<{ items: DriverTruckExpenseRow[] }> {
  const truckIds = await resolveScope(userId, truckId);
  if (truckIds.length === 0) return { items: [] };

  const items = await db.select({
    id: s.expenses.id,
    expenseDate: s.expenses.expenseDate,
    truckPlate: s.trucks.licensePlate,
    categoryName: s.expenseCategories.name,
    supplierName: s.suppliers.name,
    amount: s.expenses.amount,
    paymentStatus: s.expenses.paymentStatus,
    note: s.expenses.note,
  })
    .from(s.expenses)
    .innerJoin(s.trucks, eq(s.expenses.truckId, s.trucks.id))
    .leftJoin(s.expenseCategories, eq(s.expenses.categoryId, s.expenseCategories.id))
    .leftJoin(s.suppliers, eq(s.expenses.supplierId, s.suppliers.id))
    .where(and(
      inArray(s.expenses.truckId, truckIds),
      eq(s.expenses.vehicleComponent, 'TRUCK'),
      isNull(s.expenses.deletedAt),
    ))
    .orderBy(desc(s.expenses.expenseDate), desc(s.expenses.id));
  return { items };
}
