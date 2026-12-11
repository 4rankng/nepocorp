import type {
  TripStatus, FuelMode, LoadingType, Role, TxnType,
  SettlementMethod,
  TrailerType, TruckStatus, TrailerStatus, DriverStatus, CustomerStatus, PenaltyStatus,
  AdvanceRequestStatus, AdvanceSettlementStatus, ExpenseEntryStatus,
  TireStatus, TruckCapRole, VehicleComponent, VehicleScheduleKind, VehicleScheduleStatus,
  TripFlowType, FeeGroup, LotFeeStatus, TruckTransferCostKey, ShipmentDocType,
} from '../constants';

// ─── Config ──────────────────────────────────────────────────────────────────

export interface User {
  id: number;
  username: string;
  email: string;
  phone: string | null;
  fullName: string | null;
  passwordHash: string;
  role: Role;
  status: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}
export type UserPublic = Omit<User, 'passwordHash' | 'deletedAt'>;

export interface Driver {
  id: number;
  userId: number | null;
  name: string;
  phone: string | null;
  assignedTruckId: number | null;
  baseSalary: string | null;
  socialInsurance: string | null;
  status: DriverStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Customer {
  id: number;
  /** Legal/accounting name used on documents. */
  name: string;
  /** Operational label for dense grids (Sổ cái, Bảng số liệu). */
  shortName: string | null;
  taxCode: string | null;
  contactPerson: string | null;
  phone: string | null;
  contactInfo: string | null;
  creditLimit: string | null;
  status: CustomerStatus;
  isCarrier: boolean;
  debitNoteMode: 'MONTHLY' | 'PER_BATCH';
  debitNoteTemplateId?: number | null;
  linkedSupplierId: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Truck {
  id: number;
  licensePlate: string;
  trailerPlateNumber: string | null;
  trailerType: TrailerType | null;
  currentTrailerId: number | null;
  status: TruckStatus;
  // N5 / A12 + B4: user-keyed compliance/service dates (ISO 'YYYY-MM-DD' or null).
  nextInspectionDate: string | null;
  insuranceExpiryDate: string | null;
  // NEXT oil-service due date (legacy name). Set directly or computed by the
  // form from last-change + N months; only next-due is persisted.
  lastOilServiceDate: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

// ─── N5 / A12 + B4: vehicle compliance/service date alerts ───────────────────
// A non-null user-keyed date on a truck that computeVehicleAlerts evaluates.
export type VehicleAlertField =
  | 'nextInspectionDate'
  | 'insuranceExpiryDate'
  | 'lastOilServiceDate';

export type VehicleAlertStatus = 'overdue' | 'due' | 'ok';

export interface VehicleAlert {
  field: VehicleAlertField;
  /** Vietnamese display label for the date field. */
  label: string;
  /** ISO date string 'YYYY-MM-DD'. */
  date: string;
  /** Whole days from `today` until `date` (negative = past). */
  daysUntil: number;
  status: VehicleAlertStatus;
}

export interface Trailer {
  id: number;
  licensePlate: string;
  type: TrailerType;
  status: TrailerStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface VehicleSchedule {
  id: number;
  vehicleComponent: VehicleComponent;
  vehicleId: number;
  vehiclePlate: string;
  kind: VehicleScheduleKind;
  title: string;
  documentNumber: string | null;
  notes: string | null;
  dueAt: string;
  remindAt: string;
  status: VehicleScheduleStatus;
  isOverdue: boolean;
  completedAt: string | null;
  completedBy: number | null;
  cancelledAt: string | null;
  cancelledBy: number | null;
  createdAt: string;
  createdBy: number;
  updatedAt: string;
  updatedBy: number;
}

// ─── N1 — Tires ───────────────────────────────────────────────────────────
// A single tire tracked by its immutable `serial`. A tire mounts on a truck
// (truckId) OR a trailer (trailerId); both null = spare in stock. DISPOSED
// tires are retained for traceability. cost is VND (numeric(15,0) → string).
export interface Tire {
  id: number;
  serial: string;
  truckId: number | null;
  trailerId: number | null;
  position: string | null;
  size: string | null;
  installedAt: string | null;
  removedAt: string | null;
  supplierId: number | null;
  cost: string;
  purchasedAt: string | null;
  disposalDate: string | null;
  disposalReason: string | null;
  status: TireStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface TirePosition {
  id: number;
  name: string;
  sortOrder: number;
  status: 'ACTIVE' | 'INACTIVE';
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

/** One row of a bulk tire import (kanban 081026215220). */
export interface TireImportRow {
  serial: string;
  /** Biển số xe đầu kéo hoặc rơ-moóc; blank = lốp dự phòng (IN_STOCK). */
  plate?: string | null;
  position?: string | null;
  size?: string | null;
  installedAt?: string | null;
  purchasedAt?: string | null;
}

export interface TireImportRowResult {
  row: number;
  serial: string;
  status: 'created' | 'skipped' | 'error';
  message?: string;
}

export interface TireImportResult {
  total: number;
  created: number;
  skipped: number;
  errors: number;
  results: TireImportRowResult[];
}

// ─── NEPO-49 — Tyre board (Bảng theo dõi lốp) ──────────────────────────────
// One numbered slot of the 22-slot sheet, i.e. one data row of the
// accountant's Excel: nhãn hiệu / cỡ lốp / loại gai / số seri / model /
// ngày thay / ghi chú. All fields nullable = ô chưa có dữ liệu.
// Tuổi lốp is computed client-side from lastChangedAt (days → today).
export interface TyreBoardSlot {
  position: number;
  brand: string | null;
  size: string | null;
  treadType: string | null;
  serial: string | null;
  model: string | null;
  /** Ngày thay (YYYY-MM-DD) — inline entry or the "Thay lốp" flow. */
  lastChangedAt: string | null;
  note: string | null;
}

/** The whole sheet for one truck (đầu kéo), always exactly 22 slots, in order. */
export interface TyreBoard {
  truckId: number;
  truckPlate: string;
  slots: TyreBoardSlot[];
}

/** One "Thay lốp" history row: date, old serial → new serial, per slot. */
export interface TyreChangeRecord {
  id: number;
  truckId: number;
  position: number;
  oldSerial: string | null;
  newSerial: string | null;
  /** Local YYYY-MM-DD the user entered for the replacement. */
  changedAt: string;
  createdAt: string;
}

export interface Route {
  id: number;
  name: string;
  distanceKm: number | null;
  isMountain: boolean;
  fixedFuelAllowance: string | null;
  tollsStations: number | null;
  driverSalary: string | null;
  defaultLegs: Array<{ origin: string; destination: string; km: number; loadingType: 'HANG' | 'VO' }> | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CargoType {
  id: number;
  name: string;
  requiresPhotos: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface PricingTable {
  id: number;
  customerId: number;
  routeId: number;
  price: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface RoadAllowance {
  id: number;
  routeId: number;
  trailerType: TrailerType;
  baseAmount: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface FuelConfig {
  id: number;
  loadedNorm: string;
  emptyNorm: string;
  supplement: string;
  unitPrice: string;
  warningThreshold: string;
  criticalThreshold: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface RoadConfig {
  id: number;
  tollPerStation: string;
  returnCargoBonus: string;
  defaultDriverSalary: string;
  twoPointDeliveryBonus: string;
  vehicleShiftDefault: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppSetting {
  key: string;
  value: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyInfo {
  name: string;
  address: string;
  taxCode: string;
  representative: string;
  representativeTitle: string;
  bankAccount: string;
  bankName: string;
  phone: string;
  email: string;
  logoStorageKey: string | null;
  updatedAt?: string | null;
}

export interface FuelPriceHistory {
  id: number;
  unitPrice: string;
  effectiveDate: string;
  changedBy: number | null;
  note: string | null;
  createdAt: string;
}

export interface PenaltyReason {
  id: number;
  reasonText: string;
  defaultAmount: string;
  severity: 'low' | 'mid' | 'high';
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

// ─── Operations ──────────────────────────────────────────────────────────────

export interface Trip {
  id: number;
  customerId: number;
  customerReference: string | null;
  truckId: number;
  driverId: number;
  routeId: number;
  trailerId: number | null;
  trailerType: TrailerType | null;
  cargoTypeId: number;
  containerCount: number | null;
  status: TripStatus;
  departureDate: string;
  fuelMode: FuelMode;
  fuelLitersOverride: string | null;
  fuelSupplementLiters: string | null;
  fuelSupplementReason: string | null;
  fuelPriceApplied: string | null;
  fuelActualUnitPrice: string | null;
  fuelSupplierId: number | null;
  tollsDiscount: string;
  tollsAddition: string;
  tollsStations: number;
  hasReturnCargo: boolean;
  driverSalary: string | null;
  fuelLiters: string | null;
  totalFuelCost: string | null;
  totalRoadAllowance: string | null;
  roadAllowanceOverride: string | null;
  totalCost: string | null;
  revenue?: string | null;
  revenueEmptyReturn?: string | null;
  revenueCombine?: string | null;
  customerCommission?: string | null;
  tripWageDays: number | null;
  /** Days already recorded as chấm công (driver_work_days TRIP_DAY) for this
   *  trip (NEPO-31). Real wage coverage: the missing-figures check treats the
   *  trip as having salary data when this is > 0 even if `driverSalary` is 0. */
  attendanceDayCount?: number;
  twoPointDeliveryBonus: string;
  vehicleShiftAllowance: string;
  grossProfit?: string | null;
  tollCost: string | null;
  revenueOriginal?: string | null;
  revenueOverriddenBy?: number | null;
  revenueOverriddenAt?: string | null;
  photoUrls: string[] | null;
  notes: string | null;
  tripCode: string | null;
  version: number;
  createdBy: number | null;
  roadAllowanceBaseApplied: string | null;
  fuelLoadedNormApplied: string | null;
  fuelEmptyNormApplied: string | null;
  fuelFixedAllowanceApplied: string | null;
  fuelSupplementNormApplied: string | null;
  tollPerStationApplied: string | null;
  returnCargoBonusApplied: string | null;
  vatRate?: string;
  carrierType: 'OWN' | 'EXTERNAL';
  externalCarrierId: number | null;
  externalFreightCost: string | null;
  externalPlateNumber: string | null;
  externalDriverName: string | null;
  externalDriverPhone: string | null;
  fuelSupplier?: { id: number; name: string } | null;
  fuelAllocations?: TripFuelAllocation[];
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export type FuelPaymentMethod = 'CREDIT' | 'CASH';

export interface TripFuelAllocation {
  id: number;
  tripId: number;
  supplierId: number | null;
  supplierName: string;
  liters: string;
  /** Per-purchase pump price (VND/lít); null = priced with the trip's effective price. */
  unitPrice: string | null;
  paymentMethod: FuelPaymentMethod;
  createdAt: string;
  updatedAt: string;
}

export interface TripFuelAllocationInput {
  supplierId: number | null;
  liters: number;
  /** Optional per-purchase price; omit/null = use the trip's effective price. */
  unitPrice?: number | null;
  paymentMethod: FuelPaymentMethod;
}

export interface TripLeg {
  id: number;
  tripId: number;
  sequence: number;
  origin: string;
  destination: string;
  km: number;
  loadingType: LoadingType;
  calculatedLiters: string | null;
  polylinePath: string | null;
  /** Geocoded/route-derived coordinate of this leg's origin stop, so the map can
   *  place a numbered marker even when no captured route polyline exists.
   *  Null when the place could not be resolved (route endpoint or geocode). */
  originCoord?: { lat: number; lng: number } | null;
  /** Coordinate of this leg's destination stop (same resolution strategy). */
  destinationCoord?: { lat: number; lng: number } | null;
  createdAt: string;
  updatedAt: string;
}

// ─── Financials ──────────────────────────────────────────────────────────────

export interface LedgerEntry {
  id: number;
  timestamp: string;
  txnType: TxnType;
  txnId: number | null;
  receiptId: string | null;
  /** Receipt channel: 'BANK' (chuyển khoản) | 'CASH' (tiền mặt); null = legacy. */
  paymentMethod?: string | null;
  entityType: string;
  entityId: number;
  credit: string;
  debit: string;
  balance: string;
  note: string | null;
  createdAt: string;
  /** Voucher day (yyyy-mm-dd): trip departure for trip documents, receipt day
   * (= posted day) for payments. NEPO-979 — the chi tiết tab dates/sorts rows
   * by this, not the posting instant; null/absent = fall back to `timestamp`. */
  docDate?: string | null;
  routeName?: string | null;
  containerNumbers?: string[];
  tripId?: number | null;
  /** Public trip reference for display. Internal database ids must not be shown to users. */
  tripCode?: string | null;
  serviceFeeLabel?: string | null;
  fuelDetails?: {
    departureDate: string;
    truckPlate: string | null;
    routeName: string | null;
    liters: string | null;
    unitPrice: string | null;
    amount: string;
  } | null;
  expenseDetails?: {
    expenseDate: string;
    vehiclePlate: string;
    vehicleComponent: 'TRUCK' | 'TRAILER' | null;
    categoryName: string;
    amount: string;
  } | null;
}

export interface Penalty {
  id: number;
  driverId: number;
  tripId: number | null;
  reasonId: number | null;
  customReason: string | null;
  amount: string;
  date: string;
  status: PenaltyStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CapTableHistory {
  id: number;
  partnerName: string;
  contributionAmount: string;
  percentage?: string;
  effectiveDate: string;
  createdAt: string;
  updatedAt: string;
}

// F3 — per-vehicle ownership snapshot. Mirrors CapTableHistory but scoped to a
// truck; `percentage` is an explicit owner share (0–100) of that truck's profit.
// B2 — `role` labels the partner: INVESTOR (capital partner) or DRIVER
// (driver-contributor modeled as a per-truck profit participant by %).
export interface TruckCapEntry {
  id: number;
  truckId: number;
  partnerName: string;
  percentage: string;
  role: TruckCapRole;
  effectiveDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface Distribution {
  id: number;
  quarter: number;
  year: number;
  partnerName: string;
  amount: string;
  /** F3 — owning truck for per-vehicle distribution rows; NULL on legacy entity rows. */
  truckId?: number | null;
  createdAt: string;
  updatedAt: string;
}

// ─── Lái xe chung xe (co-investor driver) ───────────────────────────────────
// A DRIVER account linked to truck_cap_table rows ("dòng góp vốn") is a
// "lái xe chung xe": every driver right, plus read-only freight rates and
// expenses of the trucks it co-invests in. The links ARE the account type —
// no separate flag — so "thấy đúng xe mình góp" can never drift out of sync.

/** One truck_cap_table row linked to a login account (truck_cap_table.user_id). */
export interface UserCapLink {
  id: number;
  truckId: number;
  licensePlate: string;
  partnerName: string;
}

/** One linkable contribution group: a partner on one truck, all snapshot rows. */
export interface CapLinkGroup {
  /** Every truck_cap_table row id in the group (one per effectiveDate snapshot). */
  rowIds: number[];
  truckId: number;
  licensePlate: string;
  partnerName: string;
  role: TruckCapRole;
  /** Latest snapshot percentage (0–100) of this partner on this truck. */
  percentage: string;
  latestEffectiveDate: string;
  /** Account currently linked to the group, if any (null = linkable). */
  linkedUserId: number | null;
  /** Display name of the linked account (fullName || username), for conflict hints. */
  linkedUserName: string | null;
}

export interface CoInvestedTruck {
  truckId: number;
  licensePlate: string;
}

/**
 * Whitelisted freight-rate row for the co-investor driver's "Giá cước" screen.
 * Deliberately excludes cost/profit/salary columns — the co-investor sees the
 * cước of the trips its trucks ran and nothing else.
 */
export interface DriverTruckRateRow {
  id: number;
  tripCode: string | null;
  departureDate: string;
  status: string | null;
  routeName: string | null;
  truckPlate: string;
  /** VAT-inclusive contract value (trips.revenue), same basis as the trip form. */
  revenue: string | null;
  vatRate: string | null;
}

/**
 * Whitelisted expense row for the co-investor driver's "Chi phí" screen —
 * the truck's recorded company expenses (`expenses`, vehicleComponent='TRUCK').
 */
export interface DriverTruckExpenseRow {
  id: number;
  expenseDate: string;
  truckPlate: string;
  categoryName: string | null;
  supplierName: string | null;
  amount: string;
  paymentStatus: string;
  note: string | null;
}

export interface ManagementFee {
  id: number;
  month: number;
  year: number;
  amount: string;
  createdAt: string;
  updatedAt: string;
}

// ─── Audit ───────────────────────────────────────────────────────────────────

export interface AuditLog {
  id: number;
  timestamp: string;
  userId: number | null;
  message: string;
  entityType: string | null;
  entityId: number | null;
  payload: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

// ─── Notifications ──────────────────────────────────────────────────────────

export interface Notification {
  id: number;
  userId: number;
  type: string;
  title: string;
  message: string;
  relatedEntityType: string | null;
  relatedEntityId: number | null;
  isRead: boolean;
  createdAt: string;
}

/** A Web Push subscription delivered to the backend for storage. Mirrors the
 *  browser's `PushSubscription.toJSON()` shape (endpoint + encryption keys). */
export interface PushSubscriptionPayload {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  deviceType?: 'ios' | 'android' | 'web';
}

// ─── Vendor & Expense ───────────────────────────────────────────────────────────

export interface Supplier {
  id: number;
  /** Legal/accounting name. */
  name: string;
  /** Optional operational label, used where a concise name is needed. */
  shortName: string | null;
  contactPerson: string | null;
  phone: string | null;
  taxCode: string | null;
  note: string | null;
  status: string;
  linkedCustomerId: number | null;
  isFuelSupplier: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ExpenseCategory {
  id: number;
  name: string;
  isRenewable: boolean;
  reminderLeadDays: number;
  status: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Expense {
  id: number;
  expenseDate: string;
  supplierId: number;
  categoryId: number;
  truckId: number | null;
  vehicleComponent: 'TRUCK' | 'TRAILER' | null;
  amount: string;
  paymentStatus: string;
  validFrom: string | null;
  validTo: string | null;
  receiptId: string | null;
  note: string | null;
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ExpenseWithRefs extends Expense {
  supplier?: Supplier;
  category?: ExpenseCategory;
  truck?: { id: number; licensePlate: string };
  trailer?: { id: number; licensePlate: string; type: string };
}

export interface PayableSummary {
  supplier: Supplier;
  totalOutstanding: number;
  aging: {
    current: number;
    d30: number;
    d60: number;
    over90: number;
  };
  maxOverdueDays: number;
  /**
   * Origin of the payable row.
   * - 'vendor': a normal supplier (VENDOR ledger) — click-through goes to the
   *   supplier statement page.
   * - 'carrier': an external carrier (CARRIER ledger, with historical CUSTOMER
   *   rows projected for compatibility) — click-through goes to its payable
   *   statement, never the customer receivable workflow.
   * Undefined for legacy responses that did not distinguish the two.
   */
  kind?: 'vendor' | 'carrier';
}

/** Payables category filter — drives the server-side txnType/entityType scoping. */
export type PayablesCategory = 'fuel' | 'ancillary' | 'commission' | 'carrier';

export interface SupplierStatement {
  supplier: Pick<Supplier, 'id' | 'name' | 'phone' | 'contactPerson'>;
  ledgerRows: LedgerEntry[];
  totalOutstanding: number;
  agingBuckets: AgingBucket[];
  /** True when the vendor has any FUEL_EXPENSE ledger entry (all time). */
  hasFuelExpenses?: boolean;
  /** Date (yyyy-mm-dd) of the most recent ledger entry, regardless of period. */
  latestActivityDate?: string | null;
  /** Only present when the request was scoped to a date range. */
  periodSummary?: PeriodSummary;
  /**
   * Outstanding debt across the WHOLE ledger, independent of any date filter.
   *
   * `totalOutstanding` is derived from the date-filtered rows, so on a
   * period-scoped request it reports that period's net movement — not what the
   * counterparty actually owes. Summary headers must use this field instead.
   */
  currentTotalOutstanding?: number;
  /** Aging as of the period end; null when the request had no end date. */
  agingAsOfPeriodEnd?: AgingBucket[] | null;
}

/** One per-trip line of the supplier fuel statement (Bảng kê xăng dầu). */
export interface SupplierFuelStatementRow {
  tripId: number;
  tripCode: string | null;
  /** Ngày chuyến (departure) — the date the fuel was actually drawn. */
  departureDate: string | null;
  /** Ngày đăng — first/last posting date of the trip's fuel rows in the period. */
  firstPostedAt: string;
  lastPostedAt: string;
  licensePlate: string | null;
  routeName: string | null;
  liters: number | null;
  /** Derived: amount ÷ liters — keeps Đơn giá × Lít ≡ Thành tiền consistent. */
  unitPrice: number | null;
  /** Net amount (FUEL_EXPENSE credits − UNLOCK_REVERSAL debits) for the trip. */
  amount: number;
  hadReversal: boolean;
}

/**
 * A trip that drew fuel inside the period but was never attributed to any
 * supplier, so its cost never reached a payable ledger.
 *
 * These are invisible to every fuel statement by construction — the statement
 * is built FROM ledger rows, and a trip with no supplier posts none. Surfacing
 * them is the only way the accountant learns a delivery is missing.
 */
export interface SupplierFuelStatementUnassignedTrip {
  tripId: number;
  tripCode: string | null;
  departureDate: string | null;
  licensePlate: string | null;
  routeName: string | null;
  liters: number | null;
  totalFuelCost: number | null;
}

export interface SupplierFuelStatement {
  supplier: Pick<Supplier, 'id' | 'name' | 'phone' | 'contactPerson'>;
  dateFrom: string | null;
  dateTo: string | null;
  openingBalance: number;
  closingBalance: number;
  /** Net fuel movement in the period (Σ credits − Σ debits of fuel rows). */
  fuelNet: number;
  /** Non-fuel debits in the period (payments, adjustments) — reduce the debt. */
  otherDebits: number;
  /** Non-fuel credits in the period (misc payables) — increase the debt. */
  otherCredits: number;
  /**
   * Main detail table — grouped by trip, filtered on the trip's DEPARTURE date.
   * This is the basis the fuel supplier bills on, so it is the one the
   * accountant reconciles against.
   */
  rows: SupplierFuelStatementRow[];
  /** Same grouping, filtered on POSTING date — kept for the variance block. */
  postingRows: SupplierFuelStatementRow[];
  /** = fuelNet. Σ of the Thành tiền column of `postingRows`. */
  totalAmount: number;
  /** Σ of the Thành tiền column of `rows` (departure basis). */
  departureTotalAmount: number;
  /** fuelNet − departureTotalAmount: fuel drawn in one month, posted in another. */
  crossingMonthAmount: number;
  totalLiters: number | null;
  /** Trips in the period with fuel but no supplier — absent from this statement. */
  unassignedTrips: SupplierFuelStatementUnassignedTrip[];
  /** Net fuel per trip-departure month (all postings, any date) for trips
   *  departing inside the period — the reconciliation against the supplier's
   *  delivery-month invoice. */
  tripMonthTotals: Array<{ tripMonth: string; amount: number }>;
}

export interface RenewalReminder {
  id: number;
  expenseId: number;
  categoryId: number;
  categoryName: string;
  truckId: number | null;
  truckPlate: string | null;
  validTo: string;
  reminderLeadDays: number;
  daysRemaining: number;
}

export interface VendorPaymentRequest {
  supplierId: number;
  receiptId: string;
  amount: number;
  date: string;
  confirmOverpay?: boolean;
}

// ─── Forwarder catalogs ──────────────────────────────────────────────────────────

export interface ContainerType {
  id: number;
  code: string;   // e.g. "20DC", "40HC"
  name: string;   // e.g. "20'DC", "40'HC"
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface SealType {
  id: number;
  name: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Port {
  id: number;
  name: string;
  code: string | null;
  address: string | null;
  city: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

// ─── Forwarder ────────────────────────────────────────────────────────────────────

export interface TripContainerSeal {
  id: number;
  tripContainerId: number;
  sealNumber: string;
  sealType: string | null;
  notes: string | null;
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
}

/** Per-container photo (storage-key + type), grouped under each container. */
export interface TripContainerPhoto {
  id: number;
  type: 'CONTAINER' | 'SEAL';
  storageKey: string;
  uploadedAt: string;
}

export interface TripContainer {
  id: number;
  tripId: number;
  containerTypeId: number | null;
  containerTypeName: string | null; // joined display name
  containerNumber: string | null;
  sealNumber: string | null;
  cargoWeightKg: number | null;
  notes: string | null;
  createdBy: number;
  createdAt: string;
  /** Phase 2: per-container seals (newest-first by id). The legacy
   *  `sealNumber` field is kept as the "primary" seal (first child row)
   *  for back-compat with older clients. */
  seals?: TripContainerSeal[];
  /** Phase 2: photos explicitly linked to this container via
   *  trip_photos.trip_container_id. Photos with null container_id remain
   *  trip-level (surfaced separately in the response, not here). */
  photos?: TripContainerPhoto[];
}

export interface TripExpense {
  id: number;
  tripId: number;
  forwarderId: number | null;
  expenseType: string;
  buyAmount: string;
  sellAmount?: string;
  settlementMethod: 'COMPANY_DIRECT' | 'FORWARDER_ADVANCE';
  supplierId: number | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  declarationNumber: string | null;
  containerNumber: string | null;
  tripContainerId: number | null;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  note: string | null;
  createdAt: string;
  updatedAt: string;
  /** NEPO-72 — documentNumber of the live issued Báo nợ holding this fee; set ⇒ the fee is frozen (NEPO-69) and Sửa/Xóa are blocked. */
  issuedDebitNoteNumber?: string | null;
}

export interface TripExpenseCompletionScope {
  tripId: number;
  tripContainerId: number | null;
  status: ExpenseEntryStatus;
  completedBy: number | null;
  completedAt: string | null;
  completedByName?: string | null;
}

export interface TripExpenseWithRefs extends TripExpense {
  forwarderName?: string | null;
  tripCode?: string | null;
}

export interface AdvanceRequest {
  id: number;
  requesterId: number;
  amount: string;
  reason: string;
  status: AdvanceRequestStatus;
  approvedBy: number | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface AdvanceRequestWithRefs extends AdvanceRequest {
  requesterName?: string | null;
  approverName?: string | null;
  /** Non-rejected phiếu hoàn ứng currently consuming this request; deletion is blocked while set. */
  activeSettlementId?: number | null;
}

export interface AdvanceSettlement {
  id: number;
  code: string;
  forwarderId: number;
  totalExpenseAmount: string;
  refundAmount: string;
  reimbursementAmount: string;
  status: AdvanceSettlementStatus;
  checkedBy: number | null;
  checkedAt: string | null;
  approvedBy: number | null;
  approvedAt: string | null;
  note: string | null;
  createdAt: string;
}

export interface AdvanceSettlementWithRefs extends AdvanceSettlement {
  forwarderName?: string | null;
  checkerName?: string | null;
  approverName?: string | null;
  opsCompletion?: {
    tripCount: number;
    completedGroupCount: number;
    totalGroupCount: number;
    trips: Array<{
      tripId: number;
      tripCode?: string | null;
      departureDate?: string | null;
      completedGroupCount: number;
      totalGroupCount: number;
      groups: Array<{
        tripContainerId: number | null;
        containerNumber?: string | null;
        expenseCount: number;
        status: ExpenseEntryStatus;
      }>;
    }>;
  };
  linkedRequests?: AdvanceRequest[];
  linkedExpenses?: Array<TripExpense & {
    tripCode?: string | null;
    departureDate?: string | null;
    customerName?: string | null;
    routeName?: string | null;
    tripContainerCount?: number | null;
    expenseTypeName?: string | null;
    submittedBuyAmount?: string | null;
    submittedSellAmount?: string | null;
    adjustmentReason?: string | null;
    adjustedAt?: string | null;
    adjustedByName?: string | null;
  }>;
}

/** Trip detail projection returned by the forwarder GET /trips/:id endpoint. */
export interface ForwarderTripDetail {
  id: number;
  tripCode: string | null;
  departureDate: string;
  status: TripStatus;
  routeName: string | null;
  truckPlate: string | null;
  /** Assigned driver — null until phân công. The portal assigns it while the trip is CREATED (kanban 101026005000). */
  driverId: number | null;
  driverName: string | null;
  customerName: string | null;
  customerReference: string | null;
  containerCount: number | null;
  cargoTypeName: string | null;
  notes: string | null;
  /** Manager-authored contact + delivery guidance. null when no row exists. */
  instructions: TripInstruction | null;
  legs: TripLeg[];
  containers: Array<{
    id: number;
    tripId: number;
    containerTypeId: number | null;
    containerTypeName: string | null;
    containerNumber: string | null;
    sealNumber: string | null;
    notes: string | null;
    createdBy: number;
    createdAt: string;
  }>;
  completionScopes: TripExpenseCompletionScope[];
  completionProgress: { completed: number; total: number };
  expenses: Array<{
    id: number;
    tripId: number;
    forwarderId: number | null;
    expenseType: string;
    buyAmount: string;
  /** Omitted on forwarder portal responses (OPS does not view customer selling prices). */
  sellAmount?: string;
    settlementMethod: string;
    supplierId: number | null;
    supplierName: string | null;
    containerNumber: string | null;
    tripContainerId: number | null;
    activeSettlementId: number | null;
    canEdit: boolean;
    invoiceNumber: string | null;
    invoiceDate: string | null;
    declarationNumber: string | null;
    approvalStatus: string;
    note: string | null;
    createdAt: string;
    forwarderName: string | null;
  }>;
}

/** Trip expense as returned by forwarder unlinked-expenses and financial advance-settlements endpoints. */
export interface TripExpenseWithSupplier extends TripExpense {
  supplierName?: string | null;
  forwarderName?: string | null;
  tripCode?: string | null;
  departureDate?: string | null;
  truckPlate?: string | null;
  containerNumbers?: string | null;
  completionStatus?: ExpenseEntryStatus;
  completionProgress?: { completed: number; total: number };
}

// ─── API types ───────────────────────────────────────────────────────────────

/**
 * Manager-authored contact + free-text guidance for a trip (N2 / B1.3).
 * One row per trip. Manager writes via TripEdit; driver reads read-only via
 * DriverTripDetailPage. `instructions` is null when no row exists yet.
 */
export interface TripInstruction {
  id: number;
  tripId: number;
  contactName: string | null;
  contactPhone: string | null;
  notes: string | null;
  updatedAt: string;
}

/** A real GPS waypoint from the truck's Bách Khoa stop report — used to place
 *  numbered map markers at actual driven stop coordinates. */
export interface GpsStop {
  lat: number;
  lng: number;
  address?: string | null;
  startTime?: string | null;
}

export interface TripDetail extends Trip {
  legs: TripLeg[];
  driver?: Driver;
  truck?: Truck;
  trailer?: Trailer;
  route?: Route;
  customer?: Customer;
  cargoType?: CargoType;
  /** NEPO-61 — lô biển this trip belongs to (null = road/water trip, no lô). */
  shipmentId?: number | null;
  shipmentCode?: string | null;
  fuelSupplier?: { id: number; name: string } | null;
  instructions?: TripInstruction | null;
  /** The vehicle's full real GPS trail (Bách Khoa), captured at completion.
   *  The complete driven path — drawn on the trip map as the real route.
   *  `stops` are the truck's ordered significant stops (real GPS waypoints) so
   *  the map can render numbered markers at every real stop 1..N. */
  gpsTrail?: { encodedPolyline: string; distanceKm: number; pointCount: number; stops: GpsStop[] } | null;
}

export interface CreateTripRequest {
  customerId: number;
  routeId: number;
  truckId?: number | null;
  driverId?: number | null;
  cargoTypeId: number;
  departureDate: string;
  /** NEPO-61 — optional lô link at creation (validated server-side). */
  shipmentId?: number | null;
  customerReference?: string;
  containerCount?: number;
  containerTypeId: number;
  fuelMode?: FuelMode;
  fuelSupplierId?: number | null;
  vatRate?: number;
  carrierType?: 'OWN' | 'EXTERNAL';
  externalCarrierId?: number | null;
  externalFreightCost?: number | null;
  externalPlateNumber?: string | null;
  externalDriverName?: string | null;
  externalDriverPhone?: string | null;
}

// ─── Shipment / Lô hàng (NEPO-61) ────────────────────────────────────────────
/** Sea-freight shipment master — the parent object (lô) that sea booking info,
 *  customs declaration, uploaded documents (B/L, C/O, kiểm dịch, hun trùng),
 *  manual costs (chi phí), truck trips (chuyến) and debit notes (giấy báo nợ)
 *  hang off. Auto code [Mã KH][Năm][STT], e.g. MCT26026. */
export interface Shipment {
  id: number;
  shipmentCode: string;
  customerId: number;
  /** NEPO-62 — Hàng Xuất / Hàng Nhập: decides the per-lot debit-note fee order. */
  flowType: TripFlowType | null;
  deletedAt?: string | null;
  /** Denormalized for list rows (server-side join). */
  customerName?: string | null;
  customerShortName?: string | null;
  shippingLine: string | null;
  bookingNo: string | null;
  blNo: string | null;
  vesselVoyage: string | null;
  pol: string | null;
  pod: string | null;
  /** Local YYYY-MM-DD dates. */
  etd: string | null;
  eta: string | null;
  cutoffDate: string | null;
  /** Free-form "số cont / seal" list as entered on the booking. */
  containerSeals: string | null;
  customsDeclarationNo: string | null;
  customsDeclarationDate: string | null;
  notes: string | null;
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShipmentDocument {
  id: number;
  shipmentId: number;
  docType: ShipmentDocType;
  fileName: string;
  storageKey: string;
  mimeType: string | null;
  fileSize: number | null;
  note: string | null;
  uploadedBy: number | null;
  createdAt: string;
}

export interface ShipmentCost {
  id: number;
  shipmentId: number;
  costType: FeeGroup;             // six register groups (NEPO-62)
  // NEPO-62 — per-row economics. direction splits Thu khách vs Trả NCC;
  // serviceMode splits Dịch vụ vs Nộp hộ. VND amount is the integer source of
  // truth; USD rows keep fxAmount + exchangeRate and the server derives VND.
  direction: 'CUSTOMER' | 'SUPPLIER';
  serviceMode: 'SERVICE' | 'ADVANCE';
  description: string;
  currency: 'VND' | 'USD';
  fxAmount: string | null;        // original USD amount
  exchangeRate: string | null;
  amount: number;                 // VND integer
  vatRate: string;                // e.g. '0.080'
  awaitingInvoice: boolean;       // Chờ hóa đơn — blank amount on the note
  /** Local YYYY-MM-DD. */
  incurredDate: string;
  note: string | null;
  /** Phải trả attribution — NCC mà dòng Trả NCC này đang nợ (đối soát). */
  supplierId: number | null;
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
}

/** Lô profit — revenue (Σ giấy báo nợ stamped onto the lô) minus the manual
 *  supplier-side costs (Σ direction=SUPPLIER, awaiting-invoice rows excluded —
 *  they print amount-less on the note) minus the auto-flowing running cost
 *  (totalCost / externalFreightCost) of linked truck trips. */
export interface ShipmentProfitSummary {
  revenueInclVat: number;
  collectTotal: number;
  payTotal: number;
  tripCosts: number;
  profit: number;
  linkedTripCount: number;
  billingDocumentCount: number;
}

/** Operational cost totals on a shipment (safe for OPS roles that cannot view revenue/profit). */
export interface ShipmentCostSummary {
  payTotal: number;
  tripCosts: number;
  linkedTripCount: number;
}

/** Truck trip attached to a lô (shipment detail payload row, money as VND integers). */
export interface ShipmentTripRow {
  id: number;
  tripCode: string | null;
  status: string;
  departureDate: string;
  plate: string | null;
  totalCost: number | null;
  revenue?: number | null;
  grossProfit?: number | null;
  carrierType: string;
}

/** Giấy báo nợ row listed on the shipment detail (numbers are VND integers). */
export interface ShipmentBillingDocSummary {
  id: number;
  type: string;
  entityType: string;
  entityId: number;
  entityName: string | null;
  rangeFrom: string;
  rangeTo: string;
  totalInclVat: number;
  // NEPO-62 — chain fields: documentNumber identifies the main note, a
  // supplement carries parentDocumentId + '-BS01' suffix, issuedAt freezes it.
  documentNumber?: string | null;
  parentDocumentId?: number | null;
  issuedAt?: string | null;
  note: string | null;
  createdAt: string;
}

/** Full shipment detail payload (GET /api/shipments/:id). */
export interface ShipmentDetail extends Shipment {
  documents: ShipmentDocument[];
  costs: ShipmentCost[];
  /** Present for financial roles (ADMIN/MANAGER/ACCOUNTANT); omitted for OPS. */
  profit?: ShipmentProfitSummary;
  /** Operational cost totals (Chi trả NCC, Chi chạy xe, số chuyến). */
  costSummary?: ShipmentCostSummary;
  billingDocuments: ShipmentBillingDocSummary[];
  trips: ShipmentTripRow[];
}

/** NEPO-63 — một dòng của Báo cáo Lợi nhuận theo Lô:
 *  Lợi nhuận = Tổng Thu − Tổng Chi Trả NCC − Tổng Chi Chạy Xe.
 *  Phí nộp hộ chi chỉ dùng để đối soát (đã nằm trong Chi Trả NCC), không trừ lần hai. */
export interface ShipmentProfitReportRow {
  shipmentId: number;
  shipmentCode: string;
  customerName: string | null;
  linkedTripCount: number;
  /** Σ Giấy báo nợ của lô (chính + phụ lục, VND). */
  revenueInclVat: number;
  /** Tổng Chi Trả NCC: cước xe ngoài + chi hộ mua (tripExpenses APPROVED) + shipmentCosts chiều trả NCC. */
  supplierCosts: number;
  /** Tổng Chi Chạy Xe: totalCost các chuyến xe nhà. */
  tripRunningCosts: number;
  /** Phí nộp hộ chi — đã nằm trong supplierCosts, chỉ hiển thị để đối soát. */
  passportFeeMemo: number;
  /** Phí nộp hộ hãng tàu (LINE_ADVANCE) — không vào Chi Trả NCC cũng không
   *  vào lợi nhuận, chỉ hiển thị để đối soát (NEPO-68). */
  lineAdvanceMemo: number;
  profit: number;
  billingDocumentCount: number;
  /** Chưa có Giấy báo nợ nào (thu chưa phát hành). */
  unbilled: boolean;
}

export interface ShipmentProfitReport {
  month: number;
  year: number;
  periodFrom: string;
  periodTo: string;
  rows: ShipmentProfitReportRow[];
  totals: {
    revenueInclVat: number;
    supplierCosts: number;
    tripRunningCosts: number;
    passportFeeMemo: number;
    lineAdvanceMemo: number;
    profit: number;
  };
}

export interface TripLegInput {
  sequence: number;
  origin: string;
  destination: string;
  km: number;
  loadingType: LoadingType;
}

export interface UpdateTripFiguresRequest {
  /** Optional: a figures-only update may omit the legs and keep the stored ones
   *  (quick edit of a trip created without route legs — kanban 20260921_3). */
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
  customerCommission?: number;
  tripWageDays?: number;
  twoPointDeliveryBonus?: number;
  vehicleShiftAllowance?: number;
  notes?: string;
  photoUrls?: string[];
  version?: number;
  routeId?: number;
  vatRate?: number;
  carrierType?: 'OWN' | 'EXTERNAL';
  externalCarrierId?: number;
  externalFreightCost?: number;
  externalPlateNumber?: string;
  externalDriverName?: string;
  externalDriverPhone?: string;
}

export type BulkTripFiguresMode = 'pre-departure' | 'actuals';

export interface BulkUpdateTripFiguresRequest {
  updates: Array<{
    tripId: number;
    mode?: BulkTripFiguresMode;
    figures: UpdateTripFiguresRequest;
  }>;
}

export interface BulkUpdateTripFiguresResult {
  tripId: number;
  ok: boolean;
  trip?: Trip;
  error?: string;
}

export interface BulkUpdateTripFiguresResponse {
  results: BulkUpdateTripFiguresResult[];
  updated: number;
  failed: number;
}

export interface CreatePaymentRequest {
  customerId: number;
  receiptId: string;
  payments: { tripId: number; amount: number }[];
}

export interface CreatePenaltyRequest {
  driverId: number;
  tripId?: number;
  reasonId?: number;
  customReason?: string;
  amount: number;
  date: string;
}

export interface CreateAdjustmentRequest {
  tripId: number;
  amount: number;
  note: string;
  signedAgreementRef: string;
}

export interface LoginResponse {
  token: string;
  user: UserPublic;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Cửa sổ ngày khởi hành [from, to] gồm 2 đầu (YYYY-MM-DD) của lợi nhuận gộp tạm tính. */
export interface ProvisionalProfitWindow {
  /** Mùng 1 của tháng đang xem. */
  from: string;
  /** Hôm nay với tháng hiện tại; ngày cuối tháng với tháng đã qua. */
  to: string;
}

/**
 * Tổng lợi nhuận gộp tạm tính từ đầu tháng đến hiện tại, tính theo ngày
 * chuyến (ngày khởi hành): doanh thu ghi nhận − chi phí của mọi chuyến chưa
 * hủy trong cửa sổ, kể cả chuyến chưa chốt. "Tạm tính" vì số chưa quyết toán
 * cuối kỳ.
 */
export interface ProvisionalGrossProfitSummary {
  /** Null khi xem tháng tương lai — chưa có ngày nào để cộng. */
  window: ProvisionalProfitWindow | null;
  /** Σ doanh thu ghi nhận (cước chưa VAT trừ hoa hồng khách hàng). */
  revenue: number;
  /** Σ chi phí chuyến: xe nhà là chi phí chạy xe, xe ngoài là cước thuê chưa VAT. */
  costs: number;
  /** revenue − costs. */
  profit: number;
  /** Số chuyến được cộng. */
  tripCount: number;
}


export interface DashboardStats {
  revenue: number;
  costs: number;
  grossProfit: number;
  /**
   * The rest of the P&L KPI set for the same period, copied from the same
   * getPnlReport() snapshot /reports/pnl serves, so the two sources can never
   * render different KPI figures for one period (kanban 101026003200).
   * Optional because payloads cached before this field existed lack it.
   */
  netProfit?: number;
  otherIncome?: number;
  companyExpenses?: number;
  tripCount: number;
  /** Count of LOCKED trips — the subset whose revenue/costs contribute to the KPIs. */
  lockedTrips?: number;
  completedTrips: number;
  inTransitTrips: number;
  /** In-transit trips on our own trucks (the utilization numerator). */
  inTransitInternalTrips?: number;
  /** In-transit trips subcontracted to partner carriers. */
  inTransitExternalTrips?: number;
  totalTrucks?: number;
  totalDrivers?: number;
  fleetStatus?: Record<string, number>;
  topOverdueCustomer?: { name: string; balance: number; days: number } | null;
  topShareholder?: { name: string; percentage: number } | null;
  decisionItems?: DashboardDecisionItem[];
  /**
   * NEPO-63 — operational strip: hôm-nay shipments/trips/debt signals.
   * Optional so cached payloads from before this field existed keep rendering.
   */
  opsToday?: OpsToday;
  /**
   * Tổng lợi nhuận gộp tạm tính từ đầu tháng đến hiện tại, theo ngày khởi
   * hành. Optional: payload cache từ trước khi có trường này chưa mang nó.
   */
  provisionalGrossProfit?: ProvisionalGrossProfitSummary;
}

/** One shipment alert row for the dashboard's operational strip. */
export interface ShipmentOpsAlert {
  id: number;
  shipmentCode: string;
  customerName: string | null;
  /** Ngày cắt máng (YYYY-MM-DD), null = chưa set. */
  cutoffDate: string | null;
  /** cutoffDate − hôm nay (âm = đã qua cắt máng). Null khi chưa có ngày cắt. */
  daysUntilCutoff: number | null;
  linkedTripCount: number;
  documentCount: number;
}

/** NEPO-63 dashboard strip — 4 khối vận hành. */
export interface OpsToday {
  /** Chuyến xuất phát hôm nay (loại trừ đã hủy). */
  tripsToday: number;
  /** Lô sắp cắt máng (trong hạn cảnh báo) hoặc đã quá ngày cắt mà chưa đủ chứng từ. */
  shipmentsNearingCutoff: ShipmentOpsAlert[];
  /** Lô thiếu chứng từ (chưa có bất kỳ chứng từ nào được upload). */
  shipmentsMissingDocs: ShipmentOpsAlert[];
  /** Công nợ quá hạn: số tiền (VND) + số khách còn nợ quá hạn. */
  overdueDebt: { amount: number; customers: number };
}

export type DashboardDecisionSeverity = 'critical' | 'warning' | 'info' | 'success';

export type DashboardDecisionKind =
  | 'receivables'
  | 'dispatch'
  | 'renewal'
  | 'fuel'
  | 'trip-lock'
  | 'trip-data'
  | 'profit-close'
  | 'all-clear';

export interface DashboardDecisionItem {
  id: string;
  kind: DashboardDecisionKind;
  severity: DashboardDecisionSeverity;
  title: string;
  subtitle: string;
  actionLabel?: string;
  route?: string;
  priority: number;
}

/** Parse a threshold value safely — returns fallback for NaN/null/undefined */
export function parseThreshold(raw: string | number | null | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export interface AgingBucket {
  range: string;
  amount: number;
}

/**
 * Period summary for the AR/AP detail pages' period filter.
 *
 * Sign convention (mirrors LedgerService.postEntry):
 *   - CUSTOMER (AR): outstanding balance grows with debits, shrinks with credits.
 *     `periodActivity = debitTotal − creditTotal`.
 *   - VENDOR  (AP): outstanding balance grows with credits, shrinks with debits.
 *     `periodActivity = creditTotal − debitTotal`.
 *
 * `openingBalance` is read from the stored `balance` column of the ledger row
 * with the largest `id` strictly before `dateFrom` (0 if none). `closingBalance
 * = openingBalance + periodActivity`.
 *
 * On the wire this field is OMITTED from `CustomerStatement` /
 * `SupplierStatement` when no period filter is active (the backend returns
 * `null` and the caller omits it). Frontend consumers should treat `undefined`
 * as "no period filter — render the all-time total / loading state" and never
 * expect a present-but-null-valued object.
 */
export interface PeriodSummary {
  openingBalance: number;
  closingBalance: number;
  periodActivity: number;
  debitTotal: number;
  creditTotal: number;
  dateFrom: string | null;
  dateTo: string | null;
}

export interface UnpaidTrip {
  tripId: number;
  date: string;
  outstanding: number;
  note: string;
}

/**
 * One line of the customer 'Sổ chi tiết công nợ' (NEPO-46, MISA-style
 * 'Sổ chi tiết thanh toán với người mua'): ngày ghi sổ | số hiệu | ngày
 * chứng từ | diễn giải | phát sinh nợ | phát sinh có | dư cuối cộng dồn.
 *
 * A PAYMENT_RECEIVED bank receipt is ONE line even though the ledger stores
 * it as several per-trip FIFO rows — the accountant must read 'KH trả X ₫
 * ngày dd/mm' as a single aggregate document, not per-trip allocations.
 */
export interface StatementLine {
  /** Representative ledger row id (first row of a grouped payment). */
  id: number;
  /** 'payment' lines carry the THÀNH TOÁN badge; 'transaction' = chuyến / chi hộ / điều chỉnh. */
  kind: 'transaction' | 'payment';
  /** 'YYYY-MM' posted-month group key. */
  month: string;
  /** Ngày ghi sổ (yyyy-mm-dd) — ledger posting date. */
  postedDate: string;
  /** Ngày chứng từ (yyyy-mm-dd) — trip departure date; null when the line has no trip document. */
  docDate: string | null;
  /** Số hiệu chứng từ — trip code, or payment receipt id. */
  docNo: string | null;
  /** Diễn giải — payment lines read 'KH trả X ₫ ngày dd/mm'. */
  description: string;
  /** TK đối ứng — '1121' chuyển khoản, '1111' tiền mặt, '5111' doanh thu/chi hộ; null hiển thị '—'. */
  counterAccount: string | null;
  /** Phát sinh nợ — integer VND. */
  debit: number;
  /** Phát sinh có — integer VND. */
  credit: number;
  /** Dư cuối cộng dồn sau dòng này — integer VND; negative = khách trả trước. */
  balance: number;
  txnType: TxnType;
  tripId: number | null;
  routeName?: string | null;
  containerNumbers?: string[];
  /** Payment lines only: ledger rows folded into this aggregate document. */
  rowCount?: number;
}

/** Tổng kết kỳ derived from the displayed sổ chi tiết lines (integer VND). */
export interface StatementPeriodTotals {
  openingBalance: number;
  debitTotal: number;
  creditTotal: number;
  closingBalance: number;
}

/** NEPO-47 — một dòng nghiệp vụ dưới một chứng từ (integer VND). */
export interface StatementVoucherLine {
  description: string;
  debit: number;
  credit: number;
  /** TK Đ.ỨNG (mẫu Fast) — mã đối ứng của dòng, từ StatementLine.counterAccount; null = không có mã cố định, ô hiển thị trống. */
  contraAccount?: string | null;
}

/** NEPO-47 — Fast 'SỔ CHI TIẾT CÔNG NỢ': một STT cho cả chứng từ, nhiều
 * dòng nghiệp vụ dưới cùng một STT (vd cước vận chuyển + chi hộ của cùng
 * một chuyến, hoặc 2 dòng Nợ/Có của cùng phiếu). */
export interface StatementVoucher {
  /** Số thứ tự chứng từ, bắt đầu từ 1 theo thứ tự ngày ghi sổ. */
  stt: number;
  /** 'payment' = phiếu thu (hiện nổi bản 'KH trả X ₫'); 'transaction' = chuyến/chi hộ/điều chỉnh. */
  kind: 'transaction' | 'payment';
  /** Ngày chứng từ (yyyy-mm-dd) — ngày đi chuyến; null khi không có (fallback ngày ghi sổ). */
  docDate: string | null;
  /** Số chứng từ — mã chuyến, mã phiếu thu; null hiển thị '—'. */
  docNo: string | null;
  lines: StatementVoucherLine[];
  debit: number;
  credit: number;
}

/** Số dư Nợ/Có (Fast hiển thị 2 ô — dương là Nợ, âm là Có; chỉ một ô có số). */
export interface StatementBalancePair {
  /** Dư Nợ (khách còn nợ) — integer VND, 0 khi số dư là Có. */
  debit: number;
  /** Dư Có (khách trả trước) — integer VND, 0 khi số dư là Nợ. */
  credit: number;
}

/** NEPO-47 — payload SỔ CHI TIẾT CÔNG NỢ mẫu Fast: dư đầu kỳ 2 ô Nợ|Có,
 * bảng chứng từ theo STT, tổng phát sinh kỳ và dư cuối kỳ 2 ô Nợ|Có.
 * Derived presentationally từ statementLines/statementTotals — grouping
 * không đổi tiền: Σ voucher nợ = debitTotal, Σ voucher có = creditTotal,
 * closing = opening (dùng totals.openingBalance) + Σnợ − Σcó. */
export interface FastStatementDetail {
  opening: StatementBalancePair;
  vouchers: StatementVoucher[];
  totals: StatementPeriodTotals;
  closing: StatementBalancePair;
}

export interface CustomerStatement {
  customer: Pick<Customer, 'id' | 'name' | 'contactInfo' | 'isCarrier'> & { taxCode?: string | null; debitNoteMode?: string | null };
  ledgerRows: LedgerEntry[];
  agingBuckets: AgingBucket[];
  totalOutstanding: number;
  unpaidTrips: UnpaidTrip[];
  /** Date (yyyy-mm-dd) of the most recent ledger entry, regardless of period. */
  latestActivityDate?: string | null;
  /** Only present when the request was scoped to a date range. */
  periodSummary?: PeriodSummary;
  /** See {@link SupplierStatement.currentTotalOutstanding}. */
  currentTotalOutstanding?: number;
  /** See {@link SupplierStatement.agingAsOfPeriodEnd}. */
  agingAsOfPeriodEnd?: AgingBucket[] | null;
  /**
   * MISA sổ chi tiết lines (NEPO-46): chronological display documents — trips
   * + chi hộ as posted, payment receipts folded into one aggregate line —
   * with a running balance seeded from the period opening. Built from the
   * collapseEditCyclePairs'd rows the statement renders, so totals may differ
   * from periodSummary's gross debit/credit (edit-cycle pairs are net-0) while
   * the closing balance stays identical.
   */
  statementLines?: StatementLine[];
  /** Tổng kết kỳ over statementLines (opening / Σ nợ / Σ có / dư cuối). */
  statementTotals?: StatementPeriodTotals;
  /** NEPO-47 — cùng dữ liệu xếp theo mẫu Fast 'SỔ CHI TIẾT CÔNG NỢ'
   * (STT per chứng từ, dư đầu/cuối kỳ 2 ô Nợ|Có, không cột dư từng dòng). */
  fastStatement?: FastStatementDetail;
  /** Kỳ báo cáo of the request (filter bounds or ledger activity bounds). */
  period?: { dateFrom: string; dateTo: string };
  /** NEPO-63 Chốt công nợ — the receivable book is frozen through this day. */
  debtClosedUntil?: string | null;
}

export interface DebtOffset {
  id: number;
  customerId: number;
  supplierId: number;
  amount: string;
  offsetDate: string;
  note: string | null;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdBy: number | null;
  approvedBy: number | null;
  approvedAt: string | null;
  createdAt: string;
}

// ─── Billing Documents (debit notes + payment statements) ─────────────────────
// Saved SNAPSHOT documents composed by kế toán / quản lý.
// Saving never mutates the append-only ledger — these are presentation artifacts.
// entityType CUSTOMER = AR customer documents.
// entityType CARRIER = AP external-carrier payment statements (the catalog row
// still lives in customers, but the accounting role must stay explicit).
// entityType VENDOR = AP supplier documents (fuel / ancillary).

export type BillingDocumentType = 'DEBIT_NOTE' | 'PAYMENT_STATEMENT';
export type BillingDocumentEntityType = 'CUSTOMER' | 'CARRIER' | 'VENDOR';
// NEPO-62 — a debit-note line may source a lô cost row (sourceId = shipment_costs.id).
export type BillingLineSourceType = 'TRIP' | 'EXPENSE' | 'ADHOC' | 'SHIPMENT_COST';
export type BillingLineType = 'FREIGHT' | 'SERVICE_FEE' | 'ADHOC';

// ─── Lot cost register (Chi phí theo Lô hàng — NEPO-62) ──────────────────────
// The register reads the lô's manual cost rows (shipment_costs), derives each
// row's billing status, and adds a read-only truck-transfer section fed by the
// linked trips' own operational figures. Truck-transfer rows are the ONLY
// operational costs bookable on a lô (dầu/lương/vé cầu đường/cước thuê ngoài) —
// sea freight and customs fees never belong there.

/** Thông tin Lô hàng block printed on per-lot debit notes. */
export interface ShipmentInfo {
  blNumber: string | null;
  vesselVoyage: string | null;
  polName: string | null;
  podName: string | null;
  etdDate: string | null;
  etaDate: string | null;
  containerNumbers: string[]; // "CONT / SEAL" joined pairs
}

export interface LotCostRow {
  id: number;                 // shipment_costs.id
  costType: FeeGroup;
  label: string;
  group: FeeGroup;
  direction: 'CUSTOMER' | 'SUPPLIER'; // Thu khách / Trả NCC
  serviceMode: 'SERVICE' | 'ADVANCE'; // Dịch vụ / Nộp hộ
  /** Null khi người xem ngoài billing-documents policy — server strip trạng thái
   *  Báo nợ (Giao nhận không thấy chữ 'Báo nợ' ở cột Trạng thái). */
  status: LotFeeStatus | null;
  description: string;
  currency: 'VND' | 'USD';
  fxAmount: number | null;    // original USD amount
  exchangeRate: number | null;
  amount: number;             // VND integer (source of truth)
  vatRate: string;
  awaitingInvoice: boolean;
  incurredDate: string;
  note: string | null;
  /** Phải trả attribution — NCC này đang nợ (đối soát); null = chưa gắn NCC. */
  supplierId: number | null;
  supplierName: string | null;
}

/** NEPO-68 đối soát — Phải trả surface: lot fees owed to suppliers, grouped
 *  by supplier. Reconciliation visibility only — these rows never post to the
 *  vendor ledger from this link (accruals stay in the expense flow). */
export interface LotSupplierFeeEntry {
  supplierId: number | null;
  supplierName: string | null;
  feeCount: number;
  lotCount: number;
  total: number;
}

export interface LotSupplierFeeSummary {
  entries: LotSupplierFeeEntry[];
  total: number;
  unattributedTotal: number;
}

export interface LotCostGroup {
  group: FeeGroup;
  label: string;
  rows: LotCostRow[];
  collectTotal?: number; // Σ direction=CUSTOMER, awaiting-invoice excluded (omitted for OPS)
  payTotal: number;      // Σ direction=SUPPLIER, awaiting-invoice excluded
}

export interface TruckTransferCostRow {
  key: TruckTransferCostKey;
  label: string;
  amount: number;
  tripCode: string | null;
}

export interface LotCostRegister {
  shipmentId: number;
  shipmentCode: string;
  customerId: number;
  customerName: string;
  flowType: TripFlowType | null;
  groups: LotCostGroup[];
  truckTransfer: { rows: TruckTransferCostRow[]; total: number };
  totals: { collect?: number; pay: number };
}

/** Bảng Tổng hợp Công nợ Tháng (SOA) — one row per customer, one cell per month. */
export interface CustomerMonthlySoaCell {
  month: string;   // 'YYYY-MM'
  opening: number; // balance carried into the month
  charges: number; // debits booked in the month
  payments: number; // credits booked in the month
  closing: number;
}

export interface CustomerMonthlySoaRow {
  customerId: number;
  customerName: string;
  months: CustomerMonthlySoaCell[];
  closing: number; // closing at the end of the range
}

export interface CustomerMonthlySoa {
  from: string;
  to: string;
  rows: CustomerMonthlySoaRow[];
}
export type DebitNoteColumnVariable =
  | 'rowIndex'
  | 'departureDate'
  | 'truckPlate'
  | 'actionType'
  | 'origin'
  | 'destination'
  | 'deliveryAddress'
  | 'container20Count'
  | 'container40Count'
  | 'containerCount'
  | 'containerNumbers'
  | 'routeName'
  | 'description'
  | 'lineTypeLabel'
  | 'unit'
  | 'amount'
  | 'freightAmount'
  | 'serviceFeeAmount'
  | 'totalAmount'
  | 'serviceFeeDescription'
  | 'note'
  | 'tripCode'
  | 'documentCode';

export interface BillingLineRenderData {
  tripCode?: string | null;
  documentCode?: string | null;
  departureDate?: string | null;
  truckPlate?: string | null;
  actionType?: string | null;
  origin?: string | null;
  destination?: string | null;
  deliveryAddress?: string | null;
  container20Count?: number | null;
  container40Count?: number | null;
  containerCount?: number | null;
  freightAmount?: number | null;
  serviceFeeAmount?: number | null;
  totalAmount?: number | null;
  serviceFeeDescription?: string | null;
  note?: string | null;
  // NEPO-62 — fee still waiting for its invoice: the line prints with an
  // empty amount cell and never contributes to the document total.
  blankAmount?: boolean;
  // NEPO-62 VAT — the source cost row's VAT rate, stamped by the server so
  // clients can render the same VAT-inclusive Tổng cộng the server stores.
  vatRate?: number;
}

export interface BillingDocumentLine {
  id?: number;
  documentId?: number;
  sourceType: BillingLineSourceType;
  sourceId: number | null;        // tripId | tripExpenseId | null (ADHOC)
  lineType: BillingLineType;
  typeLabel: string;              // Custom label for lineType (e.g. Doanh thu, Phí chi hộ)
  unit: string;                   // Custom unit (e.g. lần, chuyến)
  description: string;
  routeName?: string | null;
  containerNumbers?: string[] | null;
  renderData?: BillingLineRenderData | null;
  baseAmount: number;             // generated amount (incl-VAT, VND)
  amountOverride?: number | null; // edited amount; effective = override ?? baseAmount
  excluded?: boolean;             // hidden from this document
  sortOrder: number;
}

export interface BillingDocument {
  id: number;
  type: BillingDocumentType;
  entityType: BillingDocumentEntityType;
  /** NEPO-61 — the lô this document was issued for (null = monthly/legacy doc). */
  shipmentId?: number | null;
  entityId: number;
  entityName?: string;
  rangeFrom: string;              // ISO date (trip departure-date basis)
  rangeTo: string;
  note: string | null;
  totalInclVat: number;           // sum of non-excluded effective line amounts
  ledgerAdjustmentAmount?: number; // net AR adjustment posted by this document
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
  // Template used to render this doc. The snapshot is the frozen render-only
  // copy actually used at export — see DebitNoteTemplateSnapshot.
  debitNoteTemplateId?: number | null;
  debitNoteTemplateSnapshot?: DebitNoteTemplateSnapshot | null;
  lines: BillingDocumentLine[];
  // NEPO-62 per-lot chain: documentNumber identifies the note (supplements
  // get '-BS01'), parentDocumentId links a supplement to its main note, and
  // issuedAt freezes the note once phát hành (issued notes are immutable).
  documentNumber?: string | null;  // e.g. DN2026110007; supplements get '-BS01'
  parentDocumentId?: number | null; // supplement → main document id
  issuedAt?: string | null;        // set → immutable (không sửa đã phát hành)
  shipmentInfo?: ShipmentInfo | null; // Thông tin Lô hàng block snapshot
}

/** Lines returned by the generate/preview step, before save. */
export type BillingDraftLine = Omit<BillingDocumentLine, 'id' | 'documentId'>;

export interface BillingDocumentDraft {
  type: BillingDocumentType;
  entityType: BillingDocumentEntityType;
  entityId: number;
  entityName: string;
  rangeFrom: string;
  rangeTo: string;
  lines: BillingDraftLine[];
  totalInclVat: number;
}

// ─── Billing document Excel templates ────────────────────────────────────────
// Excel-only column templates. Accountants define the table columns and bind
// each column to a supported variable from BillingDocumentLine/renderData.
export interface DebitNoteTemplateColumn {
  id: string;
  label: string;
  variable: DebitNoteColumnVariable;
  width: number;
  align: 'left' | 'center' | 'right';
  format: 'text' | 'date' | 'number' | 'currency';
  total: boolean;
}

export interface DebitNoteTemplate {
  id: number;
  name: string;
  isDefault: boolean;
  documentType: BillingDocumentType;
  titleText: string;
  issuerName: string | null;
  issuerAddress: string | null;
  issuerTaxCode: string | null;
  issuerRepresentative?: string | null;
  accentColor: string;
  showContainerColumn: boolean;
  showUnitColumn: boolean;
  groupingMode: 'ROUTE' | 'LINE_TYPE' | 'NONE';
  columns: DebitNoteTemplateColumn[];
  amountInWords: boolean;        // Phase 2 — rendered read-only in UI
  orientation: 'landscape' | 'portrait';
  termsText: string | null;
  signatureLeftLabel: string | null;
  signatureLeftName: string | null;
  signatureRightLabel: string | null;
  signatureRightName: string | null;
  createdBy: number | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

/**
 * Frozen render-only copy of a template, stored on each billing document so a
 * historical debit note re-exports identically after the template is edited or
 * deleted.
 */
export interface DebitNoteTemplateSnapshot {
  id: number | null;
  name: string;
  titleText: string;
  issuerName: string | null;
  issuerAddress: string | null;
  issuerTaxCode: string | null;
  issuerRepresentative?: string | null;
  accentColor: string;
  showContainerColumn: boolean;
  showUnitColumn: boolean;
  groupingMode: 'ROUTE' | 'LINE_TYPE' | 'NONE';
  columns: DebitNoteTemplateColumn[];
  orientation: 'landscape' | 'portrait';
  termsText: string | null;
  signatureLeftLabel: string | null;
  signatureLeftName: string | null;
  signatureRightLabel: string | null;
  signatureRightName: string | null;
}

// ─── Reports ────────────────────────────────────────────────────────────────────

export interface PnlTruck {
  id: number;
  plate: string;
  revenue: number;
  costs: number;
  profit: number;
  trips: number;
  maintenanceExpenses: number;
  serviceMargin?: number;
  externalMargin?: number;
}

export interface PnlMaintenanceItem {
  id: number;
  expenseDate: string;
  categoryName: string;
  supplierName: string;
  vehicleComponent: 'TRUCK' | 'TRAILER' | null;
  amount: number;
  note: string | null;
}

export interface PnlTripDetail {
  id: number;
  tripCode: string;
  departureDate: string;
  routeName: string;
  revenue: number;
  customerCommission: number;
  fuelOrHireCost: number;
  roadAllowance: number;
  tollAndCompanyTickets: number;
  driverAndAllowances: number;
  totalCost: number;
  profit: number;
  costDifference: number;
  costMatches: boolean;
  isExternal: boolean;
  vehicleBucketId: number;
}

export interface PnlReport {
  period: { month: number; year: number };
  totalRevenue: number;
  totalCosts: number;
  grossProfit: number;
  managementFee: number;
  otherIncome: number;
  netProfit: number;
  tripCount: number;
  /**
   * The locked (chốt sổ) subset of `tripCount` — the P&L covers completed AND
   * locked trips. Surfaces that label `tripCount` "đã khóa" overstate it and
   * make the locked-only quarterly distribution look empty (kanban 101026211500).
   */
  lockedTripCount?: number;
  trucks: PnlTruck[];
  maintenanceExpensesTotal: number;
  maintenanceExpensesByTruck: Record<number, string>;
  maintenanceByComponent: Record<number, { truck: number; trailer: number }>;
  maintenanceItemsByTruck?: Record<number, PnlMaintenanceItem[]>;
  tripDetails?: PnlTripDetail[];
  companyExpenses: number;
  categoryBreakdown: Array<{ categoryName: string; total: string }>;
  serviceMarginTotal?: number;
  externalMarginTotal?: number;
  externalTripsCount?: number;
}

// ─── Salary Period ─────────────────────────────────────────────────────────────

export interface SalaryPeriod {
  id: number;
  month: number | null;           // null for global default row
  year: number | null;            // null for global default row
  startDate: string | null;      // null for global default (derived)
  endDate: string | null;        // null for global default (derived)
  label: string | null;
  defaultStartDay: number | null; // only set on global default
  defaultEndDay: number | null;   // only set on global default
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

// ─── Approval Queue ────────────────────────────────────────────────────────────

export type ApprovalItemType =
  | 'ancillaryFees'
  | 'debtOffsets'
  | 'advances'
  | 'advanceSettlementsCheck'
  | 'advanceSettlementsApprove';

/** Resolved salary period date range returned by the resolve endpoint */
export interface SalaryPeriodRange {
  month: number;
  year: number;
  start: string;  // YYYY-MM-DD inclusive
  end: string;    // YYYY-MM-DD inclusive
  label: string;
}

// ─── Live Fleet Tracking (Bách Khoa GPS) ──────────────────────────────────────

/**
 * Normalized GPS status bucket. The backend derives this from Bách Khoa's
 * free-text `CarStatus` (e.g. "Mất tín hiệu", "Dừng") plus the report's
 * freshness, so the frontend can color markers consistently.
 */
export type LiveFleetStatus = 'moving' | 'stopped' | 'offline';

/** One planned leg of a trip's route, with its cached polyline for map drawing. */
export interface LiveFleetLeg {
  sequence: number;
  origin: string;
  destination: string;
  loadingType: LoadingType;   // HANG = đi (loaded), VO = về (empty return)
  polylinePath: string | null;
}

/**
 * A single tracked vehicle: a live GPS reading joined to its active
 * IN_TRANSIT trip. Only trucks currently on an active trip are returned.
 */
export interface LiveFleetVehicle {
  // Identity / join key
  truckId: number;
  licensePlate: string;
  deviceId: string | null;
  // Live GPS telemetry (Bách Khoa GetInfoCar)
  lat: number;
  lng: number;
  speed: number;            // km/h
  angle: number;            // heading, degrees
  address: string | null;
  status: LiveFleetStatus;
  ignitionOn: boolean;      // Acc "Bật" / "Tắt"
  fuel: number | null;      // Oil sensor reading; null when no sensor fitted
  gpsDriverName: string | null;
  lastSeenAt: string;       // ISO timestamp of the device report
  stale: boolean;           // report older than the staleness threshold
  // Active/recent trip context (joined server-side). Null when the truck has no
  // recent trip (fleet-overview mode shows such trucks at their last-known spot).
  tripId: number | null;
  tripCode: string | null;
  driverName: string | null;
  customerName: string | null;
  routeName: string | null;
  /** Planned route legs (with polylines) for drawing the remaining path to the destination. */
  legs?: LiveFleetLeg[];
  /** Extended telemetry from the portal endpoint (null when only the public API is used). */
  details?: LiveFleetDetails | null;
}

/** Response shape for GET /api/trips/live-fleet. */
export interface LiveFleetResponse {
  vehicles: LiveFleetVehicle[];
  stale: boolean;           // true when every vehicle is stale OR provider down
  fetchedAt: string;        // ISO timestamp of this response
  error?: string;           // present when the provider is unavailable / misconfigured
}

/**
 * Extended telemetry only the web-portal endpoint exposes (the documented public
 * API returns just position/speed/fuel/ignition). All fields nullable because
 * devices vary — e.g. no camera, no odometer, no driver-license RFID.
 */
export interface LiveFleetDetails {
  // Vehicle
  modelCar: string | null;
  odometerKm: number | null;        // total km run
  kmToday: number | null;           // km driven today
  // Engine & power
  engineSince: string | null;       // ignition last turned on (dd/MM/yyyy HH:mm)
  doorStatus: string | null;        // "Đóng" / "Mở"
  airConditioning: string | null;   // "Bật" / "Tắt"
  batteryV: string | null;          // battery voltage
  // Driving behaviour
  drivingTime: string | null;       // driving time this session "HH:mm:ss"
  drivingTimeToday: string | null;  // driving time today "HH:mm:ss"
  stopCount: number | null;         // stops today
  overSpeedCount: number | null;    // overspeed events today
  parkedTime: string | null;        // parked/stopped duration
  // Fuel
  fuelPercent: number | null;       // 0-100
  // Connectivity
  signalDb: number | null;          // GSM signal strength
  // Driver (from device RFID; may differ from the assigned driver)
  driverLicense: string | null;
  driverPhone: string | null;
  licenseIssued: string | null;     // dd/MM/yyyy
  licenseExpiry: string | null;     // dd/MM/yyyy
  // Camera
  cameraImage: string | null;       // latest snapshot URL
}

// ─── NCC fuel-file reconciliation (kanban 081026215250a) ─────────────────────
// The supplier's sheet has no agreed layout, so the operator maps its columns at
// upload time and the backend matches rows by (vehicle, day) on total liters.
export type FuelReconcileStatus =
  | 'MATCHED'
  | 'LITERS_MISMATCH'
  | 'AMOUNT_MISMATCH'
  | 'ONLY_IN_FILE'
  | 'ONLY_IN_SYSTEM'
  | 'UNREADABLE_DATE';

export interface FuelReconcileResultRow {
  status: FuelReconcileStatus;
  licensePlate: string;
  date: string;
  fileLiters: number | null;
  systemLiters: number | null;
  fileAmount: number | null;
  systemAmount: number | null;
  tripCodes: string[];
  /** 1-based sheet rows that fed this line, so the operator can find them. */
  fileRows: number[];
  note: string;
}

export interface FuelReconcileSummary {
  fileRows: number;
  systemRows: number;
  matched: number;
  litersMismatch: number;
  amountMismatch: number;
  onlyInFile: number;
  onlyInSystem: number;
  unreadable: number;
  fileTotalLiters: number;
  systemTotalLiters: number;
  fileTotalAmount: number;
  systemTotalAmount: number;
}

export interface FuelReconcileResult {
  rows: FuelReconcileResultRow[];
  summary: FuelReconcileSummary;
}

export interface FuelReconcileResponse extends FuelReconcileResult {
  supplier: { id: number; name: string };
  dateFrom: string | null;
  dateTo: string | null;
}

// ─── Sổ cái (/ledger consolidated grid) ─────────────────────────────────────
// One flat row per trip. The grid renders sub-rows per container; trip-level
// money stays on the first sub-row and container-linked expenses ride their
// own trip_container_id. All money values are VND strings exactly as stored
// (PG numeric), so "chưa biết" stays null instead of collapsing to 0.

/** One trip_legs row (plan columns Điểm đi / Điểm đến / Km hàng·vỏ). */
export interface LedgerLeg {
  id: number;
  sequence: number;
  origin: string | null;
  destination: string | null;
  km: number | null;
  loadingType: LoadingType;
}

/** One trip_expenses row (sell = green sheet columns, buy = cost side). */
export interface LedgerExpense {
  id: number;
  expenseType: string;
  buyAmount: string;
  sellAmount?: string;
  settlementMethod: SettlementMethod;
  approvalStatus: 'PENDING' | 'APPROVED' | 'REJECTED';
  invoiceNumber: string | null;
  invoiceDate: string | null;
  declarationNumber: string | null;
  tripContainerId: number | null;
  forwarderId: number | null;
}

/** Advance issued under a settlement that contains this trip's expenses. */
export interface LedgerAdvance {
  id: number;
  amount: string;
  requesterName: string | null;
}

/** A phiếu hoàn ứng that includes ≥1 expense of this trip. */
export interface LedgerSettlement {
  id: number;
  code: string;
  status: string;
  totalExpenseAmount: string;
  refundAmount: string;
  reimbursementAmount: string;
  advances: LedgerAdvance[];
}

/** One trip_containers row with its per-container cross-check payload. */
export interface LedgerContainer {
  id: number;
  containerTypeId: number | null;
  containerTypeCode: string | null;
  containerNumber: string | null;
  sealNumber: string | null;
  seals: string[];
  cargoWeightKg: string | null;
  /** Distinct non-null declaration numbers on this container's expenses. */
  declarationNumbers: string[];
  expenses: LedgerExpense[];
}

/** Buy/sell rollup of one expense_type across the trip's non-rejected fees. */
export interface LedgerExpenseRollup {
  expenseType: string;
  buyTotal: string;
  sellTotal?: string;
}

export interface LedgerRow {
  id: number;
  tripCode: string | null;
  status: TripStatus;
  /** Row schema version for optimistic concurrency on group-scoped PATCHes. */
  version: number;
  departureDate: string;
  completedAt: string | null;
  notes: string | null;
  customerId: number;
  customerName: string | null;
  /** Tên rút gọn (operational label) cho bảng dense — fallback về name. */
  customerShortName: string | null;
  /** MST khách hàng — copy nhanh cho kế toán (vòng 6). */
  customerTaxCode: string | null;
  /** Số BKG column. */
  customerReference: string | null;
  truckPlate: string | null;
  driverName: string | null;
  carrierType: 'OWN' | 'EXTERNAL';
  externalCarrierName: string | null;
  externalFreightCost: string | null;
  externalPlateNumber: string | null;
  containerCount: number | null;
  /** Distinct container-type codes for the "Số lượng 1x40HC" column. */
  containerTypeCodes: string[];
  containers: LedgerContainer[];
  legs: LedgerLeg[];
  cargoTypeName: string | null;
  hasReturnCargo: boolean;
  // Revenue
  revenue?: string | null;
  revenueEmptyReturn?: string | null;
  revenueCombine?: string | null;
  /** Rollup per expense_type split buy/sell (non-rejected fees). */
  expenseRollup: LedgerExpenseRollup[];
  // Advances / settlements (cross-check)
  settlements: LedgerSettlement[];
  /** Σ advance amounts linked via the trip's settlements. */
  advanceTotal: string;
  /**
   * Forwarder outstanding advance balance (Số dư TU) via the shared balance
   * formula, resolved only when all of the trip's expenses name one and the
   * same forwarder; null = not determinable from this trip.
   */
  outstandingAdvance: string | null;
  // Costs
  tollCost: string | null;
  tollsStations: number | null;
  fuelLiters: string | null;
  /** Effective pump price = fuel_actual_unit_price ?? fuel_price_applied. */
  fuelUnitPrice: string | null;
  totalFuelCost: string | null;
  fuelSupplierName: string | null;
  driverSalary: string | null;
  /** Hạch toán column (phụ cấp đường); label is a column-config string. */
  totalRoadAllowance: string | null;
  externalFreightCostRollup: string | null;
  // Result (RESULT group — read-only)
  totalCost: string | null;
  grossProfit?: string | null;
}

export interface LedgerQueryResult {
  rows: LedgerRow[];
  total: number;
  limit: number;
  offset: number;
}
