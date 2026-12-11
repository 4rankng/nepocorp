# ADR 0047 — Lợi nhuận gộp tạm tính: recorded transport profit, month-to-date by departure date

- **Status:** Accepted
- **Date:** 2026-12-11
- **Parts touched:** `shared/src/calculations/provisionalProfit.ts`, shared types (`ProvisionalGrossProfitSummary`, `DashboardStats.provisionalGrossProfit`), `backend/src/services/{provisional-profit,dashboard-stats}.service.ts`, dashboard KPI row, every per-trip profit label (trip detail, trip list, CSV export, ledger).

## Context

The owner asked for a "Lợi nhuận gộp tạm tính" on every trip and a "Tổng lợi
nhuận gộp tạm tính" from the start of the month to now on Tổng quan. Lái xe
chung xe accounts must still see no profit, and the label must say "tạm tính"
because the figure is read before the period is settled. The request leaves two
things open: what counts as a trip's "chi phí", and which trips belong to the
month.

Data facts (production backup): `trip_expenses` are ancillary fees — LIFTING,
LOWERING, CUSTOMS… — worth 1.41 tỷ, ≈29% of freight, and on almost every type
Gốc (buy) equals Báo khách (sell): pass-through amounts re-billed on Báo nợ.
`computeTripTotals` already keeps them out of transport profit on purpose
(`serviceMargin = 0`; the transport P&L excludes their buy side).

## Decision

1. **A trip's provisional profit is its recorded transport gross profit** — the
   figure every trip surface already prints: doanh thu ghi nhận (cước chưa VAT
   trừ hoa hồng KH) − chi phí của chuyến (xe nhà: `trips.total_cost`; xe ngoài:
   `external_freight_cost` chưa VAT). P&L, trip pages and the month total share
   one formula (`computeRecordedTripRevenue` / `computeTripCost`).
2. **`trip_expenses` are not subtracted.** They are pass-through. Subtracting
   Gốc without Báo khách turns profitable trips into losses (cước 1,62M against
   3,57M of re-billed fees reads −1,95M); subtracting Gốc *instead of* the
   running costs overstates profit 2.3× (3,51 tỷ where the trips earned 1,50 tỷ).
3. **The month window follows the departure date.** Month in view → 1st to
   today (Asia/Ho_Chi_Minh); past month → whole month; future month → none.
   Every non-canceled, non-deleted trip counts, finalized or not. A trip belongs
   to exactly one month, so a trip straddling two months is counted once.
4. **One vocabulary.** Every staff surface that prints a trip's gross profit
   calls it provisional: "Lợi nhuận gộp tạm tính" / "LN gộp tạm tính".
5. **A trip without a stored `gross_profit` shows revenue − cost** instead of a
   blank 0, so the month total always reconciles with the per-trip figures.
6. **Permissions are unchanged.** The total rides `/api/reports/dashboard`
   behind the existing `financial` Casbin gate (ADMIN / MANAGER /
   ACCOUNTANT). DRIVER — the role of a lái xe chung xe account — and FORWARDER
   get 403; the driver-portal DTOs are untouched (ADR 0046).

## Consequences

- The total is deliberately **not** the P&L "Lợi nhuận gộp" tile: that one
  counts only completed/locked trips of the salary period and already nets
  vehicle maintenance. On the backup, November 2026 reads 161,9M tạm tính
  against 149,4M P&L — the 12,5M difference is maintenance.
- Should the owner later want pass-through fees inside the trip figure, the
  change is one function (`computeTripCost`) plus its tests; no UI changes.
- The ledger export header follows the app label (`(LN gộp tạm tính)`), no
  longer the legacy "(Lợi nhuận)".
- Người bảo trì code: **đừng trừ `trip_expenses` vào lợi nhuận gộp** tưởng là
  thiếu chi phí — đây là quyết định có chủ đích (khoản hộ chi đã lên báo nợ).
