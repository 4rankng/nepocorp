// NEPO-13 — KPI trust contracts on the dashboard stat row:
// 1. a zero baseline is not a comparison: no 'Mới' pill and no fake
//    'Tháng trước · 0 ₫' line;
// 2. net ≡ gross (no company expense / other income) must say so instead of
//    rendering two identical figures like a bug;
// 3. the debt card reconciles its two overdue numbers on one line and routes
//    to /debt like the banner does.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DashboardKpiRow } from './DashboardKpiRow';
import type { ProvisionalGrossProfitSummary } from '@tingting/shared';

const BASE = {
  currentMonth: 10,
  currentYear: 2026,
  revenue: 2_921_000_000,
  prevRevenue: 0,
  revenueMoM: null,
  costs: 491_295_850,
  costsMoM: null,
  costRatio: 16.8,
  grossProfit: 2_429_704_150,
  grossMoM: null,
  grossMargin: 83.2,
  netProfit: 2_429_704_150,
  netMoM: null,
  netEqualsGross: false,
  totalOutstanding: 6_182_338_926,
  overdueCustomers: 13,
  over90Count: 5,
  onNavigate: vi.fn(),
};

afterEach(cleanup);

describe('DashboardKpiRow (NEPO-13)', () => {
  it('shows no baseline line and no Mới pill when the previous month is empty', () => {
    render(<DashboardKpiRow {...BASE} />);
    expect(screen.getByText('Không có số tháng trước')).toBeTruthy();
    expect(screen.queryByText(/Mới/)).toBeNull();
  });

  it('keeps the previous-month line and pill once a real baseline exists', () => {
    render(<DashboardKpiRow {...BASE} prevRevenue={1_000} revenueMoM="+12.0%" />);
    expect(screen.getByText(/Tháng trước · 1\.000 ₫/)).toBeTruthy();
    expect(screen.getByText(/12\.0%/)).toBeTruthy();
  });

  it('explains net ≡ gross when no company expense / other income exists', () => {
    render(<DashboardKpiRow {...BASE} netEqualsGross />);
    expect(screen.getByText(/Bằng LN gộp/)).toBeTruthy();
  });

  it('keeps the "Sau phí quản lý" wording once company figures exist', () => {
    render(<DashboardKpiRow {...BASE} netEqualsGross={false} />);
    expect(screen.getByText(/Sau phí quản lý/)).toBeTruthy();
  });

  it('reconciles the overdue counts on the debt card and routes to /debt', () => {
    const onNavigate = vi.fn();
    render(<DashboardKpiRow {...BASE} onNavigate={onNavigate} over90Count={5} />);
    expect(screen.getByText(/13 quá hạn · 5 trên 90 ngày/)).toBeTruthy();
    fireEvent.click(screen.getByText('Xem công nợ →'));
    expect(onNavigate).toHaveBeenCalledWith('/debt');
  });
});

describe('DashboardKpiRow — Tổng lợi nhuận gộp tạm tính (đầu tháng → nay)', () => {
  const provisional: ProvisionalGrossProfitSummary = {
    window: { from: '2026-12-01', to: '2026-12-11' },
    revenue: 20_800_000,
    costs: 9_500_000,
    profit: 11_300_000,
    tripCount: 3,
  };

  it('ghi rõ tên số, khoảng ngày khởi hành và các chuyến được cộng', () => {
    render(<DashboardKpiRow {...BASE} provisionalGrossProfit={provisional} />);
    expect(screen.getByText('Tổng lợi nhuận gộp tạm tính')).toBeTruthy();
    expect(screen.getByText('01/12 → 11/12')).toBeTruthy();
    expect(screen.getByText('11.300.000')).toBeTruthy();
    expect(screen.getByText('3 chuyến · doanh thu 20.800.000 ₫ − chi phí 9.500.000 ₫ · chưa quyết toán cuối')).toBeTruthy();
  });

  it('mỗi số tiền chỉ mang một ký hiệu ₫', () => {
    const { container } = render(<DashboardKpiRow {...BASE} provisionalGrossProfit={provisional} />);
    const row = container.querySelector('.wf-kpi--span');
    expect(row?.textContent).toContain('11.300.000 ₫');
    expect(row?.textContent).not.toContain('₫ ₫');
  });

  it('tháng đã qua: khoảng ngày là cả tháng', () => {
    render(<DashboardKpiRow {...BASE} provisionalGrossProfit={{
      ...provisional, window: { from: '2026-11-01', to: '2026-11-30' },
    }} />);
    expect(screen.getByText('01/11 → 30/11')).toBeTruthy();
  });

  it('lỗ hiện rõ dấu trừ', () => {
    render(<DashboardKpiRow {...BASE} provisionalGrossProfit={{ ...provisional, profit: -2_000_000 }} />);
    expect(screen.getByText('−2.000.000')).toBeTruthy();
  });

  it('tháng chưa bắt đầu: báo chưa đến kỳ thay vì một số 0 gây hiểu nhầm', () => {
    render(<DashboardKpiRow {...BASE} provisionalGrossProfit={{ window: null, revenue: 0, costs: 0, profit: 0, tripCount: 0 }} />);
    expect(screen.getByText('chưa đến kỳ')).toBeTruthy();
    expect(screen.getByText('Tháng chưa bắt đầu — chưa có chuyến để tính.')).toBeTruthy();
  });

  it('chưa có số (payload cache cũ) thì không vẽ dòng', () => {
    const { container } = render(<DashboardKpiRow {...BASE} />);
    expect(container.querySelector('.wf-kpi--span')).toBeNull();
    expect(screen.queryByText('Tổng lợi nhuận gộp tạm tính')).toBeNull();
  });
});
