// Trip Mutations — Create, update, reassign, and departure date change functions
// All write operations that modify trip data

import { db } from '../db';
import * as s from '../db/schema';
import { eq, and, isNull, or, sql, desc, lte, ne, inArray } from 'drizzle-orm';
import { TripStatus, FuelMode, Role, TxnType, canEditTripRevenue } from '@tingting/shared';
import type { TripFuelAllocationInput, TripLegInput } from '@tingting/shared';
import { resolveTripDriverSalary, computeTripTotals, type ComputeTripTotalsOutput } from '@tingting/shared';
import { ApiError } from '../errors';

export function assertCustomerCommissionWithinRevenue(
  revenueInclVat: number,
  vatRate: number,
  customerCommission: number,
): void {
  const freightExVat = vatRate > 0
    ? Math.round(revenueInclVat / (1 + vatRate))
    : revenueInclVat;
  if (customerCommission > freightExVat) {
    throw new ApiError(
      400,
      'Hoa hồng khách hàng không được lớn hơn doanh thu chưa VAT',
    );
  }
}
import { lockTripMutation, resolveTrailer } from './trip-shared';
import type { Tx } from './trip-shared';
import { LedgerService } from './ledger.service';

// ─── B3 / D4: committed-legacy fuel freeze ──────────────────────────────────

export interface CommittedLegacyFuelInput {
  status: TripStatus;
  fuelPriceApplied: number;
  fuelLoadedNormApplied: number;
  fuelEmptyNormApplied: number;
  storedFuelCost: number;
  storedFuelLiters: number;
}

type FuelTotals = Pick<ComputeTripTotalsOutput, 'totalFuelCost' | 'totalCost' | 'grossProfit' | 'totalFuelLiters'>;

/**
 * Resolve the trip's effective `fuelFixedAllowanceApplied` value when the
 * route is unchanged. Re-read the live route when the snapshot is 0 —
 * trips created before a route's `fixedFuelAllowance` was set have nothing
 * to preserve (0 means "not snapshotted", not "0 by intent"). When the
 * snapshot is non-zero it represents the value the trip was costed at
 * and is preserved across all statuses (B3 / D4).
 *
 *   - snapshot > 0   → keep snapshot (preserved across CREATED, IN_TRANSIT,
 *                      COMPLETED, LOCKED, CANCELED)
 *   - snapshot = 0   → use live route value (route is the source of truth)
 *
 * Live-DB confirmation: trip 229 (synced prod, COMPLETED, route 40 / 378L,
 * snapshot=0, fuel_liters=338) could not save with a 382L allocation
 * before this fix. The route's 378L allowance was added after the trip
 * was created; the trip's per-km norm (338L) is the wrong source of truth
 * once the route has an explicit allowance.
 *
 * Pure: no DB, no I/O. The route read happens at the call site so the
 * helper stays trivially testable.
 */
export function resolveFuelFixedAllowanceApplied(
  snapshot: number,
  liveRouteValue: number,
): number {
  if (snapshot > 0) return snapshot;
  return liveRouteValue;
}

/**
 * Pin the fuel component of a committed legacy trip's totals to its stored
 * values (B3 / D4).
 *
 * Legacy trips created before fuel snapshots have `fuel_price_applied` /
 * `fuel_loaded_norm_applied` / `fuel_empty_norm_applied` all at 0. Their rows
 * predate `fuel_price_history`, so the effective price they were costed at
 * CANNOT be reconstructed (qa/feedback-repro-log.md §3/§7). The old behaviour
 * read LIVE fuel config on update, which recosts stored totals against today's
 * price the moment the price moves — a silent retroactive P&L rewrite.
 *
 * For committed trips (IN_TRANSIT / COMPLETED / LOCKED) with missing fuel
 * snapshots, `updateTripFigures` now skips the live fallback, so
 * `computeTripTotals` runs with the 0 sentinel price and its fuel outputs are
 * ~0. This helper restores the stored cost, propagates the delta to totalCost
 * / grossProfit, and holds litres at the stored value — guaranteeing the
 * stored `totalFuelCost` is preserved exactly (tolerance 0 VND) regardless of
 * the recomputed litres (which round to integers and can diverge from a stored
 * decimal value). Revenue, tolls and salary still flow through
 * `computeTripTotals` normally; only the unreconstructable fuel cost is frozen.
 *
 * Pure (no DB / req) so it is exercised by a data-driven unit test. Returns a
 * fresh object rather than mutating, so the caller stays explicit.
 *
 * (The road / allowance live-fallbacks share this latent shape but are outside
 * D4's fuel scope — see repro log §8.)
 */
export function applyCommittedLegacyFuelFreeze(
  trip: CommittedLegacyFuelInput,
  computed: FuelTotals,
): FuelTotals {
  const isCommitted = trip.status === TripStatus.IN_TRANSIT
    || trip.status === TripStatus.COMPLETED
    || trip.status === TripStatus.LOCKED;
  const snapshotMissing = trip.fuelPriceApplied === 0
    && trip.fuelLoadedNormApplied === 0
    && trip.fuelEmptyNormApplied === 0;
  if (!isCommitted || !snapshotMissing) {
    return { ...computed };
  }

  const storedLiters = Math.round(trip.storedFuelLiters);
  const storedCost = Math.round(trip.storedFuelCost);
  const delta = storedCost - computed.totalFuelCost;
  return {
    totalFuelCost: storedCost,
    totalCost: computed.totalCost + delta,
    grossProfit: computed.grossProfit - delta,
    totalFuelLiters: storedLiters,
  };
}

// ─── Revenue resolution (pure, unit-tested) ────────────────────────────────

/** Revenue fields a trip-figures update may carry. The signaling contract is
 *  load-bearing: `undefined` means "not provided / leave stored alone", `0`
 *  means "explicit zero". The frontend must send `undefined` (never `0`) for
 *  untouched split fields — otherwise every save zeroes stored revenue
 *  (feedback202606 A3 §9; see tests/revenue-persistence). */
export interface RevenueUpdateInput {
  revenue?: number;
  revenueEmptyReturn?: number;
  revenueCombine?: number;
}

/** Stored trip revenue fields (drizzle numeric columns → string | null). */
export interface StoredRevenue {
  revenue?: string | number | null;
  revenueEmptyReturn?: string | number | null;
  revenueCombine?: string | number | null;
}

/**
 * Resolve the persisted trip `revenue` from a figures update. Revenue is
 * split-based in the UI (empty-return leg + combined-load leg); the `revenue`
 * field itself is derived. Rules:
 *   - any split provided  → sum(provided splits; unprovided use stored value)
 *   - else direct revenue → use it (non-UI callers)
 *   - else                → preserve stored revenue (nothing changed)
 * `undefined` = not-provided throughout; `0` is an explicit zero. Pure so the
 * contract is unit-testable.
 */
export function resolveRevenue(data: RevenueUpdateInput, stored: StoredRevenue): number {
  const splitProvided = data.revenueEmptyReturn !== undefined || data.revenueCombine !== undefined;
  if (splitProvided) {
    const emptyReturn = data.revenueEmptyReturn !== undefined
      ? data.revenueEmptyReturn
      : Number(stored.revenueEmptyReturn || 0);
    const combine = data.revenueCombine !== undefined
      ? data.revenueCombine
      : Number(stored.revenueCombine || 0);
    return emptyReturn + combine;
  }
  if (data.revenue !== undefined) return data.revenue;
  return Number(stored.revenue || 0);
}

/**
 * Whether this update should stamp the revenue-override audit fields
 * (`revenueOriginal` / `revenueOverriddenBy` / `revenueOverriddenAt`). Fires
 * only when a provided revenue value actually differs from stored — sending
 * `undefined` (untouched) never fires. Pure for testability.
 */
export function shouldMarkRevenueOverride(data: RevenueUpdateInput, stored: StoredRevenue): boolean {
  return (
    (data.revenue !== undefined && data.revenue !== Number(stored.revenue || 0)) ||
    (data.revenueEmptyReturn !== undefined && data.revenueEmptyReturn !== Number(stored.revenueEmptyReturn || 0)) ||
    (data.revenueCombine !== undefined && data.revenueCombine !== Number(stored.revenueCombine || 0))
  );
}

// ─── createTrip ─────────────────────────────────────────────────────────────

type TripRow = typeof s.trips.$inferSelect;
type TripInsert = typeof s.trips.$inferInsert;
type TripLegRow = typeof s.tripLegs.$inferSelect;

const COPY_EXCLUDED_TRIP_FIELDS = new Set<keyof TripRow>([
  'id',
  'tripCode',
  'version',
  'status',
  'completedAt',
  'createdBy',
  'createdAt',
  'updatedAt',
  'deletedAt',
  'revenueOverriddenBy',
  'revenueOverriddenAt',
]);

/**
 * Copy persisted plan and financial values, while resetting identity,
 * lifecycle, deletion, and audit metadata for a genuinely new trip.
 */
export function buildCopiedTripValues(
  source: TripRow,
  tripCode: string,
  createdBy: number,
): TripInsert {
  const copiedFields = Object.fromEntries(
    Object.entries(source).filter(([key]) => !COPY_EXCLUDED_TRIP_FIELDS.has(key as keyof TripRow)),
  ) as Omit<TripInsert, 'tripCode'>;

  return {
    ...copiedFields,
    tripCode,
    version: 1,
    status: TripStatus.CREATED,
    completedAt: null,
    createdBy,
    deletedAt: null,
    // The copied current revenue is the new trip's baseline. Carrying the
    // source's pre-override baseline would create audit history that never
    // happened on this new trip.
    revenueOriginal: source.revenue,
    revenueOverriddenBy: null,
    revenueOverriddenAt: null,
  };
}

export function buildCopiedTripLegValues(source: TripLegRow, tripId: number) {
  return {
    tripId,
    sequence: source.sequence,
    origin: source.origin,
    destination: source.destination,
    km: source.km,
    loadingType: source.loadingType,
    calculatedLiters: source.calculatedLiters,
  };
}

/** Shared by createTrip and the /ledger quick-add draft. */
export async function generateTripCode(tx: Tx, departureDateValue: string): Promise<string> {
  const departureDate = new Date(departureDateValue);
  const year = departureDate.getFullYear();
  const month = String(departureDate.getMonth() + 1).padStart(2, '0');
  const yearMonth = `${year}${month}`;

  const [counterRow] = await tx.insert(s.tripCodeCounters)
    .values({ yearMonth, counter: 1 })
    .onConflictDoUpdate({
      target: s.tripCodeCounters.yearMonth,
      set: { counter: sql`${s.tripCodeCounters.counter} + 1` },
    })
    .returning();

  return `TRP-${yearMonth}-${String(counterRow.counter).padStart(4, '0')}`;
}

async function validateFuelAllocationSuppliers(
  tx: Tx,
  allocations: TripFuelAllocationInput[],
): Promise<void> {
  const supplierIds = Array.from(new Set(
    allocations.flatMap(allocation =>
      allocation.paymentMethod === 'CREDIT' && allocation.supplierId
        ? [allocation.supplierId]
        : [],
    ),
  ));
  if (supplierIds.length === 0) return;

  const suppliers = await tx.select({ id: s.suppliers.id })
    .from(s.suppliers)
    .where(and(
      inArray(s.suppliers.id, supplierIds),
      eq(s.suppliers.status, 'ACTIVE'),
      eq(s.suppliers.isFuelSupplier, true),
      isNull(s.suppliers.deletedAt),
    ));
  if (suppliers.length !== supplierIds.length) {
    throw new ApiError(400, 'Nhà cung cấp nhiên liệu không tồn tại hoặc đã ngừng hoạt động');
  }
}

function assertFuelAllocationDecimals(
  allocations: TripFuelAllocationInput[],
): void {
  for (const allocation of allocations) {
    if (Math.abs(allocation.liters * 100 - Math.round(allocation.liters * 100)) > 1e-8) {
      throw new ApiError(400, 'Số lít tại mỗi điểm đổ chỉ được có tối đa 2 chữ số thập phân');
    }
  }
}

export async function createTrip(data: {
  customerId: number;
  routeId: number;
  truckId?: number | null;
  driverId?: number | null;
  cargoTypeId: number;
  departureDate: string;
  customerReference?: string;
  containerCount?: number;
  containerTypeId: number;
  fuelMode?: FuelMode;
  createdBy?: number;
  vatRate?: number;
  carrierType?: 'OWN' | 'EXTERNAL';
  externalCarrierId?: number | null;
  externalFreightCost?: number | null;
  externalPlateNumber?: string | null;
  externalDriverName?: string | null;
  externalDriverPhone?: string | null;
  fuelSupplierId?: number | null;
  fuelActualUnitPrice?: number | null;
  // NEPO-61 — optional lô link at creation (validated below: existence + same customer).
  shipmentId?: number | null;
}) {
  return await db.transaction(async (tx) => {
    const containerCount = data.containerCount ?? 1;

    // 1. Timezone-pinned pricing lookup
    const [pricing] = await tx.select()
      .from(s.pricingTables)
      .where(and(
        eq(s.pricingTables.customerId, data.customerId),
        eq(s.pricingTables.routeId, data.routeId),
        lte(s.pricingTables.effectiveDate, data.departureDate),
        isNull(s.pricingTables.deletedAt)
      ))
      .orderBy(desc(s.pricingTables.effectiveDate))
      .limit(1);

    const basePrice = pricing ? Number(pricing.price) : 0;
    const revenue = basePrice * containerCount;

    // 2. Fetch current global configuration rates to snapshot them.
    // We do NOT throw errors if configurations are missing during creation,
    // so that managers can create transport plans with basic information.
    // Accounting will supplement the data (costs, quota) later.

    const [fuelCfg] = await tx.select().from(s.fuelConfig).where(isNull(s.fuelConfig.deletedAt)).limit(1);

    const [route] = await tx.select().from(s.routes).where(eq(s.routes.id, data.routeId)).limit(1);
    if (!route) {
      throw new ApiError(400, 'Tuyến đường không tồn tại');
    }

    const [roadCfg] = await tx.select().from(s.roadConfig).limit(1);

    let trailerId: number | null = null;
    let trailerType: '20FT' | '40FT' | null = null;

    if ((data.carrierType ?? 'OWN') === 'OWN' && data.truckId) {
      const [truck] = await tx.select().from(s.trucks).where(eq(s.trucks.id, data.truckId)).limit(1);
      if (!truck) {
        throw new ApiError(400, 'Xe đầu kéo không tồn tại');
      }
      const resolved = await resolveTrailer(tx, truck.currentTrailerId);
      trailerId = resolved.trailerId;
      trailerType = (resolved.trailerType || truck.trailerType || '40FT') as '20FT' | '40FT';
    }

    // Look up road allowance base for snapshotted column
    let roadAllowanceBase = 0;
    if (trailerType) {
      const [allowance] = await tx.select().from(s.roadAllowances).where(
        and(
          eq(s.roadAllowances.routeId, data.routeId),
          eq(s.roadAllowances.trailerType, trailerType),
          isNull(s.roadAllowances.deletedAt)
        )
      ).limit(1);
      roadAllowanceBase = allowance ? Number(allowance.baseAmount) : 0;
    }

    const fuelPriceApplied = fuelCfg ? Number(fuelCfg.unitPrice) : 0;
    const fuelLoadedNormApplied = fuelCfg ? Number(fuelCfg.loadedNorm) : 0;
    const fuelEmptyNormApplied = fuelCfg ? Number(fuelCfg.emptyNorm) : 0;
    const fuelFixedAllowanceApplied = route.fixedFuelAllowance ? Number(route.fixedFuelAllowance) : 0;
    const fuelSupplementNormApplied = fuelCfg ? Number(fuelCfg.supplement) : 0;
    const tollPerStationApplied = roadCfg ? Number(roadCfg.tollPerStation) : 0;
    const returnCargoBonusApplied = roadCfg ? Number(roadCfg.returnCargoBonus) : 0;

    // 3. Atomic tripCode generation
    const tripCode = await generateTripCode(tx, data.departureDate);

    // NEPO-61 — optional lô link: the lô must exist and belong to the same
    // customer (the lô code encodes the customer; a cross-customer link would
    // corrupt the lô profit rollup).
    if (data.shipmentId != null) {
      const [linkShipment] = await tx.select({ id: s.shipments.id, customerId: s.shipments.customerId })
        .from(s.shipments).where(eq(s.shipments.id, data.shipmentId)).limit(1);
      if (!linkShipment) throw new ApiError(404, 'Không tìm thấy lô hàng');
      if (linkShipment.customerId !== data.customerId) {
        throw new ApiError(400, 'Lô hàng không cùng khách hàng với chuyến');
      }
    }

    // 4. Create trip with snapshotted rates
    const [trip] = await tx.insert(s.trips).values({
      tripCode,
      version: 1,
      createdBy: data.createdBy ?? null,
      customerId: data.customerId,
      routeId: data.routeId,
      trailerId,
      trailerType,
      truckId: data.truckId ?? null,
      driverId: data.driverId ?? null,
      cargoTypeId: data.cargoTypeId,
      containerCount,
      departureDate: data.departureDate,
      customerReference: data.customerReference ?? null,
      shipmentId: data.shipmentId ?? null,
      status: TripStatus.CREATED,
      fuelSupplierId: data.fuelSupplierId ?? null,
      // Persist the chosen fuel mode (defaults to AUTO at the DB layer).
      fuelMode: data.fuelMode ?? FuelMode.AUTO,
      // Per-trip actual pump price (nullable). fuelPriceApplied stays the config
      // snapshot; the effective price = actual ?? snapshot is resolved at read.
      fuelActualUnitPrice: data.fuelActualUnitPrice != null ? String(data.fuelActualUnitPrice) : null,
      revenue: String(revenue),
      revenueEmptyReturn: String(revenue),
      revenueCombine: '0',
      twoPointDeliveryBonus: '0',
      vehicleShiftAllowance: '0',
      revenueOriginal: String(revenue),

      // Snapshots
      fuelPriceApplied: String(fuelPriceApplied),
      roadAllowanceBaseApplied: String(roadAllowanceBase),
      fuelLoadedNormApplied: String(fuelLoadedNormApplied),
      fuelEmptyNormApplied: String(fuelEmptyNormApplied),
      fuelFixedAllowanceApplied: String(fuelFixedAllowanceApplied),
      fuelSupplementNormApplied: String(fuelSupplementNormApplied),
      tollPerStationApplied: String(tollPerStationApplied),
      returnCargoBonusApplied: String(returnCargoBonusApplied),

      // External fields
      vatRate: data.vatRate !== undefined ? String(data.vatRate) : '0.000',
      carrierType: data.carrierType ?? 'OWN',
      externalCarrierId: data.externalCarrierId ?? null,
      externalFreightCost: data.externalFreightCost !== undefined && data.externalFreightCost !== null ? String(data.externalFreightCost) : null,
      externalPlateNumber: data.externalPlateNumber ?? null,
      externalDriverName: data.externalDriverName ?? null,
      externalDriverPhone: data.externalDriverPhone ?? null,
    }).returning();

    await tx.insert(s.tripContainers).values(
      Array.from({ length: containerCount }, () => ({
        tripId: trip.id,
        containerTypeId: data.containerTypeId,
        containerNumber: null,
        sealNumber: null,
        createdBy: data.createdBy ?? null,
      })),
    );

    // Audit row is produced by auditLogMiddleware on POST /api/trips as
    // "Quản lý <actor> tạo lệnh vận chuyển <tripCode>". A service-level write
    // here would duplicate that row, so we deliberately skip it.

    return trip;
  });
}

/**
 * NEPO-61 — gắn/gỡ chuyến vào lô hàng (PATCH /api/trips/:id/shipment; null gỡ
 * liên kết). The trip must not be LOCKED/CANCELED; a linked lô must belong to
 * the same customer (createTrip enforces the same rule at creation).
 */
export async function setTripShipment(
  tripId: number,
  shipmentId: number | null,
): Promise<void> {
  await db.transaction(async (tx) => {
    const [trip] = await tx.select({ id: s.trips.id, status: s.trips.status, customerId: s.trips.customerId })
      .from(s.trips)
      .where(and(eq(s.trips.id, tripId), isNull(s.trips.deletedAt)))
      .limit(1);
    if (!trip) throw new ApiError(404, 'Không tìm thấy chuyến đi');
    if (trip.status === TripStatus.LOCKED || trip.status === TripStatus.CANCELED) {
      throw new ApiError(400, 'Chuyến đi đã chốt hoặc đã hủy, không thể sửa');
    }
    if (shipmentId != null) {
      const [linkShipment] = await tx.select({ id: s.shipments.id, customerId: s.shipments.customerId })
        .from(s.shipments).where(eq(s.shipments.id, shipmentId)).limit(1);
      if (!linkShipment) throw new ApiError(404, 'Không tìm thấy lô hàng');
      if (linkShipment.customerId !== trip.customerId) {
        throw new ApiError(400, 'Lô hàng không cùng khách hàng với chuyến');
      }
    }
    await tx.update(s.trips)
      .set({ shipmentId: shipmentId ?? null, updatedAt: new Date() })
      .where(eq(s.trips.id, tripId));
  });
}

// ─── copyTrip ────────────────────────────────────────────────────────────────

export async function copyTrip(sourceTripId: number, createdBy: number) {
  return db.transaction(async (tx) => {
    const [source] = await tx.select()
      .from(s.trips)
      .where(and(eq(s.trips.id, sourceTripId), isNull(s.trips.deletedAt)))
      .limit(1);
    if (!source) throw new ApiError(404, 'Không tìm thấy chuyến cần copy');

    const tripCode = await generateTripCode(tx, source.departureDate);
    const [trip] = await tx.insert(s.trips)
      .values(buildCopiedTripValues(source, tripCode, createdBy))
      .returning();

    const sourceLegs = await tx.select()
      .from(s.tripLegs)
      .where(eq(s.tripLegs.tripId, sourceTripId))
      .orderBy(s.tripLegs.sequence);
    if (sourceLegs.length > 0) {
      await tx.insert(s.tripLegs).values(
        sourceLegs.map((leg) => buildCopiedTripLegValues(leg, trip.id)),
      );
    }

    const sourceContainers = await tx.select()
      .from(s.tripContainers)
      .where(eq(s.tripContainers.tripId, sourceTripId))
      .orderBy(s.tripContainers.id);
    if (sourceContainers.length > 0) {
      await tx.insert(s.tripContainers).values(sourceContainers.map((container) => ({
        tripId: trip.id,
        containerTypeId: container.containerTypeId,
        cargoWeightKg: container.cargoWeightKg,
        notes: container.notes,
        createdBy,
        // Container/seal numbers identify physical execution and must be new.
        containerNumber: null,
        sealNumber: null,
      })));
    }

    const [instructions] = await tx.select()
      .from(s.tripInstructions)
      .where(eq(s.tripInstructions.tripId, sourceTripId))
      .limit(1);
    if (instructions) {
      await tx.insert(s.tripInstructions).values({
        tripId: trip.id,
        contactName: instructions.contactName,
        contactPhone: instructions.contactPhone,
        notes: instructions.notes,
        updatedBy: createdBy,
      });
    }

    return trip;
  }, { isolationLevel: 'repeatable read' });
}

// ─── updateTripFigures ──────────────────────────────────────────────────────

export async function updateTripFigures(
  tripId: number,
  data: {
    /** Optional: an omitted list keeps the stored legs (kanban 20260921_3). */
    legs?: TripLegInput[];
    customerId?: number;
    departureDate?: string;
    completedAt?: string;
    fuelMode: FuelMode;
    fuelLitersOverride?: number | null;
    fuelSupplementLiters?: number;
    fuelSupplementReason?: string;
    fuelActualUnitPrice?: number | null;
    fuelSupplierId?: number | null;
    fuelAllocations?: TripFuelAllocationInput[];
    tollsDiscount?: number;
    tollsAddition?: number;
    tollsStations?: number;
    hasReturnCargo?: boolean;
    roadAllowanceOverride?: number | null;
    driverSalary?: number;
    revenue?: number;
    revenueEmptyReturn?: number;
    revenueCombine?: number;
    twoPointDeliveryBonus?: number;
    vehicleShiftAllowance?: number;
    customerCommission?: number;
    tripWageDays?: number;
    notes?: string;
    expectedVersion?: number;
    userId?: number;
    userRole?: Role;
    routeId?: number;
    carrierType?: 'OWN' | 'EXTERNAL';
    externalCarrierId?: number | null;
    externalFreightCost?: number | null;
    externalPlateNumber?: string | null;
    externalDriverName?: string | null;
    externalDriverPhone?: string | null;
    truckId?: number | null;
    driverId?: number | null;
    trailerType?: string | null;
  },
) {
  return await db.transaction(async (tx) => {
    // 1. Fetch trip and check lock status
    await lockTripMutation(tx, tripId);
    const [trip] = await tx.select().from(s.trips).where(eq(s.trips.id, tripId)).limit(1);
    if (!trip) throw new ApiError(404, 'Không tìm thấy chuyến đi');
    if (trip.status === TripStatus.LOCKED || trip.status === TripStatus.CANCELED) {
      throw new ApiError(400, 'Chuyến đi đã chốt hoặc đã hủy, không thể sửa');
    }
    // A figures-only update may omit the legs. Read them under the same trip
    // lock so AUTO fuel uses the segments that remain stored on the trip.
    const storedLegs = data.legs === undefined
      ? await tx.select().from(s.tripLegs).where(eq(s.tripLegs.tripId, tripId)).orderBy(s.tripLegs.sequence)
      : [];
    const normalizedLegs = (data.legs ?? storedLegs).map(leg => ({
      ...leg,
      km: Math.round(leg.km),
    }));
    const existingFuelAllocations = await tx.select()
      .from(s.tripFuelAllocations)
      .where(eq(s.tripFuelAllocations.tripId, tripId))
      .orderBy(s.tripFuelAllocations.id);

    const resolvedCarrierType = data.carrierType ?? trip.carrierType;
    if (
      resolvedCarrierType === 'EXTERNAL'
      && (data.fuelSupplierId != null || (data.fuelAllocations?.length ?? 0) > 0)
    ) {
      throw new ApiError(422, 'Chuyến xe ngoài không được ghi nhận phân bổ hoặc công nợ nhiên liệu của công ty');
    }

    // 2. Optimistic concurrency check
    if (data.expectedVersion !== undefined && trip.version !== data.expectedVersion) {
      throw new ApiError(409, 'Dữ liệu đã bị thay đổi bởi người khác. Vui lòng tải lại trang.');
    }

    const customerChanged = data.customerId !== undefined && data.customerId !== trip.customerId;
    if (customerChanged && data.userRole !== Role.ADMIN && data.userRole !== Role.MANAGER) {
      throw new ApiError(403, 'Chỉ Quản lý hoặc Quản trị viên mới có quyền đổi khách hàng của lệnh vận chuyển');
    }

    if (data.userRole && !canEditTripRevenue(data.userRole)) {
      const revenueEmptyChanged =
        data.revenueEmptyReturn !== undefined
        && data.revenueEmptyReturn !== Number(trip.revenueEmptyReturn || 0);
      const revenueCombineChanged =
        data.revenueCombine !== undefined
        && data.revenueCombine !== Number(trip.revenueCombine || 0);
      const revenueTotalChanged =
        data.revenue !== undefined
        && data.revenue !== Number(trip.revenue || 0);
      const commissionChanged =
        data.customerCommission !== undefined
        && data.customerCommission !== Number(trip.customerCommission || 0);
      if (revenueEmptyChanged || revenueCombineChanged || revenueTotalChanged || commissionChanged) {
        throw new ApiError(403, 'Chỉ Kế toán, Quản lý hoặc Quản trị viên mới có quyền nhập hoặc sửa doanh thu chuyến đi');
      }
    }

    if (customerChanged) {
      const [customer] = await tx.select({ id: s.customers.id })
        .from(s.customers)
        .where(and(
          eq(s.customers.id, data.customerId!),
          eq(s.customers.status, 'ACTIVE'),
          isNull(s.customers.deletedAt),
        ))
        .limit(1);
      if (!customer) throw new ApiError(400, 'Khách hàng không tồn tại hoặc đã ngừng hoạt động');

      if (trip.status === TripStatus.COMPLETED) {
        // Lock the old and new customer consistently before checking payment
        // history or moving the receivable, avoiding opposite A→B/B→A locks.
        for (const customerId of [trip.customerId, data.customerId!].sort((a, b) => a - b)) {
          await LedgerService.lockEntity(tx, 'CUSTOMER', customerId);
        }

        const [payment] = await tx.select({ id: s.ledger.id })
          .from(s.ledger)
          .where(and(
            eq(s.ledger.txnType, TxnType.PAYMENT_RECEIVED),
            // NEPO-50 — txn_table stamped 'trips' on every posting-path row; a
            // NULL stamp is a legacy/fixture row whose txn_id is still a trip id.
            or(isNull(s.ledger.txnTable), eq(s.ledger.txnTable, 'trips')),
            eq(s.ledger.txnId, tripId),
            eq(s.ledger.entityType, 'CUSTOMER'),
            eq(s.ledger.entityId, trip.customerId),
          ))
          .limit(1);
        if (payment) {
          throw new ApiError(422, 'Chuyến đã phát sinh thanh toán; không thể đổi khách hàng');
        }
      }
    }

    // routeId is nullable (ledger quick-add drafts carry no route yet).
    // Route-derived terms resolve to 0/skip for route-less trips; leg- and
    // config-derived computation still runs so the sheet-style partial entry
    // (stations, liters, salary cells) keeps working before the route is set.
    let finalRouteId: number | null = trip.routeId;
    let fuelFixedAllowanceApplied = Number(trip.fuelFixedAllowanceApplied || 0);
    let roadAllowanceBaseApplied = Number(trip.roadAllowanceBaseApplied || 0);
    let route = null;

    const finalTrailerType = data.trailerType !== undefined ? data.trailerType : trip.trailerType;

    if (data.routeId !== undefined && data.routeId !== trip.routeId) {
      finalRouteId = data.routeId;
      const [newRoute] = await tx.select().from(s.routes).where(eq(s.routes.id, finalRouteId)).limit(1);
      if (newRoute) {
        route = newRoute;
        fuelFixedAllowanceApplied = Number(newRoute.fixedFuelAllowance || 0);
      }

      if (finalTrailerType && finalRouteId != null) {
        const [allowance] = await tx.select().from(s.roadAllowances).where(
          and(
            eq(s.roadAllowances.routeId, finalRouteId),
            eq(s.roadAllowances.trailerType, finalTrailerType as '20FT' | '40FT'),
            isNull(s.roadAllowances.deletedAt)
          )
        ).limit(1);
        roadAllowanceBaseApplied = allowance ? Number(allowance.baseAmount) : 0;
      }
    } else {
      const [existingRoute] = trip.routeId != null
        ? await tx.select().from(s.routes).where(eq(s.routes.id, trip.routeId)).limit(1)
        : [];
      route = existingRoute ?? null;

      // Route unchanged. Re-read the live `fixed_fuel_allowance` whenever
      // the trip's snapshot is 0 (i.e. the route's allowance was added
      // after the trip was created). A non-zero snapshot is preserved
      // exactly — it is the value the trip was costed at and is the
      // B3 / D4 anchor for committed trips. See
      // resolveFuelFixedAllowanceApplied + docs/journals/260909-route-fixed-fuel-allowance-live-fallback.md.
      if (existingRoute) {
        fuelFixedAllowanceApplied = resolveFuelFixedAllowanceApplied(
          fuelFixedAllowanceApplied,
          Number(existingRoute.fixedFuelAllowance || 0),
        );
      }

      if (data.trailerType !== undefined && data.trailerType !== trip.trailerType) {
        if (finalTrailerType && finalRouteId != null) {
          const [allowance] = await tx.select().from(s.roadAllowances).where(
            and(
              eq(s.roadAllowances.routeId, finalRouteId),
              eq(s.roadAllowances.trailerType, finalTrailerType as '20FT' | '40FT'),
              isNull(s.roadAllowances.deletedAt)
            )
          ).limit(1);
          roadAllowanceBaseApplied = allowance ? Number(allowance.baseAmount) : 0;
        } else {
          roadAllowanceBaseApplied = 0;
        }
      }
    }

    // 3. Resolve snapshotted rates from trip row (set at creation time).
    // If any snapshot is null, the trip was created before config was enforced.
    let fuelPriceApplied = Number(trip.fuelPriceApplied || 0);
    let fuelLoadedNormApplied = Number(trip.fuelLoadedNormApplied || 0);
    let fuelEmptyNormApplied = Number(trip.fuelEmptyNormApplied || 0);
    let fuelSupplementNormApplied = Number(trip.fuelSupplementNormApplied || 0);
    let tollPerStationApplied = Number(trip.tollPerStationApplied || 0);
    let returnCargoBonusApplied = Number(trip.returnCargoBonusApplied || 0);

    // If snapshotted fuel rates are all zero, the trip predates fuel config.
    // B3 / D4: for trips NOT yet financially committed we still re-fetch LIVE
    // fuel config so in-progress trips compute against today's rates. For
    // COMMITTED trips (IN_TRANSIT / COMPLETED / LOCKED) we deliberately do NOT
    // read live — the price they were costed at cannot be reconstructed
    // (fuel_price_history predates them; qa/feedback-repro-log.md §3/§7), so a
    // live read would recost stored totals the moment the price moves
    // (Principle 4 / LOCKED-invariant). The fuel component is instead pinned
    // to stored totals after computeTripTotals (see applyCommittedLegacyFuelFreeze).
    // `trip.status` is drizzle-inferred as a narrow literal union that omits
    // LOCKED/CANCELED (and includes null); normalise to the full enum so the
    // committed-state checks type-check — LOCKED/CANCELED do occur at runtime.
    const tripStatus: TripStatus = (trip.status ?? TripStatus.CREATED) as TripStatus;
    const isCommittedTrip = tripStatus === TripStatus.IN_TRANSIT
      || tripStatus === TripStatus.COMPLETED
      || tripStatus === TripStatus.LOCKED;
    if (!isCommittedTrip
        && fuelPriceApplied === 0 && fuelLoadedNormApplied === 0 && fuelEmptyNormApplied === 0) {
      const [liveFuelCfg] = await tx.select().from(s.fuelConfig).where(isNull(s.fuelConfig.deletedAt)).limit(1);
      if (liveFuelCfg) {
        fuelPriceApplied = Number(liveFuelCfg.unitPrice);
        fuelLoadedNormApplied = Number(liveFuelCfg.loadedNorm);
        fuelEmptyNormApplied = Number(liveFuelCfg.emptyNorm);
        fuelSupplementNormApplied = Number(liveFuelCfg.supplement);
      }
    }

    // Same for road config: if toll/bonus snapshots are zero, re-fetch live config.
    if (tollPerStationApplied === 0 && returnCargoBonusApplied === 0) {
      const [liveRoadCfg] = await tx.select().from(s.roadConfig).limit(1);
      if (liveRoadCfg) {
        tollPerStationApplied = Number(liveRoadCfg.tollPerStation);
        returnCargoBonusApplied = Number(liveRoadCfg.returnCargoBonus);
      }
    }

    // If roadAllowanceBase is zero and we have a route+trailerType, try to resolve it.
    if (roadAllowanceBaseApplied === 0 && trip.trailerType && finalRouteId != null) {
      const [liveAllowance] = await tx.select().from(s.roadAllowances).where(
        and(
          eq(s.roadAllowances.routeId, finalRouteId),
          eq(s.roadAllowances.trailerType, trip.trailerType),
          isNull(s.roadAllowances.deletedAt)
        )
      ).limit(1);
      if (liveAllowance) {
        roadAllowanceBaseApplied = Number(liveAllowance.baseAmount);
      }
    }

    // Revenue is split-based (empty-return + combined-load legs); `revenue` is
    // derived. resolveRevenue honors the `undefined`=not-provided contract so
    // untouched splits preserve stored revenue (feedback202606 A3 §9).
    const revenueEmptyReturn = data.revenueEmptyReturn !== undefined ? data.revenueEmptyReturn : Number(trip.revenueEmptyReturn || 0);
    const revenueCombine = data.revenueCombine !== undefined ? data.revenueCombine : Number(trip.revenueCombine || 0);
    const revenue = resolveRevenue(data, trip);

    let revenueOriginal = Number(trip.revenueOriginal || 0);
    let revenueOverriddenBy = trip.revenueOverriddenBy;
    let revenueOverriddenAt = trip.revenueOverriddenAt ? new Date(trip.revenueOverriddenAt) : null;

    if (shouldMarkRevenueOverride(data, trip)) {
      revenueOriginal = revenueOriginal || Number(trip.revenue || 0);
      revenueOverriddenBy = data.userId ?? null;
      revenueOverriddenAt = new Date();
    }

    // Auto-populate driverSalary from route config if not yet set.
    // Only auto-fill when the user didn't explicitly send a value (undefined)
    // AND the existing trip has no salary — this prevents overwriting an
    // explicit user-entered 0 with the route default.
    let driverSalary = data.driverSalary !== undefined ? data.driverSalary : Number(trip.driverSalary || 0);
    // Salary auto-fill from driver's baseSalary (cost allocation, no BHXH per customer Pete).
    // Formula: baseSalary / 26 × tripWageDays
    // Only triggers when no salary is set yet and we have a driver + wage days.
    let tripWageDays = data.tripWageDays !== undefined ? data.tripWageDays : trip.tripWageDays;
    if (!tripWageDays) {
      // Auto-compute from departure date to completedAt (or departure alone for 1-day trips)
      const depDate = new Date(data.departureDate ?? trip.departureDate);
      const compDate = data.completedAt ? new Date(data.completedAt) : (trip.completedAt ? new Date(trip.completedAt) : null);
      if (compDate) {
        const diffMs = compDate.getTime() - depDate.getTime();
        tripWageDays = Math.max(1, Math.round(diffMs / (1000 * 60 * 60 * 24)) + 1);
      } else {
        tripWageDays = 1; // default: single-day trip
      }
    }

    if (data.driverSalary === undefined && driverSalary === 0) {
      let baseSalary = 0;
      if (trip.driverId) {
        const [driver] = await tx.select({
          baseSalary: s.drivers.baseSalary,
        }).from(s.drivers).where(eq(s.drivers.id, trip.driverId)).limit(1);
        baseSalary = Number(driver?.baseSalary) || 0;
      }
      driverSalary = resolveTripDriverSalary(
        baseSalary,
        tripWageDays ?? 1,
        Number(route?.driverSalary) || 0,
      );
    }
    const twoPointDeliveryBonus = data.twoPointDeliveryBonus !== undefined ? data.twoPointDeliveryBonus : Number(trip.twoPointDeliveryBonus || 0);
    const vehicleShiftAllowance = data.vehicleShiftAllowance !== undefined ? data.vehicleShiftAllowance : Number(trip.vehicleShiftAllowance || 0);
    const customerCommission = data.customerCommission !== undefined ? data.customerCommission : Number(trip.customerCommission || 0);
    const tripVatRate = Number(trip.vatRate || 0);
    assertCustomerCommissionWithinRevenue(revenue, tripVatRate, customerCommission);

    // 4. Compute Totals using pure shared function. Ancillary service/ocean-fee
    //    amounts are receivables/debit-note data only; computeTripTotals keeps
    //    them out of transport grossProfit.
    const tripFees = await tx.select({
      buyAmount: s.tripExpenses.buyAmount,
      sellAmount: s.tripExpenses.sellAmount,
      vatRate: s.forwarderExpenseTypes.vatRate,
    }).from(s.tripExpenses)
      .innerJoin(s.forwarderExpenseTypes, eq(s.tripExpenses.expenseType, s.forwarderExpenseTypes.code))
      .where(
        and(
          eq(s.tripExpenses.tripId, tripId),
          ne(s.tripExpenses.approvalStatus, 'REJECTED'),
        )
      );
    const ledgerFees = tripStatus === TripStatus.COMPLETED
      ? await tx.select().from(s.tripExpenses).where(eq(s.tripExpenses.tripId, tripId))
      : [];

    // Fuel rows feeding the totals: the payload's rows when the caller sent
    // them, else the trip's existing rows (so a patch that omits the section
    // keeps pricing by the saved per-purchase prices). EXTERNAL trips carry no
    // company fuel rows at all. Rows without an explicit unitPrice price with
    // the trip's effective price (computeTripTotals gate).
    const fuelAllocationsForTotals = resolvedCarrierType === 'EXTERNAL'
      ? []
      : data.fuelAllocations !== undefined
        ? data.fuelAllocations
        : existingFuelAllocations.map(allocation => ({
            supplierId: allocation.supplierId,
            liters: Number(allocation.liters),
            unitPrice: allocation.unitPrice != null ? Number(allocation.unitPrice) : null,
            paymentMethod: allocation.paymentMethod as 'CREDIT' | 'CASH',
          }));

    const totalsInput = {
      legs: normalizedLegs.map(l => ({ sequence: l.sequence, km: l.km, loadingType: l.loadingType })),
      fuelMode: data.fuelMode,
      fuelLitersOverride: data.fuelLitersOverride ?? null,
      fuelSupplementLiters: data.fuelSupplementLiters ?? 0,
      fuelLoadedNorm: fuelLoadedNormApplied,
      fuelEmptyNorm: fuelEmptyNormApplied,
      fuelPerTripSupplement: fuelSupplementNormApplied,
      fuelUnitPrice: fuelPriceApplied,
      fuelActualUnitPrice: data.fuelActualUnitPrice ?? null,
      isMountainRoute: route ? !!route.isMountain : false,
      mountainFixedAllowance: fuelFixedAllowanceApplied > 0 ? fuelFixedAllowanceApplied : null,
      roadAllowanceBase: roadAllowanceBaseApplied,
      tollsDiscount: data.tollsDiscount ?? 0,
      tollsAddition: data.tollsAddition ?? 0,
      tollsStations: data.tollsStations ?? 0,
      tollPerStation: tollPerStationApplied,
      hasReturnCargo: data.hasReturnCargo ?? false,
      returnCargoBonus: returnCargoBonusApplied,
      revenue,
      driverSalary,
      twoPointDeliveryBonus,
      vehicleShiftAllowance,
      roadAllowanceOverride: data.roadAllowanceOverride ?? null,
      vatRate: tripVatRate,
      carrierType: (data.carrierType !== undefined ? data.carrierType : trip.carrierType) as 'OWN' | 'EXTERNAL',
      externalFreightCost: Number(data.externalFreightCost !== undefined ? (data.externalFreightCost ?? 0) : (trip.externalFreightCost ?? 0)),
      ancillaryFees: tripFees.map(f => ({
        buyAmount: Number(f.buyAmount || 0),
        sellAmount: Number(f.sellAmount || 0),
        vatRate: Number(f.vatRate || 0.080),
      })),
      customerCommission,
      fuelAllocations: fuelAllocationsForTotals.map(allocation => ({
        liters: allocation.liters,
        unitPrice: allocation.unitPrice ?? null,
      })),
    };

    const totals = computeTripTotals(totalsInput);

    // B3 / D4: pin the fuel component of committed legacy trips to stored
    // totals. computeTripTotals ran with the 0 sentinel price for these trips
    // (no live fallback above), so its fuel outputs are ~0; restore the stored
    // cost and propagate to totalCost / grossProfit, holding litres at the
    // stored value. Revenue / tolls / salary still flow through normally — only
    // the unreconstructable fuel cost is frozen (tolerance 0 VND).
    const frozenFuel = applyCommittedLegacyFuelFreeze(
      {
        status: tripStatus,
        fuelPriceApplied: Number(trip.fuelPriceApplied || 0),
        fuelLoadedNormApplied: Number(trip.fuelLoadedNormApplied || 0),
        fuelEmptyNormApplied: Number(trip.fuelEmptyNormApplied || 0),
        storedFuelCost: Number(trip.totalFuelCost || 0),
        storedFuelLiters: Number(trip.fuelLiters || 0),
      },
      totals,
    );
    totals.totalFuelCost = frozenFuel.totalFuelCost;
    totals.totalCost = frozenFuel.totalCost;
    totals.grossProfit = frozenFuel.grossProfit;
    totals.totalFuelLiters = frozenFuel.totalFuelLiters;

    let fuelAllocations: TripFuelAllocationInput[];
    if (resolvedCarrierType === 'EXTERNAL') {
      // External-carrier freight is the complete transport cost. Remove any
      // legacy company-fuel allocation when an OWN trip is converted so it
      // cannot create a vendor payable outside the external-trip P&L.
      fuelAllocations = [];
    } else if (data.fuelAllocations !== undefined) {
      fuelAllocations = data.fuelAllocations;
    } else if (existingFuelAllocations.length > 0) {
      // Prefer saved rows (which carry per-purchase prices) over synthesizing
      // an unpriced row — a fuelSupplierId-only save must not destroy them.
      fuelAllocations = existingFuelAllocations.map(allocation => ({
        supplierId: allocation.supplierId,
        liters: Number(allocation.liters),
        unitPrice: allocation.unitPrice != null ? Number(allocation.unitPrice) : null,
        paymentMethod: allocation.paymentMethod as 'CREDIT' | 'CASH',
      }));
    } else if (data.fuelSupplierId !== undefined) {
      fuelAllocations = data.fuelSupplierId && totals.totalFuelLiters > 0
        ? [{
            supplierId: data.fuelSupplierId,
            liters: totals.totalFuelLiters,
            paymentMethod: 'CREDIT',
          }]
        : [];
    } else {
      fuelAllocations = trip.fuelSupplierId && totals.totalFuelLiters > 0
        ? [{
            supplierId: trip.fuelSupplierId,
            liters: totals.totalFuelLiters,
            paymentMethod: 'CREDIT',
          }]
        : [];
    }
    const historicalSupplierIds = new Set(
      existingFuelAllocations.length > 0
        ? existingFuelAllocations.flatMap(allocation =>
            allocation.paymentMethod === 'CREDIT' && allocation.supplierId
              ? [allocation.supplierId]
              : [],
          )
        : (trip.fuelSupplierId ? [trip.fuelSupplierId] : []),
    );
    const newlySelectedAllocations = fuelAllocations.filter(
      allocation =>
        allocation.paymentMethod === 'CREDIT'
        && allocation.supplierId != null
        && !historicalSupplierIds.has(allocation.supplierId),
    );
    await validateFuelAllocationSuppliers(tx, newlySelectedAllocations);
    assertFuelAllocationDecimals(fuelAllocations);
    // Legacy committed trips keep their fuel component frozen to the stored
    // total (B3/D4 — the price they were costed at is unreconstructable).
    // Pricing rows individually there would post ledger payables that can
    // never reconcile with the frozen total, so explicit row prices are
    // rejected rather than silently diverging.
    if (isCommittedTrip
        && fuelPriceApplied === 0 && fuelLoadedNormApplied === 0 && fuelEmptyNormApplied === 0
        && fuelAllocations.some(allocation => allocation.unitPrice != null)) {
      throw new ApiError(422, 'Chuyến legacy này giữ nguyên giá dầu theo tổng đã lưu — không thể nhập đơn giá từng lần đổ. Vui lòng để trống cột đơn giá.');
    }
    const primaryFuelSupplierId = fuelAllocations.find(
      allocation => allocation.paymentMethod === 'CREDIT',
    )?.supplierId ?? null;

    // B2: completion is no longer auto-triggered from actuals entry. Saving
    // figures keeps the trip in its current lifecycle status; the user marks
    // the trip "Hoàn thành" explicitly via POST /trips/:id/complete (permissive
    // — photos may be added/edited afterwards). This removes the surprise
    // IN_TRANSIT → COMPLETED jump that previously fired whenever any photo
    // existed (A3.1).

        // 6. Update derived fields and increment version
    const nextVersion = trip.version + 1;
    const [updated] = await tx.update(s.trips).set({
      version: nextVersion,
      customerId: data.customerId ?? trip.customerId,
      departureDate: data.departureDate ?? trip.departureDate,
      routeId: finalRouteId,
      fuelFixedAllowanceApplied: String(fuelFixedAllowanceApplied),
      roadAllowanceBaseApplied: String(roadAllowanceBaseApplied),
      fuelMode: data.fuelMode,
      fuelLitersOverride: data.fuelLitersOverride != null ? String(data.fuelLitersOverride) : null,
      fuelSupplementLiters: String(data.fuelSupplementLiters || 0),
      fuelSupplementReason: data.fuelSupplementReason ?? null,
      fuelActualUnitPrice: data.fuelActualUnitPrice != null ? String(data.fuelActualUnitPrice) : null,
      fuelSupplierId: primaryFuelSupplierId,
      tollsDiscount: String(data.tollsDiscount || 0),
      tollsAddition: String(data.tollsAddition || 0),
      tollsStations: data.tollsStations || 0,
      hasReturnCargo: data.hasReturnCargo ?? false,
      driverSalary: String(driverSalary),
      roadAllowanceOverride: data.roadAllowanceOverride != null ? String(data.roadAllowanceOverride) : null,
      fuelLiters: String(totals.totalFuelLiters),
      totalFuelCost: String(totals.totalFuelCost),
      totalRoadAllowance: String(totals.totalRoadAllowance),
      tollCost: String(totals.tollCost),
      ...(data.completedAt ? { completedAt: new Date(data.completedAt) } : {}),
      totalCost: String(totals.totalCost),
      revenue: String(revenue),
      revenueEmptyReturn: String(revenueEmptyReturn),
      revenueCombine: String(revenueCombine),
      twoPointDeliveryBonus: String(twoPointDeliveryBonus),
      vehicleShiftAllowance: String(vehicleShiftAllowance),
      customerCommission: String(customerCommission),
      tripWageDays: tripWageDays,
      grossProfit: String(totals.grossProfit),
      revenueOriginal: String(revenueOriginal),
      revenueOverriddenBy,
      revenueOverriddenAt,
      notes: data.notes ?? null,
      carrierType: data.carrierType !== undefined ? data.carrierType : trip.carrierType,
      externalCarrierId: data.externalCarrierId !== undefined ? data.externalCarrierId : trip.externalCarrierId,
      externalFreightCost: data.externalFreightCost !== undefined ? (data.externalFreightCost != null ? String(data.externalFreightCost) : null) : trip.externalFreightCost,
      externalPlateNumber: data.externalPlateNumber !== undefined ? data.externalPlateNumber : trip.externalPlateNumber,
      externalDriverName: data.externalDriverName !== undefined ? data.externalDriverName : trip.externalDriverName,
      externalDriverPhone: data.externalDriverPhone !== undefined ? data.externalDriverPhone : trip.externalDriverPhone,
      truckId: data.truckId !== undefined ? data.truckId : trip.truckId,
      driverId: data.driverId !== undefined ? data.driverId : trip.driverId,
      trailerType: data.trailerType !== undefined ? (data.trailerType as '20FT' | '40FT' | null) : trip.trailerType,
      updatedAt: new Date(),
    }).where(and(eq(s.trips.id, tripId), eq(s.trips.version, trip.version))).returning();

    if (!updated) {
      throw new ApiError(409, 'Dữ liệu đã bị thay đổi bởi người khác. Vui lòng tải lại trang.');
    }

    await tx.delete(s.tripFuelAllocations).where(eq(s.tripFuelAllocations.tripId, tripId));
    if (fuelAllocations.length > 0) {
      await tx.insert(s.tripFuelAllocations).values(fuelAllocations.map(allocation => ({
        tripId,
        supplierId: allocation.supplierId,
        liters: String(allocation.liters),
        unitPrice: allocation.unitPrice != null ? String(allocation.unitPrice) : null,
        paymentMethod: allocation.paymentMethod,
      })));
    }

    if (tripStatus === TripStatus.COMPLETED) {
      const mappedLedgerFees = ledgerFees.map(fee => ({
        id: fee.id,
        buyAmount: fee.buyAmount,
        sellAmount: fee.sellAmount,
        settlementMethod: fee.settlementMethod,
        supplierId: fee.supplierId ?? null,
        forwarderId: fee.forwarderId ?? null,
        approvalStatus: fee.approvalStatus,
      }));

      const lockFuelAllocations = fuelAllocations.map(allocation => ({
        supplierId: allocation.supplierId,
        liters: String(allocation.liters),
        unitPrice: allocation.unitPrice != null ? String(allocation.unitPrice) : null,
        paymentMethod: allocation.paymentMethod,
      }));
      const unlockSide = {
        id: trip.id,
        tripCode: trip.tripCode,
        customerId: trip.customerId,
        driverId: trip.driverId ?? null,
        revenue: trip.revenue,
        driverSalary: trip.driverSalary,
        carrierType: trip.carrierType ?? 'OWN',
        externalCarrierId: trip.externalCarrierId ?? null,
        externalFreightCost: trip.externalFreightCost ?? null,
        fuelSupplierId: trip.fuelSupplierId ?? null,
        fuelPriceApplied: trip.fuelPriceApplied,
        fuelActualUnitPrice: trip.fuelActualUnitPrice,
        totalFuelCost: trip.totalFuelCost,
        fuelAllocations: existingFuelAllocations,
        ancillaryFees: mappedLedgerFees,
      };
      const lockSide = {
        id: updated.id,
        tripCode: updated.tripCode,
        customerId: updated.customerId,
        driverId: updated.driverId ?? null,
        revenue: updated.revenue,
        driverSalary: updated.driverSalary,
        carrierType: updated.carrierType ?? 'OWN',
        externalCarrierId: updated.externalCarrierId ?? null,
        externalFreightCost: updated.externalFreightCost ?? null,
        fuelSupplierId: updated.fuelSupplierId ?? null,
        fuelPriceApplied: updated.fuelPriceApplied,
        fuelActualUnitPrice: updated.fuelActualUnitPrice,
        totalFuelCost: updated.totalFuelCost,
        fuelAllocations: lockFuelAllocations,
        ancillaryFees: mappedLedgerFees,
      };

      // NEPO-43 r3: the unlock→re-lock cycle runs only through the LedgerService
      // choke point. Saving a COMPLETED trip with unchanged ledger-inputs must
      // mint nothing: the pair would net to 0 ₫ and only add "Doanh thu chuyến
      // X (Hoàn tác)" noise to the customer statement. The strict:false fee
      // handling of both sides is preserved per site.
      await LedgerService.relockTripIfChanged(tx, unlockSide, lockSide, { strict: false });
    }

    // 7. Replace physical segments only when the caller supplied them. An
    // omitted list keeps row identity; fuel-mode changes still refresh each
    // segment's derived fuel figure.
    const litersBySequence = new Map(totals.legCalculations.map(leg => [leg.sequence, leg.calculatedLiters]));
    if (data.legs !== undefined) {
      await tx.delete(s.tripLegs).where(eq(s.tripLegs.tripId, tripId));
      if (normalizedLegs.length > 0) {
        await tx.insert(s.tripLegs).values(normalizedLegs.map(leg => ({
          tripId,
          sequence: leg.sequence,
          origin: leg.origin,
          destination: leg.destination,
          km: leg.km,
          loadingType: leg.loadingType,
          calculatedLiters: String(litersBySequence.get(leg.sequence) ?? 0),
        })));
      }
    } else {
      for (const leg of storedLegs) {
        const calculatedLiters = litersBySequence.get(leg.sequence) ?? 0;
        if (leg.calculatedLiters == null || Number(leg.calculatedLiters) !== calculatedLiters) {
          await tx.update(s.tripLegs).set({ calculatedLiters: String(calculatedLiters), updatedAt: new Date() })
            .where(eq(s.tripLegs.id, leg.id));
        }
      }
    }

    // Audit row is produced by auditLogMiddleware on PUT /api/trips/:id/
    // actuals (and /pre-departure) as "Quản lý <actor> cập nhật số liệu
    // thực tế chuyến <tripCode>". Skip the service-level write to avoid
    // duplicating that row.

    return updated;
  });
}

// ─── updateDepartureDate ────────────────────────────────────────────────────

export async function updateDepartureDate(
  tripId: number,
  newDepartureDate: string,
  userId: number,
  userRole: string,
) {
  if (userRole !== Role.ADMIN && userRole !== Role.MANAGER) {
    throw new ApiError(403, 'Chỉ Quản lý hoặc Quản trị viên mới có quyền thay đổi ngày khởi hành');
  }

  return await db.transaction(async (tx) => {
    const [trip] = await tx.select().from(s.trips).where(eq(s.trips.id, tripId)).limit(1);
    if (!trip) throw new ApiError(404, 'Không tìm thấy chuyến đi');
    if (trip.status === TripStatus.CANCELED) {
      throw new ApiError(400, 'Không thể thay đổi ngày khởi hành của chuyến đã hủy');
    }
    if (trip.status === TripStatus.LOCKED) {
      throw new ApiError(409, 'Không thể thay đổi ngày khởi hành của chuyến đã chốt');
    }
    if (trip.departureDate === newDepartureDate) return trip; // Idempotent

    const [updated] = await tx.update(s.trips).set({
      departureDate: newDepartureDate,
      version: sql`${s.trips.version} + 1`,
      updatedAt: new Date(),
    }).where(eq(s.trips.id, tripId)).returning();

    return updated;
  });
}

// ─── reassignTrip ───────────────────────────────────────────────────────────

export async function reassignTrip(tripId: number, data: { carrierType?: 'OWN' | 'EXTERNAL'; truckId?: number | null; driverId?: number | null; externalCarrierId?: number | null; externalPlateNumber?: string | null; externalDriverName?: string | null; externalDriverPhone?: string | null; }) {
  return await db.transaction(async (tx) => {
    const [trip] = await tx.select().from(s.trips).where(eq(s.trips.id, tripId)).limit(1);
    if (!trip) throw new ApiError(404, 'Không tìm thấy chuyến đi');
    if (trip.status !== TripStatus.CREATED) throw new ApiError(409, 'Chỉ có thể đổi lái xe/xe cho chuyến chưa xuất phát');

    const carrierType = data.carrierType || 'OWN';
    let trailerId = trip.trailerId;
    let trailerType = trip.trailerType;

    if (carrierType === 'OWN') {
      const [newTruck] = await tx.select({ id: s.trucks.id, trailerType: s.trucks.trailerType, currentTrailerId: s.trucks.currentTrailerId }).from(s.trucks)
        .where(and(eq(s.trucks.id, data.truckId!), isNull(s.trucks.deletedAt))).limit(1);
      if (!newTruck) throw new ApiError(400, 'Xe đầu kéo không tồn tại hoặc đã bị xóa');
      const [driver] = await tx.select({ id: s.drivers.id }).from(s.drivers)
        .where(and(eq(s.drivers.id, data.driverId!), isNull(s.drivers.deletedAt))).limit(1);
      if (!driver) throw new ApiError(400, 'Lái xe không tồn tại hoặc đã bị xóa');

      const resolved = await resolveTrailer(tx, newTruck.currentTrailerId);
      trailerId = resolved.trailerId;
      trailerType = (resolved.trailerType || newTruck.trailerType || trip.trailerType || '40FT') as '20FT' | '40FT';
    } else {
      trailerId = null;
      trailerType = null;
    }

    const [updated] = await tx.update(s.trips).set({
      carrierType,
      truckId: carrierType === 'OWN' ? data.truckId! : null,
      driverId: carrierType === 'OWN' ? data.driverId! : null,
      trailerId,
      trailerType,
      externalCarrierId: carrierType === 'EXTERNAL' && data.externalCarrierId ? data.externalCarrierId : null,
      externalPlateNumber: carrierType === 'EXTERNAL' && data.externalPlateNumber ? data.externalPlateNumber : null,
      externalDriverName: carrierType === 'EXTERNAL' && data.externalDriverName ? data.externalDriverName : null,
      externalDriverPhone: carrierType === 'EXTERNAL' && data.externalDriverPhone ? data.externalDriverPhone : null,
      version: sql`${s.trips.version} + 1`,
      updatedAt: new Date(),
    }).where(eq(s.trips.id, tripId)).returning();

    return updated;
  });
}


/**
 * Soft-delete a trip. Only trips in CREATED status can be deleted; any other
 * status (IN_TRANSIT, COMPLETED, LOCKED, CANCELED) returns 409. Per flow 01 §2.6.
 */
export async function deleteTrip(tripId: number): Promise<void> {
  return await db.transaction(async (tx) => {
    const [trip] = await tx.select({ id: s.trips.id, status: s.trips.status, deletedAt: s.trips.deletedAt })
      .from(s.trips)
      .where(eq(s.trips.id, tripId)).limit(1);
    if (!trip) throw new ApiError(404, "Không tìm thấy chuyến đi");
    if (trip.deletedAt) throw new ApiError(404, "Không tìm thấy chuyến đi");
    if (trip.status !== TripStatus.CREATED) {
      throw new ApiError(409, `Chỉ xóa được chuyến ở trạng thái CREATED (hiện tại: ${trip.status})`);
    }
    await tx.update(s.trips).set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(eq(s.trips.id, tripId));
  });
}
