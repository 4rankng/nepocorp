// Thẻ chuyến bản điện thoại ở dải máy tính bảng (641–1023px, xếp 2 cột):
// nhãn khối số liệu phải xuống dòng và ô lưới `.mm` có `min-width: 0` để cột
// phải ("Doanh thu (chưa VAT)" + số tiền + dòng gồm VAT) không bị đẩy vượt mép
// phải thẻ. Khối ≤640px (thẻ 1 cột) vẫn giữ nguyên.
import mobileCardsCss from './trip-list/mobile-cards.css?raw';
import { describe, expect, it } from 'vitest';

const TABLET_CARDS = '(max-width: 1023px)';
const PHONE_CARDS = '(max-width: 640px)';
const LABEL_SELECTOR = '.trip-list-page .trip-mcard__meta .lab';
const CELL_SELECTOR = '.trip-list-page .trip-mcard__meta .mm';

interface CssRule {
  /** Điều kiện @media bao quanh rule; rỗng khi rule đứng ngoài @media. */
  media: string;
  selector: string;
  body: string;
}

/**
 * Tách mọi rule của file CSS theo thứ tự nguồn kèm điều kiện @media bao quanh.
 * File CSS không lồng ngoài @media; trong một @media nhiều rule chỉ rule đầu
 * mang tiền tố media nên cần theo dõi block đang mở.
 */
function parseCssRules(css: string): CssRule[] {
  const out: CssRule[] = [];
  let media = '';
  for (const chunk of css.replace(/\/\*[\s\S]*?\*\//g, '').split('}')) {
    const at = chunk.lastIndexOf('{');
    if (at === -1) {
      media = '';
      continue;
    }
    const head = chunk.slice(0, at).trim();
    const mediaOpen = head.lastIndexOf('{');
    let selector = head;
    if (mediaOpen !== -1 && head.slice(0, mediaOpen).includes('@media')) {
      media = head.slice(0, mediaOpen).trim();
      selector = head.slice(mediaOpen + 1).trim();
    }
    out.push({ media, selector, body: chunk.slice(at + 1) });
  }
  return out;
}

function rulesForSelectorAtWidth(allRules: CssRule[], selector: string, widthPx: number): CssRule[] {
  return allRules.filter((rule) => {
    if (!rule.selector.includes(selector)) return false;
    if (rule.media === '') return true;
    const maxWidth = /max-width:\s*(\d+)px/.exec(rule.media);
    return maxWidth !== null && Number(maxWidth[1]) >= widthPx;
  });
}

const allRules = parseCssRules(mobileCardsCss);

describe('tablet 2-column trip card meta grid never overflows right edge', () => {
  it('at tablet 2-column widths (768, 864, 1023px) the winning <=1023px label rule wraps without clipping', () => {
    for (const width of [768, 864, 1023]) {
      const winner = rulesForSelectorAtWidth(allRules, LABEL_SELECTOR, width).at(-1);

      expect(winner?.media, `expected <=1023px .lab rule to win at ${width}px`).toContain(TABLET_CARDS);
      expect(winner!.body).toMatch(/white-space:\s*normal/);
      expect(winner!.body).not.toMatch(/white-space:\s*nowrap/);
      expect(winner!.body).not.toMatch(/text-overflow:\s*ellipsis/);
      expect(winner!.body).not.toMatch(/overflow:\s*hidden/);
    }
  });

  it('meta grid item (.mm) declares min-width: 0 so 2-column tracks never push past card edge', () => {
    for (const width of [641, 768, 864, 1023]) {
      const cellRules = rulesForSelectorAtWidth(allRules, CELL_SELECTOR, width);
      expect(cellRules.length, `.mm rule missing at ${width}px`).toBeGreaterThan(0);

      const minWidthDecl = [...cellRules]
        .reverse()
        .map((r) => /min-width:\s*([^;]+)/.exec(r.body)?.[1]?.trim())
        .find(Boolean);

      expect(minWidthDecl, `.mm must set min-width: 0 at ${width}px`).toBe('0');
    }
  });

  it('tablet <=1023px wrap rule keeps base label typography intact', () => {
    const base = allRules.find((r) => r.media === '' && r.selector.includes(LABEL_SELECTOR));
    expect(base, 'base .lab rule missing').toBeTruthy();
    expect(base!.body).toMatch(/font-size:\s*var\(--fs-xs\)/);

    const tabletRule = allRules.find(
      (r) => r.media.includes(TABLET_CARDS) && r.selector.includes(LABEL_SELECTOR),
    );
    expect(tabletRule, 'tablet <=1023px .lab rule missing').toBeTruthy();
    expect(tabletRule!.body).not.toMatch(/font-size/);
    expect(tabletRule!.body).not.toMatch(/letter-spacing/);
  });

  it('preserves the <=640px phone wrap rule untouched as the winning rule at phone width', () => {
    const phoneWinner = rulesForSelectorAtWidth(allRules, LABEL_SELECTOR, 390).at(-1);

    expect(phoneWinner?.media).toContain(PHONE_CARDS);
    expect(phoneWinner!.body).toMatch(/white-space:\s*normal/);
    expect(phoneWinner!.body).not.toMatch(/white-space:\s*nowrap/);
    expect(phoneWinner!.body).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(phoneWinner!.body).not.toMatch(/overflow:\s*hidden/);
    expect(phoneWinner!.body).not.toMatch(/font-size/);
    expect(phoneWinner!.body).not.toMatch(/letter-spacing/);
  });
});
