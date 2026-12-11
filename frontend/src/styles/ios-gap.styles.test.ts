import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// iOS standalone bottom-gap recipe (SIL-1537 pattern): the canvas chain
// paints one page token, the shell grows to 100lvh / --app-height ONLY
// inside a standalone launch, a fixed app-toned strip backs the bottom
// edge, body is never position:fixed, and the document carries exactly one
// viewport meta. Normal browsers must be untouched — every standalone rule
// is scoped to the `ios-standalone` class (lib/ios-viewport.ts; iOS WebKit
// evaluates the display-mode media query false even when launched
// standalone) or the display-mode media query as belt-and-braces.

const cwd = process.cwd();

function read(relativePath: string): string {
  return readFileSync(resolve(cwd, relativePath), 'utf8');
}

const baseCss = read('src/styles/base.css');
const shellCss = read('src/components/layout/app-shell.css');
const mainTsx = read('src/main.tsx');
const iosViewportTs = read('src/lib/ios-viewport.ts');
const indexHtml = read('index.html');

describe('iOS standalone bottom-gap contract', () => {
  it('unifies the canvas: html, body, #root AND the .app wrapper paint the same page token', () => {
    expect(baseCss).toMatch(/html,\s*body,\s*#root\s*\{[^}]*background-color:\s*var\(--bg\);/);
    expect(shellCss).toMatch(/\.app\s*\{[^}]*background:\s*var\(--bg\);/);
  });

  it('grows the shell through the lvh chain to --app-height, standalone only', () => {
    expect(shellCss).toMatch(
      /html\.ios-standalone \.app,\s*\n\s*html\.ios-standalone \.app\.is-driver\s*\{/,
    );
    expect(shellCss).toMatch(/min-height:\s*100lvh;/);
    expect(shellCss).toMatch(/min-height:\s*var\(--app-height,\s*100lvh\);/);
    expect(shellCss).toMatch(/grid-template-rows:\s*var\(--app-height,\s*100lvh\);/);
    // The main column stretches to the track instead of re-imposing dvh.
    expect(shellCss).toMatch(/html\.ios-standalone \.app-main\s*\{\s*height:\s*auto;\s*\}/);
    // Belt-and-braces form for engines that honor the media query.
    expect(shellCss).toMatch(
      /@media all and \(display-mode: standalone\)\s*\{\s*\.app,\s*\n\s*\.app\.is-driver\s*\{/,
    );
    expect(shellCss).toMatch(
      /@media all and \(display-mode: standalone\)[\s\S]*?\.app-main\s*\{\s*height:\s*auto;\s*\}/,
    );
  });

  it('never leaks the lvh/--app-height shell growth into normal browsers', () => {
    const classBlock = shellCss.match(/html\.ios-standalone \.app[^{]*\{[^}]*\}/g) ?? [];
    const mediaStart = shellCss.indexOf('@media all and (display-mode: standalone)');
    const mediaEnd = mediaStart === -1 ? -1 : shellCss.indexOf('\n}', mediaStart);
    expect(classBlock.length).toBeGreaterThanOrEqual(2);
    expect(mediaStart).toBeGreaterThan(-1);
    expect(mediaEnd).toBeGreaterThan(mediaStart);

    const occurrences = shellCss.matchAll(
      /(?:min-height|grid-template-rows):\s*(?:var\(--app-height[^;]*|100lvh)/g,
    );
    for (const occurrence of occurrences) {
      const index = occurrence.index ?? 0;
      const inClassBlock = classBlock.some((block) => {
        const start = shellCss.indexOf(block);
        return start !== -1 && index >= start && index <= start + block.length;
      });
      const inMediaBlock = index > mediaStart && index < mediaEnd;
      expect(inClassBlock || inMediaBlock, `unscoped standalone rule at ${index}`).toBe(true);
    }
  });

  it('ships standalone-only, app-toned fallback strips (class gate + media query belt-and-braces)', () => {
    for (const css of [baseCss]) {
      expect(css).toMatch(
        /html\.ios-standalone \.ios-safe-strip\s*\{[^}]*height:\s*env\(safe-area-inset-bottom,\s*0px\);/,
      );
      expect(css).toMatch(
        /html\.ios-standalone \.ios-safe-strip\s*\{[^}]*background:\s*var\(--bg\);/,
      );
      expect(css).toMatch(
        /html\.ios-standalone \.ios-safe-strip\s*\{[^}]*z-index:\s*calc\(var\(--z-sticky,\s*100\) - 10\);/,
      );
      expect(css).toMatch(
        /html\.ios-standalone \.ios-safe-strip\s*\{[^}]*pointer-events:\s*none;/,
      );
      expect(css).toMatch(/@media all and \(display-mode: standalone\)\s*\{\s*\.ios-safe-strip\s*\{/);
    }
  });

  it('keeps body out of position:fixed', () => {
    const bodyRule = baseCss.match(/(^|\n)body\s*\{[^}]*\}/)?.[0] ?? '';
    expect(bodyRule).not.toMatch(/position:\s*fixed/);
  });

  it('ships exactly one viewport meta, with viewport-fit=cover for env(safe-area-inset-*)', () => {
    const metas = indexHtml.match(/name="viewport"/g) ?? [];
    expect(metas).toHaveLength(1);
    expect(indexHtml).toMatch(
      /<meta name="viewport" content="[^"]*viewport-fit=cover[^"]*"\s*\/>/,
    );
  });

  it('publishes --app-height from the visualViewport at boot and on app-resume signals', () => {
    expect(mainTsx).toContain('installIosStandaloneViewportFix()');
    expect(iosViewportTs).toContain('visualViewport');
    expect(iosViewportTs).toContain("setProperty('--app-height'");
    // Re-measure surfaces: bfcache restore, app-switcher resume, focus.
    expect(iosViewportTs).toContain("'pageshow'");
    expect(iosViewportTs).toContain("'visibilitychange'");
    expect(iosViewportTs).toContain("'focus'");
  });
});
