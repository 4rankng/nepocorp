/**
 * End-to-end HTTP + Casbin + DB integration tests for role-based separation
 * between cost entry (Ops: FORWARDER / DISPATCHER) and revenue entry
 * (ACCOUNTANT / MANAGER / ADMIN) on both shipments (Lô hàng) and trips.
 *
 * Integration-tier: requires local dev Postgres (:5440) and Redis (:6390).
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import ExcelJS from 'exceljs';
import express from 'express';
import { eq, inArray } from 'drizzle-orm';
import { FeeGroup, FuelMode, LotFeeStatus, Role, TripStatus } from '@tingting/shared';
import { db, client } from '../db';
import * as s from '../db/schema';
import { initEnforcer } from '../casbin/enforcer';
import { casbinAuthz } from '../middleware/casbin';
import { globalErrorHandler } from '../middleware/errorHandler';
import shipmentRoutes from '../routes/shipments';
import tripRoutes from '../routes/trips';
import forwarderRoutes from '../routes/forwarder';
import { generateDraft } from '../services/billingDocument.service';
import { disconnectRedis } from '../lib/redis';
import { after, before, describe, test } from './payment-ledger-test-utils';

const suffix = `rcr${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
const createdUserIds: number[] = [];
const createdCustomerIds: number[] = [];
const createdRouteIds: number[] = [];
const createdCargoTypeIds: number[] = [];
const createdShipmentIds: number[] = [];
const createdTripIds: number[] = [];
const createdSettlementIds: number[] = [];
let server: http.Server;
let baseUrl = '';
let usersByRole: Record<Role, number>;
let customerId = 0;
let shipmentId = 0;
let tripId = 0;

async function apiJson(
  role: Role,
  method: string,
  path: string,
  body?: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-test-role': role,
      'x-test-user-id': String(usersByRole[role]),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return {
    status: res.status,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
  };
}

describe('role-based cost vs revenue separation (shipments + trips)', () => {
  before(async () => {
    await initEnforcer();

    const roles: Role[] = [
      Role.ADMIN,
      Role.MANAGER,
      Role.ACCOUNTANT,
      Role.FORWARDER,
      Role.DISPATCHER,
      Role.DRIVER,
    ];
    usersByRole = {} as Record<Role, number>;
    for (const role of roles) {
      const [u] = await db.insert(s.users).values({
        username: `${suffix}-${role.toLowerCase()}`,
        passwordHash: 'x',
        role,
        fullName: `Test ${role}`,
        status: 'ACTIVE',
      }).returning({ id: s.users.id });
      createdUserIds.push(u.id);
      usersByRole[role] = u.id;
    }

    const [customer] = await db.insert(s.customers).values({
      name: `Khách hàng ${suffix}`,
      shortName: `K${suffix.slice(-5).toUpperCase()}`,
    }).returning({ id: s.customers.id });
    customerId = customer.id;
    createdCustomerIds.push(customerId);

    const [route] = await db.insert(s.routes).values({
      name: `Tuyến ${suffix}`,
    }).returning({ id: s.routes.id });
    createdRouteIds.push(route.id);

    const [cargoType] = await db.insert(s.cargoTypes).values({
      name: `Hàng ${suffix}`,
    }).returning({ id: s.cargoTypes.id });
    createdCargoTypeIds.push(cargoType.id);

    const [shipment] = await db.insert(s.shipments).values({
      shipmentCode: `RCR${suffix.slice(-8).toUpperCase()}`,
      customerId,
      createdBy: usersByRole[Role.FORWARDER],
    }).returning({ id: s.shipments.id });
    shipmentId = shipment.id;
    createdShipmentIds.push(shipmentId);

    const [trip] = await db.insert(s.trips).values({
      tripCode: `TRP-${suffix}`,
      customerId,
      routeId: route.id,
      cargoTypeId: cargoType.id,
      shipmentId,
      departureDate: '2026-12-11',
      status: TripStatus.IN_TRANSIT,
      carrierType: 'OWN',
      fuelMode: FuelMode.AUTO,
      revenue: '4000000',
      revenueEmptyReturn: '4000000',
      revenueCombine: '0',
      customerCommission: '0',
      tollsAddition: '500000',
      version: 1,
    }).returning({ id: s.trips.id });
    tripId = trip.id;
    createdTripIds.push(tripId);

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      const role = req.header('x-test-role') as Role | undefined;
      const userId = Number(req.header('x-test-user-id') || 0);
      if (role && userId) {
        req.user = {
          userId,
          username: `${suffix}-${role.toLowerCase()}`,
          email: null,
          fullName: `Test ${role}`,
          role,
        };
      }
      next();
    });
    app.use('/api/shipments', casbinAuthz('shipments'), shipmentRoutes);
    app.use('/api/trips', casbinAuthz('trips'), tripRoutes);
    app.use('/api/forwarder/me', casbinAuthz('forwarder_portal'), forwarderRoutes);
    app.use(globalErrorHandler);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (createdSettlementIds.length > 0) {
      await db.delete(s.settlementExpenses).where(inArray(s.settlementExpenses.settlementId, createdSettlementIds));
      await db.delete(s.advanceSettlements).where(inArray(s.advanceSettlements.id, createdSettlementIds));
    }
    if (createdTripIds.length > 0) {
      await db.delete(s.tripExpenses).where(inArray(s.tripExpenses.tripId, createdTripIds));
      await db.delete(s.tripLegs).where(inArray(s.tripLegs.tripId, createdTripIds));
      await db.delete(s.trips).where(inArray(s.trips.id, createdTripIds));
    }
    if (createdShipmentIds.length > 0) {
      await db.delete(s.billingDocuments).where(inArray(s.billingDocuments.shipmentId, createdShipmentIds));
      await db.delete(s.shipmentCosts).where(inArray(s.shipmentCosts.shipmentId, createdShipmentIds));
      await db.delete(s.shipments).where(inArray(s.shipments.id, createdShipmentIds));
    }
    if (createdRouteIds.length > 0) {
      await db.delete(s.routes).where(inArray(s.routes.id, createdRouteIds));
    }
    if (createdCargoTypeIds.length > 0) {
      await db.delete(s.cargoTypes).where(inArray(s.cargoTypes.id, createdCargoTypeIds));
    }
    if (createdCustomerIds.length > 0) {
      await db.delete(s.customers).where(inArray(s.customers.id, createdCustomerIds));
    }
    if (createdUserIds.length > 0) {
      await db.delete(s.users).where(inArray(s.users.id, createdUserIds));
    }
    await disconnectRedis();
    await client.end();
  });

  test('shipment costs: OPS enters SUPPLIER only, blocked from creating/editing/deleting CUSTOMER (Thu khách)', async () => {
    // 1. OPS creates SUPPLIER costs (phí hải quan 400k 0% VAT + nâng hạ 300k 0% VAT) -> 201
    const customsCost = await apiJson(Role.FORWARDER, 'POST', `/api/shipments/${shipmentId}/costs`, {
      costType: FeeGroup.CUSTOMS_SERVICE,
      direction: 'SUPPLIER',
      serviceMode: 'ADVANCE',
      description: 'Ops chi hộ phí hải quan',
      currency: 'VND',
      amount: 400_000,
      vatRate: 0,
      awaitingInvoice: false,
      incurredDate: '2026-12-11',
    });
    assert.equal(customsCost.status, 201);
    const supplierCostId = Number(customsCost.body.id);

    const liftingCost = await apiJson(Role.FORWARDER, 'POST', `/api/shipments/${shipmentId}/costs`, {
      costType: FeeGroup.LIFTING,
      direction: 'SUPPLIER',
      serviceMode: 'SERVICE',
      description: 'Ops phí nâng hạ',
      currency: 'VND',
      amount: 300_000,
      vatRate: 0,
      awaitingInvoice: false,
      incurredDate: '2026-12-11',
    });
    assert.equal(liftingCost.status, 201);
    const liftingCostId = Number(liftingCost.body.id);

    // 2. OPS cannot create CUSTOMER (Thu khách) revenue -> 403
    const opsCreateRev = await apiJson(Role.FORWARDER, 'POST', `/api/shipments/${shipmentId}/costs`, {
      costType: FeeGroup.OTHER,
      direction: 'CUSTOMER',
      serviceMode: 'SERVICE',
      description: 'Ops thử nhập doanh thu',
      currency: 'VND',
      amount: 111_000,
      vatRate: 0,
      awaitingInvoice: false,
      incurredDate: '2026-12-11',
    });
    assert.equal(opsCreateRev.status, 403);

    // 3. OPS can edit its SUPPLIER row, but cannot flip direction to CUSTOMER
    const opsEditSupplier = await apiJson(Role.FORWARDER, 'PUT', `/api/shipments/${shipmentId}/costs/${liftingCostId}`, {
      amount: 310_000,
    });
    assert.equal(opsEditSupplier.status, 200);
    assert.equal(opsEditSupplier.body.amount, 310_000);

    const opsFlipToCustomer = await apiJson(Role.FORWARDER, 'PUT', `/api/shipments/${shipmentId}/costs/${liftingCostId}`, {
      direction: 'CUSTOMER',
    });
    assert.equal(opsFlipToCustomer.status, 403);

    // 4. Before any CUSTOMER row exists, debit note preview has 0 shipment-cost revenue lines
    const draftBefore = await generateDraft({
      type: 'DEBIT_NOTE',
      entityType: 'CUSTOMER',
      entityId: customerId,
      rangeFrom: '2026-12-01',
      rangeTo: '2026-12-31',
      shipmentId,
    });
    const costLinesBefore = draftBefore.lines.filter((l) => l.sourceType === 'SHIPMENT_COST');
    assert.equal(costLinesBefore.length, 0);

    // 5. ACCOUNTANT creates CUSTOMER (Thu khách) revenue 400k + 8% VAT -> 201
    const acctRev = await apiJson(Role.ACCOUNTANT, 'POST', `/api/shipments/${shipmentId}/costs`, {
      costType: FeeGroup.CUSTOMS_SERVICE,
      direction: 'CUSTOMER',
      serviceMode: 'SERVICE',
      description: 'Kế toán báo khách phí hải quan',
      currency: 'VND',
      amount: 400_000,
      vatRate: 0.08,
      awaitingInvoice: false,
      incurredDate: '2026-12-11',
    });
    assert.equal(acctRev.status, 201);
    const customerCostId = Number(acctRev.body.id);

    // Debit note preview includes the accountant's 400k + 8% VAT = 432k
    const draftAfter = await generateDraft({
      type: 'DEBIT_NOTE',
      entityType: 'CUSTOMER',
      entityId: customerId,
      rangeFrom: '2026-12-01',
      rangeTo: '2026-12-31',
      shipmentId,
    });
    const costLinesAfter = draftAfter.lines.filter((l) => l.sourceType === 'SHIPMENT_COST');
    assert.equal(costLinesAfter.length, 1);
    assert.equal(draftAfter.totalInclVat, 432_000);

    // 6. OPS cannot edit or delete ACCOUNTANT's CUSTOMER row -> 403
    const opsEditRev = await apiJson(Role.FORWARDER, 'PUT', `/api/shipments/${shipmentId}/costs/${customerCostId}`, {
      amount: 999_000,
    });
    assert.equal(opsEditRev.status, 403);

    const opsDeleteRev = await apiJson(Role.FORWARDER, 'DELETE', `/api/shipments/${shipmentId}/costs/${customerCostId}`);
    assert.equal(opsDeleteRev.status, 403);

    // 7. OPS (FORWARDER & DISPATCHER) sees ONLY SUPPLIER rows and ZERO revenue/profit/collect totals;
    //    ACCOUNTANT sees both SUPPLIER + CUSTOMER rows, collect totals, and full profit.
    const opsRegister = await apiJson(Role.FORWARDER, 'GET', `/api/shipments/${shipmentId}/costs/register`);
    assert.equal(opsRegister.status, 200);
    const opsGroups = opsRegister.body.groups as Array<{ rows: Array<{ id: number; direction: string; status: string | null }>; collectTotal?: number }>;
    const opsRows = opsGroups.flatMap((g) => g.rows);
    assert.ok(opsRows.some((r) => r.id === supplierCostId && r.direction === 'SUPPLIER'));
    assert.equal(opsRows.some((r) => r.id === customerCostId || r.direction === 'CUSTOMER'), false, 'FORWARDER must not receive CUSTOMER rows');
    for (const row of opsRows) assert.equal(row.status, null, 'Báo nợ status stays stripped for FORWARDER');
    for (const g of opsGroups) assert.equal('collectTotal' in g, false, 'group.collectTotal stripped for FORWARDER');
    assert.equal('collect' in (opsRegister.body.totals as Record<string, unknown>), false, 'totals.collect stripped for FORWARDER');

    const opsDetail = await apiJson(Role.FORWARDER, 'GET', `/api/shipments/${shipmentId}`);
    assert.equal(opsDetail.status, 200);
    assert.equal('profit' in opsDetail.body, false, 'shipment.profit stripped for FORWARDER');
    const opsDetailCosts = opsDetail.body.costs as Array<{ direction: string }>;
    assert.equal(opsDetailCosts.every((c) => c.direction === 'SUPPLIER'), true);
    const opsDetailTrips = opsDetail.body.trips as Array<Record<string, unknown>>;
    assert.ok(opsDetailTrips.length >= 1);
    for (const t of opsDetailTrips) {
      assert.equal('revenue' in t, false, 'shipment.trips[].revenue stripped for FORWARDER');
      assert.equal('grossProfit' in t, false, 'shipment.trips[].grossProfit stripped for FORWARDER');
    }

    const dispDetail = await apiJson(Role.DISPATCHER, 'GET', `/api/shipments/${shipmentId}`);
    assert.equal(dispDetail.status, 200);
    assert.equal('profit' in dispDetail.body, false, 'shipment.profit stripped for DISPATCHER');
    assert.equal((dispDetail.body.costs as Array<{ direction: string }>).every((c) => c.direction === 'SUPPLIER'), true);

    const acctRegister = await apiJson(Role.ACCOUNTANT, 'GET', `/api/shipments/${shipmentId}/costs/register`);
    assert.equal(acctRegister.status, 200);
    const acctGroups = acctRegister.body.groups as Array<{ rows: Array<{ id: number; direction: string; status: string | null }>; collectTotal?: number }>;
    const acctRows = acctGroups.flatMap((g) => g.rows);
    assert.ok(acctRows.some((r) => r.id === supplierCostId && r.direction === 'SUPPLIER'));
    assert.ok(acctRows.some((r) => r.id === customerCostId && r.direction === 'CUSTOMER' && r.status === LotFeeStatus.PENDING));
    assert.equal((acctRegister.body.totals as Record<string, unknown>).collect, 400_000);

    const acctDetail = await apiJson(Role.ACCOUNTANT, 'GET', `/api/shipments/${shipmentId}`);
    assert.equal(acctDetail.status, 200);
    assert.ok(acctDetail.body.profit, 'ACCOUNTANT sees full shipment.profit');
    assert.equal((acctDetail.body.trips as Array<Record<string, unknown>>)[0].revenue, 4_000_000);
    // 8. ACCOUNTANT is unrestricted on cost lines (can edit SUPPLIER, create/delete CUSTOMER)
    //    but STILL cannot edit the lô master or delete lô documents
    const acctEditSupplier = await apiJson(Role.ACCOUNTANT, 'PUT', `/api/shipments/${shipmentId}/costs/${supplierCostId}`, {
      note: 'Kế toán đối soát xong',
    });
    assert.equal(acctEditSupplier.status, 200);

    const acctTempRev = await apiJson(Role.ACCOUNTANT, 'POST', `/api/shipments/${shipmentId}/costs`, {
      costType: FeeGroup.OTHER,
      direction: 'CUSTOMER',
      serviceMode: 'SERVICE',
      description: 'Dòng nháp kế toán xóa',
      currency: 'VND',
      amount: 50_000,
      vatRate: 0,
      awaitingInvoice: false,
      incurredDate: '2026-12-11',
    });
    assert.equal(acctTempRev.status, 201);
    const acctDeleteRev = await apiJson(Role.ACCOUNTANT, 'DELETE', `/api/shipments/${shipmentId}/costs/${acctTempRev.body.id}`);
    assert.equal(acctDeleteRev.status, 200);

    const acctEditLot = await apiJson(Role.ACCOUNTANT, 'PUT', `/api/shipments/${shipmentId}`, {
      notes: 'Không được sửa lô',
    });
    assert.equal(acctEditLot.status, 403);

    const acctDeleteDoc = await apiJson(Role.ACCOUNTANT, 'DELETE', `/api/shipments/${shipmentId}/documents/999999`);
    assert.equal(acctDeleteDoc.status, 403);

    // 9. ADMIN has full permissions on both CUSTOMER and SUPPLIER
    const adminCreateRev = await apiJson(Role.ADMIN, 'POST', `/api/shipments/${shipmentId}/costs`, {
      costType: FeeGroup.OTHER,
      direction: 'CUSTOMER',
      serviceMode: 'SERVICE',
      description: 'Admin thêm thu khách',
      currency: 'VND',
      amount: 200_000,
      vatRate: 0.08,
      awaitingInvoice: false,
      incurredDate: '2026-12-11',
    });
    assert.equal(adminCreateRev.status, 201);
    const adminEditRev = await apiJson(Role.ADMIN, 'PUT', `/api/shipments/${shipmentId}/costs/${adminCreateRev.body.id}`, {
      amount: 250_000,
    });
    assert.equal(adminEditRev.status, 200);
    const adminDeleteRev = await apiJson(Role.ADMIN, 'DELETE', `/api/shipments/${shipmentId}/costs/${adminCreateRev.body.id}`);
    assert.equal(adminDeleteRev.status, 200);

    // OPS can still delete its own SUPPLIER cost
    const opsDeleteSupplier = await apiJson(Role.FORWARDER, 'DELETE', `/api/shipments/${shipmentId}/costs/${liftingCostId}`);
    assert.equal(opsDeleteSupplier.status, 200);
  });

  test('trips and trip expenses: OPS (DISPATCHER & FORWARDER) blocked from revenue/sellAmount; ACCOUNTANT & ADMIN unrestricted', async () => {
    // DISPATCHER cannot modify trip revenue via PUT /actuals
    const dispRevEdit = await apiJson(Role.DISPATCHER, 'PUT', `/api/trips/${tripId}/actuals`, {
      fuelMode: FuelMode.AUTO,
      revenueEmptyReturn: 9_999_000,
    });
    assert.equal(dispRevEdit.status, 403);

    // DISPATCHER cannot probe stored revenue via value-equality oracle (exact match still 403!)
    const dispRevOracle = await apiJson(Role.DISPATCHER, 'PUT', `/api/trips/${tripId}/actuals`, {
      fuelMode: FuelMode.AUTO,
      revenueEmptyReturn: 4_000_000,
    });
    assert.equal(dispRevOracle.status, 403);

    // DISPATCHER can update operating costs while omitting revenue -> 200; revenue preserved in DB, stripped from response
    const dispCostEdit = await apiJson(Role.DISPATCHER, 'PUT', `/api/trips/${tripId}/actuals`, {
      fuelMode: FuelMode.AUTO,
      tollsAddition: 650_000,
    });
    assert.equal(dispCostEdit.status, 200);
    assert.equal('revenue' in dispCostEdit.body, false, 'trip revenue stripped from PUT /actuals for DISPATCHER');
    assert.equal('grossProfit' in dispCostEdit.body, false, 'grossProfit stripped from PUT /actuals for DISPATCHER');
    assert.equal(Number(dispCostEdit.body.tollsAddition), 650_000);
    const [tripAfterDispCost] = await db.select({ revenue: s.trips.revenue }).from(s.trips).where(eq(s.trips.id, tripId));
    assert.equal(Number(tripAfterDispCost.revenue), 4_000_000);
    const dispBulk = await apiJson(Role.DISPATCHER, 'POST', '/api/trips/bulk-figures', {
      updates: [{
        tripId,
        figures: { fuelMode: FuelMode.AUTO, revenue: 8_888_000 },
      }],
    });
    assert.equal(dispBulk.status, 200);
    assert.equal(dispBulk.body.failed, 1);
    const [tripAfterBulk] = await db.select({ revenue: s.trips.revenue }).from(s.trips).where(eq(s.trips.id, tripId));
    assert.equal(Number(tripAfterBulk.revenue), 4_000_000);

    // ACCOUNTANT can update trip revenue -> 200
    const acctRevEdit = await apiJson(Role.ACCOUNTANT, 'PUT', `/api/trips/${tripId}/actuals`, {
      fuelMode: FuelMode.AUTO,
      revenueEmptyReturn: 5_200_000,
    });
    assert.equal(acctRevEdit.status, 200);
    assert.equal(Number(acctRevEdit.body.revenue), 5_200_000);

    // FORWARDER cannot set sellAmount on POST /api/forwarder/me/expenses -> 403
    const fwdWithSell = await apiJson(Role.FORWARDER, 'POST', '/api/forwarder/me/expenses', {
      tripId,
      expenseType: 'CUSTOMS',
      buyAmount: 400_000,
      sellAmount: 432_000,
      settlementMethod: 'FORWARDER_ADVANCE',
      declarationNumber: 'TK-89-01',
    });
    assert.equal(fwdWithSell.status, 403);

    // FORWARDER creates cost-only expense -> 201 with sellAmount stripped from response (0 in DB)
    const fwdCostOnly = await apiJson(Role.FORWARDER, 'POST', '/api/forwarder/me/expenses', {
      tripId,
      expenseType: 'CUSTOMS',
      buyAmount: 400_000,
      settlementMethod: 'FORWARDER_ADVANCE',
      declarationNumber: 'TK-89-01',
    });
    assert.equal(fwdCostOnly.status, 201);
    assert.equal(Number(fwdCostOnly.body.buyAmount), 400_000);
    assert.equal('sellAmount' in fwdCostOnly.body, false, 'sellAmount stripped from POST /forwarder/me/expenses');
    const expenseId = Number(fwdCostOnly.body.id);

    // ACCOUNTANT enters sellAmount (432k incl. VAT) -> 200 and still sees sellAmount
    const acctSetSell = await apiJson(Role.ACCOUNTANT, 'PUT', `/api/trips/${tripId}/expenses/${expenseId}`, {
      sellAmount: 432_000,
    });
    assert.equal(acctSetSell.status, 200);
    assert.equal(Number(acctSetSell.body.sellAmount), 432_000);

    // FORWARDER cannot overwrite or probe sellAmount on PATCH -> 403 (even with exact match!)
    const fwdPatchSell = await apiJson(Role.FORWARDER, 'PATCH', `/api/forwarder/me/expenses/${expenseId}`, {
      sellAmount: 432_000,
    });
    assert.equal(fwdPatchSell.status, 403);

    // FORWARDER can still update buyAmount (omitting sellAmount); sellAmount preserved in DB, stripped from response
    const fwdPatchBuy = await apiJson(Role.FORWARDER, 'PATCH', `/api/forwarder/me/expenses/${expenseId}`, {
      buyAmount: 410_000,
    });
    assert.equal(fwdPatchBuy.status, 200);
    assert.equal(Number(fwdPatchBuy.body.buyAmount), 410_000);
    assert.equal('sellAmount' in fwdPatchBuy.body, false, 'sellAmount stripped from PATCH /forwarder/me/expenses');
    const [expAfterFwdPatch] = await db.select({ sellAmount: s.tripExpenses.sellAmount }).from(s.tripExpenses).where(eq(s.tripExpenses.id, expenseId));
    assert.equal(Number(expAfterFwdPatch.sellAmount), 432_000);

    // FORWARDER trip detail hides sellAmount on expenses
    const fwdTripDetail = await apiJson(Role.FORWARDER, 'GET', `/api/forwarder/me/trips/${tripId}`);
    assert.equal(fwdTripDetail.status, 200);
    const fwdExps = fwdTripDetail.body.expenses as Array<Record<string, unknown>>;
    assert.ok(fwdExps.length >= 1);
    for (const exp of fwdExps) {
      assert.equal('sellAmount' in exp, false, 'sellAmount stripped from GET /forwarder/me/trips/:id');
    }

    // DISPATCHER cannot set or probe sellAmount on POST/PUT /api/trips/:id/expenses -> 403
    const dispPostSell = await apiJson(Role.DISPATCHER, 'POST', `/api/trips/${tripId}/expenses`, {
      expenseType: 'LIFTING',
      buyAmount: 300_000,
      sellAmount: 350_000,
      settlementMethod: 'COMPANY_DIRECT',
    });
    assert.equal(dispPostSell.status, 403);

    const dispPutSell = await apiJson(Role.DISPATCHER, 'PUT', `/api/trips/${tripId}/expenses/${expenseId}`, {
      sellAmount: 432_000,
    });
    assert.equal(dispPutSell.status, 403);

    // DISPATCHER reads across /api/trips/* strip all revenue/profit/sellAmount fields & 403 financial sub-endpoints
    const dispTripList = await apiJson(Role.DISPATCHER, 'GET', '/api/trips?dateFrom=2026-12-01&dateTo=2026-12-31');
    assert.equal(dispTripList.status, 200);
    const dispTripItem = (dispTripList.body.items as Array<Record<string, unknown>>).find((t) => Number(t.id) === tripId)!;
    assert.ok(dispTripItem);
    for (const key of ['revenue', 'revenueEmptyReturn', 'revenueCombine', 'customerCommission', 'vatRate', 'grossProfit']) {
      assert.equal(key in dispTripItem, false, `GET /api/trips must omit ${key} for DISPATCHER`);
    }

    const dispTripDetail = await apiJson(Role.DISPATCHER, 'GET', `/api/trips/${tripId}`);
    assert.equal(dispTripDetail.status, 200);
    for (const key of ['revenue', 'revenueEmptyReturn', 'revenueCombine', 'revenueOriginal', 'customerCommission', 'vatRate', 'grossProfit']) {
      assert.equal(key in dispTripDetail.body, false, `GET /api/trips/:id must omit ${key} for DISPATCHER`);
    }

    const dispSummary = await apiJson(Role.DISPATCHER, 'GET', '/api/trips/summary?dateFrom=2026-12-01&dateTo=2026-12-31');
    assert.equal(dispSummary.status, 200);
    assert.equal('totalRevenue' in dispSummary.body, false, 'GET /api/trips/summary must omit totalRevenue for DISPATCHER');

    const dispStats = await apiJson(Role.DISPATCHER, 'GET', '/api/trips/stats?dateFrom=2026-12-01&dateTo=2026-12-31');
    assert.equal(dispStats.status, 200);
    assert.equal('totalRevenue' in dispStats.body, false, 'GET /api/trips/stats must omit totalRevenue for DISPATCHER');

    const dispUsageStats = await apiJson(Role.DISPATCHER, 'GET', '/api/trips/usage-stats?month=2026-12');
    assert.equal(dispUsageStats.status, 403, 'GET /api/trips/usage-stats must 403 for DISPATCHER');

    const dispAdjustments = await apiJson(Role.DISPATCHER, 'GET', `/api/trips/${tripId}/adjustments`);
    assert.equal(dispAdjustments.status, 403, 'GET /api/trips/:id/adjustments must 403 for DISPATCHER');

    const dispDispatchIdempotent = await apiJson(Role.DISPATCHER, 'POST', `/api/trips/${tripId}/dispatch`);
    assert.equal(dispDispatchIdempotent.status, 403, 'POST /api/trips/:id/dispatch must 403 even when trip is already IN_TRANSIT');

    const dispTripExpenses = await apiJson(Role.DISPATCHER, 'GET', `/api/trips/${tripId}/expenses`);
    assert.equal(dispTripExpenses.status, 200);
    for (const exp of dispTripExpenses.body.items as Array<Record<string, unknown>>) {
      assert.equal('sellAmount' in exp, false, 'GET /api/trips/:id/expenses must omit sellAmount for DISPATCHER');
      assert.equal('issuedDebitNoteNumber' in exp, false, 'GET /api/trips/:id/expenses must omit issuedDebitNoteNumber for DISPATCHER');
    }

    const dispLedger = await apiJson(Role.DISPATCHER, 'GET', '/api/trips/ledger?from=2026-12-01&to=2026-12-31');
    assert.equal(dispLedger.status, 200);
    const dispLedgerRow = (dispLedger.body.rows as Array<Record<string, unknown>>).find((r) => Number(r.id) === tripId)!;
    assert.ok(dispLedgerRow);
    assert.equal('revenue' in dispLedgerRow, false, 'GET /api/trips/ledger must omit revenue for DISPATCHER');
    assert.equal('grossProfit' in dispLedgerRow, false, 'GET /api/trips/ledger must omit grossProfit for DISPATCHER');
    for (const entry of (dispLedgerRow.expenseRollup as Array<Record<string, unknown>>)) {
      assert.equal('sellTotal' in entry, false, 'ledger expenseRollup must omit sellTotal for DISPATCHER');
    }

    // ACCOUNTANT still sees ALL revenue/profit/sellAmount fields across trips, summary, ledger, and adjustments
    const acctTripDetail = await apiJson(Role.ACCOUNTANT, 'GET', `/api/trips/${tripId}`);
    assert.equal(acctTripDetail.status, 200);
    assert.equal(Number(acctTripDetail.body.revenue), 5_200_000);
    assert.equal('grossProfit' in acctTripDetail.body, true);

    const acctSummary = await apiJson(Role.ACCOUNTANT, 'GET', '/api/trips/summary?dateFrom=2026-12-01&dateTo=2026-12-31');
    assert.equal(acctSummary.status, 200);
    assert.equal(typeof acctSummary.body.totalRevenue, 'number');

    const acctAdjustments = await apiJson(Role.ACCOUNTANT, 'GET', `/api/trips/${tripId}/adjustments`);
    assert.equal(acctAdjustments.status, 200);

    const acctTripExpenses = await apiJson(Role.ACCOUNTANT, 'GET', `/api/trips/${tripId}/expenses`);
    assert.equal(acctTripExpenses.status, 200);
    const acctExp = (acctTripExpenses.body.items as Array<Record<string, unknown>>).find((e) => Number(e.id) === expenseId)!;
    assert.equal(Number(acctExp.sellAmount), 432_000);

    // Ledger Excel export strips revenue & gross-profit columns for DISPATCHER, keeps them for ACCOUNTANT
    const readHeaders = async (role: Role) => {
      const res = await fetch(`${baseUrl}/api/trips/ledger/export?from=2026-12-01&to=2026-12-31`, {
        headers: {
          'x-test-role': role,
          'x-test-user-id': String(usersByRole[role]),
        },
      });
      assert.equal(res.status, 200);
      const buf = Buffer.from(await res.arrayBuffer());
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
      const ws = wb.worksheets[0];
      const rowValues = ws.getRow(1).values;
      return Array.isArray(rowValues) ? rowValues.filter((v): v is string => typeof v === 'string') : [];
    };
    const dispXlsxHeaders = await readHeaders(Role.DISPATCHER);
    for (const forbidden of ['Cước VC', 'Phí nâng hạ', 'Phí xếp hạ', 'Phí khác', '(LN gộp tạm tính)']) {
      assert.equal(dispXlsxHeaders.includes(forbidden), false, `DISPATCHER ledger export must omit column "${forbidden}"`);
    }
    assert.equal(dispXlsxHeaders.includes('Tổng chi phí'), true);

    const acctXlsxHeaders = await readHeaders(Role.ACCOUNTANT);
    assert.equal(acctXlsxHeaders.includes('Cước VC'), true);
    assert.equal(acctXlsxHeaders.includes('(LN gộp tạm tính)'), true);

    // Forwarder advance settlements strip sellAmount & submittedSellAmount even when stored in adjustedSnapshot JSONB
    const [settlement] = await db.insert(s.advanceSettlements).values({
      code: `HU-${suffix.slice(-6)}`,
      forwarderId: usersByRole[Role.FORWARDER],
      totalExpenseAmount: '410000',
      refundAmount: '0',
      reimbursementAmount: '410000',
      status: 'PENDING',
    }).returning({ id: s.advanceSettlements.id });
    createdSettlementIds.push(settlement.id);
    await db.insert(s.settlementExpenses).values({
      settlementId: settlement.id,
      tripExpenseId: expenseId,
      originalBuyAmount: '410000',
      adjustedBuyAmount: '410000',
      submittedSellAmount: '432000',
      originalSnapshot: { buyAmount: '410000', sellAmount: '432000' },
      adjustedSnapshot: { buyAmount: '410000', sellAmount: '432000' },
    });
    const fwdSettlementList = await apiJson(Role.FORWARDER, 'GET', '/api/forwarder/me/advance-settlements');
    assert.equal(fwdSettlementList.status, 200);
    const listedItems = Array.isArray(fwdSettlementList.body.items) ? fwdSettlementList.body.items : [];
    const fwdListed = listedItems.find(
      (it): it is Record<string, unknown> => !!it && typeof it === 'object' && 'id' in it && Number(it.id) === settlement.id,
    );
    assert.ok(fwdListed);
    const listedLinked = Array.isArray(fwdListed.linkedExpenses) ? fwdListed.linkedExpenses : [];
    assert.ok(listedLinked.length >= 1);
    for (const le of listedLinked) {
      assert.ok(le && typeof le === 'object');
      assert.equal('sellAmount' in le, false, 'GET /forwarder/me/advance-settlements must strip snapshot sellAmount');
      assert.equal('submittedSellAmount' in le, false, 'GET /forwarder/me/advance-settlements must strip submittedSellAmount');
    }
    const fwdSettlementDetail = await apiJson(Role.FORWARDER, 'GET', `/api/forwarder/me/advance-settlements/${settlement.id}`);
    assert.equal(fwdSettlementDetail.status, 200);
    const detailLinked = Array.isArray(fwdSettlementDetail.body.linkedExpenses) ? fwdSettlementDetail.body.linkedExpenses : [];
    assert.ok(detailLinked.length >= 1);
    for (const le of detailLinked) {
      assert.ok(le && typeof le === 'object');
      assert.equal('sellAmount' in le, false, 'GET /forwarder/me/advance-settlements/:id must strip sellAmount');
      assert.equal('submittedSellAmount' in le, false, 'GET /forwarder/me/advance-settlements/:id must strip submittedSellAmount');
    }

    // ADMIN has full access on trip revenue & ancillary sellAmount
    const adminEdit = await apiJson(Role.ADMIN, 'PUT', `/api/trips/${tripId}/actuals`, {
      fuelMode: FuelMode.AUTO,
      revenueEmptyReturn: 5_500_000,
    });
    assert.equal(adminEdit.status, 200);
    assert.equal(Number(adminEdit.body.revenue), 5_500_000);
  });
});
