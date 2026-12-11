import { z } from 'zod';
import { partialUpdateSchema } from './partial-update';
import {
  FuelMode, LoadingType, Role, TripStatus,
  TrailerType, TruckStatus, TrailerStatus, DriverStatus, CustomerStatus,
  VehicleComponent, VehicleScheduleKind, VehicleScheduleStatus,
  TIRE_STATUSES,
} from '../constants';

// Agent (command-and-insight assistant) wire contract — directive / widget /
// response / message / live-event schemas. Self-contained module kept separate
// from the entity-CRUD schemas below. See ./agent.ts for the design notes.
export * from './agent';

// Chatbot (agent) performance monitoring — plain TS interfaces + API path
// constants consumed by the ADMIN aggregation API and the dashboard frontend.
export * from './chatbot-metrics';

// Admin LLM provider settings (MiniMax / OpenRouter selection + API keys).
// Zod update schema + response interface; used by the ADMIN-only settings route
// and the frontend config page.
export * from './llm-settings';

// Reusable PATCH helper — strips ZodDefault inside .partial() (Zod v4 applies
// defaults there; see ./partial-update.ts). Kept beside the schemas that wire it.
export * from './faq';

// Lô hàng (Shipment) — NEPO-61 create/update/cost/document schemas.
export * from './shipment';

// Reusable PATCH helper — strips ZodDefault inside .partial() (Zod v4 applies
// defaults there; see ./partial-update.ts). Kept beside the schemas that wire it.
export { partialUpdateSchema } from './partial-update';

// Reusable numeric transform helpers to prevent string concatenation bugs and parse PG numeric types
export const numericMoney = z.union([z.number(), z.string()]).transform((val, ctx) => {
  const num = Number(val);
  if (isNaN(num)) {
    ctx.addIssue({ code: 'custom', message: 'Giá trị tiền tệ không hợp lệ' });
    return z.NEVER;
  }
  return num;
});

export const numericDecimal = z.union([z.number(), z.string()]).transform((val, ctx) => {
  const num = Number(val);
  if (isNaN(num)) {
    ctx.addIssue({ code: 'custom', message: 'Giá trị số không hợp lệ' });
    return z.NEVER;
  }
  return num;
});

const positiveNumeric = z.union([z.number(), z.string()]).transform((val, ctx) => {
  const num = Number(val);
  if (isNaN(num) || num <= 0) {
    ctx.addIssue({ code: 'custom', message: 'Phải là số dương' });
    return z.NEVER;
  }
  return num;
});

const nonNegNumeric = z.union([z.number(), z.string()]).transform((val, ctx) => {
  const num = Number(val);
  if (isNaN(num) || num < 0) {
    ctx.addIssue({ code: 'custom', message: 'Phải là số không âm' });
    return z.NEVER;
  }
  return num;
});

const fullNameField = z.string().max(255).or(z.literal('')).optional();

/**
 * Plausible floor for a diesel pump price (₫/lít). Vietnamese diesel runs roughly
 * 25,000–35,000₫/L, so anything under 1,000₫ is a data-entry slip — in practice
 * the liters value typed into the price column (a 225 L pump-out saved at
 * 225₫/L produced a nonsense 50,625₫ fuel cost, kanban 091026135130). Guarding
 * at save time keeps that class of typo out of the ledger instead of letting
 * accounting discover it in a statement months later.
 */
export const MIN_FUEL_UNIT_PRICE_VND = 1_000;

const fuelUnitPriceMessage =
  `Đơn giá nhiên liệu phải từ ${MIN_FUEL_UNIT_PRICE_VND.toLocaleString('vi-VN')}₫/lít trở lên — có thể đã nhập nhầm số lít vào ô đơn giá`;

/** A fuel unit price with the plausibility floor applied. */
const fuelUnitPrice = positiveNumeric
  .nullable()
  .optional()
  .refine((v) => v == null || v >= MIN_FUEL_UNIT_PRICE_VND, {
    message: fuelUnitPriceMessage,
  });

/** A required fuel unit price (config / price history) with the same floor. */
const requiredFuelUnitPrice = positiveNumeric
  .refine((v) => v >= MIN_FUEL_UNIT_PRICE_VND, { message: fuelUnitPriceMessage });

// ─── Trip ────────────────────────────────────────────────────────────────────

export const tripFuelAllocationSchema = z.object({
  supplierId: z.coerce.number().int().positive().nullable(),
  liters: positiveNumeric,
  // Per-purchase pump price (VND/lít). Null/omitted = priced with the trip's
  // effective price. Positive, with a sanity floor and cap against garbage.
  unitPrice: z.coerce.number().positive().min(MIN_FUEL_UNIT_PRICE_VND, fuelUnitPriceMessage).max(1_000_000_000).nullable().optional(),
  paymentMethod: z.enum(['CREDIT', 'CASH']),
}).superRefine((allocation, ctx) => {
  if (Math.abs(allocation.liters * 100 - Math.round(allocation.liters * 100)) > 1e-8) {
    ctx.addIssue({
      code: 'custom',
      path: ['liters'],
      message: 'Số lít chỉ được có tối đa 2 chữ số thập phân',
    });
  }
  if (allocation.paymentMethod === 'CREDIT' && allocation.supplierId == null) {
    ctx.addIssue({
      code: 'custom',
      path: ['supplierId'],
      message: 'Nhà cung cấp nhiên liệu là bắt buộc khi ghi công nợ',
    });
  }
  if (allocation.paymentMethod === 'CASH' && allocation.supplierId != null) {
    ctx.addIssue({
      code: 'custom',
      path: ['supplierId'],
      message: 'Điểm đổ dầu tiền mặt không gắn với công nợ nhà cung cấp',
    });
  }
});

// Multiple rows per counterparty are the feature (a trip may refuel the same
// supplier twice at different pump prices), so there is deliberately NO
// counterparty-uniqueness refine here — the old uniqueness lived in the DB's
// one-row-per-counterparty unique indexes, which no longer exist.
const tripFuelAllocationsSchema = z.array(tripFuelAllocationSchema).max(10);

export const tripLegSchema = z.object({
  sequence: z.number().int().positive(),
  origin: z.string().min(1),
  destination: z.string().min(1),
  // Allow 0 so accountants can save partial drafts before final figures are entered.
  km: nonNegNumeric,
  loadingType: z.nativeEnum(LoadingType),
});

export const createTripSchema = z.object({
  customerId: z.coerce.number().int().positive(),
  routeId: z.coerce.number().int().positive(),
  truckId: z.coerce.number().int().positive().optional().nullable(),
  driverId: z.coerce.number().int().positive().optional().nullable(),
  cargoTypeId: z.coerce.number().int().positive(),
  departureDate: z.string().min(1),
  customerReference: z.string().optional(),
  // NEPO-61 — optional lô link at creation; validated (existence + same customer) in the trip mutation service.
  shipmentId: z.coerce.number().int().positive().nullable().optional(),
  containerCount: z.coerce.number().int().min(1).max(10).optional(),
  containerTypeId: z.coerce.number().int().positive({ message: 'Loại container là bắt buộc' }),
  fuelMode: z.nativeEnum(FuelMode).optional(),
  fuelSupplierId: z.coerce.number().int().positive().optional().nullable(),
  // Per-trip actual pump price (₫/lít). Optional — when blank the trip falls
  // back to the config snapshot (see fuelPriceApplied). Lets a manager record
  // the real station price at creation instead of only on edit. Guarded by a
  // plausibility floor against liters-typed-as-price typos.
  fuelActualUnitPrice: fuelUnitPrice,
  vatRate: z.number().min(0).max(0.5).optional().default(0),
  carrierType: z.enum(['OWN', 'EXTERNAL']).optional().default('OWN'),
  externalCarrierId: z.number().int().positive().nullable().optional(),
  externalFreightCost: z.number().positive().nullable().optional(),
  externalPlateNumber: z.string().max(20).nullable().optional(),
  externalDriverName: z.string().max(100).nullable().optional(),
  externalDriverPhone: z.string().max(20).nullable().optional(),
}).superRefine((data, ctx) => {
  // OWN carrier trips require truckId and driverId; EXTERNAL trips require external fields
  if ((data.carrierType ?? 'OWN') === 'OWN') {
    if (!data.truckId) {
      ctx.addIssue({ code: 'custom', path: ['truckId'], message: 'Xe đầu kéo là bắt buộc cho chuyến xe nội bộ' });
    }
    if (!data.driverId) {
      ctx.addIssue({ code: 'custom', path: ['driverId'], message: 'Lái xe là bắt buộc cho chuyến xe nội bộ' });
    }
  } else {
    // The carrier must be known when an EXTERNAL trip is created. The truck's
    // plate and the driver contact details arrive later — the plate is required
    // only when the trip is completed (kanban 20260921_4).
    if (!data.externalCarrierId) {
      ctx.addIssue({ code: 'custom', path: ['externalCarrierId'], message: 'Nhà xe ngoài là bắt buộc cho chuyến xe ngoài' });
    }
  }
});

export const reassignTripSchema = z.object({
  carrierType: z.enum(['OWN', 'EXTERNAL']),
  truckId: z.coerce.number().int().positive().nullable().optional(),
  driverId: z.coerce.number().int().positive().nullable().optional(),
  externalCarrierId: z.coerce.number().int().positive().nullable().optional(),
  externalPlateNumber: z.string().max(20).nullable().optional(),
  externalDriverName: z.string().max(100).nullable().optional(),
  externalDriverPhone: z.string().max(20).nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.carrierType === 'OWN') {
    if (!data.truckId) {
      ctx.addIssue({ code: 'custom', path: ['truckId'], message: 'Xe đầu kéo là bắt buộc cho xe nhà' });
    }
    if (!data.driverId) {
      ctx.addIssue({ code: 'custom', path: ['driverId'], message: 'Lái xe là bắt buộc cho xe nhà' });
    }
  }
  // An EXTERNAL reassignment no longer needs the plate up front: the partner
  // assigns the truck later and the plate is only required at completion
  // (kanban 20260921_4).
});

export const updateTripFiguresSchema = z.object({
  // Optional: a figures-only update (quick edit of revenue/fuel/road/salary) may
  // omit legs entirely — trips created without route legs can then still be
  // edited. When present the list must be non-empty (kanban 20260921_3).
  legs: z.array(tripLegSchema).min(1).optional(),
  customerId: z.coerce.number().int().positive().optional(),
  departureDate: z.string().optional(),
  completedAt: z.string().optional(),
  fuelMode: z.nativeEnum(FuelMode),
  fuelLitersOverride: nonNegNumeric.nullable().optional(),
  fuelSupplementLiters: nonNegNumeric.optional(),
  fuelSupplementReason: z.string().optional(),
  fuelActualUnitPrice: fuelUnitPrice,
  fuelSupplierId: z.coerce.number().int().positive().nullable().optional(),
  fuelAllocations: tripFuelAllocationsSchema.optional(),
  tollsDiscount: nonNegNumeric.optional(),
  tollsAddition: nonNegNumeric.optional(),
  tollsStations: z.coerce.number().int().nonnegative().optional(),
  hasReturnCargo: z.boolean().optional(),
  roadAllowanceOverride: nonNegNumeric.nullable().optional(),
  driverSalary: nonNegNumeric.optional(),
  revenue: nonNegNumeric.optional(),
  revenueEmptyReturn: nonNegNumeric.optional(),
  revenueCombine: nonNegNumeric.optional(),
  customerCommission: nonNegNumeric.optional(),
  tripWageDays: z.number().int().nonnegative().optional(),
  twoPointDeliveryBonus: nonNegNumeric.optional(),
  vehicleShiftAllowance: nonNegNumeric.optional(),
  notes: z.string().optional(),
  photoUrls: z.array(z.string()).optional(),
  version: z.number().int().optional(),
  routeId: z.coerce.number().int().positive().optional(),
  vatRate: z.number().min(0).max(0.5).optional(),
  carrierType: z.enum(['OWN', 'EXTERNAL']).optional(),
  externalCarrierId: z.number().int().positive().nullable().optional(),
  externalFreightCost: z.number().positive().nullable().optional(),
  externalPlateNumber: z.string().max(20).nullable().optional(),
  externalDriverName: z.string().max(100).nullable().optional(),
  externalDriverPhone: z.string().max(20).nullable().optional(),
  // NEPO-62 — attach/detach the lô link on edit; shipment info lives on the lô.
  shipmentId: z.coerce.number().int().positive().nullable().optional(),
  truckId: z.coerce.number().int().positive().nullable().optional(),
  driverId: z.coerce.number().int().positive().nullable().optional(),
  trailerType: z.string().max(20).nullable().optional(),
}).superRefine((data, ctx) => {
  if (data.fuelSupplementLiters && data.fuelSupplementLiters > 0) {
    if (!data.fuelSupplementReason || data.fuelSupplementReason.trim() === '') {
      ctx.addIssue({
        code: 'custom',
        message: 'Lý do cấp dầu bổ sung là bắt buộc khi số lít dầu bổ sung lớn hơn 0',
        path: ['fuelSupplementReason'],
      });
    }
  }
  // Revenue override footgun: splits are authoritative when present, so sending
  // `revenue` together with a split silently discards `revenue`. Reject the
  // ambiguous mixed payload with a clear error. (Frontend sends splits only and
  // omits `revenue`, so it is unaffected.) feedback202606 A3 §9.
  if (data.revenue !== undefined &&
      (data.revenueEmptyReturn !== undefined || data.revenueCombine !== undefined)) {
    ctx.addIssue({
      code: 'custom',
      message: 'Gửi `revenue` HOẶC splits (revenueEmptyReturn/revenueCombine), không gửi cả hai.',
      path: ['revenue'],
    });
  }
  if (data.carrierType === 'EXTERNAL' && data.fuelSupplierId != null) {
    ctx.addIssue({
      code: 'custom',
      message: 'Chuyến xe ngoài không có phân bổ nhiên liệu của công ty',
      path: ['fuelSupplierId'],
    });
  }
  if (data.carrierType === 'EXTERNAL' && (data.fuelAllocations?.length ?? 0) > 0) {
    ctx.addIssue({
      code: 'custom',
      message: 'Chuyến xe ngoài không có phân bổ nhiên liệu của công ty',
      path: ['fuelAllocations'],
    });
  }
});

// ─── NEPO-62 — SOA query (Bảng Tổng hợp Công nợ Tháng theo khách hàng) ──────
const soaDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD');
export const customerSoaQuerySchema = z.object({
  from: soaDate,
  to: soaDate,
}).refine((data) => data.from <= data.to, {
  message: 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc',
  path: ['from'],
});

export const bulkUpdateTripFiguresSchema = z.object({
  updates: z.array(z.object({
    tripId: z.coerce.number().int().positive(),
    mode: z.enum(['pre-departure', 'actuals']).default('actuals'),
    // Validate each row's figures independently in the route so one malformed
    // spreadsheet row can return a row error without rejecting the whole batch.
    figures: z.unknown(),
  })).min(1).max(100),
});

// ─── Sổ cái (/ledger consolidated grid) ─────────────────────────────────────
// Spreadsheet-style partial editing is the requirement: every schema below is
// deliberately all-optional (except the draft's two identity fields) so a cell
// can be filled at any point in time without forcing completeness.

const ledgerDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có dạng YYYY-MM-DD');

// ─── NEPO-63 Chốt công nợ (customer receivable book close) ──────────────────
/** Close/reopen a customer's debt book through a day (no future dates). */
export const closeCustomerDebtSchema = z.object({
  until: ledgerDate,
  note: z.string().trim().max(500).optional(),
});

export const ledgerQuerySchema = z.object({
  from: ledgerDate,
  to: ledgerDate,
  customerId: z.coerce.number().int().positive().optional(),
  status: z.nativeEnum(TripStatus).optional(),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
}).refine((data) => data.from <= data.to, {
  message: 'Ngày bắt đầu phải trước hoặc bằng ngày kết thúc',
  path: ['from'],
});

/** One trip_containers row as the PLAN group may edit it (all-optional). */
export const ledgerPlanContainerSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  containerTypeId: z.coerce.number().int().positive().nullable().optional(),
  containerNumber: z.string().max(50, 'Số container không được quá 50 ký tự').optional(),
  // '' clears the seal; a value replaces the (single) existing seal.
  sealNumber: z.string().max(50).optional(),
  cargoWeightKg: nonNegNumeric.nullable().optional(),
});

/** Existing legs are patched by id; new legs must be complete. */
export const ledgerPlanLegSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  sequence: z.coerce.number().int().positive(),
  origin: z.string().max(255).optional(),
  destination: z.string().max(255).optional(),
  km: nonNegNumeric.optional(),
  loadingType: z.nativeEnum(LoadingType).optional(),
}).superRefine((leg, ctx) => {
  if (!leg.id) {
    const missing: string[] = [];
    if (!leg.origin) missing.push('điểm đi');
    if (!leg.destination) missing.push('điểm đến');
    if (leg.km === undefined) missing.push('số km');
    if (missing.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: `Chặng mới cần đầy đủ: ${missing.join(', ')}`,
        path: ['legs'],
      });
    }
  }
});

/** PLAN group PATCH — zero required members by design (partial updates). */
export const updateTripPlanSchema = z.object({
  expectedVersion: z.number().int().optional(),
  departureDate: ledgerDate.optional(),
  notes: z.string().max(2000).optional(),
  customerId: z.coerce.number().int().positive().optional(),
  customerReference: z.string().max(255).optional(),
  legs: z.array(ledgerPlanLegSchema).max(10).optional(),
  containers: z.array(ledgerPlanContainerSchema).max(10).optional(),
}).refine((data) => Object.values(data).some((v) => v !== undefined), {
  message: 'Cần ít nhất một trường để cập nhật',
});

/** MONEY group PATCH — subset of updateTripFiguresSchema, all-optional. */
export const updateLedgerMoneySchema = z.object({
  expectedVersion: z.number().int().optional(),
  revenue: nonNegNumeric.optional(),
  revenueEmptyReturn: nonNegNumeric.optional(),
  revenueCombine: nonNegNumeric.optional(),
  fuelMode: z.nativeEnum(FuelMode).optional(),
  fuelLitersOverride: nonNegNumeric.nullable().optional(),
  fuelActualUnitPrice: fuelUnitPrice,
  fuelSupplierId: z.coerce.number().int().positive().nullable().optional(),
  tollsDiscount: nonNegNumeric.optional(),
  tollsAddition: nonNegNumeric.optional(),
  tollsStations: z.coerce.number().int().nonnegative().optional(),
  hasReturnCargo: z.boolean().optional(),
  roadAllowanceOverride: nonNegNumeric.nullable().optional(),
  driverSalary: nonNegNumeric.optional(),
  twoPointDeliveryBonus: nonNegNumeric.optional(),
  vehicleShiftAllowance: nonNegNumeric.optional(),
  customerCommission: nonNegNumeric.optional(),
  tripWageDays: z.number().int().nonnegative().optional(),
  externalFreightCost: z.number().positive().nullable().optional(),
}).superRefine((data, ctx) => {
  if (Object.values(data).every((v) => v === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'Cần ít nhất một trường để cập nhật' });
  }
  if (data.revenue !== undefined &&
      (data.revenueEmptyReturn !== undefined || data.revenueCombine !== undefined)) {
    ctx.addIssue({
      code: 'custom',
      message: 'Gửi `revenue` HOẶC splits (revenueEmptyReturn/revenueCombine), không gửi cả hai.',
      path: ['revenue'],
    });
  }
});

/** Quick-add draft row: customer + date only, everything else stays blank. */
export const createLedgerDraftSchema = z.object({
  customerId: z.coerce.number().int().positive({ message: 'Khách hàng là bắt buộc' }),
  departureDate: ledgerDate,
  notes: z.string().max(2000).optional(),
});

export type LedgerQueryInput = z.infer<typeof ledgerQuerySchema>;
export type UpdateTripPlanInput = z.infer<typeof updateTripPlanSchema>;
export type UpdateLedgerMoneyInput = z.infer<typeof updateLedgerMoneySchema>;
export type CreateLedgerDraftInput = z.infer<typeof createLedgerDraftSchema>;


// ─── Payment ─────────────────────────────────────────────────────────────────

/**
 * Today's date (YYYY-MM-DD) in the Vietnam office timezone (+07:00). Shifting
 * by the offset before taking the UTC ISO date keeps "today" stable for users
 * west of midnight Indochina time.
 */
function todayVN(): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Payment received date ("Ngày nhận"): defaults to today, may be back-dated
 * for retro entries, never in the future. Parity with the supplier-payment
 * (payables) date field.
 */
const receivedDateField = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày nhận không hợp lệ (YYYY-MM-DD)')
  .refine((d) => d <= todayVN(), { message: 'Ngày nhận không được lớn hơn ngày hôm nay' });

/** Payment channel of a customer receipt: bank transfer (1121) or cash (1111). */
export const paymentMethodSchema = z.enum(['BANK', 'CASH']);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const createPaymentSchema = z.object({
  customerId: z.coerce.number().int().positive(),
  receiptId: z.string().min(1),
  payments: z.array(z.object({
    tripId: z.coerce.number().int().positive(),
    amount: positiveNumeric,
  })).min(1),
  receivedDate: receivedDateField.optional(),
  paymentMethod: paymentMethodSchema.default('BANK'),
});

/** Editable fields of a recorded receivable payment entry. */
export const updatePaymentSchema = z.object({
  amount: positiveNumeric,
  receiptId: z.string().min(1),
  receivedDate: receivedDateField,
  paymentMethod: paymentMethodSchema.optional(),
});

// ─── Penalty ─────────────────────────────────────────────────────────────────

export const createPenaltySchema = z.object({
  driverId: z.coerce.number().int().positive(),
  tripId: z.coerce.number().int().positive().optional(),
  reasonId: z.coerce.number().int().positive().optional(),
  customReason: z.string().optional(),
  amount: positiveNumeric,
  date: z.string().min(1),
});

// ─── Adjustment ──────────────────────────────────────────────────────────────

export const createAdjustmentSchema = z.object({
  tripId: z.coerce.number().int().positive(),
  amount: z.union([z.number(), z.string()]).transform(Number)
    .refine((v) => Number.isFinite(v), { message: 'Số tiền không hợp lệ' }),
  note: z.string().min(1),
  signedAgreementRef: z.string().min(1),
});

// ─── Billing Documents (debit notes + payment statements) ────────────────────
// Saved billing documents. DEBIT_NOTE saves reconcile edited/source-excluded
// and ad-hoc amounts into customer AR via append-only adjustment entries;
// PAYMENT_STATEMENT remains a presentation snapshot only.

export const billingDocumentLineSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  // NEPO-62 — SHIPMENT_COST sources a lô cost row (sourceId = shipment_costs.id).
  sourceType: z.enum(['TRIP', 'EXPENSE', 'ADHOC', 'SHIPMENT_COST']),
  sourceId: z.coerce.number().int().positive().nullable(),
  lineType: z.enum(['FREIGHT', 'SERVICE_FEE', 'ADHOC']),
  typeLabel: z.string().min(1),
  unit: z.string().min(1),
  description: z.string().min(1),
  routeName: z.string().nullable().optional(),
  containerNumbers: z.array(z.string()).nullable().optional(),
  renderData: z.record(z.string(), z.unknown()).nullable().optional(),
  baseAmount: nonNegNumeric,
  amountOverride: nonNegNumeric.nullable().optional(),
  excluded: z.boolean().optional(),
  sortOrder: z.coerce.number().int(),
});

function validateBillingDocumentScope(
  value: {
    type: 'DEBIT_NOTE' | 'PAYMENT_STATEMENT';
    entityType: 'CUSTOMER' | 'CARRIER' | 'VENDOR';
    rangeFrom: string;
    rangeTo: string;
  },
  ctx: z.RefinementCtx,
) {
  if (value.type === 'DEBIT_NOTE' && value.entityType !== 'CUSTOMER') {
    ctx.addIssue({
      code: 'custom',
      path: ['entityType'],
      message: 'Giấy báo nợ chỉ áp dụng cho khách hàng',
    });
  }
  if (value.rangeFrom > value.rangeTo) {
    ctx.addIssue({
      code: 'custom',
      path: ['rangeTo'],
      message: 'Đến ngày phải bằng hoặc sau từ ngày',
    });
  }
}

const billingDocumentDateSchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày phải có định dạng YYYY-MM-DD')
  .refine((value) => {
    const [year, month, day] = value.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return parsed.getUTCFullYear() === year
      && parsed.getUTCMonth() === month - 1
      && parsed.getUTCDate() === day;
  }, 'Ngày không hợp lệ');

export const generateBillingDocumentSchema = z.object({
  type: z.enum(['DEBIT_NOTE', 'PAYMENT_STATEMENT']),
  entityType: z.enum(['CUSTOMER', 'CARRIER', 'VENDOR']),
  entityId: z.coerce.number().int().positive(),
  rangeFrom: billingDocumentDateSchema,
  rangeTo: billingDocumentDateSchema,
  // NEPO-62 — per-lot generation: set shipmentId to draft the debit note of
  // ONE lô hàng. Only valid for customer debit notes.
  shipmentId: z.coerce.number().int().positive().optional(),
}).superRefine((value, ctx) => {
  validateBillingDocumentScope(value, ctx);
  if (value.shipmentId !== undefined && (value.type !== 'DEBIT_NOTE' || value.entityType !== 'CUSTOMER')) {
    ctx.addIssue({
      code: 'custom',
      path: ['shipmentId'],
      message: 'Báo nợ theo lô chỉ áp dụng cho giấy báo nợ khách hàng',
    });
  }
});

export const saveBillingDocumentSchema = z.object({
  type: z.enum(['DEBIT_NOTE', 'PAYMENT_STATEMENT']),
  entityType: z.enum(['CUSTOMER', 'CARRIER', 'VENDOR']),
  entityId: z.coerce.number().int().positive(),
  entityName: z.string().optional(),
  // NEPO-61 — stamps the doc as a lô-scoped billing document (deduped per entity+shipment).
  shipmentId: z.coerce.number().int().positive().nullable().optional(),
  rangeFrom: billingDocumentDateSchema,
  rangeTo: billingDocumentDateSchema,
  note: z.string().nullable().optional(),
  lines: z.array(billingDocumentLineSchema).min(1),
  // Resolved at save time so the chosen template is snapshotted onto the doc
  // (re-exports stay stable). Null/undefined = use resolution (customer/default).
  debitNoteTemplateId: z.coerce.number().int().positive().nullable().optional(),
}).superRefine((value, ctx) => {
  validateBillingDocumentScope(value, ctx);
  if (value.shipmentId != null && (value.type !== 'DEBIT_NOTE' || value.entityType !== 'CUSTOMER')) {
    ctx.addIssue({
      code: 'custom',
      path: ['shipmentId'],
      message: 'Báo nợ theo lô chỉ áp dụng cho giấy báo nợ khách hàng',
    });
  }
});

// ─── Billing document Excel templates ────────────────────────────────────────
// Excel-style templates built around user-defined columns. Each column binds to
// a whitelisted variable so accountants can reproduce customer statement files
// without typing fragile formulas or free-form placeholders.
export const debitNoteColumnVariableSchema = z.enum([
  'rowIndex',
  'departureDate',
  'truckPlate',
  'actionType',
  'origin',
  'destination',
  'deliveryAddress',
  'container20Count',
  'container40Count',
  'containerCount',
  'containerNumbers',
  'routeName',
  'description',
  'lineTypeLabel',
  'unit',
  'amount',
  'freightAmount',
  'serviceFeeAmount',
  'totalAmount',
  'serviceFeeDescription',
  'note',
  'tripCode',
  'documentCode',
]);

export const debitNoteColumnSchema = z.object({
  id: z.string().min(1).max(50),
  label: z.string().min(1).max(80),
  variable: debitNoteColumnVariableSchema,
  // min(0) so users can hide a column (rendered as a 0-width hairline in xlsx).
  width: z.coerce.number().min(0).max(80).default(14),
  align: z.enum(['left', 'center', 'right']).default('left'),
  format: z.enum(['text', 'date', 'number', 'currency']).default('text'),
  total: z.boolean().default(false),
});

export const defaultDebitNoteColumns: Array<z.infer<typeof debitNoteColumnSchema>> = [
  { id: 'ngay', label: 'Ngày tháng', variable: 'departureDate', width: 12, align: 'center', format: 'date', total: false },
  { id: 'chung_tu', label: 'Số\nchứng từ', variable: 'documentCode', width: 12, align: 'center', format: 'text', total: false },
  { id: 'dien_giai', label: 'Diễn giải', variable: 'description', width: 52, align: 'left', format: 'text', total: false },
  { id: 'dvt', label: 'ĐVT', variable: 'unit', width: 9, align: 'center', format: 'text', total: false },
  { id: 'so_luong', label: 'Số lượng', variable: 'containerCount', width: 9, align: 'center', format: 'number', total: false },
  { id: 'don_gia', label: 'Đơn giá', variable: 'amount', width: 15, align: 'right', format: 'currency', total: false },
  { id: 'thanh_tien', label: 'Thành tiền', variable: 'amount', width: 16, align: 'right', format: 'currency', total: true },
];

export const defaultPaymentStatementColumns: Array<z.infer<typeof debitNoteColumnSchema>> = [
  { id: 'stt', label: 'Stt', variable: 'rowIndex', width: 4.56, align: 'center', format: 'number', total: false },
  { id: 'ngay', label: 'Ngày\nthực hiện', variable: 'departureDate', width: 11.28, align: 'center', format: 'date', total: false },
  { id: 'bien_so', label: 'Biển số xe', variable: 'truckPlate', width: 11.7, align: 'center', format: 'text', total: false },
  { id: 'dong_tra', label: 'Đóng/ Trả', variable: 'actionType', width: 8.14, align: 'center', format: 'text', total: false },
  { id: 'diem_di', label: 'Điểm đi/ về', variable: 'origin', width: 18.99, align: 'left', format: 'text', total: false },
  { id: 'diem_hang', label: 'Điểm đóng/ trả hàng', variable: 'destination', width: 40.84, align: 'left', format: 'text', total: false },
  { id: 'dia_chi_hang', label: 'Điểm đóng/ trả hàng', variable: 'deliveryAddress', width: 45.13, align: 'left', format: 'text', total: false },
  { id: 'sl20', label: "20'", variable: 'container20Count', width: 5.41, align: 'center', format: 'number', total: true },
  { id: 'sl40', label: "40'", variable: 'container40Count', width: 6.28, align: 'center', format: 'number', total: true },
  { id: 'so_cont', label: 'Số hiệu cont', variable: 'containerNumbers', width: 15.7, align: 'left', format: 'text', total: false },
  { id: 'gia_vc', label: 'Giá VC \n (Chưa VAT)', variable: 'amount', width: 13.85, align: 'right', format: 'currency', total: true },
  { id: 'phi_chi_ho', label: 'Phí chi hộ', variable: 'serviceFeeAmount', width: 13.85, align: 'right', format: 'currency', total: true },
  { id: 'ghi_chu', label: 'Ghi chú', variable: 'note', width: 8.7, align: 'left', format: 'text', total: false },
];

export const debitNoteTemplateSchema = z.object({
  name: z.string().min(1).max(100),
  isDefault: z.boolean().default(false),
  documentType: z.enum(['DEBIT_NOTE', 'PAYMENT_STATEMENT']).default('DEBIT_NOTE'),
  titleText: z.string().min(1).max(100).default('GIẤY BÁO NỢ'),
  issuerName: z.string().max(200).nullable().default(null),
  issuerAddress: z.string().max(300).nullable().default(null),
  issuerTaxCode: z.string().max(50).nullable().default(null),
  issuerRepresentative: z.string().max(100).nullable().default(null),
  accentColor: z.string().min(1).max(20).default('#1F4E79'),
  showContainerColumn: z.boolean().default(true),
  showUnitColumn: z.boolean().default(true),
  groupingMode: z.enum(['ROUTE', 'LINE_TYPE', 'NONE']).default('ROUTE'),
  columns: z.array(debitNoteColumnSchema).min(1).max(24).default(defaultDebitNoteColumns),
  // Phase 2: rendered read-only in UI; reserved for a future vndToWords() helper.
  amountInWords: z.boolean().default(false),
  orientation: z.enum(['landscape', 'portrait']).default('portrait'),
  termsText: z.string().nullable().default('Vui lòng ghi số tham chiếu giấy báo nợ này trong chứng từ thanh toán'),
  signatureLeftLabel: z.string().max(100).nullable().default('Khách hàng'),
  signatureLeftName: z.string().max(100).nullable().default(null),
  signatureRightLabel: z.string().max(100).nullable().default('Người lập'),
  signatureRightName: z.string().max(100).nullable().default('Phan Kim Phụng'),
});

export type DebitNoteTemplateInput = z.infer<typeof debitNoteTemplateSchema>;
export type DebitNoteColumnInput = z.infer<typeof debitNoteColumnSchema>;
export type DebitNoteColumnVariableInput = z.infer<typeof debitNoteColumnVariableSchema>;

// ─── Commission (manual posting) ────────────────────────────────────────────
// Records a commission payable owed to a supplier (VENDOR ledger, COMMISSION
// txnType). Not trip-scoped — `tripId` is optional context only.

export const commissionSchema = z.object({
  supplierId: z.coerce.number().int().positive(),
  amount: z.union([z.number(), z.string()]).transform(Number)
    // > 0 + upper-bound backstop (≤ 1 billion VND) against catastrophic typos
    // (e.g. extra zeros / VND-vs-thousands confusion) on a manual money entry
    // with no approval workflow. A formatted-amount confirm step in the UI is
    // the recommended further guard. (Architect CRITICAL #2.)
    .refine((v) => Number.isFinite(v) && v > 0 && v <= 1_000_000_000, { message: 'Số tiền hoa hồng không hợp lệ (phải > 0 và ≤ 1 tỷ VND)' }),
  tripId: z.coerce.number().int().positive().optional(),
  note: z.string().trim().max(500).optional(),
});

export type CommissionInput = z.infer<typeof commissionSchema>;

// ─── Driver payout (B1 — feedback202606 GAP 4) ───────────────────────────────
// Records a salary/cash payout to a driver. Posts a DRIVER_PAYOUT debit on the
// DRIVER ledger, reducing the company's payable balance for that driver.

export const driverPayoutSchema = z.object({
  amount: z.union([z.number(), z.string()]).transform(Number)
    .refine((v) => Number.isFinite(v) && v > 0 && v <= 1_000_000_000, { message: 'Số tiền thanh toán không hợp lệ (phải > 0 và ≤ 1 tỷ VND)' }),
  method: z.enum(['CASH', 'BANK']),
  payoutDate: z.string().min(1, 'Ngày thanh toán là bắt buộc'),
  note: z.string().trim().max(500).optional(),
  receiptId: z.string().trim().max(100).optional(),
});

export type DriverPayoutInput = z.infer<typeof driverPayoutSchema>;

// ─── Auth ────────────────────────────────────────────────────────────────────

export const loginSchema = z.object({
  identifier: z.string().min(1),
  password: z.string().min(1),
});

export const createUserSchema = z.object({
  username: z.string().min(2).optional(),
  email: z.string().email('Email không hợp lệ').or(z.literal('')).optional(),
  fullName: fullNameField,
  phone: z.string().min(6).optional(),
  password: z.string().min(6),
  role: z.nativeEnum(Role),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional().default('ACTIVE'),
  // Driver-profile fields — only meaningful when role === DRIVER. The user
  // service uses these to create the linked `drivers` row on the same transaction.
  baseSalary: nonNegNumeric.optional(),
  socialInsurance: nonNegNumeric.optional(),
  assignedTruckId: z.number().int().positive().nullable().optional(),
  // Lái xe chung xe — truck_cap_table row ids ("dòng góp vốn") to link to this
  // account. Only valid with role === DRIVER; the service refuses other roles.
  truckCapRowIds: z.array(z.number().int().positive()).optional(),
}).refine(data => data.username || data.email || data.phone, {
  message: 'Phải cung cấp ít nhất một trong: username, email, hoặc số điện thoại',
});

export const updateUserSchema = z.object({
  role: z.nativeEnum(Role).optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional(),
  password: z.string().min(6).optional(),
  username: z.string().min(1).max(100).optional(),
  fullName: fullNameField,
  email: z.string().email().or(z.literal('')).optional(),
  phone: z.string().min(6).or(z.literal('')).optional(),
  // Driver-profile fields — upserted onto the linked `drivers` row when the
  // resulting role is DRIVER. Optional so non-driver payloads validate unchanged.
  baseSalary: nonNegNumeric.optional(),
  socialInsurance: nonNegNumeric.optional(),
  assignedTruckId: z.number().int().positive().nullable().optional(),
  // Lái xe chung xe — REPLACE set of linked truck_cap_table row ids. Present
  // (including []) replaces the account's links; omitted leaves them untouched.
  // Only valid with role === DRIVER.
  truckCapRowIds: z.array(z.number().int().positive()).optional(),
});

export const updateProfileSchema = z.object({
  username: z.string().min(1, 'Tên đăng nhập không được để trống').max(100).optional(),
  fullName: fullNameField,
  email: z.string().email('Email không hợp lệ').or(z.literal('')).optional(),
  phone: z.string().min(6, 'Số điện thoại quá ngắn').or(z.literal('')).optional(),
}).refine(data => data.username || data.fullName !== undefined || data.email || data.phone, {
  message: 'Phải cung cấp ít nhất một trong: username, họ tên, email, hoặc số điện thoại',
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Vui lòng nhập mật khẩu hiện tại'),
  newPassword: z.string().min(6, 'Mật khẩu mới phải có ít nhất 6 ký tự').max(128, 'Mật khẩu quá dài'),
});

// ─── CRUD ────────────────────────────────────────────────────────────────────

export const customerSchema = z.object({
  name: z.string().min(1),
  shortName: z.string().max(120).optional().nullable(),
  taxCode: z.string().optional(),
  contactPerson: z.string().optional(),
  phone: z.string().optional(),
  contactInfo: z.string().optional(),
  creditLimit: nonNegNumeric.optional(),
  status: z.nativeEnum(CustomerStatus).optional().default(CustomerStatus.ACTIVE),
  isCarrier: z.boolean().optional().default(false),
  debitNoteMode: z.enum(['MONTHLY', 'PER_BATCH']).optional().default('MONTHLY'),
  debitNoteTemplateId: z.number().int().positive().optional().nullable(),
  linkedSupplierId: z.number().int().positive().optional().nullable(),
});

export const truckSchema = z.object({
  licensePlate: z.string().min(1),
  trailerPlateNumber: z.string().optional().nullable(),
  trailerType: z.nativeEnum(TrailerType).optional().nullable(),
  currentTrailerId: z.number().optional().nullable(),
  status: z.nativeEnum(TruckStatus).optional().default(TruckStatus.ACTIVE),
  // N5 / A12 + B4: ISO 'YYYY-MM-DD' or null/empty. Accepted on create + update.
  nextInspectionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  insuranceExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  lastOilServiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
});

export const trailerSchema = z.object({
  licensePlate: z.string().min(1),
  type: z.nativeEnum(TrailerType),
  status: z.nativeEnum(TrailerStatus).optional().default(TrailerStatus.ACTIVE),
});

// ─── N1 — Tires ───────────────────────────────────────────────────────────
// `serial` is the immutable identity; the rest is optional lifecycle metadata.
// cost is coerced (form inputs send strings) into a number for storage.
export const tireSchema = z.object({
  serial: z.string().trim().min(1, 'Số serial lốp không được để trống').max(64),
  truckId: z.coerce.number().int().positive().optional().nullable(),
  // A tire mounts on EITHER a truck (đầu kéo) or a trailer (rơ-moóc); both are
  // nullable so a spare in stock has neither set.
  trailerId: z.coerce.number().int().positive().optional().nullable(),
  position: z.string().trim().min(1).max(64).optional().nullable(),
  size: z.string().max(32).optional().nullable(),
  installedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  removedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  supplierId: z.coerce.number().int().positive().optional().nullable(),
  cost: numericMoney.optional().default(0),
  // Ngày mua lốp (replaces the old warranty-expiry field). Drives "tuổi lốp".
  purchasedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  disposalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  disposalReason: z.string().trim().max(120).optional().nullable(),
  status: z.enum(TIRE_STATUSES).optional().default('IN_STOCK'),
});

// Install accepts either a truck or a trailer target (exactly one required).
export const installTireSchema = z.object({
  truckId: z.coerce.number().int().positive().optional().nullable(),
  trailerId: z.coerce.number().int().positive().optional().nullable(),
  position: z.string().trim().min(1).max(64).optional().nullable(),
}).refine((d) => d.truckId || d.trailerId, {
  message: 'Phải chọn xe đầu kéo hoặc rơ-moóc để lắp lốp',
  path: ['truckId'],
});

// Transfer a mounted tire to another vehicle (exactly one target required).
// Mirrors installTireSchema; kept separate so messages + future divergence stay clear.
export const transferTireSchema = z.object({
  truckId: z.coerce.number().int().positive().optional().nullable(),
  trailerId: z.coerce.number().int().positive().optional().nullable(),
  position: z.string().trim().min(1).max(64).optional().nullable(),
}).refine((d) => d.truckId || d.trailerId, {
  message: 'Phải chọn xe đầu kéo hoặc rơ-moóc để chuyển lốp',
  path: ['truckId'],
});

export const disposeTireSchema = z.object({
  reason: z.string().trim().min(1, 'Chọn lý do thanh lý').max(120),
});

export const tirePositionSchema = z.object({
  name: z.string().trim().min(1, 'Tên vị trí lốp không được để trống').max(64),
  sortOrder: z.coerce.number().int().min(0).optional().default(0),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional().default('ACTIVE'),
});

// ─── NEPO-49 — Tyre board (Bảng theo dõi lốp) ─────────────────────────────
// Inline cell edit on the sheet: any subset of the slot's data row. Omitted
// field = keep current value; '' = clear. Data entry — records NO history
// row; the "Thay lốp" flow below is the one that does.
export const tyreBoardSlotUpdateSchema = z.object({
  serial: z.string().trim().max(64, 'Số seri tối đa 64 ký tự').optional(),
  brand: z.string().trim().max(64, 'Nhãn hiệu tối đa 64 ký tự').optional(),
  size: z.string().trim().max(32, 'Cỡ lốp tối đa 32 ký tự').optional(),
  treadType: z.string().trim().max(16, 'Loại gai tối đa 16 ký tự').optional(),
  model: z.string().trim().max(64, 'Model tối đa 64 ký tự').optional(),
  note: z.string().trim().max(255, 'Ghi chú tối đa 255 ký tự').optional(),
  lastChangedAt: z.union([
    z.literal(''),
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày thay phải có dạng YYYY-MM-DD'),
  ]).optional(),
});

// Thay lốp: a replacement must carry the new serial + the day it happened.
export const tyreBoardChangeSchema = z.object({
  newSerial: z.string().trim().min(1, 'Nhập số seri lốp mới').max(64, 'Số seri tối đa 64 ký tự'),
  changedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày thay phải có dạng YYYY-MM-DD'),
});

export const routeSchema = z.object({
  name: z.string().min(1),
  distanceKm: positiveNumeric.optional(),
  isMountain: z.boolean().optional().default(false),
  fixedFuelAllowance: nonNegNumeric.nullable().optional(),
  tollsStations: nonNegNumeric.nullable().optional(),
  driverSalary: nonNegNumeric.nullable().optional(),
  defaultLegs: z.array(z.object({
    origin: z.string(),
    destination: z.string(),
    km: z.coerce.number().nonnegative(),
    loadingType: z.enum([LoadingType.HANG, LoadingType.VO]),
  })).optional().nullable(),
});

export const cargoTypeSchema = z.object({
  name: z.string().min(1),
  requiresPhotos: z.boolean().optional().default(false),
});

export const pricingTableSchema = z.object({
  customerId: z.coerce.number().int().positive(),
  routeId: z.coerce.number().int().positive(),
  price: positiveNumeric,
});

export const roadAllowanceSchema = z.object({
  routeId: z.coerce.number().int().positive(),
  trailerType: z.nativeEnum(TrailerType),
  baseAmount: positiveNumeric,
});

export const fuelConfigSchema = z.object({
  loadedNorm: positiveNumeric,
  emptyNorm: positiveNumeric,
  supplement: nonNegNumeric.optional().default(3),
  unitPrice: requiredFuelUnitPrice,
  warningThreshold: nonNegNumeric.optional().default(37),
  criticalThreshold: nonNegNumeric.optional().default(40),
});

export const fuelPriceHistorySchema = z.object({
  unitPrice: requiredFuelUnitPrice,
  effectiveDate: z.string().min(1),
  note: z.string().optional(),
});

export const companyInfoSchema = z.object({
  // Only the company name is compulsory — everything else may legitimately be
  // unknown yet (fresh company, no bank account, no public email) and must
  // not block saving. Document templates render blanks for empty values.
  name: z.string().trim().min(1, 'Tên công ty là bắt buộc'),
  address: z.string().trim().default(''),
  taxCode: z.string().trim().default(''),
  representative: z.string().trim().default(''),
  representativeTitle: z.string().trim().default(''),
  bankAccount: z.string().trim().default(''),
  bankName: z.string().trim().default(''),
  phone: z.string().trim().default(''),
  email: z.string().trim().default(''),
  logoStorageKey: z.string().nullable().optional(),
});

export const penaltyReasonSchema = z.object({
  reasonText: z.string().min(1),
  defaultAmount: nonNegNumeric,
  severity: z.enum(['low', 'mid', 'high']).default('mid'),
});

export const driverSchema = z.object({
  name: z.string().min(1),
  phone: z.string().optional(),
  assignedTruckId: z.number().int().positive().nullable().optional(),
  baseSalary: nonNegNumeric.optional(),
  socialInsurance: nonNegNumeric.optional(),
  status: z.nativeEnum(DriverStatus).optional().default(DriverStatus.ACTIVE),
});

export const managementFeeSchema = z.object({
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000),
  amount: nonNegNumeric,
});

// Cap-table snapshot. The application drives ownership through `percentage`
// (0–100); `contributionAmount` is optional book-keeping kept here so the
// schema matches the underlying table without forcing every CRUD payload
// to supply it.
export const capTableSchema = z.object({
  partnerName: z.string().min(1),
  percentage: z.union([z.number(), z.string()]).optional()
    .transform(v => v == null ? undefined : Number(v))
    .refine(v => v == null || (v >= 0 && v <= 100), { message: 'Tỷ lệ phải trong khoảng 0–100' }),
  contributionAmount: z.union([z.number(), z.string()]).optional()
    .transform(v => v == null ? undefined : Number(v))
    .refine(v => v == null || v >= 0, { message: 'Số tiền góp vốn không hợp lệ' }),
  effectiveDate: z.string().min(1),
});

// F3 — per-vehicle cap-table write. `truckId` scopes the entry to a truck;
// `percentage` is the explicit owner share (0–100) of that truck's profit.
// B2 — `role` labels the partner (INVESTOR capital partner [default] or
// DRIVER driver-contributor). The split math is owner-agnostic; role only
// labels the row for UI display.
export const truckCapSchema = z.object({
  truckId: z.union([z.number(), z.string()]).transform(v => Number(v))
    .refine(v => Number.isInteger(v) && v > 0, { message: 'truckId không hợp lệ' }),
  partnerName: z.string().min(1),
  percentage: z.union([z.number(), z.string()]).transform(v => Number(v))
    .refine(v => v >= 0 && v <= 100, { message: 'Tỷ lệ phải trong khoảng 0–100' }),
  role: z.enum(['INVESTOR', 'DRIVER']).default('INVESTOR'),
  effectiveDate: z.string().min(1),
});

// ─── Salary Period ──────────────────────────────────────────────────────────────

/** Per-month salary period override */
export const salaryPeriodSchema = z.object({
  month: z.number().int().min(1).max(12),
  year: z.number().int().min(2000),
  startDate: z.string().min(1),
  endDate: z.string().min(1),
  label: z.string().optional(),
});

/** Global default salary period configuration */
export const salaryPeriodDefaultSchema = z.object({
  defaultStartDay: z.number().int().min(1).max(28),
  defaultEndDay: z.number().int().min(1).max(31),
});

// ─── Supplier & Expense ────────────────────────────────────────────────────────

export const supplierSchema = z.object({
  name: z.string().min(1),
  shortName: z.string().trim().min(1).max(120).nullable().optional(),
  contactPerson: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  taxCode: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional().default('ACTIVE'),
  linkedCustomerId: z.number().int().positive().optional().nullable(),
  isFuelSupplier: z.boolean().optional().default(false),
});

export const expenseCategorySchema = z.object({
  name: z.string().min(1),
  isRenewable: z.boolean().optional().default(false),
  reminderLeadDays: z.number().int().positive().nullable().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional().default('ACTIVE'),
});

// Date columns reject the empty string — normalise "" → null so the form can submit
// blank optional dates without forcing the client to strip them.
const optionalDate = z.string().optional().nullable().transform((v) => (v === '' ? null : v));

const optionalText = z.string().max(2000).optional().nullable().transform((v) => {
  if (v == null) return null;
  const trimmed = v.trim();
  return trimmed === '' ? null : trimmed;
});
const optionalDocumentNumber = z.string().max(120).optional().nullable().transform((v) => {
  if (v == null) return null;
  const trimmed = v.trim();
  return trimmed === '' ? null : trimmed;
});

const offsetDateTime = z.string().datetime({ offset: true, message: 'Thời gian phải có múi giờ rõ ràng' });

const booleanish = z.union([z.boolean(), z.enum(['true', 'false'])]).transform((value) => (
  value === true || value === 'true'
));

export const expenseSchema = z.object({
  expenseDate: z.string().min(1),
  supplierId: z.coerce.number().int().positive(),
  categoryId: z.coerce.number().int().positive(),
  truckId: z.coerce.number().int().positive().optional().nullable(),
  vehicleComponent: z.enum(['TRUCK', 'TRAILER']).optional().default('TRUCK'),
  amount: positiveNumeric,
  paymentStatus: z.enum(['PAID', 'UNPAID']),
  validFrom: optionalDate,
  validTo: optionalDate,
  receiptId: z.string().optional(),
  note: z.string().optional(),
});

export const postgresSerialIdSchema = z.coerce.number()
  .int()
  .positive()
  .max(2_147_483_647, 'ID vượt quá giới hạn cho phép');

const vehicleScheduleMutationSchema = z.object({
  vehicleComponent: z.nativeEnum(VehicleComponent),
  vehicleId: postgresSerialIdSchema,
  kind: z.nativeEnum(VehicleScheduleKind),
  title: z.string().trim().min(1, 'Tiêu đề không được để trống').max(255),
  documentNumber: optionalDocumentNumber,
  notes: optionalText,
  dueAt: offsetDateTime,
  remindAt: offsetDateTime,
});

export const createVehicleScheduleSchema = vehicleScheduleMutationSchema.superRefine((data, ctx) => {
  if (new Date(data.remindAt).getTime() > new Date(data.dueAt).getTime()) {
    ctx.addIssue({
      code: 'custom',
      path: ['remindAt'],
      message: 'Thời gian nhắc không được sau hạn xử lý',
    });
  }
});

// PATCH shape — partialUpdateSchema instead of bare `.partial()` so a future
// create-time default on the mutation schema can never reset a stored column
// on a sparse update (Zod v4 applies defaults inside .partial()).
export const updateVehicleScheduleSchema = partialUpdateSchema(vehicleScheduleMutationSchema).superRefine((data, ctx) => {
  if (data.remindAt && data.dueAt && new Date(data.remindAt).getTime() > new Date(data.dueAt).getTime()) {
    ctx.addIssue({
      code: 'custom',
      path: ['remindAt'],
      message: 'Thời gian nhắc không được sau hạn xử lý',
    });
  }
});

export const vehicleScheduleListQuerySchema = z.object({
  vehicleComponent: z.nativeEnum(VehicleComponent).optional(),
  vehicleId: postgresSerialIdSchema.optional(),
  history: booleanish.optional().default(false),
  status: z.nativeEnum(VehicleScheduleStatus).optional(),
}).superRefine((data, ctx) => {
  if (data.status && !data.history) {
    ctx.addIssue({
      code: 'custom',
      path: ['status'],
      message: 'Chỉ được lọc trạng thái khi đang xem lịch sử',
    });
  }
});

export const vendorPaymentSchema = z.object({
  supplierId: z.coerce.number().int().positive(),
  receiptId: z.string().min(1),
  amount: positiveNumeric,
  date: z.string().min(1),
  confirmOverpay: z.boolean().optional(),
});

// ─── Forwarder catalogs ──────────────────────────────────────────────────────

export const containerTypeSchema = z.object({
  code: z.string().min(1, 'Mã loại container không được để trống').max(20),
  name: z.string().min(1, 'Tên loại container không được để trống').max(50),
  notes: z.string().optional().nullable(),
});

export const sealTypeSchema = z.object({
  name: z.string().min(1, 'Tên loại seal không được để trống').max(50),
  notes: z.string().optional().nullable(),
});

export const portSchema = z.object({
  name: z.string().min(1, 'Tên cảng/bãi không được để trống').max(255),
  code: z.string().max(20).optional().nullable(),
  address: z.string().optional().nullable(),
  city: z.string().max(100).optional().nullable(),
  notes: z.string().optional().nullable(),
});

// ─── Forwarder ──────────────────────────────────────────────────────────────

export const tripContainerSchema = z.object({
  tripId: z.coerce.number().int().positive(),
  containerTypeId: z.coerce.number().int().positive().optional().nullable(),
  containerNumber: z.string().max(50, 'Số container không được quá 50 ký tự').optional().nullable().transform(v => (v === '' ? null : v)),
  sealNumber: z.string().max(20, 'Số seal không được quá 20 ký tự').optional().nullable(),
  cargoWeightKg: nonNegNumeric.optional().nullable(),
  notes: z.string().optional().nullable(),
  // Phase 2: optional initial seals list (customs seal, carrier seal, …).
  // When present, each entry becomes a row in trip_container_seals.
  seals: z.lazy(() => z.array(tripContainerSealSchema)).optional(),
});

// ─── Multi-seal (Phase 2) ───────────────────────────────────────────────
// A container can have multiple seals (customs seal, carrier seal, etc.).
// sealType is a free-form string ("Customs", "Carrier", …) — no enum, since
// drivers may write whatever label fits. Each seal is its own row in
// trip_container_seals and may carry its own photo (via trip_photos.trip_container_id).
export const tripContainerSealSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  sealNumber: z.string().min(1, 'Số seal không được để trống').max(50),
  sealType: z.string().max(30).optional().nullable().transform(v => (v === '' ? null : v)),
  notes: z.string().optional().nullable().transform(v => (v === '' ? null : v)),
});

// Patch payload used by the driver when correcting an existing container
// (Sửa / change number / re-photo). All fields optional; only the fields the
// driver actually sends will be updated on the row.
export const tripContainerPatchSchema = z.object({
  containerTypeId: z.coerce.number().int().positive().optional().nullable(),
  containerNumber: z.string().max(50, 'Số container không được quá 50 ký tự').optional().nullable().transform(v => (v === '' ? null : v)),
  sealNumber: z.string().optional().nullable().transform(v => (v === '' ? null : v)),
  cargoWeightKg: nonNegNumeric.optional().nullable(),
  notes: z.string().optional().nullable().transform(v => (v === '' ? null : v)),
  // New seals to add. Driver one-at-a-time flow sends a single-element list;
  // office flow may send many. Existing seals are reconciled via the
  // dedicated PUT /seals endpoint, not this patch.
  addSeals: z.array(tripContainerSealSchema).optional(),
});

// Batch upsert payload used by the trip-edit form: the client sends the full
// desired list of container instances for a trip, and the backend reconciles
// (insert new, update existing by id, delete the rest). Each container may
// carry a full seals[] list, reconciled the same way by id. sealNumber
// (scalar) is kept for back-compat — when seals[] is absent, backend writes
// the scalar value as the container's first seal row.
//
// `clientKey` is the client's stable row identity (the editor's `_key`). It is
// NEVER persisted — the backend echoes it on the matching returned item so the
// caller can map its pre-save rows to the saved rows exactly. Matching rows to
// saved containers by content/position (number, list index) misattributed
// photos to the wrong container when rows were blank/reordered; the echoed key
// makes that binding exact (prod trip TRP-202610-0029).
export const tripContainerBatchSchema = z.object({
  containers: z.array(z.object({
    id: z.coerce.number().int().positive().optional(),
    clientKey: z.string().min(1).max(64).optional(),
    containerTypeId: z.coerce.number().int().positive().optional().nullable(),
    containerNumber: z.string().max(50, 'Số container không được quá 50 ký tự').optional().nullable().transform(v => (v === '' ? null : v)),
    sealNumber: z.string().optional().nullable().transform(v => (v === '' ? null : v)),
    cargoWeightKg: nonNegNumeric.optional().nullable(),
    notes: z.string().optional().nullable().transform(v => (v === '' ? null : v)),
    seals: z.array(tripContainerSealSchema).optional(),
  })),
});

// Full reconcile payload for one container's seals. PUT /containers/:id/seals
// accepts this — incoming seals[] becomes the desired full list (matched by
// id; the rest are inserted; missing existing ids are deleted).
export const tripContainerSealBatchSchema = z.object({
  seals: z.array(tripContainerSealSchema),
});

export const ANCILLARY_EXPENSE_TYPES = [
  'LIFTING', 'LOWERING', 'WEIGHING', 'CUSTOMS',
  'INFRASTRUCTURE', 'INSPECTION', 'INSPECTION_SVC', 'OTHER',
] as const;

export type AncillaryExpenseType = typeof ANCILLARY_EXPENSE_TYPES[number];

export const baseTripExpenseSchema = z.object({
  tripId: z.coerce.number().int().positive(),
  expenseType: z.enum(ANCILLARY_EXPENSE_TYPES),
  buyAmount: z.number().positive(),
  sellAmount: z.number().min(0).optional().default(0),
  settlementMethod: z.enum(['COMPANY_DIRECT', 'FORWARDER_ADVANCE']).default('FORWARDER_ADVANCE'),
  supplierId: z.number().int().positive().optional(),
  forwarderId: z.number().int().positive().optional(),
  invoiceNumber: z.string().max(50).optional(),
  invoiceDate: z.string().optional(),
  declarationNumber: z.string().max(50).optional(),
  containerNumber: z.string().max(20).optional(),
  /** B5: authoritative container FK (id of a trip_containers row on this trip).
   *  When present the server mirrors `containerNumber` from it so the label
   *  can never drift from a real container. */
  tripContainerId: z.number().int().positive().nullish(),
  note: z.string().optional(),
});

export const tripExpenseSchema = baseTripExpenseSchema.superRefine((data, ctx) => {
  if (data.settlementMethod === 'FORWARDER_ADVANCE' && !data.forwarderId) {
    ctx.addIssue({
      code: 'custom',
      path: ['forwarderId'],
      message: 'Cần chọn nhân viên giao nhận cho khoản chi hộ tạm ứng',
    });
  }
  if (data.expenseType === 'CUSTOMS' && !data.declarationNumber) {
    ctx.addIssue({
      code: 'custom',
      path: ['declarationNumber'],
      message: 'Số tờ khai là bắt buộc cho phí hải quan',
    });
  }
});

export const forwarderExpenseTypeSchema = z.object({
  code: z.string().min(1).max(50),
  name: z.string().min(1, 'Tên loại chi phí không được để trống').max(100),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  defaultMarkup: z.boolean().optional(),
  billingLabel: z.string().max(120).nullable().optional(),
  vatRate: z.union([z.string(), z.number()]).optional()
    .transform(v => v == null ? undefined : Number(v))
    .refine(v => v == null || (Number.isFinite(v) && v >= 0 && v <= 1), {
      message: 'Tỷ lệ VAT phải từ 0 đến 1 (VD: 0.08 cho 8%)',
    }),
});

export const debtOffsetSchema = z.object({
  customerId: z.number().int().positive(),
  supplierId: z.number().int().positive(),
  offsetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày không hợp lệ'),
  note: z.string().optional(),
  // NOTE: no `amount` field — server computes min(arBalance, apBalance)
});

export const createAdvanceRequestSchema = z.object({
  amount: positiveNumeric,
  reason: z.string().min(1, 'Lý do tạm ứng không được để trống'),
});

/**
 * Edit payload for an existing advance request. Deliberately the same shape as
 * create — a request is amended wholesale, never patched field-by-field, so a
 * missing field can never leave a half-updated amount/reason pair behind.
 */
export const updateAdvanceRequestSchema = createAdvanceRequestSchema;

const positiveIds = z.array(z.coerce.number().int().positive());
const uniquePositiveIds = positiveIds
  .refine(ids => new Set(ids).size === ids.length, 'Danh sách không được chứa mục trùng lặp');
const uniquePositiveIdsMinOne = positiveIds
  .min(1, 'Phải chọn ít nhất 1 yêu cầu tạm ứng')
  .refine(ids => new Set(ids).size === ids.length, 'Danh sách không được chứa mục trùng lặp');

export const createAdvanceSettlementSchema = z.object({
  totalExpenseAmount: nonNegNumeric.optional(),
  refundAmount: nonNegNumeric.optional().default(0),
  reimbursementAmount: nonNegNumeric.optional().default(0),
  note: z.string().optional().nullable(),
  tripExpenseIds: uniquePositiveIds.optional(),
  advanceRequestIds: uniquePositiveIdsMinOne,
});

export const updateAdvanceSettlementSchema = z.object({
  refundAmount: nonNegNumeric,
  reimbursementAmount: nonNegNumeric.optional().default(0),
  note: z.string().trim().max(2000).optional().nullable(),
  tripExpenseIds: uniquePositiveIds,
  advanceRequestIds: uniquePositiveIdsMinOne,
});

// ─── Trip instructions (N2 / B1.3) ─────────────────────────────────────────
// Upsert payload for PUT /api/trips/:id/instructions. All fields optional —
// omitted fields clear to null so managers can wipe guidance.
export const upsertTripInstructionsSchema = z.object({
  contactName: z.string().max(100).nullish(),
  // Phone renders as a tel: href on the driver page — constrain to plausible
  // dial characters to keep the href well-formed.
  contactPhone: z.string().max(20).regex(/^[0-9+()\-\s]*$/).nullish(),
  // Capped to avoid unbounded text payloads on an unbounded `text` column.
  notes: z.string().max(2000).nullish(),
});

// ─── Inferred types ──────────────────────────────────────────────────────────

export type CreateTripInput = z.infer<typeof createTripSchema>;
export type UpdateTripFiguresInput = z.infer<typeof updateTripFiguresSchema>;
export type BulkUpdateTripFiguresInput = z.infer<typeof bulkUpdateTripFiguresSchema>;
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;

export type UpdatePaymentInput = z.infer<typeof updatePaymentSchema>;
export type CreatePenaltyInput = z.infer<typeof createPenaltySchema>;
export type CreateAdjustmentInput = z.infer<typeof createAdjustmentSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type CustomerInput = z.infer<typeof customerSchema>;
export type TruckInput = z.infer<typeof truckSchema>;
export type TrailerInput = z.infer<typeof trailerSchema>;
export type TireInput = z.infer<typeof tireSchema>;
export type InstallTireInput = z.infer<typeof installTireSchema>;
export type TyreBoardSlotUpdateInput = z.infer<typeof tyreBoardSlotUpdateSchema>;
export type TyreBoardChangeInput = z.infer<typeof tyreBoardChangeSchema>;
export type DisposeTireInput = z.infer<typeof disposeTireSchema>;
export type TirePositionInput = z.infer<typeof tirePositionSchema>;
export type RouteInput = z.infer<typeof routeSchema>;
export type CargoTypeInput = z.infer<typeof cargoTypeSchema>;
export type PricingTableInput = z.infer<typeof pricingTableSchema>;
export type RoadAllowanceInput = z.infer<typeof roadAllowanceSchema>;
export type FuelConfigInput = z.infer<typeof fuelConfigSchema>;
export type CompanyInfoInput = z.infer<typeof companyInfoSchema>;
export type PenaltyReasonInput = z.infer<typeof penaltyReasonSchema>;
export type DriverInput = z.infer<typeof driverSchema>;
export type ManagementFeeInput = z.infer<typeof managementFeeSchema>;
export type CapTableInput = z.infer<typeof capTableSchema>;
export type TruckCapInput = z.infer<typeof truckCapSchema>;
export type SalaryPeriodInput = z.infer<typeof salaryPeriodSchema>;
export type SalaryPeriodDefaultInput = z.infer<typeof salaryPeriodDefaultSchema>;
export type SupplierInput = z.infer<typeof supplierSchema>;
export type ExpenseCategoryInput = z.infer<typeof expenseCategorySchema>;
export type ExpenseInput = z.infer<typeof expenseSchema>;
export type CreateVehicleScheduleInput = z.infer<typeof createVehicleScheduleSchema>;
export type UpdateVehicleScheduleInput = z.infer<typeof updateVehicleScheduleSchema>;
export type VehicleScheduleListQuery = z.infer<typeof vehicleScheduleListQuerySchema>;
export type VendorPaymentInput = z.infer<typeof vendorPaymentSchema>;
export type TripContainerInput = z.infer<typeof tripContainerSchema>;
export type TripExpenseInput = z.infer<typeof tripExpenseSchema>;

/**
 * Partial update schema for trip expenses.
 * Nullable database fields accept an explicit null so PATCH/PUT callers can
 * clear an existing value; undefined continues to mean "leave unchanged".
 */
export const tripExpensePatchSchema = partialUpdateSchema(
  baseTripExpenseSchema.omit({ tripId: true }),
).extend({
    supplierId: z.number().int().positive().nullable().optional(),
    invoiceNumber: z.string().max(50).nullable().optional(),
    invoiceDate: z.string().nullable().optional(),
    declarationNumber: z.string().max(50).nullable().optional(),
    containerNumber: z.string().max(20).nullable().optional(),
    tripContainerId: z.number().int().positive().nullable().optional(),
    note: z.string().nullable().optional(),
  });

export const tripExpenseCompletionSchema = z.object({
  tripContainerId: z.number().int().positive().nullable(),
  completed: z.boolean(),
});

export const accountantSettlementExpensePatchSchema = tripExpensePatchSchema
  .omit({ settlementMethod: true, forwarderId: true })
  .extend({
    adjustmentReason: z.string().trim().min(1, 'Cần nhập lý do điều chỉnh').max(500),
  });
export type DebtOffsetInput = z.infer<typeof debtOffsetSchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type CreateAdvanceRequestInput = z.infer<typeof createAdvanceRequestSchema>;
export type UpdateAdvanceRequestInput = z.infer<typeof updateAdvanceRequestSchema>;
export type CreateAdvanceSettlementInput = z.infer<typeof createAdvanceSettlementSchema>;
export type UpdateAdvanceSettlementInput = z.infer<typeof updateAdvanceSettlementSchema>;
export type ContainerTypeInput = z.infer<typeof containerTypeSchema>;
export type SealTypeInput = z.infer<typeof sealTypeSchema>;
export type PortInput = z.infer<typeof portSchema>;
export type GenerateBillingDocumentInput = z.infer<typeof generateBillingDocumentSchema>;
export type SaveBillingDocumentInput = z.infer<typeof saveBillingDocumentSchema>;

// ─── Bách Khoa GPS (external third-party response) ───────────────────────────
// The first external-response parse in the codebase. Bách Khoa's GetInfoCar
// returns a JSON array with PascalCase fields and sloppy typing. Parse
// defensively: permissive defaults so one bad row never fails the whole batch.

export const bachKhoaVehicleSchema = z.object({
  Message: z.string().catch(''),
  NumberPlate: z.string().catch(''),
  DeviceID: z.string().nullable().catch(null),
  DriverName: z.string().nullable().catch(null),
  DriverLicense: z.string().nullable().catch(null),
  Date: z.string().nullable().catch(null),          // "HH:mm:ss - dd/MM/yyyy"
  Lt: z.number().catch(0),
  Ln: z.number().catch(0),
  Address: z.string().nullable().catch(null),
  Angle: z.number().catch(0),
  CarStatus: z.string().nullable().catch(null),
  Speed: z.number().catch(0),
  Acc: z.string().nullable().catch(null),            // "Bật" (on) / "Tắt" (off)
  Oil: z.number().nullable().catch(null),            // 0 when no fuel sensor fitted
});

export const bachKhoaResponseSchema = z.array(bachKhoaVehicleSchema);

export type BachKhoaVehicle = z.infer<typeof bachKhoaVehicleSchema>;

/**
 * Parse Bách Khoa's GetInfoCar payload into a clean array.
 *
 * The vendor returns EITHER a JSON array (success) OR a single object carrying
 * a `Message` error string with null fields — e.g. "Không có quyền truy cập"
 * (account lacks API access) or "Sai tài khoản hoặc mật khẩu" (bad credentials).
 * This helper normalizes both shapes: a non-array (error object) yields [].
 * Rows without a plate or with no GPS fix (0,0) are dropped.
 */
export function parseBachKhoaResponse(raw: unknown): BachKhoaVehicle[] {
  if (!Array.isArray(raw)) return [];
  return bachKhoaResponseSchema.parse(raw).filter(
    (v) => v.NumberPlate.trim() !== '' && !(v.Lt === 0 && v.Ln === 0),
  );
}
export type BillingDocumentLineInput = z.infer<typeof billingDocumentLineSchema>;

// ─── NCC fuel-file reconciliation (kanban 081026215250a) ─────────────────────
// The supplier's own sheet never had an agreed column layout (sheet "NEPO",
// 376 rows x 132 columns, organised by vehicle and oil type), so the operator
// points at the columns at upload time instead of a format being fixed up
// front. Rows arrive already mapped; raw date text is normalised server-side
// because the file mixes dd/mm/yyyy with Excel serials.
export const fuelReconcileRowSchema = z.object({
  // Plate and date are allowed to be empty: the matcher classifies those rows as
  // UNREADABLE_DATE and reports them, which is the honest outcome for a sheet
  // whose cells are blank. Rejecting them here would fail the whole upload.
  licensePlate: z.string().trim().max(40),
  date: z.string().trim().max(40),
  liters: z.union([z.number(), z.string()]).nullish(),
  amount: z.union([z.number(), z.string()]).nullish(),
  oilType: z.string().trim().max(80).nullish(),
  sourceRow: z.coerce.number().int().nonnegative().optional(),
});

export const fuelReconcileRequestSchema = z.object({
  supplierId: z.coerce.number().int().positive(),
  dateFrom: billingDocumentDateSchema.optional(),
  dateTo: billingDocumentDateSchema.optional(),
  rows: z.array(fuelReconcileRowSchema).min(1).max(5000),
});

export type FuelReconcileRowInput = z.infer<typeof fuelReconcileRowSchema>;
export type FuelReconcileRequest = z.infer<typeof fuelReconcileRequestSchema>;
