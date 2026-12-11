import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { KpiStrip } from './KpiStrip';

const BASE = {
  revenue: 7_839_000,
  totalCost: 5_459_525,
  grossProfit: 2_379_475,
  marginPct: '30.4',
};

afterEach(cleanup);

describe('KpiStrip — lợi nhuận gộp tạm tính của chuyến', () => {
  it('thẻ tài chính ghi rõ "tạm tính" và in đúng số với một ký hiệu ₫', () => {
    const { container } = render(<KpiStrip variant="rail" {...BASE} />);

    const label = screen.getByText('Lợi nhuận gộp tạm tính');
    const cell = label.closest('.kpi-rail__cell');
    expect(cell?.querySelector('.money__num')?.textContent).toBe('2.379.475');
    expect([...(cell?.querySelectorAll('.money__unit') ?? [])].map((unit) => unit.textContent)).toEqual(['₫']);
    // Doanh thu − Tổng chi phí = lợi nhuận, cả ba trên cùng một cơ sở chưa VAT.
    expect(container.querySelector('.kpi-rail')?.textContent).toContain('7.839.000');
    expect(container.querySelector('.kpi-rail')?.textContent).toContain('5.459.525');
    expect(screen.queryByText('Lợi nhuận gộp')).toBeNull();
  });

  it('dạng inline ghi nhãn giống nhau', () => {
    render(<KpiStrip {...BASE} />);
    expect(screen.getByText('Lợi nhuận gộp tạm tính')).toBeTruthy();
    expect(screen.getByText('Doanh thu − Tổng chi phí')).toBeTruthy();
  });
});
