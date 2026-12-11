# ADR 0046 — Lái xe chung xe: the account type IS the cap-table link set

- **Status:** Accepted
- **Date:** 2026-12-11
- **Parts touched:** `backend/src/db/schema.ts` (`truck_cap_table.user_id`, migration 0137), `backend/src/services/{truck-cap-link,driver-co-invest,user}.service.ts`, `backend/src/routes/{auth,driver}.ts`, frontend user form/table + driver portal (`/my-truck-rates`, `/my-truck-expenses`), shared types/page catalog.

## Context

The company needs a login type "lái xe chung xe" — a DRIVER account for a
driver who co-invests in trucks (`truck_cap_table`: partnerName + percentage +
role INVESTOR/DRIVER) that may additionally see **giá cước** of the trips its
trucks ran and **chi phí** of those trucks — and nothing else (no lợi nhuận, no
lương, no other trucks, no other people's data). A lái xe thường must not see
even the menu entries. `truck_cap_table` identified partners by free-text
`partnerName` only — there was no user linkage to authorize against.

## Decision

1. **Link model.** `truck_cap_table.user_id` (nullable FK → users.id) links a
   contribution row ("dòng góp vốn") to a login account. The account type is
   **derived**: DRIVER + ≥1 linked row = "lái xe chung xe". No separate flag,
   so the type and the visible truck set can never disagree.
2. **Scope is the truck set of the links.** `getCoInvestedTrucks(userId)` is
   the single scope source; every co-investor read goes through it. A truck
   outside the set answers **404** (same ownership rule as driver trip detail);
   ids never confirm existence.
3. **Linking UX.** Row ids, grouped in the UI by (truck × partnerName) so one
   checkbox covers all snapshots of one partner on one truck. Name matching
   (user.fullName ↔ partnerName, diacritics-insensitive) **prefills only on a
   unique match**; duplicated names ("trùng") select nothing — manual pick.
   A row already linked to another account is disabled client-side and refused
   with 409 server-side (never taken over silently).
4. **Writes are DRIVER-only and replace-on-write.** `truckCapRowIds` on
   create/update user validates `role === DRIVER` (400 otherwise); the set is
   replaced (including `[]` = unlink all); omitted = untouched. Accountants
   never get the field (admin/manager decision).
5. **Whitelist DTOs.** `GET /api/driver/me/{truck-rates,truck-expenses}` return
   fixed key sets: rate rows carry trip code/date/route/status/plate +
   `revenue`/`vatRate` only (cước, VAT basis = shared trip-revenue basis);
   expense rows carry date/category/supplier/amount/status/note/plate. Cost
   columns, `grossProfit`, `driverSalary`, `createdBy` never cross the
   boundary. Expenses are the `expenses` table rows with
   `vehicleComponent='TRUCK'` — the polymorphic `truck_id` makes that filter
   mandatory (a trailer id collision must not leak). Trip-level costs
   (trip_expenses) are deliberately out: they are trip earnings/salary
   accounting, and "không thấy lợi nhuận/lương" is a hard boundary.

## Consequences

- Future snapshot rows of an already-linked (truck × partner) group inherit
  scoping automatically; a NEW truck for the same partner needs one explicit
  link tick — the admin-visible, no-magic behavior.
- Casbin is unchanged (`driver_portal` already covers the mount); entitlement
  is data-scoped, and both screens are unreachable for lái xe thường via
  `sharedDriverOnly` route guard + `isSharedDriver` flag from `/auth/me`.
- Soft-deleting a user leaves `user_id` links in place (history); the account
  is gone, so the scope is unreachable.
