#!/usr/bin/env python3
"""iOS AHS standalone shell bottom-gap evidence — Playwright 390x844.

Re-runnable: `python3 evidence/ios-shell-gap/verify_shell_gap.py`
Requires the dev stack (`make dev`: frontend 7173, backend 3090).

Scenarios
  A. standalone flag, faithful 390x844        -> shell covers the full screen
  B. WebKit shortfall emulation (390x810
     layout viewport vs 844 screen)           -> shell grows to 844, no gap
  C. @media (display-mode: standalone)
     without the JS flag                      -> belt-and-braces rules apply
  D. navigator.standalone populated late
     (undefined at boot, true after 300ms)    -> detection retries set the flag

Writes screenshots + metrics.json next to this script. Exit 1 on any failure.
"""
import json
import sys
import tempfile
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE_URL = "http://localhost:7173"
API_URL = "http://localhost:3090"
OUT = Path(__file__).resolve().parent

VIEWPORT = {"width": 390, "height": 844}          # iPhone 14 portrait
SHORT_VIEWPORT = {"width": 390, "height": 810}    # 844 - 34 (safe-area band)

CREDENTIALS = [("admin", "admin123"), ("laixe", "admin123"), ("quyet", "admin123")]


def api_token() -> str:
    for identifier, password in CREDENTIALS:
        req = urllib.request.Request(
            f"{API_URL}/api/auth/login",
            data=json.dumps({"identifier": identifier, "password": password}).encode(),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                body = json.loads(resp.read().decode())
                token = body.get("token")
                if token:
                    print(f"  logged in as {identifier}")
                    return token
        except Exception as exc:  # noqa: BLE001 - evidence script, report and try next
            print(f"  login {identifier} failed: {exc}")
    raise SystemExit("could not obtain an API token")


TOKEN_JS = "window.localStorage.setItem('token', %s);"
STANDALONE_JS = (
    "Object.defineProperty(Object.getPrototypeOf(navigator), 'standalone',"
    " { get: () => true, configurable: true });"
)
SHORT_SCREEN_JS = (
    "Object.defineProperty(window.screen, 'height', { get: () => 844, configurable: true });"
    "Object.defineProperty(window.screen, 'width', { get: () => 390, configurable: true });"
)
LATE_STANDALONE_JS = (
    "(() => {"
    "  const started = Date.now();"
    "  let value;"
    "  Object.defineProperty(Object.getPrototypeOf(navigator), 'standalone', {"
    "    get: () => (Date.now() - started < 300 ? undefined : true),"
    "    configurable: true,"
    "  });"
    "})();"
)


def measure(page):
    return page.evaluate(
        """() => {
        const app = document.querySelector('.app');
        const strip = document.querySelector('.ios-safe-strip');
        const appRect = app ? app.getBoundingClientRect() : null;
        const stripStyle = strip ? getComputedStyle(strip) : null;
        return {
          iosStandaloneClass: document.documentElement.classList.contains('ios-standalone'),
          appHeightProp: getComputedStyle(document.documentElement).getPropertyValue('--app-height').trim(),
          innerHeight: window.innerHeight,
          appRect: appRect ? { top: appRect.top, height: appRect.height, bottom: appRect.bottom } : null,
          strip: strip ? {
            position: stripStyle.position,
            height: stripStyle.height,
            pointerEvents: stripStyle.pointerEvents,
            background: stripStyle.backgroundColor,
          } : null,
        };
        }"""
    )


def check(name, cond, detail):
    status = "PASS" if cond else "FAIL"
    print(f"  [{status}] {name}: {detail}")
    return bool(cond)


def main():
    token = api_token()
    results = {}
    ok = True

    with sync_playwright() as pw:
        browser = pw.chromium.launch()

        def new_ctx(viewport, init_js=""):
            ctx = browser.new_context(viewport=viewport)
            ctx.add_init_script(TOKEN_JS % json.dumps(token))
            if init_js:
                ctx.add_init_script(init_js)
            return ctx

        # ── Scenario A: faithful standalone 390x844 ─────────────────────────
        print("Scenario A — standalone flag, 390x844")
        ctx = new_ctx(VIEWPORT, STANDALONE_JS)
        page = ctx.new_page()
        page.goto(f"{BASE_URL}/dashboard", wait_until="networkidle")
        page.wait_for_selector(".app", timeout=15000)
        page.wait_for_timeout(1300)  # let the detection retries settle
        a = measure(page)
        results["A_faithful_390x844"] = a
        ok &= check("flag", a["iosStandaloneClass"], "html.ios-standalone set")
        ok &= check("--app-height", a["appHeightProp"] == "844px", a["appHeightProp"])
        ok &= check(
            "shell covers bottom",
            a["appRect"] and abs(a["appRect"]["bottom"] - 844) < 1 and abs(a["appRect"]["height"] - 844) < 1,
            f"appRect={a['appRect']} (viewport 844)",
        )
        page.screenshot(path=str(OUT / "A_shell_390x844_standalone.png"))
        ctx.close()

        # ── Scenario B: WebKit shortfall emulation, 810 layout / 844 screen ─
        print("Scenario B — 390x810 layout viewport vs 844 screen (the ~34px bug)")
        ctx = new_ctx(SHORT_VIEWPORT, STANDALONE_JS + SHORT_SCREEN_JS)
        page = ctx.new_page()
        page.goto(f"{BASE_URL}/dashboard", wait_until="networkidle")
        page.wait_for_selector(".app", timeout=15000)
        page.wait_for_timeout(1300)
        b = measure(page)
        results["B_short_viewport_390x810"] = b
        ok &= check("--app-height", b["appHeightProp"] == "844px", b["appHeightProp"])
        ok &= check(
            "shell grows past short viewport",
            b["appRect"] and abs(b["appRect"]["height"] - 844) < 1,
            f"app height={b['appRect']['height'] if b['appRect'] else None} (innerHeight={b['innerHeight']})",
        )
        page.screenshot(path=str(OUT / "B_shell_390x810_grows_to_844.png"))
        ctx.close()

        # ── Scenario C: media-query belt-and-braces, JS flag forced off ─────
        # Real app mode (--app) makes the CSS engine match
        # (display-mode: standalone) for real. window.matchMedia is stubbed to
        # report false for display-mode queries ONLY in JS, so the ios-standalone
        # class stays off and the @media block must carry the fix alone.
        print("Scenario C — @media (display-mode: standalone) without the JS flag")
        ctx = pw.chromium.launch_persistent_context(
            tempfile.mkdtemp(prefix="ios-shell-evidence-"),
            headless=False,
            viewport=VIEWPORT,
            args=[f"--app={BASE_URL}/login"],
        )
        hide_mq_js = (
            "(() => {"
            "  const orig = window.matchMedia.bind(window);"
            "  window.matchMedia = (q) => q.includes('display-mode')"
            "    ? { matches: false, media: q, onchange: null,"
            "        addEventListener() {}, removeEventListener() {},"
            "        addListener() {}, removeListener() {} }"
            "    : orig(q);"
            "})();"
        )
        ctx.add_init_script(TOKEN_JS % json.dumps(token))
        ctx.add_init_script(hide_mq_js)
        page = ctx.pages[0]
        page.goto(f"{BASE_URL}/dashboard", wait_until="networkidle")
        page.wait_for_selector(".app", timeout=15000)
        page.wait_for_timeout(1300)
        c = measure(page)
        results["C_media_query_only"] = c
        ok &= check("flag off", not c["iosStandaloneClass"], "html.ios-standalone absent (JS gate stubbed)")
        ok &= check(
            "strip fixed via media query",
            c["strip"] and c["strip"]["position"] == "fixed",
            f"strip={c['strip']}",
        )
        ok &= check(
            "shell min-height via media query",
            page.evaluate(
                "() => parseFloat(getComputedStyle(document.querySelector('.app')).minHeight) >= 844"
            ),
            "min-height resolves >= 844px (100lvh fallback chain)",
        )
        page.screenshot(path=str(OUT / "C_shell_media_query_belt_and_braces.png"))
        ctx.close()

        # ── Scenario D: navigator.standalone populates late ─────────────────
        print("Scenario D — navigator.standalone undefined at boot, true after 300ms")
        ctx = new_ctx(VIEWPORT, LATE_STANDALONE_JS)
        page = ctx.new_page()
        page.goto(f"{BASE_URL}/dashboard", wait_until="networkidle")
        page.wait_for_selector(".app", timeout=15000)
        page.wait_for_timeout(1300)  # past the 250ms/1000ms detection retries
        d = measure(page)
        results["D_late_standalone_flag"] = d
        ok &= check("flag set after retry", d["iosStandaloneClass"], "html.ios-standalone set")
        ok &= check("--app-height", d["appHeightProp"] == "844px", d["appHeightProp"])
        page.screenshot(path=str(OUT / "D_late_flag_recovers.png"))
        ctx.close()

        browser.close()

    (OUT / "metrics.json").write_text(json.dumps(results, indent=2))
    print(f"\nmetrics.json + 4 screenshots written to {OUT}")
    print("RESULT:", "PASS" if ok else "FAIL")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
