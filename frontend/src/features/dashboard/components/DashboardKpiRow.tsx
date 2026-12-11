import React from 'react';
import { formatDatePadded, formatNumber } from '../../../lib/format';
import { StatusStrip } from '../../../components/shared/StatusStrip';
import { AssetIcon } from '../../../components/AssetIcon';
import { DeltaPill } from './dashboard-presenters';
import { fmtVN } from './dashboardFormatters';
import type { ProvisionalGrossProfitSummary } from '@tingting/shared';

type DashboardStatTone = 'revenue' | 'cost' | 'gross' | 'net' | 'debt';

const DASHBOARD_STAT_STRIP_COLORS: Record<DashboardStatTone, string> = {
  revenue: 'var(--wf-green)',
  cost: 'var(--wf-amber)',
  gross: 'var(--wf-blue)',
  net: 'var(--wf-green-500)',
  debt: 'var(--wf-red)',
};

interface DashboardStatProps {
  tone: DashboardStatTone;
  icon: React.ReactNode;
  label: string;
  delta?: React.ReactNode;
  value: string;
  description: React.ReactNode;
}

function DashboardStat({ tone, icon, label, delta, value, description }: DashboardStatProps) {
  return (
    <div className={`d-stats d-card d-card-border bg-base-100 wf-kpi wf-kpi--${tone}`}>
      <StatusStrip color={DASHBOARD_STAT_STRIP_COLORS[tone]} />
      <div className="d-stat">
        <div className="d-stat-title row1">
          <span className="lbl">
            <span className="wf-kpi__icon" aria-hidden="true">{icon}</span>
            {label}
          </span>
          {delta}
        </div>
        <div className="d-stat-value val">
          <span>{value}</span> <i>₫</i>
        </div>
        <div className="d-stat-desc foot">{description}</div>
      </div>
    </div>
  );
}

/**
 * Tổng lợi nhuận gộp tạm tính — one full-width row under the five KPI tiles,
 * so the strip keeps its five-across rhythm at every breakpoint.
 *
 * "Tạm tính": every non-canceled trip that departed from the 1st to today,
 * finalized or not — unlike the "Lợi nhuận gộp" tile, which is the P&L figure
 * for completed/locked trips of the salary period.
 */
function ProvisionalGrossProfitRow({ summary }: { summary: ProvisionalGrossProfitSummary }) {
  const { window, revenue, costs, profit, tripCount } = summary;
  // Date-only strings (YYYY-MM-DD) parsed as UTC midnight: zero-padded dd/mm in
  // the Vietnam business day, never shifted a day by the host timezone.
  const range = window
    ? `${formatDatePadded(window.from).slice(0, 5)} → ${formatDatePadded(window.to).slice(0, 5)}`
    : 'chưa đến kỳ';
  const note = window
    ? `${tripCount} chuyến · doanh thu ${formatNumber(revenue)} ₫ − chi phí ${formatNumber(costs)} ₫ · chưa quyết toán cuối`
    : 'Tháng chưa bắt đầu — chưa có chuyến để tính.';

  return (
    <div className="d-stats d-card d-card-border bg-base-100 wf-kpi wf-kpi--span wf-kpi--gross">
      <StatusStrip color={DASHBOARD_STAT_STRIP_COLORS.gross} />
      <div className="d-stat">
        <div className="wf-kpi-row">
          <div className="wf-kpi-row__copy">
            <div className="d-stat-title row1 wf-kpi-row__label">
              <span className="lbl">
                <span className="wf-kpi__icon" aria-hidden="true"><AssetIcon name="gross-margin" size={15} /></span>
                Tổng lợi nhuận gộp tạm tính
              </span>
              <span className="wf-kpi__range">{range}</span>
            </div>
            <div className="d-stat-desc foot">{note}</div>
          </div>
          <div className={`d-stat-value val${profit < 0 ? ' is-neg' : ''}`}>
            <span>{profit < 0 ? '−' : ''}{fmtVN(Math.abs(profit))}</span> <i>₫</i>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface DashboardKpiRowProps {
  currentMonth: number;
  currentYear: number;
  revenue: number;
  prevRevenue: number;
  revenueMoM: string | null;
  costs: number;
  costsMoM: string | null;
  costRatio: number;
  grossProfit: number;
  grossMoM: string | null;
  grossMargin: number;
  netProfit: number;
  netMoM: string | null;
  /** NEPO-13 — no company expense / other income: net ≡ gross, say so. */
  netEqualsGross: boolean;
  totalOutstanding: number;
  overdueCustomers: number;
  /** NEPO-13 — count in the worst aging bucket ('90+') for the debt card. */
  over90Count: number;
  /**
   * Tổng lợi nhuận gộp tạm tính từ đầu tháng đến hiện tại. Absent while the
   * payload is an older cached one — the row then simply does not render.
   */
  provisionalGrossProfit?: ProvisionalGrossProfitSummary;
  onNavigate: (path: string) => void;
}

export function DashboardKpiRow({
  currentMonth, currentYear,
  revenue, prevRevenue, revenueMoM,
  costs, costsMoM, costRatio,
  grossProfit, grossMoM, grossMargin,
  netProfit, netMoM, netEqualsGross,
  totalOutstanding, overdueCustomers, over90Count, provisionalGrossProfit,
  onNavigate,
}: DashboardKpiRowProps) {
  return (
    <div className="wf-kpis" data-tour-id="dashboard-kpis">
      <DashboardStat
        tone="revenue"
        icon={<AssetIcon name="analytics" size={15} />}
        label={`Doanh thu (chưa VAT) · ${String(currentMonth).padStart(2, '0')}/${currentYear}`}
        delta={revenueMoM ? <DeltaPill mom={revenueMoM} /> : undefined}
        value={fmtVN(revenue)}
        description={prevRevenue > 0
          ? <>Tháng trước · {formatNumber(prevRevenue)} ₫</>
          : <>Không có số tháng trước</>}
      />
      <DashboardStat
        tone="cost"
        icon={<AssetIcon name="expense" size={15} />}
        label="Tổng chi phí"
        delta={<DeltaPill mom={costsMoM} />}
        value={fmtVN(costs)}
        description={<>{costRatio.toFixed(1)}% DT</>}
      />
      <DashboardStat
        tone="gross"
        icon={<AssetIcon name="gross-margin" size={15} />}
        label="Lợi nhuận gộp"
        delta={<DeltaPill mom={grossMoM} />}
        value={fmtVN(grossProfit)}
        description={<>Biên gộp {grossMargin.toFixed(1)}%</>}
      />
      <DashboardStat
        tone="net"
        icon={<AssetIcon name="profit" size={15} />}
        label="Lợi nhuận ròng"
        delta={<DeltaPill mom={netMoM} />}
        value={fmtVN(netProfit)}
        description={netEqualsGross
          ? <>Bằng LN gộp · <button className="d-btn d-btn-link d-btn-xs wf-link" onClick={() => onNavigate('/profit')}>Phân chia →</button></>
          : <>Sau phí quản lý · <button className="d-btn d-btn-link d-btn-xs wf-link" onClick={() => onNavigate('/profit')}>Phân chia →</button></>}
      />
      <DashboardStat
        tone="debt"
        icon={<AssetIcon name="receivables" size={15} />}
        label="Công nợ phải thu (gồm VAT)"
        value={fmtVN(totalOutstanding)}
        description={<>{overdueCustomers} quá hạn · {over90Count} trên 90 ngày · <button className="d-btn d-btn-link d-btn-xs wf-link" onClick={() => onNavigate('/debt')}>Xem công nợ →</button></>}
      />
      {provisionalGrossProfit && <ProvisionalGrossProfitRow summary={provisionalGrossProfit} />}
    </div>
  );
}
