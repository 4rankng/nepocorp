import { Router } from 'express';
import { TripStatus, NotificationType, Role, LedgerColumnGroup, canEditTripRevenue, canViewRevenue, createTripSchema, reassignTripSchema, updateTripFiguresSchema, bulkUpdateTripFiguresSchema, createAdjustmentSchema, tripContainerBatchSchema, tripExpenseSchema, tripExpensePatchSchema, upsertTripInstructionsSchema, ledgerQuerySchema, updateTripPlanSchema, updateLedgerMoneySchema, createLedgerDraftSchema, linkTripShipmentSchema } from '@tingting/shared';
import * as tripService from '../services/trip.service';
import * as gpsService from '../services/gps.service';
import { captureTripGpsTrack, deriveRoutesForStoredTrip } from '../services/gps/capture.service';
import * as financialService from '../services/financial.service';
import { listTripContainers, batchUpsertTripContainers, createTripExpense, updateTripExpense, getTripExpenses, deleteTripExpenseGuarded, getTripExpenseAuditInfo, latestTripPhotoKey, listTripPhotoKeys } from '../services/forwarder.service';
import { processExpenseApproval } from '../services/approval.service';
import { requireRoles } from '../middleware/casbin';
import { getUser } from '../middleware/auth';
import { ApiError } from '../errors';
import { getDriverByUserId } from '../services/driver.service';
import { db } from '../db';
import * as dbSchema from '../db/schema';
import { eq } from 'drizzle-orm';
import { cacheInvalidatePattern } from '../lib/redis';
import { registerAuditEvent } from '../services/audit-registry';
import { AuditEvent } from '../services/audit-types';
import type { Request, Response } from 'express';
import { asyncHandler } from '../middleware/asyncHandler';
import { parsePagination } from './utils/pagination';
import { throwValidation } from '../lib/validation';
import { emitNotification } from '../services/notification.service';
import { getFuelVoucherHtml, getFuelVoucherXlsx } from '../services/fuel-voucher.service';
import { copyTripCommand, createTripCommand, dispatchTripCommand } from '../services/trip-command.service';
import { createLedgerDraft, exportLedgerXlsx, getLedgerRows, updateLedgerMoney, updateLedgerPlan } from '../services/trip-ledger.service';
import { requireGroupRole } from '../middleware/ledgerAuth';
import { redactLedgerRowForRole, redactTripExpenseForRole, redactTripForRole, redactTripsSummaryForRole } from '../lib/revenue-redaction';

// Audit event registrations — declared once at module load, matched by middleware
registerAuditEvent('POST', '/api/trips', AuditEvent.TRIP_CREATED);
registerAuditEvent('POST', '/api/trips/', '/copy', AuditEvent.TRIP_CREATED);
registerAuditEvent('PUT', '/api/trips/', '/pre-departure', AuditEvent.TRIP_UPDATED_PRE_DEPARTURE);
registerAuditEvent('PUT', '/api/trips/', '/actuals', AuditEvent.TRIP_UPDATED_ACTUALS);
registerAuditEvent('POST', '/api/trips/bulk-figures', AuditEvent.ENTITY_UPDATED);
registerAuditEvent('POST', '/api/trips/', '/dispatch', AuditEvent.TRIP_DISPATCHED);
registerAuditEvent('POST', '/api/trips/', '/complete', AuditEvent.TRIP_COMPLETED);
registerAuditEvent('POST', '/api/trips/', '/lock', AuditEvent.TRIP_LOCKED);
registerAuditEvent('POST', '/api/trips/', '/cancel', AuditEvent.TRIP_CANCELED);
registerAuditEvent('POST', '/api/trips/', '/adjustment', AuditEvent.ADJUSTMENT_CREATED);
registerAuditEvent('POST', '/api/trips/', '/approve', AuditEvent.ENTITY_UPDATED);
registerAuditEvent('POST', '/api/trips/', '/unlock', AuditEvent.TRIP_UNLOCKED);
registerAuditEvent('PATCH', '/api/trips/', '/departure-date', AuditEvent.TRIP_DEPARTURE_DATE_CHANGED);
// NEPO-61 — gắn/gỡ chuyến vào lô hàng
registerAuditEvent('PATCH', '/api/trips/', '/shipment', AuditEvent.TRIP_SHIPMENT_LINK_CHANGED);
// Sổ cái (ledger) routes
registerAuditEvent('POST', '/api/trips/ledger/drafts', AuditEvent.TRIP_CREATED);
registerAuditEvent('PATCH', '/api/trips/', '/plan', AuditEvent.ENTITY_UPDATED);
registerAuditEvent('PATCH', '/api/trips/', '/money', AuditEvent.ENTITY_UPDATED);

const router = Router();

async function invalidateReportCaches(invalidatePnl?: boolean) {
  await Promise.all([
    cacheInvalidatePattern('reports:dashboard:*'), // per-period keys (kanban 101026003200)
    cacheInvalidatePattern('reports:entity-results:*'),   // trip writes change AR/AP aging
    cacheInvalidatePattern('reports:fuel-variance:*'),    // trip writes change fuel variance
    invalidatePnl ? cacheInvalidatePattern('reports:pnl:*') : Promise.resolve(),
  ]).catch(() => {});
}

// List trips with filters
router.get('/', asyncHandler(async (req: Request, res: Response) => {
  const truckIdVal = (req.query.truckId || req.query.truck_id) as string;
  const driverIdVal = (req.query.driverId || req.query.driver_id) as string;
  const customerIdVal = (req.query.customerId || req.query.customer_id) as string;
  const dateFromVal = (req.query.dateFrom || req.query.date_from) as string;
  const dateToVal = (req.query.dateTo || req.query.date_to) as string;
  const searchVal = (req.query.search || req.query.q) as string;

  const { page, limit } = parsePagination(req);
  const role = getUser(req).role;
  const result = await tripService.getTrips({
    page,
    limit,
    status: req.query.status as string,
    truckId: truckIdVal ? parseInt(truckIdVal, 10) : undefined,
    driverId: driverIdVal ? parseInt(driverIdVal, 10) : undefined,
    customerId: customerIdVal ? parseInt(customerIdVal, 10) : undefined,
    dateFrom: dateFromVal,
    dateTo: dateToVal,
    search: searchVal || undefined,
  });
  res.json({
    ...result,
    items: result.items.map((item) => redactTripForRole(item as unknown as Record<string, unknown>, role)),
  });
}));

// Create trip — ADMIN/MANAGER/DISPATCHER (điều xe tạo chuyến, NEPO-63;
// accountant still has trips:write for figure updates only)
router.post('/', requireRoles(Role.ADMIN, Role.MANAGER, Role.DISPATCHER), asyncHandler(async (req: Request, res: Response) => {
  const data = createTripSchema.parse(req.body);
  const user = getUser(req);
  const trip = await createTripCommand(data, user);
  res.status(201).json(redactTripForRole(trip as unknown as Record<string, unknown>, user.role));
}));

// NEPO-61 — gắn/gỡ chuyến vào lô hàng biển (shipmentId null = gỡ). Mount-level
// trips:write governs; the service rejects LOCKED/CANCELED trips and
// cross-customer lô links.
router.patch('/:id/shipment', asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string);
  if (isNaN(id)) return res.status(400).json({ error: 'ID chuyến đi không hợp lệ' });
  const data = linkTripShipmentSchema.parse(req.body);
  await tripService.setTripShipment(id, data.shipmentId ?? null);
  const trip = await tripService.getTripById(id);
  if (!trip) return res.status(404).json({ error: 'Không tìm thấy chuyến đi' });
  res.json(redactTripForRole(trip as unknown as Record<string, unknown>, getUser(req).role));
}));

// Copy every editable planning/financial field atomically. Execution evidence,
// expenses, lifecycle state, and container/seal identifiers start clean.
router.post('/:id/copy', requireRoles(Role.ADMIN, Role.MANAGER, Role.DISPATCHER), asyncHandler(async (req: Request, res: Response) => {
  const tripId = Number(req.params.id);
  if (!Number.isInteger(tripId) || tripId <= 0) {
    return res.status(400).json({ error: 'ID chuyến đi không hợp lệ' });
  }
  const user = getUser(req);
  const trip = await copyTripCommand(tripId, user);
  res.locals.auditEntityId = trip.id;
  res.status(201).json(redactTripForRole(trip as unknown as Record<string, unknown>, user.role));
}));

// Trip summary (status counts + aggregate metrics for a date range)
router.get('/summary', asyncHandler(async (req: Request, res: Response) => {
  const dateFrom = (req.query.dateFrom || req.query.date_from) as string | undefined;
  const dateTo = (req.query.dateTo || req.query.date_to) as string | undefined;
  const summary = await tripService.getTripsSummary(dateFrom, dateTo);
  res.json(redactTripsSummaryForRole(summary as unknown as Record<string, unknown>, getUser(req).role));
}));

// ── Sổ cái (/ledger consolidated grid) ──────────────────────────────────────
// Declared before the /:id routes so '/ledger…' never parses as an id.

function parseLedgerQuery(req: Request) {
  const parsed = ledgerQuerySchema.safeParse({
    from: req.query.from,
    to: req.query.to,
    customerId: req.query.customerId,
    status: req.query.status,
    q: req.query.q,
    limit: req.query.limit,
    offset: req.query.offset,
  });
  if (!parsed.success) throwValidation(parsed.error);
  return parsed.data;
}

// GET /api/trips/ledger — one consolidated row per trip
router.get('/ledger', asyncHandler(async (req: Request, res: Response) => {
  const role = getUser(req).role;
  const result = await getLedgerRows(parseLedgerQuery(req));
  res.json({
    ...result,
    rows: result.rows.map((row) => redactLedgerRowForRole(row as unknown as Record<string, unknown>, role)),
  });
}));

// GET /api/trips/ledger/export — Excel in the master sheet's column order
router.get('/ledger/export', asyncHandler(async (req: Request, res: Response) => {
  const query = parseLedgerQuery(req);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename=so-chuyen-di-${query.from}_${query.to}.xlsx`);
  await exportLedgerXlsx(query, res, { includeRevenue: canViewRevenue(getUser(req).role) });
}));

// POST /api/trips/ledger/drafts — quick-add row (customer + date only)
router.post('/ledger/drafts', requireGroupRole(LedgerColumnGroup.PLAN), asyncHandler(async (req: Request, res: Response) => {
  const parsed = createLedgerDraftSchema.safeParse(req.body);
  if (!parsed.success) throwValidation(parsed.error);
  const user = getUser(req);
  const trip = await createLedgerDraft(parsed.data, user);
  res.locals.auditEntityId = trip.id;
  res.status(201).json(redactTripForRole(trip as unknown as Record<string, unknown>, user.role));
}));

// PATCH /api/trips/ledger/:id/plan — PLAN group (dispatch columns)
router.patch('/ledger/:id/plan', requireGroupRole(LedgerColumnGroup.PLAN), asyncHandler(async (req: Request, res: Response) => {
  const tripId = Number(req.params.id);
  if (!Number.isInteger(tripId) || tripId <= 0) {
    return res.status(400).json({ error: 'ID chuyến đi không hợp lệ' });
  }
  const parsed = updateTripPlanSchema.safeParse(req.body);
  if (!parsed.success) throwValidation(parsed.error);
  const user = getUser(req);
  const row = await updateLedgerPlan(tripId, parsed.data, user);
  res.json(redactLedgerRowForRole(row as unknown as Record<string, unknown>, user.role));
}));

// PATCH /api/trips/ledger/:id/money — MONEY group (accountant columns)
router.patch('/ledger/:id/money', requireGroupRole(LedgerColumnGroup.MONEY), asyncHandler(async (req: Request, res: Response) => {
  const tripId = Number(req.params.id);
  if (!Number.isInteger(tripId) || tripId <= 0) {
    return res.status(400).json({ error: 'ID chuyến đi không hợp lệ' });
  }
  const parsed = updateLedgerMoneySchema.safeParse(req.body);
  if (!parsed.success) throwValidation(parsed.error);
  res.json(await updateLedgerMoney(tripId, parsed.data, getUser(req)));
}));

// Live fleet — current GPS positions of trucks on an active IN_TRANSIT trip,
// pulled from the Bách Khoa provider via a Redis pull-through cache. Declared
// BEFORE /:id so 'live-fleet' is not parsed as an id. Inherits the trips-read
// Casbin policy from the /api/trips mount in index.ts.
router.get('/live-fleet', asyncHandler(async (_req: Request, res: Response) => {
  res.json(await gpsService.getLiveFleet());
}));

// Monthly per-customer/per-route usage aggregates for the customers/routes
// config pages. Declared BEFORE /:id so 'usage-stats' is not parsed as an id.
router.get('/usage-stats', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT), asyncHandler(async (req: Request, res: Response) => {
  res.json(await tripService.getUsageStats(req.query.month as string | undefined));
}));

// Get trip detail with legs
// Trip KPI/stats summary — must be declared BEFORE /:id so 'stats' is not parsed as id
router.get('/stats', asyncHandler(async (req: Request, res: Response) => {
  const dateFrom = (req.query.dateFrom || req.query.date_from) as string | undefined;
  const dateTo = (req.query.dateTo || req.query.date_to) as string | undefined;
  const summary = await tripService.getTripsSummary(dateFrom, dateTo);
  const payload: Record<string, unknown> = {
    totalTrips: summary.statusCounts.all,
    created: summary.statusCounts[TripStatus.CREATED],
    inTransit: summary.statusCounts[TripStatus.IN_TRANSIT],
    completed: summary.statusCounts[TripStatus.COMPLETED],
    locked: summary.statusCounts[TripStatus.LOCKED],
    canceled: summary.statusCounts[TripStatus.CANCELED],
    totalKm: summary.totalKm,
    totalFuel: summary.totalFuel,
    avgPer100: summary.avgPer100,
    missingFuel: summary.missingFuel,
  };
  if (canViewRevenue(getUser(req).role)) {
    payload.totalRevenue = summary.totalRevenue;
  }
  res.json(payload);
}));

router.post('/bulk-figures', asyncHandler(async (req: Request, res: Response) => {
  const payload = bulkUpdateTripFiguresSchema.parse(req.body);
  const user = getUser(req);
  const results = [];

  for (const update of payload.updates) {
    const parsedFigures = updateTripFiguresSchema.safeParse(update.figures);
    if (!parsedFigures.success) {
      results.push({
        tripId: update.tripId,
        ok: false,
        error: parsedFigures.error.issues[0]?.message ?? 'Dữ liệu dòng không hợp lệ',
      });
      continue;
    }

    try {
      const trip = await tripService.updateTripFigures(update.tripId, {
        ...parsedFigures.data,
        expectedVersion: parsedFigures.data.version,
        userId: user.userId,
        userRole: user.role,
      });
      results.push({ tripId: update.tripId, ok: true, trip: redactTripForRole(trip as unknown as Record<string, unknown>, user.role) });
    } catch (err) {
      results.push({
        tripId: update.tripId,
        ok: false,
        error: err instanceof Error ? err.message : 'Không thể cập nhật chuyến',
      });
    }
  }

  const updated = results.filter((r) => r.ok).length;
  await invalidateReportCaches();
  res.json({
    results,
    updated,
    failed: results.length - updated,
  });
}));

// Roles that legitimately read any trip. Everyone else (the driver/forwarder
// portals) is confined to the trips they own — see the ownership guard below.
// NEPO-63 — DISPATCHER (điều xe) reads any trip: it plans/edits trips for the
// whole fleet, not a personal portal scope.
const TRIP_READ_STAFF_ROLES: Role[] = [Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT, Role.DISPATCHER];

router.get('/:id', asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string);
  if (isNaN(id)) return res.status(400).json({ error: 'ID chuyến đi không hợp lệ' });
  const user = getUser(req);
  const trip = await tripService.getTripById(id);
  if (!trip) return res.status(404).json({ error: 'Không tìm thấy chuyến đi' });
  /**
   * Ownership guard.
   *
   * This endpoint had no ownership check, so ANY authenticated account could
   * read ANY trip by id — including its revenue, cost and profit. A driver
   * landing on a trip id belonging to someone else saw that trip and its costs
   * flash up before the SPA redirected them away (kanban 101026004000). The
   * route guard in the SPA hides the page; only this check actually stops the
   * data from being served.
   *
   * 404 rather than 403 so an id outside your own trips is indistinguishable
   * from one that does not exist.
   */
  if (!TRIP_READ_STAFF_ROLES.includes(user.role)) {
    if (user.role === Role.DRIVER) {
      const driver = await getDriverByUserId(user.userId);
      if (!driver || trip.driver?.id !== driver.id) {
        return res.status(404).json({ error: 'Không tìm thấy chuyến đi' });
      }
    } else {
      // Forwarders reach trips through /api/forwarder, which enforces its own
      // scope. Deny by default for any other portal role.
      return res.status(404).json({ error: 'Không tìm thấy chuyến đi' });
    }
  }

  res.json(redactTripForRole(trip as unknown as Record<string, unknown>, user.role));
}));

// Soft-delete trip — only ADMIN/MANAGER, only CREATED status (flow 01 §2.6)
router.delete('/:id', requireRoles(Role.ADMIN, Role.MANAGER), asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string);
  if (isNaN(id)) return res.status(400).json({ error: 'ID chuyến đi không hợp lệ' });
  await tripService.deleteTrip(id);
  await invalidateReportCaches();
  res.json({ ok: true });
}));

// Update pre-departure figures — NEPO-63: DISPATCHER (điều xe) edits its
// dispatch figures; the accountant's figure edits keep working (trips:write).
router.put('/:id/pre-departure', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT, Role.DISPATCHER), asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string);
  const data = updateTripFiguresSchema.parse(req.body);
  const trip = await tripService.updateTripFigures(id, {
    ...data,
    expectedVersion: data.version,
    userId: getUser(req).userId,
    userRole: getUser(req).role,
  });
  await invalidateReportCaches();
  res.json(redactTripForRole(trip as unknown as Record<string, unknown>, getUser(req).role));
}));

// Update actuals — same role set as pre-departure (NEPO-63: điều xe nhập số liệu thực tế).
router.put('/:id/actuals', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT, Role.DISPATCHER), asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string);
  const data = updateTripFiguresSchema.parse(req.body);
  const updated = await tripService.updateTripFigures(id, {
    ...data,
    expectedVersion: data.version,
    userId: getUser(req).userId,
    userRole: getUser(req).role,
  });
  await invalidateReportCaches();
  res.json(redactTripForRole(updated as unknown as Record<string, unknown>, getUser(req).role));
}));

// Dispatch trip — điều xe xuất phát chuyến (NEPO-63)
router.post('/:id/dispatch', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT, Role.DISPATCHER), asyncHandler(async (req: Request, res: Response) => {
  const user = getUser(req);
  const trip = await dispatchTripCommand(parseInt(req.params.id as string), user);
  res.json(redactTripForRole(trip as unknown as Record<string, unknown>, user.role));
}));

// Complete trip (IN_TRANSIT → COMPLETED). Permissive — photos optional (B2):
// a trip may be marked "Hoàn thành" without photos; evidence can be added or
// edited afterwards. This is the explicit replacement for the old auto-complete
// that previously fired inside updateTripFigures whenever any photo existed.
router.post('/:id/complete', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT, Role.DISPATCHER), asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string);
  const trip = await tripService.transitionTripStatus(
    id,
    TripStatus.COMPLETED,
    getUser(req).userId,
    getUser(req).role,
  );
  await invalidateReportCaches();
  // Sync attendance: completion closes the trip's wage window.
  await tripService.syncAttendanceAfterStatusChange(
    trip.id, TripStatus.COMPLETED, trip.driverId ?? null,
    trip.departureDate ?? null, null, getUser(req).userId,
  );
  emitNotification({
    type: NotificationType.TRIP_COMPLETED,
    title: 'Chuyến hoàn thành',
    message: `Chuyến ${trip.tripCode} đã hoàn thành`,
    relatedEntityType: 'trips',
    relatedEntityId: trip.id,
    targetDriverId: trip.driverId ?? undefined,
  });
  // Capture real GPS routes for this trip's legs (fire-and-forget). Phase 1
  // persists the trip-scoped trail (fast, no geocoding); Phase 2 derives the
  // per-leg routes untimed off the real persist promise (Nominatim ~1 req/s).
  // Both run after the response — never block completion. GPS may still be
  // ingesting at completion, so failures are logged — never fatal.
  void captureTripGpsTrack(trip.id)
    .then((r) => (r.status === 'ok' ? deriveRoutesForStoredTrip(trip.id) : null))
    .catch((err) => console.warn('[gps] capture/derive hook error', { tripId: trip.id, err }));
  res.json(redactTripForRole(trip as unknown as Record<string, unknown>, getUser(req).role));
}));

// Lock trip — NEPO-63: khóa chuyến chốt số liệu vào sổ cái — không thuộc
// vai điều xe (ADMIN/MANAGER/ACCOUNTANT only).
router.post('/:id/lock', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT), asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string);
  const confirmZeroRevenue = req.body.confirmZeroRevenue === true;
  const confirmNoPhoto = req.body.confirmNoPhoto === true;
  const trip = await tripService.transitionTripStatus(
    id,
    TripStatus.LOCKED,
    getUser(req).userId,
    getUser(req).role,
    confirmZeroRevenue,
    confirmNoPhoto,
  );
  await invalidateReportCaches(true);
  emitNotification({
    type: NotificationType.TRIP_LOCKED,
    title: 'Chuyến đã khóa',
    message: `Chuyến ${trip.tripCode} đã được khóa`,
    relatedEntityType: 'trips',
    relatedEntityId: id,
  });
  res.json(trip);
}));

// Cancel trip — NEPO-63: hủy chuyến là quyết định vận hành của office, không phải điều xe.
router.post('/:id/cancel', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT), asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string);
  const trip = await tripService.transitionTripStatus(
    id,
    TripStatus.CANCELED,
    getUser(req).userId,
    getUser(req).role,
  );
  await invalidateReportCaches();
  // Remove TRIP_DAY records for the canceled trip
  await tripService.syncAttendanceAfterStatusChange(
    trip.id, TripStatus.CANCELED, trip.driverId ?? null,
    trip.departureDate ?? null, null, getUser(req).userId,
  );
  emitNotification({
    type: NotificationType.TRIP_CANCELED,
    title: 'Chuyến đã hủy',
    message: `Chuyến ${trip.tripCode} đã bị hủy`,
    relatedEntityType: 'trips',
    relatedEntityId: id,
    targetDriverId: trip.driverId ?? undefined,
  });
  res.json(trip);
}));

// Reassign truck/driver (only for CREATED trips) — điều xe điều động (NEPO-63)
router.patch('/:id/reassign', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT, Role.DISPATCHER), asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string);
  const data = reassignTripSchema.parse(req.body);
  const trip = await tripService.reassignTrip(id, data);
  await invalidateReportCaches();
  res.json(redactTripForRole(trip as unknown as Record<string, unknown>, getUser(req).role));
}));

// Unlock trip (LOCKED → COMPLETED, reopens editing; ledger stays posted) — NEPO-63: office-only.
router.post('/:id/unlock', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT), asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string);
  const trip = await tripService.transitionTripStatus(
    id,
    TripStatus.COMPLETED,
    getUser(req).userId,
    getUser(req).role,
  );
  await invalidateReportCaches(true);
  emitNotification({
    type: NotificationType.TRIP_UNLOCKED,
    title: 'Chuyến đã mở khóa',
    message: `Chuyến ${trip.tripCode} đã được mở khóa`,
    relatedEntityType: 'trips',
    relatedEntityId: id,
  });
  res.json(trip);
}));

// Change departure date (any status except CANCELED) — điều xe đổi ngày xuất (NEPO-63)
router.patch('/:id/departure-date', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT, Role.DISPATCHER), asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string);
  const { departureDate } = req.body;
  if (!departureDate || typeof departureDate !== 'string') {
    return res.status(400).json({ error: 'Ngày khởi hành không hợp lệ' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(departureDate)) {
    return res.status(400).json({ error: 'Định dạng ngày không hợp lệ (YYYY-MM-DD)' });
  }
  const parsed = Date.parse(departureDate);
  if (isNaN(parsed)) {
    return res.status(400).json({ error: 'Giá trị ngày không hợp lệ' });
  }
  const trip = await tripService.updateDepartureDate(
    id,
    departureDate,
    getUser(req).userId,
    getUser(req).role,
  );
  await invalidateReportCaches(true);
  res.json(redactTripForRole(trip as unknown as Record<string, unknown>, getUser(req).role));
}));

// Get adjustments for a specific trip — customer AR/revenue ledger entries, financial roles only
router.get('/:id/adjustments', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT), asyncHandler(async (req: Request, res: Response) => {
  const tripId = parseInt(req.params.id as string);
  const items = await financialService.getTripAdjustments(tripId);
  res.json({ items });
}));

// Create adjustment for a specific trip — NEPO-63: bút toán tiền là việc kế toán (điều xe không có).
router.post('/:id/adjustment', requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT), asyncHandler(async (req: Request, res: Response) => {
  const tripId = parseInt(req.params.id as string);
  const data = createAdjustmentSchema.parse({ ...req.body, tripId });
  await financialService.createAdjustment({
    tripId,
    amount: data.amount,
    note: data.note,
    signedAgreementRef: data.signedAgreementRef,
  });
  await invalidateReportCaches(true);
  res.status(201).json({ ok: true });
}));

// ─── Container instances per trip (accessible to ADMIN/MANAGER/ACCOUNTANT) ────
// The /api/trips route is already gated by casbin via the parent router mount,
// so authorisation is consistent with the rest of the trip endpoints.

// List container instances for a trip
router.get('/:id/containers', asyncHandler(async (req: Request, res: Response) => {
  const tripId = parseInt(req.params.id as string, 10);
  // Include the trip's latest cont/seal photo keys so the office-staff editor
  // can render persisted thumbnails (mirrors the driver detail response).
  // Also include the FULL list (newest first) so the trip detail page can
  // surface every captured photo, not just the latest. The singular fields
  // are kept for back-compat with older clients; contPhotoKeys[0] === contPhotoKey.
  const [
    items,
    contPhotoKey,
    sealPhotoKey,
    contPhotoKeys,
    sealPhotoKeys,
  ] = await Promise.all([
    listTripContainers(tripId),
    latestTripPhotoKey(tripId, 'CONTAINER'),
    latestTripPhotoKey(tripId, 'SEAL'),
    listTripPhotoKeys(tripId, 'CONTAINER'),
    listTripPhotoKeys(tripId, 'SEAL'),
  ]);
  res.json({ items, contPhotoKey, sealPhotoKey, contPhotoKeys, sealPhotoKeys });
}));

// Batch upsert container instances. Body shape: { containers: [...] }
// Inserts new rows, updates rows by id, deletes existing rows whose id
// is not in the incoming list.
router.put('/:id/containers', asyncHandler(async (req: Request, res: Response) => {
  const tripId = parseInt(req.params.id as string, 10);
  const parsed = tripContainerBatchSchema.parse(req.body);
  const userId = req.user?.userId ?? null;
  const items = await batchUpsertTripContainers(tripId, userId, parsed.containers);
  await invalidateReportCaches();
  res.json({ items });
}));

// ─── Trip instructions (N2 / B1.3) ──────────────────────────────────────────
// Manager-authored contact + free-text guidance. One row per trip; upsert on
// conflict. No new casbin line — MANAGER/ACCOUNTANT already have `trips write`
// and ADMIN has the wildcard policy.

// GET /api/trips/:id/instructions — returns null when no row exists yet.
router.get('/:id/instructions', asyncHandler(async (req: Request, res: Response) => {
  const tripId = parseInt(req.params.id as string, 10);
  res.json(await tripService.getTripInstructions(tripId));
}));

// PUT /api/trips/:id/instructions — upsert contact + guidance for a trip.
router.put('/:id/instructions', asyncHandler(async (req: Request, res: Response) => {
  const tripId = parseInt(req.params.id as string, 10);
  if (!Number.isFinite(tripId) || tripId <= 0) {
    return res.status(400).json({ error: 'ID chuyến đi không hợp lệ' });
  }
  const parsed = upsertTripInstructionsSchema.safeParse(req.body);
  if (!parsed.success) throwValidation(parsed.error);
  // Existence guard — otherwise a missing/hard-deleted trip would surface as an
  // opaque 500 (Postgres FK violation) from the upsert.
  const [trip] = await db.select({ id: dbSchema.trips.id })
    .from(dbSchema.trips).where(eq(dbSchema.trips.id, tripId)).limit(1);
  if (!trip) return res.status(404).json({ error: 'Không tìm thấy chuyến đi' });
  const row = await tripService.upsertTripInstructions(tripId, parsed.data, getUser(req).userId);
  res.json(row);
}));

// ─── Trip Expenses (ancillary fees) ──────────────────────────────────────────

// GET /api/trips/:id/expenses — list all expenses for a trip
router.get('/:id/expenses', asyncHandler(async (req: Request, res: Response) => {
  const tripId = parseInt(req.params.id as string, 10);
  const role = getUser(req).role;
  const items = await getTripExpenses(db, tripId);
  res.json({
    items: items.map((item) => redactTripExpenseForRole(item as unknown as Record<string, unknown>, role)),
  });
}));

// POST /api/trips/:id/expenses — tạo chi phí đi kèm (auto-APPROVED). Ops chỉ nhập
// giá gốc; giá báo khách (sellAmount) chỉ Kế toán/Quản lý/Quản trị viên được nhập.
router.post('/:id/expenses', asyncHandler(async (req: Request, res: Response) => {
  const tripId = parseInt(req.params.id as string, 10);
  const parsed = tripExpenseSchema.safeParse({ ...req.body, tripId });
  if (!parsed.success) throwValidation(parsed.error);
  const user = getUser(req);
  if (!canEditTripRevenue(user.role) && parsed.data.sellAmount > 0) {
    throw new ApiError(403, 'Chỉ Kế toán, Quản lý hoặc Quản trị viên mới có quyền nhập giá báo khách (doanh thu)');
  }
  const item = await db.transaction(async (tx) =>
    createTripExpense(tx, {
      tripId,
      forwarderId: parsed.data.settlementMethod === 'FORWARDER_ADVANCE'
        ? (parsed.data.forwarderId ?? null)
        : null,
      approvalStatus: 'APPROVED',
      expenseType: parsed.data.expenseType,
      buyAmount: String(parsed.data.buyAmount),
      sellAmount: String(parsed.data.sellAmount ?? 0),
      settlementMethod: parsed.data.settlementMethod,
      supplierId: parsed.data.supplierId ?? null,
      invoiceNumber: parsed.data.invoiceNumber ?? null,
      invoiceDate: parsed.data.invoiceDate ?? null,
      declarationNumber: parsed.data.declarationNumber ?? null,
      containerNumber: parsed.data.containerNumber ?? null,
      tripContainerId: parsed.data.tripContainerId ?? null,
      note: parsed.data.note ?? null,
    }),
  );
  res.status(201).json(redactTripExpenseForRole(item as unknown as Record<string, unknown>, user.role));
}));

// PUT /api/trips/:id/expenses/:eid — update expense
router.put('/:id/expenses/:eid', asyncHandler(async (req: Request, res: Response) => {
  const eid = parseInt(req.params.eid as string, 10);
  const parsed = tripExpensePatchSchema.safeParse(req.body);
  if (!parsed.success) throwValidation(parsed.error);
  const user = getUser(req);
  // Snapshot before the update so the audit trail records old → new values.
  const before = await getTripExpenseAuditInfo(eid);
  if (!canEditTripRevenue(user.role) && parsed.data.sellAmount !== undefined) {
    throw new ApiError(403, 'Chỉ Kế toán, Quản lý hoặc Quản trị viên mới có quyền sửa giá báo khách (doanh thu)');
  }
  const item = await db.transaction(async (tx) =>
    updateTripExpense(tx, eid, {
      expenseType: parsed.data.expenseType,
      buyAmount: parsed.data.buyAmount !== undefined ? String(parsed.data.buyAmount) : undefined,
      sellAmount: canEditTripRevenue(user.role) && parsed.data.sellAmount !== undefined
        ? String(parsed.data.sellAmount)
        : undefined,
      settlementMethod: parsed.data.settlementMethod,
      // Only include nullable fields when explicitly provided (undefined = don't touch)
      ...(parsed.data.supplierId !== undefined ? { supplierId: parsed.data.supplierId ?? null } : {}),
      ...(parsed.data.invoiceNumber !== undefined ? { invoiceNumber: parsed.data.invoiceNumber ?? null } : {}),
      ...(parsed.data.invoiceDate !== undefined ? { invoiceDate: parsed.data.invoiceDate ?? null } : {}),
      ...(parsed.data.declarationNumber !== undefined ? { declarationNumber: parsed.data.declarationNumber ?? null } : {}),
      ...(parsed.data.containerNumber !== undefined ? { containerNumber: parsed.data.containerNumber ?? null } : {}),
      ...(parsed.data.tripContainerId !== undefined ? { tripContainerId: parsed.data.tripContainerId ?? null } : {}),
      ...(parsed.data.note !== undefined ? { note: parsed.data.note ?? null } : {}),
    }),
  );
  if (!item) return res.status(404).json({ error: 'Không tìm thấy chi phí' });
  // Every fee edit lands one cumulative audit row: the middleware keeps the
  // request payload in metadata.body, and the key spells out what changed.
  if (before) {
    const fmtVnd = (v: string | number) => Number(v).toLocaleString('vi-VN') + ' ₫';
    const changes: string[] = [];
    if (item.expenseType !== before.expenseType) changes.push(`loại phí ${before.typeName || before.expenseType} → ${item.expenseType}`);
    if (item.buyAmount !== before.buyAmount) changes.push(`số tiền chi ${fmtVnd(before.buyAmount)} → ${fmtVnd(item.buyAmount)}`);
    if (item.sellAmount !== before.sellAmount) changes.push(`báo khách ${fmtVnd(before.sellAmount)} → ${fmtVnd(item.sellAmount)}`);
    res.locals.auditEntityKey = `phí ${before.typeName || item.expenseType} với số tiền chi ${fmtVnd(item.buyAmount)}`
      + (changes.length > 0 ? ` (${changes.join(', ')})` : '')
      + (before.tripCode ? ` cho chuyến ${before.tripCode}` : '')
      + (before.supplierName ? ` (Nhà cung cấp: ${before.supplierName})` : '');
  }
  res.json(redactTripExpenseForRole(item as unknown as Record<string, unknown>, user.role));
}));

// DELETE /api/trips/:id/expenses/:eid — hard delete (only if trip not locked)
router.delete('/:id/expenses/:eid', asyncHandler(async (req: Request, res: Response) => {
  const tripId = parseInt(req.params.id as string, 10);
  const eid = parseInt(req.params.eid as string, 10);

  // Fetch expense info for audit log before delete
  const expense = await getTripExpenseAuditInfo(eid);

  const result = await deleteTripExpenseGuarded(tripId, eid);
  if ('error' in result) return res.status(result.status).json({ error: result.error });

  if (expense) {
    const buyAmt = Number(expense.buyAmount).toLocaleString('vi-VN') + ' ₫';
    const tripPart = expense.tripCode ? ` cho chuyến ${expense.tripCode}` : '';
    const supplierPart = expense.supplierName ? ` (Nhà cung cấp: ${expense.supplierName})` : '';
    res.locals.auditEntityKey = `phí ${expense.typeName || 'hộ'} với số tiền chi ${buyAmt}${tripPart}${supplierPart}`;
  }

  res.json({ ok: true });
}));

// POST /api/trips/:id/expenses/:eid/approve — ADMIN/MANAGER/ACCOUNTANT
router.post(
  '/:id/expenses/:eid/approve',
  requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT),
  asyncHandler(async (req: Request, res: Response) => {
    const tripId = parseInt(req.params.id as string, 10);
    const eid = parseInt(req.params.eid as string, 10);
    const result = await processExpenseApproval(tripId, eid, getUser(req).userId, getUser(req).role, 'APPROVED');
    if ('error' in result) return res.status(result.status).json({ error: result.error });
    res.json({ ok: true });
  }),
);

// POST /api/trips/:id/expenses/:eid/reject — ADMIN/MANAGER/ACCOUNTANT
router.post(
  '/:id/expenses/:eid/reject',
  requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT),
  asyncHandler(async (req: Request, res: Response) => {
    const tripId = parseInt(req.params.id as string, 10);
    const eid = parseInt(req.params.eid as string, 10);
    const result = await processExpenseApproval(tripId, eid, getUser(req).userId, getUser(req).role, 'REJECTED');
    if ('error' in result) return res.status(result.status).json({ error: result.error });
    res.json({ ok: true });
  }),
);

// GET /api/trips/:id/fuel-voucher/html — fuel voucher HTML
router.get('/:id/fuel-voucher/html',
  requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT),
  asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string, 10);
  const supplierId = req.query.supplierId
    ? parseInt(String(req.query.supplierId), 10)
    : undefined;
  const html = await getFuelVoucherHtml(id, supplierId);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
}));

// GET /api/trips/:id/fuel-voucher/xlsx — fuel voucher Excel download
router.get('/:id/fuel-voucher/xlsx',
  requireRoles(Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT),
  asyncHandler(async (req: Request, res: Response) => {
  const id = parseInt(req.params.id as string, 10);
  const supplierId = req.query.supplierId
    ? parseInt(String(req.query.supplierId), 10)
    : undefined;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename=phieu-cap-nhien-lieu-${id}.xlsx`);
  await getFuelVoucherXlsx(id, res, supplierId);
}));

export default router;
