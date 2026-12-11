import { Banknote, Fuel, type LucideIcon } from 'lucide-react';
import { computeExVatAmount, computeTripTotals, TripStatus, type TripDetail } from '@tingting/shared';

export interface TripListContainer {
  containerNumber: string;
  containerTypeId: number | null;
  containerTypeCode: string | null;
  containerTypeName: string | null;
}

export interface TripListRow extends TripDetail {
  containers?: TripListContainer[];
}

export type StatusFilter = '' | TripStatus;

export const STATUS_PILL_CLASS: Record<TripStatus, string> = {
  [TripStatus.CREATED]: 'pill-moi',
  [TripStatus.IN_TRANSIT]: 'pill-dang',
  [TripStatus.COMPLETED]: 'pill-htth',
  [TripStatus.LOCKED]: 'pill-chot',
  [TripStatus.CANCELED]: 'pill-huy',
};

export const DEFAULT_WARN_THRESHOLD = 37;
export const PAGE_SIZE = 25;

export function buildTripCode(trip: TripDetail): string {
  if (trip.tripCode) return trip.tripCode;
  return '—';
}

/**
 * Format a number as Vietnamese currency with no symbol and no decimals.
 * Companion to `formatCurrency` in lib/format.ts which always includes " ₫".
 * Used by trip-table cells that place the unit in a separate span.
 */
export function formatMoney(n: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(n));
}

export interface ConsumptionInfo {
  liters: number;
  per100: number;
}

export function getTripDistance(trip: TripDetail): number {
  if (trip.legs && trip.legs.length > 0) {
    return trip.legs.reduce((sum, leg) => sum + Number(leg.km), 0);
  }
  return Number(trip.route?.distanceKm ?? 0);
}

export function calcConsumption(trip: TripDetail): ConsumptionInfo | null {
  const fuel = trip.fuelLiters ? Number(trip.fuelLiters) : null;
  const distance = getTripDistance(trip);
  if (!fuel || !distance) return null;
  return { liters: fuel, per100: (fuel / distance) * 100 };
}

interface ExternalTripPreviewInput {
  carrierType?: string | null;
  revenue?: string | number | null;
  externalFreightCost?: string | number | null;
  vatRate?: string | number | null;
  customerCommission?: string | number | null;
}

export interface ExternalTripFinancials {
  freightRevenue: number;
  recordedRevenue: number;
  externalFreightCost: number;
  grossProfit: number;
}

function computeExternalTripFinancials(trip: ExternalTripPreviewInput) {
  const revenue = Number(trip.revenue ?? 0);
  const externalFreightCost = Number(trip.externalFreightCost ?? 0);

  return computeTripTotals({
    legs: [],
    fuelMode: 'AUTO',
    fuelLitersOverride: null,
    fuelSupplementLiters: 0,
    fuelLoadedNorm: 0,
    fuelEmptyNorm: 0,
    fuelPerTripSupplement: 0,
    fuelUnitPrice: 0,
    fuelActualUnitPrice: null,
    isMountainRoute: false,
    mountainFixedAllowance: null,
    roadAllowanceBase: 0,
    tollsDiscount: 0,
    tollsAddition: 0,
    tollsStations: 0,
    tollPerStation: 0,
    hasReturnCargo: false,
    returnCargoBonus: 0,
    revenue,
    vatRate: Number(trip.vatRate ?? 0),
    customerCommission: Number(trip.customerCommission ?? 0),
    carrierType: 'EXTERNAL',
    externalFreightCost,
    driverSalary: 0,
    twoPointDeliveryBonus: 0,
    vehicleShiftAllowance: 0,
  });
}

export function getExternalTripFinancials(trip: ExternalTripPreviewInput): ExternalTripFinancials | null {
  if (trip.carrierType !== 'EXTERNAL') {
    return null;
  }

  const totals = computeExternalTripFinancials(trip);
  return {
    freightRevenue: totals.freightExVat,
    recordedRevenue: totals.recordedRevenue,
    externalFreightCost: totals.externalFreightExVat,
    grossProfit: totals.grossProfit,
  };
}

export function getExternalTripPreviewGrossProfit(trip: ExternalTripPreviewInput): number | null {
  if (!Number(trip.revenue ?? 0) || !Number(trip.externalFreightCost ?? 0)) {
    return null;
  }
  return getExternalTripFinancials(trip)?.grossProfit ?? null;
}

export function getTripDisplayGrossProfit(trip: TripDetail): number {
  const externalFinancials = getExternalTripFinancials(trip);
  if (externalFinancials) return externalFinancials.grossProfit;
  // An own-truck trip's profit is the recorded figure. A row inserted without
  // totals (gross_profit NULL) has none to show, so it falls back to the
  // display equation every neighbour prints: revenue − cost.
  if (trip.grossProfit != null) return Number(trip.grossProfit);
  return getTripDisplayRevenue(trip) - getTripDisplayTotalCost(trip);
}

export interface TripRevenueBasis {
  /** VAT-inclusive contract freight — what the customer is billed. */
  contract: number;
  /** VAT-exclusive freight — the figure `grossProfit` is recorded on. */
  freightExVat: number;
  /** Output VAT contained in `contract`. */
  vatAmount: number;
  /** Rate as a fraction (0.08 = 8%); 0 when the trip carries no VAT. */
  vatRate: number;
}

/**
 * Split a trip's freight into the three figures the money surfaces show.
 *
 * `trip.revenue` is the VAT-inclusive contract value while `trip.grossProfit`
 * is recorded on the VAT-exclusive freight, so a trip with 8% VAT printed
 * "Doanh thu 8.466.120 ₫", "Tổng chi phí 5.459.525 ₫" and "Lợi nhuận gộp
 * 2.379.475 ₫" — three figures that look 627.120 ₫ short of adding up (kanban
 * 101026203100). Splitting the contract value here lets every surface print the
 * revenue the profit is actually computed on, with the VAT and the contract
 * total beside it.
 *
 * Uses `computeExVatAmount` — the same rounding the backend stored the profit
 * with — so the displayed basis reconciles with the stored figure to the đồng.
 */
export function getTripRevenueBasis(
  trip: { revenue?: string | number | null; vatRate?: string | number | null },
): TripRevenueBasis {
  const contract = Number(trip.revenue ?? 0);
  const vatRate = Number(trip.vatRate ?? 0);
  const freightExVat = computeExVatAmount(contract, vatRate);
  return { contract, freightExVat, vatAmount: contract - freightExVat, vatRate };
}

/**
 * The revenue every money surface prints beside `getTripDisplayGrossProfit`:
 * freight ex-VAT after customer commission — the exact basis the stored profit
 * is recorded on (kanban 101026203100). The trip list used to print the raw
 * contract value here, so its "Doanh thu" looked 8% richer than the "LN gộp"
 * underneath it on a VAT trip.
 */
export function getTripDisplayRevenue(trip: ExternalTripPreviewInput): number {
  const externalFinancials = getExternalTripFinancials(trip);
  if (externalFinancials) return externalFinancials.recordedRevenue;
  return getTripRevenueBasis(trip).freightExVat - Number(trip.customerCommission ?? 0);
}

/**
 * Cost side of the display equation `revenue − cost = LN gộp`: own-truck cost
 * as recorded, hired-carrier freight ex-VAT (the AP figure stays visible via
 * the "gồm VAT" memo rows). Matches the cost the trip-detail page shows
 * (kanban 101026203100).
 */
export function getTripDisplayTotalCost(trip: TripDetail): number {
  const externalFinancials = getExternalTripFinancials(trip);
  if (externalFinancials) return externalFinancials.externalFreightCost;
  return Number(trip.totalCost ?? 0);
}

/** Biên LN on the display basis: `grossProfit / revenue`, both VAT-exclusive. */
export function getTripDisplayMarginPct(trip: TripDetail): number | null {
  const revenue = getTripDisplayRevenue(trip);
  if (revenue <= 0) return null;
  return (getTripDisplayGrossProfit(trip) / revenue) * 100;
}

export interface AncillaryTripCost {
  label: 'Lưu ca xe';
  amount: number;
}

/**
 * Keep the own-truck vehicle-shift cost visible outside the trip form.
 * Two-point delivery is included in totalRoadAllowance, so repeating it below
 * the total cost would make the list look as if it were charged twice.
 */
export function getAncillaryTripCostBreakdown(trip: Pick<TripDetail,
  'carrierType' | 'vehicleShiftAllowance'
>): AncillaryTripCost[] {
  if (trip.carrierType === 'EXTERNAL') return [];

  const vehicleShiftAllowance = Number(trip.vehicleShiftAllowance ?? 0);

  return [
    ...(vehicleShiftAllowance > 0
      ? [{ label: 'Lưu ca xe' as const, amount: vehicleShiftAllowance }]
      : []),
  ];
}

export interface MissingIndicator {
  icon: LucideIcon;
  label: string;
}

export function getMissingIndicators(trip: TripDetail, opts?: { includeRevenue?: boolean }): MissingIndicator[] {
  if (trip.status === TripStatus.CANCELED || trip.status === TripStatus.CREATED) return [];
  const includeRevenue = opts?.includeRevenue ?? true;
  const missing: MissingIndicator[] = [];
  const revenue = Number(trip.revenue ?? 0);
  if (includeRevenue && !revenue) missing.push({ icon: Banknote, label: 'Chưa nhập doanh thu' });
  // An external trip buys the truck and driver as one freight cost, so the
  // company supplies no fuel for it to declare.
  if (trip.carrierType !== 'EXTERNAL' && !Number(trip.fuelLiters ?? 0)) {
    missing.push({ icon: Fuel, label: 'Chưa khai báo dầu' });
  }
  return missing;
}

export type DataCompleteness = 'complete' | 'incomplete' | 'na';

const VIETNAM_DAY_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today's date in Vietnam as YYYY-MM-DD — the app's business day (servers run UTC). */
export function todayInVietnam(now: Date = new Date()): string {
  return VIETNAM_DAY_FORMAT.format(now);
}

/** True when the trip departs on the current Vietnamese day (kanban 20260921_1). */
export function isTripToday(departureDate: string | null | undefined, now: Date = new Date()): boolean {
  if (!departureDate) return false;
  return departureDate.slice(0, 10) === todayInVietnam(now);
}

/**
 * Fields the trip still needs, in Vietnamese labels (kanban 20260921_5).
 *
 * A CREATED plan is judged on its PLANNING fields only — the container/seal
 * numbers and a subcontracted plate arrive later by design (the driver enters
 * the container numbers, the partner assigns the truck), so they are not
 * "missing" while the plan is still open. From IN_TRANSIT onwards those same
 * fields plus the financial figures count as missing.
 *
 * The financial half is carrier-specific, matching the EXTERNAL branch of the
 * dashboard's missing-data count in
 * `backend/src/services/dashboard-stats.service.ts`: an external trip is
 * hired as a single freight cost, so it has no company fuel, no road allowance
 * and no trip salary to ask for. `getDataCompleteness` reads the same fields —
 * keep the two in step.
 *
 * "Lương chuyến" only fires when the trip has NO real wage data anywhere
 * (NEPO-31): the per-trip `driverSalary` figure is a cost allocation that is
 * auto-filled and often legitimately 0 while the actual wage record lives in
 * chấm công (`driver_work_days` TRIP_DAY rows, counted as `attendanceDayCount`).
 * Either source satisfies the check — see `hasTripWageData`.
 */
export function getMissingPlanFields(trip: TripDetail, opts?: { includeRevenue?: boolean }): string[] {
  if (trip.status === TripStatus.CANCELED) return [];
  const includeRevenue = opts?.includeRevenue ?? true;

  const containers = (trip as TripListRow).containers ?? [];
  const missing: string[] = [];
  if (!trip.customerId) missing.push('Khách hàng');
  if (!trip.routeId) missing.push('Tuyến');
  if (!trip.departureDate) missing.push('Ngày khởi hành');
  if (trip.carrierType === 'EXTERNAL') {
    if (!trip.externalCarrierId) missing.push('Đối tác điều xe');
    if (!Number(trip.externalFreightCost ?? 0)) missing.push('Giá cước thuê ngoài');
  } else {
    if (!trip.truckId) missing.push('Xe đầu kéo');
    if (!trip.driverId) missing.push('Lái xe');
  }
  if (!containers.some((c) => c.containerTypeId ?? c.containerTypeCode ?? c.containerTypeName)) {
    missing.push('Loại container');
  }
  if (trip.status === TripStatus.CREATED) return missing;

  if (trip.carrierType === 'EXTERNAL' && !(trip.externalPlateNumber ?? '').trim()) {
    missing.push('Biển số xe ngoài');
  }
  if (!containers.some((c) => (c.containerNumber ?? '').trim())) missing.push('Số container');
  if (includeRevenue && !Number(trip.revenue ?? 0)) missing.push('Doanh thu');
  if (trip.carrierType !== 'EXTERNAL') {
    if (!Number(trip.fuelLiters ?? 0)) missing.push('Dầu');
    if (!Number(trip.totalRoadAllowance ?? 0)) missing.push('Tiền đi đường');
    if (!hasTripWageData(trip)) missing.push('Lương chuyến');
  }
  return missing;
}

/**
 * Whether the trip has real wage data (NEPO-31): an entered/derived
 * `driverSalary`, or chấm công coverage for the trip (`attendanceDayCount`
 * TRIP_DAY rows — the source the salary module computes "Lương chuyến" from).
 * Flag "Thiếu tiền lương chuyến" only when BOTH are absent. Mirrored by the
 * missing-financials SQL in `backend/src/services/dashboard-stats.service.ts`.
 */
export function hasTripWageData(trip: TripDetail): boolean {
  return Number(trip.driverSalary ?? 0) > 0 || Number(trip.attendanceDayCount ?? 0) > 0;
}

/**
 * Row colour signal: are the numbers a trip owes the books all in?
 *
 * Same carrier split as `getMissingPlanFields` — an external trip counts as
 * complete once it has revenue and the freight cost it was hired for.
 * Salary counts as present via `hasTripWageData` (NEPO-31) — keep in step.
 */
export function getDataCompleteness(trip: TripDetail, opts?: { includeRevenue?: boolean }): DataCompleteness {
  if (trip.status === TripStatus.CREATED || trip.status === TripStatus.CANCELED) return 'na';
  const includeRevenue = opts?.includeRevenue ?? true;
  const revenueOk = !includeRevenue || Number(trip.revenue ?? 0) > 0;
  if (trip.carrierType === 'EXTERNAL') {
    return revenueOk && Number(trip.externalFreightCost ?? 0) > 0 ? 'complete' : 'incomplete';
  }
  const fuel = Number(trip.fuelLiters ?? 0);
  const road = Number(trip.totalRoadAllowance ?? 0);
  if (revenueOk && fuel > 0 && road > 0 && hasTripWageData(trip)) return 'complete';
  return 'incomplete';
}
