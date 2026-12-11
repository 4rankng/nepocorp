# iOS AHS standalone shell — bottom gap (~34px) evidence

Ticket: iOS Safari iPhone — đáy/shell thừa khoảng hở ~34px.
Run: 2026-12-11, Playwright (Chromium) at 390×844 (iPhone 14), dev stack `make dev`.

## Cause

In an Add-to-Home-Screen (AHS) WKWebView the shell stopped ~34px above the
physical bottom edge (the safe-area band), leaving a gap:

1. `100dvh` resolves short of the physical screen in standalone WebKit, and
   `visualViewport.height` can additionally report below `screen.height`.
2. `navigator.standalone` can read `undefined` for the first few dozen ms after
   launch — the previous JS gate checked once at boot, so `html.ios-standalone`
   never set and the standalone CSS never applied (SIL-1537 finding).
3. The fallback strip and shell growth had no
   `@media (display-mode: standalone)` form for engines that honor the query.

## Fix (full ios-pwa-shell recipe, SIL-1537 pattern)

| Recipe item | Where |
|---|---|
| Canvas sync: html/body/#root + `.app` wrapper all paint `var(--bg)`, full height | `frontend/src/styles/base.css`, `frontend/src/components/layout/app-shell.css` |
| `min-height` chain `100vh → 100dvh → 100lvh` (lvh last) → `var(--app-height, 100lvh)` | `app-shell.css`, standalone-scoped + `@media` belt-and-braces |
| `body` never `position: fixed` (pinned by contract test) | `base.css` |
| JS `--app-height` from `visualViewport` (largest of innerHeight/vv/screen), re-measured on `pageshow` / `visibilitychange` / `focus` / resize; detection retried at 50/250/1000 ms for late `navigator.standalone` | `frontend/src/lib/ios-viewport.ts` |
| App-toned safety strip over `env(safe-area-inset-bottom)` under `@media (display-mode: standalone)` + JS class gate | `base.css` (`html.ios-standalone .ios-safe-strip`) |
| Exactly one viewport meta (`viewport-fit=cover`) | `frontend/index.html` |

Regression guard: `frontend/src/styles/ios-gap.styles.test.ts` pins all six
items; `frontend/src/lib/ios-viewport.test.ts` covers the measurement logic.

## Playwright verification (390×844) — all PASS

Re-run: `python3 evidence/ios-shell-gap/verify_shell_gap.py` (needs `make dev`).
Raw numbers: `metrics.json`. Screenshots in this directory.

| Scenario | Proves | Result |
|---|---|---|
| A — faithful standalone 390×844 | `html.ios-standalone` set, `--app-height: 844px`, `.app` covers 0→844 | PASS |
| B — 390×810 layout viewport vs 844 screen (the ~34px shortfall) | shell grows to 844px — no gap | PASS |
| C — real app mode (`--app`), JS gate stubbed off | `@media (display-mode: standalone)` alone: strip fixed, app-toned, min-height chain ≥ 844 | PASS |
| D — `navigator.standalone` undefined at boot, true after 300 ms | detection retries set the flag, `--app-height` lands | PASS |

## Lược đồ REINSTALL AHS (bắt buộc khi nghiệm thu)

iOS ghi cấu hình webclip (AHS) vào thời điểm **thêm biểu tượng** — thay đổi
viewport/meta gắn với chế độ standalone chỉ có hiệu lực đầy đủ sau khi tạo lại
biểu tượng. Service worker cache cũ cũng có thể giữ shell cũ. QA phải gỡ và
cài lại biểu tượng trước khi xác nhận:

```mermaid
flowchart TD
    A[Xóa biểu tượng TTransport trên màn hình chính<br/>giữ biểu tượng > Xóa] --> B[Mở Safari → vào URL ứng dụng<br/>hard reload để bỏ cache SW cũ]
    B --> C[Chia sẻ → Thêm vào Màn hình chính<br/>Add to Home Screen → Thêm]
    C --> D[Mở app từ biểu tượng MỚI]
    D --> E{Đáy shell tràn hết màn hình?<br/>không còn khoảng hở ~34px}
    E -- Có --> F[PASS — đính kèm screenshot vào ticket]
    E -- Không --> G[FAIL — báo lại ticket kèm screenshot<br/>ghi phiên bản iOS + model máy]
```

Checklist QA sau khi cài lại:

1. Mở app từ biểu tượng AHS mới (không phải từ tab Safari).
2. Kiểm tra đáy màn hình: nội dung tràn tới cạnh dưới, không có dải xám/trắng ~34px.
3. Vuốt mở app khác rồi quay lại (app-switcher resume) — đáy vẫn tràn.
4. Xoay ngang rồi dọc — shell vẫn phủ kín.
5. Chụp screenshot 390×844 đính kèm ticket.
