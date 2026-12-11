// Thẻ chuyến bản điện thoại (≤640px, một thẻ mỗi hàng): nhãn dài xuống dòng
// thay vì chạy tràn khỏi mép phải thẻ. Grid item mặc định min-width:auto, nên
// một nhãn giữ một dòng kéo track theo đúng độ rộng chữ của nó — hai nhãn dài
// ở hai cột cộng lại rộng hơn thẻ 390px/360px, cột trái đẩy cột phải ra ngoài
// thẻ và cột phải bị cắt (không thấy "…" vì hộp nhãn vẫn rộng bằng chữ).
// Pin này giữ quy tắc wrap ở breakpoint thẻ một cột.
import mobileCardsCss from './trip-list/mobile-cards.css?raw';
import { describe, expect, it } from 'vitest';

const PHONE_CARDS = '(max-width: 640px)';
const LABEL_SELECTOR = '.trip-list-page .trip-mcard__meta .lab';

interface LabelRule {
  /** Điều kiện @media bao quanh rule; rỗng khi rule đứng ngoài @media. */
  media: string;
  body: string;
}

/**
 * Mọi rule `.lab` của file theo thứ tự nguồn, kèm media bao quanh. Tách theo
 * '}' — file CSS không lồng ngoài @media; trong một @media nhiều rule chỉ rule
 * đầu mang tiền tố media nên phải theo dõi block đang mở.
 */
function labelRules(css: string): LabelRule[] {
  const out: LabelRule[] = [];
  let media = '';
  for (const chunk of css.replace(/\/\*[\s\S]*?\*\//g, '').split('}')) {
    const at = chunk.lastIndexOf('{');
    if (at === -1) {
      // Khoảng trắng giữa '}' của rule cuối và '}' đóng @media: ra khỏi block.
      media = '';
      continue;
    }
    const head = chunk.slice(0, at).trim();
    const mediaOpen = head.lastIndexOf('{');
    let selector = head;
    if (head.slice(0, mediaOpen).includes('@media')) {
      media = head.slice(0, mediaOpen).trim();
      selector = head.slice(mediaOpen + 1).trim();
    }
    if (selector.includes(LABEL_SELECTOR)) {
      out.push({ media, body: chunk.slice(at + 1) });
    }
  }
  return out;
}

const labRules = labelRules(mobileCardsCss);

// Rule áp dụng ở độ rộng thẻ một cột (390px): không media, hoặc @media max-width ≥ 390.
const phoneApplicable = labRules.filter(({ media }) => {
  const maxWidth = /max-width:\s*(\d+)px/.exec(media);
  return maxWidth === null || Number(maxWidth[1]) >= 390;
});

describe('phone trip card labels wrap instead of clipping', () => {
  it('at phone width the last matching label rule wraps — no one-line clamp, no ellipsis, no hidden overflow', () => {
    const winner = phoneApplicable.at(-1);

    expect(winner?.media).toContain(PHONE_CARDS);
    expect(winner!.body).toMatch(/white-space:\s*normal/);
    expect(winner!.body).not.toMatch(/white-space:\s*nowrap/);
    expect(winner!.body).not.toMatch(/text-overflow:\s*ellipsis/);
    expect(winner!.body).not.toMatch(/overflow:\s*hidden/);
  });

  it('wraps at the label size the card already uses — no smaller font', () => {
    const base = labRules.find(({ media }) => media === '');
    expect(base, 'base .lab rule missing').toBeTruthy();
    expect(base!.body).toMatch(/font-size:\s*var\(--fs-xs\)/);

    const phoneOverride = phoneApplicable.find(({ media }) => media.includes(PHONE_CARDS));
    expect(phoneOverride, 'phone label wrap rule missing').toBeTruthy();
    expect(phoneOverride!.body).not.toMatch(/font-size/);
    expect(phoneOverride!.body).not.toMatch(/letter-spacing/);
  });
});
