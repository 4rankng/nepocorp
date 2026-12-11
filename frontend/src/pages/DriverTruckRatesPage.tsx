import { useState } from 'react';
import { Loader2, AlertTriangle, Calendar, Truck, MapPin } from 'lucide-react';
import { TRIP_STATUS_LABELS, TRIP_STATUS_COLORS, type TripStatus } from '@tingting/shared';
import type { DriverTruckRateRow } from '@tingting/shared';
import { PageHeader, Panel } from '../components/UI';
import { ListFilterBar } from '../components/shared/ListFilterBar';
import { useDriverCoInvestments, useDriverTruckRates } from '../hooks/useDriverQueries';
import { getTripRevenueBasis } from '../features/trips/tripHelpers';
import { formatCurrency, formatDate } from '../lib/format';
import { resolveEmptyIllustration } from '../lib/emptyIllustrations';
import './DriverCoTruckPages.css';

/**
 * Lái xe chung xe — "Giá cước": freight of the trips the co-invested trucks
 * ran. Read-only and link-scoped: only the account's own trucks (server
 * enforces the scope; a lái xe thường cannot reach this route at all). The
 * money on screen is the cước only — the same VAT basis as the office trip
 * list (ex-VAT freight, contract value as the labelled memo). No cost, no
 * profit, no salary — those never leave the office books.
 */
export default function DriverTruckRatesPage() {
  const [truckId, setTruckId] = useState<string>('');
  const trucksQuery = useDriverCoInvestments();
  const ratesQuery = useDriverTruckRates(truckId ? Number(truckId) : undefined);

  const trucks = trucksQuery.data?.items ?? [];
  const rows = ratesQuery.data?.items ?? [];
  const loading = trucksQuery.isLoading || ratesQuery.isLoading;
  const error = trucksQuery.isError || ratesQuery.isError;

  const title = 'Giá cước';
  const description = rows.length > 0
    ? `Giá cước các chuyến xe bạn góp vốn (${rows.length} chuyến)`
    : 'Giá cước các chuyến xe bạn góp vốn';

  if (loading) return (
    <div>
      <PageHeader title={title} description={description} />
      <Panel>
        <div className="dci-center">
          <Loader2 size={20} className="spin" />
          <p>Đang tải giá cước…</p>
        </div>
      </Panel>
    </div>
  );

  if (error) return (
    <div>
      <PageHeader title={title} description={description} />
      <div className="empty-state">
        <AlertTriangle size={36} className="dci-danger-icon" />
        <h3 className="empty-state-title">Không thể tải giá cước</h3>
        <p className="empty-state-desc">Hệ thống tạm thời không phản hồi. Vui lòng thử tải lại.</p>
        <button type="button" className="btn btn--secondary" onClick={() => void ratesQuery.refetch()}>Thử lại</button>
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
          <h3 className="empty-state-title">Chưa có chuyến nào</h3>
          <p className="empty-state-desc">
            {trucks.length === 0
              ? 'Tài khoản chưa liên kết dòng góp vốn xe nào.'
              : 'Xe bạn góp vốn chưa có chuyến đi được ghi nhận.'}
          </p>
        </div>
      ) : (
        <div className="dci-list">
          {rows.map((row: DriverTruckRateRow) => {
            const basis = getTripRevenueBasis(row);
            return (
              <div key={row.id} className="panel fade-up dci-card">
                <div className="dci-card__head">
                  <span className="dci-card__title">{row.routeName || 'Tuyến không xác định'}</span>
                  <span
                    className="dci-card__status"
                    style={{ color: TRIP_STATUS_COLORS[row.status as TripStatus] }}
                  >
                    {TRIP_STATUS_LABELS[row.status as TripStatus] ?? row.status ?? '—'}
                  </span>
                </div>
                <div className="dci-card__meta">
                  <span className="dci-card__meta-item">
                    <Calendar size={12} />
                    <span>{formatDate(row.departureDate)}</span>
                  </span>
                  <span className="dci-card__meta-item">
                    <Truck size={12} />
                    <span>{row.truckPlate}</span>
                  </span>
                  <span className="dci-card__meta-item">
                    <MapPin size={12} />
                    <span>{row.tripCode || 'Chưa có mã chuyến'}</span>
                  </span>
                </div>
                <div className="dci-card__money">
                  <span className="dci-card__money-label">Cước (chưa VAT)</span>
                  <span className="dci-card__money-value">{formatCurrency(basis.freightExVat)} ₫</span>
                  {basis.vatAmount > 0 && (
                    <span className="dci-card__money-memo">gồm VAT: {formatCurrency(basis.contract)} ₫</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
