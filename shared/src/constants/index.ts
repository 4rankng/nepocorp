export enum TripStatus {
  CREATED = 'CREATED',
  IN_TRANSIT = 'IN_TRANSIT',
  COMPLETED = 'COMPLETED',
  LOCKED = 'LOCKED',
  CANCELED = 'CANCELED',
}

/** Trip statuses whose revenue/AP has posted to the ledger → billable on debt notices
 *  (giấy báo nợ) and carrier payment statements. Revenue posts at COMPLETED
 *  (postTripLock fires on IN_TRANSIT→COMPLETED); LOCKED is a frozen-figures superset of
 *  COMPLETED. CREATED / IN_TRANSIT / CANCELED have no posted AR and are excluded.
 *  NOTE: profit distribution (profit-distribution.service) is DELIBERATELY narrower —
 *  it distributes only LOCKED trips, because grossProfit is finalized at lock. The P&L
 *  report (pnl.service.getPnlReport) reports COMPLETED + LOCKED, i.e. this set: it was
 *  narrowed to exactly these statuses on 2026-07-24 (commit 2c3dcca3, from "any
 *  non-canceled trip") and must not be called LOCKED-only. */
export const BILLABLE_TRIP_STATUSES = [TripStatus.COMPLETED, TripStatus.LOCKED] as const;

/**
 * The application version — ONE number for the whole product (API + web), shown
 * in the UI and reported by GET /api/health. Both images are built from the same
 * commit, so there is no such thing as a separate "backend version"; the commit
 * itself travels as the build stamp (`BUILD_SHA` / `__BUILD_SHA__`) and is only
 * used to spot an API that lags behind the web bundle.
 *
 * Cutting a release = change this one line (format `vMAJOR.MINOR.PATCH`).
 */
export const APP_VERSION = 'v1.2.0';

export enum FuelMode {
  AUTO = 'AUTO',
  FLAT_RATE = 'FLAT_RATE',
}

export enum LoadingType {
  HANG = 'HANG',
  VO = 'VO',
}

export enum Role {
  ADMIN = 'ADMIN',
  MANAGER = 'MANAGER',
  ACCOUNTANT = 'ACCOUNTANT',
  DRIVER = 'DRIVER',
  FORWARDER = 'FORWARDER',
  /** Điều xe — dispatch staff who plan and edit trips (NEPO-63 phân quyền). */
  DISPATCHER = 'DISPATCHER',
}

/** Roles that can approve expense approvals and access financial reports. */
export const FINANCIAL_ROLES: readonly Role[] = [Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT] as const;

/** Check whether a role belongs to the financial/approval group. */
export function isFinancialRole(role: Role | string | undefined): boolean {
  return !!role && (FINANCIAL_ROLES as readonly string[]).includes(role);
}

/** Roles allowed to view customer-facing revenue (trip freight revenue,
 *  customer commission, ancillary sellAmount, shipment Thu khách) and
 *  profit/loss figures (grossProfit, lot profit, margins). Matches the roles
 *  allowed to enter/edit revenue (ADMIN, MANAGER, ACCOUNTANT); OPS roles
 *  (DISPATCHER, FORWARDER) see and enter costs only. */
export function canViewRevenue(role: Role | string | null | undefined): boolean {
  return isFinancialRole(role ?? undefined);
}

/** Roles allowed to enter/edit customer-facing revenue (trip freight revenue,
 *  customer commission, and ancillary sellAmount). Ops roles (DISPATCHER,
 *  FORWARDER) enter and view costs only. */
export function canEditTripRevenue(role: Role | string | null | undefined): boolean {
  return isFinancialRole(role ?? undefined);
}

/**
 * Sổ cái (/ledger) column groups — the "per hạng mục" permission model that
 * mirrors how the company shares the master Google Sheet with scoped sections.
 * PLAN mirrors dispatch data entry plus the accountant's planning columns
 * (Pete 24/10: kế toán và quản lý được sửa trực tiếp Bảng số liệu);
 * MONEY mirrors the accountant's columns; RESULT is computed and read-only
 * for everyone, so its role list is deliberately empty.
 */
export enum LedgerColumnGroup {
  PLAN = 'PLAN',
  MONEY = 'MONEY',
  RESULT = 'RESULT',
}

/** Roles allowed to write each ledger column group. Empty = nobody writes. */
export const LEDGER_GROUP_ROLES: Readonly<Record<LedgerColumnGroup, readonly Role[]>> = {
  // NEPO-63: DISPATCHER (điều xe) owns the planning/dispatch columns.
  [LedgerColumnGroup.PLAN]: [Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT, Role.DISPATCHER],
  [LedgerColumnGroup.MONEY]: [Role.ADMIN, Role.MANAGER, Role.ACCOUNTANT],
  [LedgerColumnGroup.RESULT]: [],
};

export enum TxnType {
  TRIP_REVENUE = 'TRIP_REVENUE',
  PAYMENT_RECEIVED = 'PAYMENT_RECEIVED',
  PENALTY = 'PENALTY',
  MANAGEMENT_FEE = 'MANAGEMENT_FEE',
  ADJUSTMENT = 'ADJUSTMENT',
  DRIVER_SALARY = 'DRIVER_SALARY',
  VENDOR_EXPENSE = 'VENDOR_EXPENSE',
  VENDOR_PAYMENT = 'VENDOR_PAYMENT',
  FORWARDER_ADVANCE = 'FORWARDER_ADVANCE',
  FORWARDER_SETTLEMENT = 'FORWARDER_SETTLEMENT',
  EXTERNAL_CARRIER_COST = 'EXTERNAL_CARRIER_COST',
  FUEL_EXPENSE = 'FUEL_EXPENSE',
  UNLOCK_REVERSAL = 'UNLOCK_REVERSAL',
  COMMISSION = 'COMMISSION',
  DRIVER_PAYOUT = 'DRIVER_PAYOUT',
  SERVICE_FEE = 'SERVICE_FEE',
}

export enum CarrierType {
  OWN = 'OWN',
  EXTERNAL = 'EXTERNAL',
}

export enum SettlementMethod {
  COMPANY_DIRECT = 'COMPANY_DIRECT',
  FORWARDER_ADVANCE = 'FORWARDER_ADVANCE',
}

export enum ApprovalStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export enum DebitNoteMode {
  MONTHLY = 'MONTHLY',
  PER_BATCH = 'PER_BATCH',
}

// ─── NEPO-62 — Chi phí theo Lô hàng ──────────────────────────────────────────
// Six service groups of the lot cost register, plus the per-flow-type row
// order used when printing a per-lot debit note. MCT26026 (Hàng Xuất) and
// TMT26004 (Hàng Nhập) are NePO's paper templates; each order below mirrors
// that template's fee sequence.
export enum TripFlowType {
  XUAT = 'XUAT',
  NHAP = 'NHAP',
}

export enum FeeGroup {
  OCEAN_FREIGHT = 'OCEAN_FREIGHT',
  LINE_ADVANCE = 'LINE_ADVANCE',
  CUSTOMS_SERVICE = 'CUSTOMS_SERVICE',
  DOCUMENT_SERVICE = 'DOCUMENT_SERVICE',
  INLAND_FREIGHT = 'INLAND_FREIGHT',
  LIFTING = 'LIFTING',
  OTHER = 'OTHER',
}

/** Trạng thái của một dòng phí: chưa lên báo nợ / đã lên báo nợ / chờ hóa đơn. */
export enum LotFeeStatus {
  PENDING = 'PENDING',
  ON_DEBIT_NOTE = 'ON_DEBIT_NOTE',
  AWAITING_INVOICE = 'AWAITING_INVOICE',
}

export enum TruckTransferCostKey {
  FUEL = 'FUEL',
  DRIVER_SALARY = 'DRIVER_SALARY',
  TOLLS = 'TOLLS',
  EXTERNAL_FREIGHT = 'EXTERNAL_FREIGHT',
}

export const FEE_GROUP_LABELS: Record<FeeGroup, string> = {
  [FeeGroup.OCEAN_FREIGHT]: 'Cước biển',
  [FeeGroup.LINE_ADVANCE]: 'Phí nộp hộ hãng tàu',
  [FeeGroup.CUSTOMS_SERVICE]: 'Phí DV Hải quan',
  [FeeGroup.DOCUMENT_SERVICE]: 'Phí DV Chứng từ',
  [FeeGroup.INLAND_FREIGHT]: 'Cước bộ',
  [FeeGroup.LIFTING]: 'Phí nâng hạ',
  [FeeGroup.OTHER]: 'Phí khác',
};

export const LOT_FEE_STATUS_LABELS: Record<LotFeeStatus, string> = {
  [LotFeeStatus.PENDING]: 'Chưa lên Báo nợ',
  [LotFeeStatus.ON_DEBIT_NOTE]: 'Đã lên Báo nợ',
  [LotFeeStatus.AWAITING_INVOICE]: 'Chờ hóa đơn',
};

/** Thứ tự dòng phí trên Báo nợ theo lô — Hàng Xuất (mẫu MCT26026). */
export const LOT_DEBIT_NOTE_ORDER_XUAT: FeeGroup[] = [
  FeeGroup.OCEAN_FREIGHT,
  FeeGroup.LINE_ADVANCE,
  FeeGroup.CUSTOMS_SERVICE,
  FeeGroup.DOCUMENT_SERVICE,
  FeeGroup.INLAND_FREIGHT,
  FeeGroup.LIFTING,
  FeeGroup.OTHER,
];

/** Thứ tự dòng phí trên Báo nợ theo lô — Hàng Nhập (mẫu TMT26004). */
export const LOT_DEBIT_NOTE_ORDER_NHAP: FeeGroup[] = [
  FeeGroup.LINE_ADVANCE,
  FeeGroup.CUSTOMS_SERVICE,
  FeeGroup.DOCUMENT_SERVICE,
  FeeGroup.OCEAN_FREIGHT,
  FeeGroup.INLAND_FREIGHT,
  FeeGroup.LIFTING,
  FeeGroup.OTHER,
];

export const LOT_DEBIT_NOTE_ORDER: Record<TripFlowType, FeeGroup[]> = {
  [TripFlowType.XUAT]: LOT_DEBIT_NOTE_ORDER_XUAT,
  [TripFlowType.NHAP]: LOT_DEBIT_NOTE_ORDER_NHAP,
};

/** Chi phí chuyển xe — chỉ được nhập đúng 4 khoản vận hành này. */
export const TRUCK_TRANSFER_COST_ROWS: Array<{ key: TruckTransferCostKey; label: string }> = [
  { key: TruckTransferCostKey.FUEL, label: 'Dầu' },
  { key: TruckTransferCostKey.DRIVER_SALARY, label: 'Lương' },
  { key: TruckTransferCostKey.TOLLS, label: 'Vé cầu đường' },
  { key: TruckTransferCostKey.EXTERNAL_FREIGHT, label: 'Cước thuê xe ngoài' },
];

/**
 * B2 (feedback202606 GAP 7) — Role of a `truck_cap_table` partner.
 * INVESTOR (default): a capital partner sharing the truck's profit by %.
 * DRIVER: a driver-contributor modeled as a per-truck profit participant by %.
 * A row with role=DRIVER means that named partner is entitled to that % of
 * the truck's profit (manual fraction per row — no contract table). The
 * distribution math is owner-agnostic; `role` only labels the partner for UI.
 */
export enum TruckCapRole {
  INVESTOR = 'INVESTOR',
  DRIVER = 'DRIVER',
}

export enum TrailerType {
  FT20 = '20FT',
  FT40 = '40FT',
}

export enum TruckStatus {
  ACTIVE = 'ACTIVE',
  MAINTENANCE = 'MAINTENANCE',
  INACTIVE = 'INACTIVE',
}

export enum TrailerStatus {
  ACTIVE = 'ACTIVE',
  MAINTENANCE = 'MAINTENANCE',
  INACTIVE = 'INACTIVE',
}

export enum VehicleComponent {
  TRUCK = 'TRUCK',
  TRAILER = 'TRAILER',
}

export enum VehicleScheduleKind {
  MAINTENANCE = 'MAINTENANCE',
  INSPECTION = 'INSPECTION',
  INSURANCE = 'INSURANCE',
  ROAD_FEE = 'ROAD_FEE',
  DOCUMENT = 'DOCUMENT',
  OTHER = 'OTHER',
}

export enum VehicleScheduleStatus {
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
}

export enum DriverStatus {
  ACTIVE = 'ACTIVE',
  INACTIVE = 'INACTIVE',
}


export enum CustomerStatus {
  ACTIVE = 'ACTIVE',
  LOCKED = 'LOCKED',
}

export const TRIP_STATUS_LABELS: Record<TripStatus, string> = {
  [TripStatus.CREATED]: 'Mới tạo',
  [TripStatus.IN_TRANSIT]: 'Đang chạy',
  [TripStatus.COMPLETED]: 'Hoàn thành',
  [TripStatus.LOCKED]: 'Đã khóa',
  [TripStatus.CANCELED]: 'Đã hủy',
};

/** Canonical status colors — single source of truth for all trip status rendering. */
export const TRIP_STATUS_COLORS: Record<TripStatus, string> = {
  [TripStatus.CREATED]: '#6B7280',     // slate gray — mới tạo
  [TripStatus.IN_TRANSIT]: '#3B82F6',  // blue — đang chạy
  [TripStatus.COMPLETED]: '#10B981',   // emerald green — hoàn thành
  [TripStatus.LOCKED]: '#1E293B',      // dark slate — đã khóa
  [TripStatus.CANCELED]: '#EF4444',    // red — đã hủy
};

/** Data-completeness strip colors. */
export const DATA_COMPLETENESS_COLORS = {
  complete: '#10B981',   // emerald — đầy đủ số liệu
  incomplete: '#F59E0B', // amber — thiếu số liệu
  na: 'transparent',     // CREATED / CANCELED — not applicable
} as const;

/**
 * Trip-list row cues (kanban 20260921_1 / _5). These are temporal and
 * data-quality cues — NOT statuses; status stays on the statusStrip.
 */
export const TRIP_TODAY_ROW_COLORS = {
  accent: '#10B956', // signal green — "hôm nay"
} as const;

export const TRIP_MISSING_FIELD_ROW_COLORS = {
  accent: '#DC2626', // danger — còn thiếu thông tin
} as const;

export const ROLE_LABELS: Record<Role, string> = {
  [Role.ADMIN]: 'Quản trị viên',
  [Role.MANAGER]: 'Quản lý',
  [Role.ACCOUNTANT]: 'Kế toán',
  [Role.DRIVER]: 'Lái xe',
  [Role.FORWARDER]: 'Giao nhận',
  [Role.DISPATCHER]: 'Điều xe',
};

export const FUEL_MODE_LABELS: Record<FuelMode, string> = {
  [FuelMode.AUTO]: 'Tự động',
  [FuelMode.FLAT_RATE]: 'Khoán',
};

export const LOADING_TYPE_LABELS: Record<LoadingType, string> = {
  [LoadingType.HANG]: 'Hàng',
  [LoadingType.VO]: 'Vỏ',
};

export enum PenaltyStatus {
  ACTIVE = 'ACTIVE',
  CANCELED = 'CANCELED',
}

export const PENALTY_STATUS_LABELS: Record<PenaltyStatus, string> = {
  [PenaltyStatus.ACTIVE]: 'Hiệu lực',
  [PenaltyStatus.CANCELED]: 'Đã hủy',
};

/** Default seeds for forwarder_expense_types config table. */
export const FORWARDER_EXPENSE_TYPE_DEFAULTS: Record<string, { name: string; defaultMarkup: boolean; billingLabel: string }> = {
  LIFTING:        { name: 'Phí nâng container',        defaultMarkup: false, billingLabel: 'Phí nâng container' },
  LOWERING:       { name: 'Phí hạ container',           defaultMarkup: false, billingLabel: 'Phí hạ container' },
  WEIGHING:       { name: 'Phí cân hàng',               defaultMarkup: false, billingLabel: 'Phí cân hàng' },
  CUSTOMS:        { name: 'Phí làm tờ khai hải quan',   defaultMarkup: true,  billingLabel: 'Phí hải quan' },
  INFRASTRUCTURE: { name: 'Phí kết cấu hạ tầng',        defaultMarkup: false, billingLabel: 'Phí hạ tầng' },
  INSPECTION:     { name: 'Phí kiểm hóa tại cảng',      defaultMarkup: false, billingLabel: 'Phí kiểm hóa' },
  INSPECTION_SVC: { name: 'Phí phục vụ kiểm hóa',       defaultMarkup: true,  billingLabel: 'Phí phục vụ kiểm hóa' },
  // NEPO-63 — phí nộp hộ chi chỉ dùng để đối soát, không tính lại vào lợi nhuận lô.
  PASSPORT_FEE:   { name: 'Phí nộp hộ chi',             defaultMarkup: true,  billingLabel: 'Phí nộp hộ chi' },
  OTHER:          { name: 'Phí chi hộ khác',             defaultMarkup: false, billingLabel: 'Chi phí khác' },
};

export enum AdvanceRequestStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export enum AdvanceSettlementStatus {
  PENDING = 'PENDING',
  CHECKED_BY_ACCOUNTANT = 'CHECKED_BY_ACCOUNTANT',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export enum ExpenseEntryStatus {
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
}

export const CARRIER_TYPE_LABELS: Record<CarrierType, string> = {
  [CarrierType.OWN]: 'Xe nhà',
  [CarrierType.EXTERNAL]: 'Xe ngoài',
};

export const SETTLEMENT_METHOD_LABELS: Record<SettlementMethod, string> = {
  [SettlementMethod.COMPANY_DIRECT]: 'Công ty trả trực tiếp',
  [SettlementMethod.FORWARDER_ADVANCE]: 'Chi hộ tạm ứng',
};

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  [ApprovalStatus.PENDING]: 'Chờ duyệt',
  [ApprovalStatus.APPROVED]: 'Đã duyệt',
  [ApprovalStatus.REJECTED]: 'Từ chối',
};

/** B2 — Vietnamese labels for `truck_cap_table.role`. */
export const TRUCK_CAP_ROLE_LABELS: Record<TruckCapRole, string> = {
  [TruckCapRole.INVESTOR]: 'Đối tác',
  [TruckCapRole.DRIVER]: 'Lái xe',
};

export const ADVANCE_REQUEST_STATUS_LABELS: Record<AdvanceRequestStatus, string> = {
  [AdvanceRequestStatus.PENDING]: 'Chờ duyệt',
  [AdvanceRequestStatus.APPROVED]: 'Đã duyệt',
  [AdvanceRequestStatus.REJECTED]: 'Từ chối',
};

export const ADVANCE_SETTLEMENT_STATUS_LABELS: Record<AdvanceSettlementStatus, string> = {
  [AdvanceSettlementStatus.PENDING]: 'Chờ xử lý',
  [AdvanceSettlementStatus.CHECKED_BY_ACCOUNTANT]: 'KT đã kiểm tra',
  [AdvanceSettlementStatus.APPROVED]: 'Đã duyệt',
  [AdvanceSettlementStatus.REJECTED]: 'Từ chối',
};

export const TRAILER_STATUS_LABELS: Record<TrailerStatus, string> = {
  [TrailerStatus.ACTIVE]: 'Hoạt động',
  [TrailerStatus.MAINTENANCE]: 'Bảo trì',
  [TrailerStatus.INACTIVE]: 'Ngưng hoạt động',
};

export const TRAILER_TYPE_LABELS: Record<TrailerType, string> = {
  [TrailerType.FT20]: '20FT',
  [TrailerType.FT40]: '40FT',
};

export const VEHICLE_COMPONENT_LABELS: Record<VehicleComponent, string> = {
  [VehicleComponent.TRUCK]: 'Xe đầu kéo',
  [VehicleComponent.TRAILER]: 'Rơ moóc',
};

export const VEHICLE_SCHEDULE_KIND_LABELS: Record<VehicleScheduleKind, string> = {
  [VehicleScheduleKind.MAINTENANCE]: 'Bảo dưỡng',
  [VehicleScheduleKind.INSPECTION]: 'Đăng kiểm',
  [VehicleScheduleKind.INSURANCE]: 'Bảo hiểm',
  [VehicleScheduleKind.ROAD_FEE]: 'Phí đường bộ',
  [VehicleScheduleKind.DOCUMENT]: 'Hồ sơ',
  [VehicleScheduleKind.OTHER]: 'Khác',
};

export const VEHICLE_SCHEDULE_STATUS_LABELS: Record<VehicleScheduleStatus, string> = {
  [VehicleScheduleStatus.ACTIVE]: 'Đang nhắc',
  [VehicleScheduleStatus.COMPLETED]: 'Đã hoàn thành',
  [VehicleScheduleStatus.CANCELLED]: 'Đã hủy',
};

export const TIRE_STATUSES = ['IN_STOCK', 'IN_USE', 'DISPOSED'] as const;
export type TireStatus = typeof TIRE_STATUSES[number];

export const TIRE_STATUS_LABELS: Record<TireStatus, string> = {
  IN_STOCK: 'Dự phòng',
  IN_USE: 'Đang dùng',
  DISPOSED: 'Đã thanh lý',
};

// NEPO-49 — the tyre tracking sheet has exactly 22 numbered slots per vehicle
// (1–10 đầu kéo incl. dự phòng, 11–22 rơ-moóc 3 trục × 4 ô). Both the board
// router's validation and the sheet UI derive from this single number.
export const TYRE_BOARD_POSITION_COUNT = 22;

// Lý do thanh lý lốp (chọn từ danh sách khi tháo lốp để thanh lý). "Khác" cho
// phép nhập ghi chú tự do ở phía UI; backend chỉ bắt buộc chuỗi khác rỗng.
export const TIRE_DISPOSAL_REASONS = [
  'Hư hỏng',
  'Mòn gai lốp',
  'Rò rỉ',
  'Hết tuổi thọ',
  'Bán',
  'Mất',
  'Khác',
] as const;

// ─── Notification ───────────────────────────────────────────────────────────
export enum NotificationType {
  TRIP_CREATED = 'TRIP_CREATED',
  TRIP_DISPATCHED = 'TRIP_DISPATCHED',
  TRIP_IN_TRANSIT = 'TRIP_IN_TRANSIT',
  TRIP_COMPLETED = 'TRIP_COMPLETED',
  TRIP_LOCKED = 'TRIP_LOCKED',
  TRIP_UNLOCKED = 'TRIP_UNLOCKED',
  TRIP_CANCELED = 'TRIP_CANCELED',
  PAYMENT_RECEIVED = 'PAYMENT_RECEIVED',
  PENALTY_CREATED = 'PENALTY_CREATED',
  PENALTY_CANCELED = 'PENALTY_CANCELED',
  OVERDUE_PAYMENT = 'OVERDUE_PAYMENT',
  SALARY_PERIOD_CLOSING = 'SALARY_PERIOD_CLOSING',
  SYSTEM_ANNOUNCEMENT = 'SYSTEM_ANNOUNCEMENT',
  ADVANCE_SETTLEMENT_APPROVED = 'ADVANCE_SETTLEMENT_APPROVED',
}

export const NOTIFICATION_TYPE_LABELS: Record<NotificationType, string> = {
  [NotificationType.TRIP_CREATED]: 'Chuyến mới',
  [NotificationType.TRIP_DISPATCHED]: 'Chuyến đã điều phối',
  [NotificationType.TRIP_IN_TRANSIT]: 'Chuyến đang chạy',
  [NotificationType.TRIP_COMPLETED]: 'Chuyến hoàn thành',
  [NotificationType.TRIP_LOCKED]: 'Chuyến đã khóa',
  [NotificationType.TRIP_UNLOCKED]: 'Chuyến đã mở khóa',
  [NotificationType.TRIP_CANCELED]: 'Chuyến đã hủy',
  [NotificationType.PAYMENT_RECEIVED]: 'Thanh toán nhận được',
  [NotificationType.PENALTY_CREATED]: 'Phạt mới',
  [NotificationType.PENALTY_CANCELED]: 'Hủy phạt',
  [NotificationType.OVERDUE_PAYMENT]: 'Thanh toán quá hạn',
  [NotificationType.SALARY_PERIOD_CLOSING]: 'Sắp chốt kỳ lương',
  [NotificationType.SYSTEM_ANNOUNCEMENT]: 'Thông báo hệ thống',
  [NotificationType.ADVANCE_SETTLEMENT_APPROVED]: 'Phiếu hoàn ứng đã duyệt',
};

/**
 * High-value push whitelist — the ONLY notification types that wake a device,
 * and the role audience each pushes to. Everything else stays in-app only
 * (still recorded in the notification drawer) so low-signal events don't spam
 * every role. Absent types => no push. This is the single knob to tune.
 */
export type PushAudience = 'driver' | 'financial' | 'all';
export const PUSH_RULES: Partial<Record<NotificationType, PushAudience>> = {
  // Driver must act now:
  [NotificationType.TRIP_DISPATCHED]: 'driver',
  [NotificationType.TRIP_CANCELED]: 'driver',
  [NotificationType.PENALTY_CREATED]: 'driver',
  [NotificationType.PENALTY_CANCELED]: 'driver',
  // Office action needed:
  [NotificationType.PAYMENT_RECEIVED]: 'financial',
  [NotificationType.TRIP_UNLOCKED]: 'financial',
  [NotificationType.ADVANCE_SETTLEMENT_APPROVED]: 'all',
};

// ─── Shipment / Lô hàng (NEPO-61) ────────────────────────────────────────────
/** Document types uploadable against a lô (chứng từ: B/L, C/O, kiểm dịch, hun trùng…). */
export enum ShipmentDocType {
  BOOKING = 'BOOKING',
  BL = 'BL',
  CO = 'CO',
  QUARANTINE = 'QUARANTINE',
  FUMIGATION = 'FUMIGATION',
  CUSTOMS_DECLARATION = 'CUSTOMS_DECLARATION',
  OTHER = 'OTHER',
}

export const SHIPMENT_DOC_TYPE_LABELS: Record<ShipmentDocType, string> = {
  [ShipmentDocType.BOOKING]: 'Booking',
  [ShipmentDocType.BL]: 'B/L',
  [ShipmentDocType.CO]: 'C/O',
  [ShipmentDocType.QUARANTINE]: 'Kiểm dịch',
  [ShipmentDocType.FUMIGATION]: 'Hun trùng',
  [ShipmentDocType.CUSTOMS_DECLARATION]: 'Tờ khai hải quan',
  [ShipmentDocType.OTHER]: 'Khác',
};

/** NEPO-63 — window (days) for the "Lô sắp cắt máng" dashboard alert: lô whose
 *  cutoffDate falls within the next N days (hoặc đã qua mà chưa đóng). */
export const SHIPMENT_CUTOFF_WARN_DAYS = 3;

/** Vai được tạo/sửa lô + chứng từ + chi phí lô (NEPO-61/63 phân quyền).
 *  "Ops biển" = FORWARDER (giao nhận); office supervisors giữ quyền quản trị.
 *  Xóa lô không có endpoint. Đọc rộng hơn qua policy.csv (shipments read). */
export const SHIPMENT_WRITE_ROLES: readonly Role[] = [Role.ADMIN, Role.MANAGER, Role.FORWARDER] as const;

/** Vai được tạo/sửa/xóa dòng chi phí lô (POST/PUT/DELETE /costs): WRITE + Kế toán.
 *  Phân tách theo chiều: Giao nhận (FORWARDER) chỉ chạm dòng Trả NCC (SUPPLIER);
 *  Kế toán, Quản lý và Quản trị viên tạo/sửa/xóa được cả Thu khách và Trả NCC.
 *  Lô hàng (POST/PUT /:id) và chứng từ vẫn chỉ SHIPMENT_WRITE_ROLES. */
export const SHIPMENT_COST_EDIT_ROLES: readonly Role[] = [...SHIPMENT_WRITE_ROLES, Role.ACCOUNTANT] as const;

export type ShipmentCostDirection = 'CUSTOMER' | 'SUPPLIER';

/** Roles allowed to create/edit/delete/view CUSTOMER ('Thu khách' = doanh thu báo KH)
 *  cost lines on a shipment. Ops (FORWARDER/DISPATCHER) see and edit Trả NCC only. */
export const SHIPMENT_REVENUE_WRITE_ROLES: readonly Role[] = [
  Role.ADMIN,
  Role.MANAGER,
  Role.ACCOUNTANT,
] as const;

export function canWriteShipmentCostDirection(
  role: Role | string | null | undefined,
  direction: ShipmentCostDirection,
): boolean {
  if (!role) return false;
  if (direction === 'CUSTOMER') {
    return (SHIPMENT_REVENUE_WRITE_ROLES as readonly string[]).includes(role);
  }
  return (SHIPMENT_COST_EDIT_ROLES as readonly string[]).includes(role);
}

export function allowedShipmentCostDirections(
  role: Role | string | null | undefined,
): ShipmentCostDirection[] {
  const allowed: ShipmentCostDirection[] = [];
  if (canWriteShipmentCostDirection(role, 'CUSTOMER')) allowed.push('CUSTOMER');
  if (canWriteShipmentCostDirection(role, 'SUPPLIER')) allowed.push('SUPPLIER');
  return allowed;
}

export * from './api-paths';
