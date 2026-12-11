import { useState } from 'react';
import { Loader2, AlertTriangle, Calendar, Truck, FileText, Store } from 'lucide-react';
import type { DriverTruckExpenseRow } from '@tingting/shared';
import { PageHeader, Panel } from '../components/UI';
import { ListFilterBar } from '../components/shared/ListFilterBar';
import { useDriverCoInvestments, useDriverTruckExpenses } from '../hooks/useDriverQueries';
import { formatCurrency, formatDate } from '../lib/format';
import { resolveEmptyIllustration } from '../lib/emptyIllustrations';
import './DriverCoTruckPages.css';

/**
 * Lái xe chung xe — "Chi phí": every recorded company expense ("toàn bộ chi
 * phí đã ghi") of the co-invested trucks. Read-only and link-scoped — a lái
 * xe thường cannot reach the route, and no truck outside the account's
 * contribution set is ever readable. Deliberately no money totals beyond the
 * individual expense amounts: the screen shows what was spent, not what the
 * truck earned or kept (no lợi nhuận, no lương).
 */
export default function DriverTruckExpensesPage() {
  const [truckId, setTruckId] = useState<string>('');
  const trucksQuery = useDriverCoInvestments();
  const expensesQuery = useDriverTruckExpenses(truckId ? Number(truckId) : undefined);

  const trucks = trucksQuery.data?.items ?? [];
  const rows = expensesQuery.data?.items ?? [];
  const loading = trucksQuery.isLoading || expensesQuery.isLoading;
  const error = trucksQuery.isError || expensesQuery.isError;

  const title = 'Chi phí';
  const description = rows.length > 0
    ? `Chi phí đã ghi của xe bạn góp vốn (${rows.length} khoản)`
    : 'Chi phí đã ghi của xe bạn góp vốn';

  if (loading) return (
    <div>
      <PageHeader title={title} description={description} />
      <Panel>
        <div className="dci-center">
          <Loader2 size={20} className="spin" />
          <p>Đang tải chi phí…</p>
        </div>
      </Panel>
    </div>
  );

  if (error) return (
    <div>
      <PageHeader title={title} description={description} />
      <div className="empty-state">
        <AlertTriangle size={36} className="dci-danger-icon" />
        <h3 className="empty-state-title">Không thể tải chi phí</h3>
        <p className="empty-state-desc">Hệ thống tạm thời không phản hồi. Vui lòng thử tải lại.</p>
        <button type="button" className="btn btn--secondary" onClick={() => void expensesQuery.refetch()}>Thử lại</button>
      </div>
    </div>
  );

  return (
    <div className="dci-page">
      <PageHeader title={title} description={description} />

      {trucks.length > 1 && (
        <ListFilterBar<string>
          label="Lọc theo xe góp vốn"
          value={truckId}
          onChange={setTruckId}
          options={[
            { value: '', label: 'Tất cả' },
            ...trucks.map(t => ({ value: String(t.truckId), label: t.licensePlate })),
          ]}
        />
      )}

      {rows.length === 0 ? (
        <div className="empty-state" role="status">
          <img src={resolveEmptyIllustration('empty-trips')} alt="" aria-hidden="true" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
          <h3 className="empty-state-title">Chưa có chi phí nào</h3>
          <p className="empty-state-desc">
            {trucks.length === 0
              ? 'Tài khoản chưa liên kết dòng góp vốn xe nào.'
              : 'Xe bạn góp vốn chưa có chi phí nào được ghi nhận.'}
          </p>
        </div>
      ) : (
        <div className="dci-list">
          {rows.map((row: DriverTruckExpenseRow) => (
            <div key={row.id} className="panel fade-up dci-card">
              <div className="dci-card__head">
                <span className="dci-card__title">{row.categoryName || 'Chi phí khác'}</span>
                <span className={`dci-card__status ${row.paymentStatus === 'PAID' ? 'dci-card__status--paid' : 'dci-card__status--unpaid'}`}>
                  {row.paymentStatus === 'PAID' ? 'Đã thanh toán' : 'Ghi nợ'}
                </span>
              </div>
              <div className="dci-card__meta">
                <span className="dci-card__meta-item">
                  <Calendar size={12} />
                  <span>{formatDate(row.expenseDate)}</span>
                </span>
                <span className="dci-card__meta-item">
                  <Truck size={12} />
                  <span>{row.truckPlate}</span>
                </span>
                {row.supplierName && (
                  <span className="dci-card__meta-item">
                    <Store size={12} />
                    <span>{row.supplierName}</span>
                  </span>
                )}
              </div>
              {row.note && (
                <div className="dci-card__note">
                  <FileText size={12} />
                  <span>{row.note}</span>
                </div>
              )}
              <div className="dci-card__money">
                <span className="dci-card__money-label">Số tiền</span>
                <span className="dci-card__money-value">{formatCurrency(row.amount)} ₫</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
