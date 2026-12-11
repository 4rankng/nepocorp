---
title: Lái xe chung xe (co-investor driver) account type
date: 2026-12-11
status: implemented
---

# Lái xe chung xe (co-investor driver) account type

## Context

Customer requirement: create an account type "lái xe chung xe" — DRIVER
permissions plus read-only **giá cước** (freight of the trips its trucks ran)
and **chi phí** (all recorded expenses of those trucks) for the vehicles the
account co-invests in (`truck_cap_table`). Nothing else: no lợi nhuận, no
lương, no other trucks' data; vehicles driven but not co-invested stay
invisible. A lái xe thường must not see the menu entries at all.

## What changed

- `truck_cap_table.user_id` (migration 0137) + `truck-cap-link.service.ts`:
  row-level link "user ↔ dòng góp vốn", grouped (truck × partnerName) in the
  UI, name-match prefill with manual pick on duplicates, 409 on rows linked to
  another account. The link set IS the account type (ADR 0046).
- User create/update accepts `truckCapRowIds` (DRIVER-only, replace-on-write);
  `/auth/users` rows carry `capLinks`, `/auth/me` carries `isSharedDriver`;
  `GET /auth/cap-link-options` feeds the form picker (casbin `users`).
- Driver portal adds `GET /api/driver/me/co-investments | truck-rates |
  truck-expenses`, all link-scoped with 404 outside the account's trucks and
  whitelist DTOs (no grossProfit/driverSalary/totalCost/createdBy; expenses
  filtered `vehicleComponent='TRUCK'` against the polymorphic truck_id trap).
- Frontend: driver nav + command palette gain **Giá cước** (`/my-truck-rates`)
  and **Chi phí** (`/my-truck-expenses`) for lái xe chung xe only
  (`sharedDriverOnly` route guard); users admin gains the "Loại tài khoản"
  field (Lái xe thường / Lái xe chung xe + contribution picker) and a
  "Lái xe chung xe" pill on linked driver rows.

## Decisions

- Derived account type (no flag): "thấy đúng xe mình góp" cannot drift from the
  links; demotion = switching the type back to Lái xe thường (unlinks all).
- Chi phí = the `expenses` (chi phí phát sinh) table only. Trip-level costs
  (trip_expenses: fuel/tolls/shift allowances) stay out — they belong to
  trip/salary accounting and would expose earnings-adjacent figures.
- Accountants can edit driver salary/truck/contact as before but never manage
  contribution links (admin/manager decision).

## Validation

- `backend/src/tests/driver-co-invest.test.ts` (12 tests): link lifecycle,
  name/duplicate rules via UI helpers, replace/clear/409 semantics, scope
  ("thấy đúng xe mình góp, không thấy xe khác"), DTO whitelists, 404 outside
  scope, lái xe thường empty. Full backend suite 1219 pass.
- Frontend: `Layout.co-invest-nav.test.tsx` (menu + palette gating both
  directions), `capLinks.test.ts`, `CapLinksField.test.tsx` (prefill /
  trùng-tên manual pick / taken rows). Full suite 1024 pass.
- Live smoke on the running API (16/16): create account → plain driver sees
  nothing (empty + 404), link → `isSharedDriver=true`, sees exactly its truck,
  foreign truck 404. `tsc` green in shared/backend/frontend; `pnpm lint` clean.
