import { canViewRevenue, type Role } from '@tingting/shared';

/**
 * Server-side redaction of customer-facing revenue and profit/loss fields for
 * non-financial (OPS) roles (FORWARDER, DISPATCHER).
 *
 * Keys are omitted (not nulled/zeroed) so JSON payloads carry no revenue or
 * profit properties at all for roles outside ADMIN/MANAGER/ACCOUNTANT.
 */

const TRIP_REVENUE_KEYS: Record<string, true> = {
  revenue: true,
  revenueEmptyReturn: true,
  revenueCombine: true,
  revenueOriginal: true,
  revenueOverriddenBy: true,
  revenueOverriddenAt: true,
  customerCommission: true,
  vatRate: true,
  grossProfit: true,
};

const EXPENSE_REVENUE_KEYS: Record<string, true> = {
  sellAmount: true,
  submittedSellAmount: true,
  issuedDebitNoteNumber: true,
};

function omitKeys<T extends Record<string, unknown>>(obj: T, keys: Record<string, true>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!keys[k]) out[k] = v;
  }
  return out as T;
}

/** Redact trip revenue/profit/VAT/commission fields unless the caller can view revenue. */
export function redactTripForRole<T extends Record<string, unknown>>(
  trip: T,
  role: Role | string | null | undefined,
): T {
  if (canViewRevenue(role)) return trip;
  return omitKeys(trip, TRIP_REVENUE_KEYS);
}

/** Strip totalRevenue from trip summary/stats payloads for non-financial roles. */
export function redactTripsSummaryForRole<T extends Record<string, unknown>>(
  summary: T,
  role: Role | string | null | undefined,
): T {
  if (canViewRevenue(role)) return summary;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(summary)) {
    if (k !== 'totalRevenue') out[k] = v;
  }
  return out as T;
}

/** Redact expense selling/debit-note fields unless the caller can view revenue. */
export function redactTripExpenseForRole<T extends Record<string, unknown>>(
  expense: T,
  role: Role | string | null | undefined,
): T {
  if (canViewRevenue(role)) return expense;
  return omitKeys(expense, EXPENSE_REVENUE_KEYS);
}

/** Redact revenue, grossProfit, and sellAmount/sellTotal rollups from a LedgerRow. */
export function redactLedgerRowForRole<T extends Record<string, unknown>>(
  row: T,
  role: Role | string | null | undefined,
): T {
  if (canViewRevenue(role)) return row;
  const base: Record<string, unknown> = omitKeys(row, TRIP_REVENUE_KEYS);
  if (Array.isArray(base.expenseRollup)) {
    base.expenseRollup = base.expenseRollup.map((entry) => {
      if (!entry || typeof entry !== 'object') return entry;
      return omitKeys(entry as Record<string, unknown>, { sellTotal: true });
    });
  }
  if (Array.isArray(base.containers)) {
    base.containers = base.containers.map((container) => {
      if (!container || typeof container !== 'object') return container;
      const c = { ...(container as Record<string, unknown>) };
      if (Array.isArray(c.expenses)) {
        c.expenses = c.expenses.map((exp) =>
          exp && typeof exp === 'object' ? omitKeys(exp as Record<string, unknown>, EXPENSE_REVENUE_KEYS) : exp,
        );
      }
      return c;
    });
  }
  return base as T;
}

/** Strip sellAmount/submittedSellAmount from forwarder-facing advance settlement payloads
 *  (including JSONB adjustedSnapshot fields merged into linkedExpenses). */
export function redactAdvanceSettlementForForwarder<T extends Record<string, unknown>>(settlement: T): T {
  const out: Record<string, unknown> = { ...settlement };
  if (Array.isArray(out.linkedExpenses)) {
    out.linkedExpenses = out.linkedExpenses.map((exp) =>
      exp && typeof exp === 'object' ? omitKeys(exp as Record<string, unknown>, EXPENSE_REVENUE_KEYS) : exp,
    );
  }
  if (Array.isArray(out.eligibleExpenses)) {
    out.eligibleExpenses = out.eligibleExpenses.map((exp) =>
      exp && typeof exp === 'object' ? omitKeys(exp as Record<string, unknown>, EXPENSE_REVENUE_KEYS) : exp,
    );
  }
  return out as T;
}
