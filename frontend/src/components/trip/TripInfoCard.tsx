import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { CardSection } from './CardSection';
import { InputWithPrefix } from './InputWithPrefix';
import type { SelectOption, RouteOption, TrailerTypeOption } from '../../hooks/useTripOptions';
import { useTripFormContext } from '../../hooks/useTripFormContext';
import { shipmentClient } from '../../api/shipmentClient';
import { qk } from '../../api/keys';
import { formatCurrency } from '../../lib/format';
import { SearchableSelect } from '../../design-system';
import { selectStyle } from '../../utils/formStyles';
import { getExternalTripPreviewGrossProfit } from '../../features/trips/tripHelpers';
import { canViewRevenue } from '@tingting/shared';
import { useAuth } from '../../hooks/useAuth';
import './TripInfoCard.css';

interface TripInfoCardProps {
  customers: SelectOption[];
  carrierCustomers: SelectOption[];
  routes: RouteOption[];
  trucks: SelectOption[];
  trailerTypes: TrailerTypeOption[];
  drivers: SelectOption[];
  cargoTypes: SelectOption[];
  containerTypes: SelectOption[];
  loading: boolean;
}

function Field({ label, required, children, className, controlId }: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
  controlId?: string;
}) {
  const labelContent = (
    <>
      {label}
      {required && <span style={{ color: 'var(--danger)', marginLeft: 3 }} aria-hidden="true">*</span>}
    </>
  );
  return (
    <div className={`field${className ? ` ${className}` : ''}`}>
      {controlId
        ? <label htmlFor={controlId}>{labelContent}</label>
        : <span className="tc-field-label">{labelContent}</span>}
      {children}
    </div>
  );
}

export function TripInfoCard(props: TripInfoCardProps) {
  const auth = useAuth();
  const showRevenue = auth?.user ? canViewRevenue(auth.user.role) : true;
  const form = useTripFormContext();
  const selectedCustomerId = Number(form.customerId) || 0;
  // NEPO-61 — chỉ lô của đúng khách hàng của chuyến (backend cũng từ chối lô
  // khác customer khi PATCH). useQuery key theo customerId nên đổi khách hàng
  // tự refetch; chưa chọn khách thì chưa gọi (enabled gate), select khóa.
  const shipmentsQuery = useQuery({
    queryKey: qk.shipments.list(selectedCustomerId ? { customerId: selectedCustomerId, pageSize: 100 } : {}),
    queryFn: () => shipmentClient.list({ customerId: selectedCustomerId, pageSize: 100 }),
    enabled: selectedCustomerId > 0,
  });
  const shipmentOptions = (shipmentsQuery.data?.items ?? []).map((l) => ({
    value: String(l.id),
    label: l.bookingNo ? `${l.shipmentCode} — ${l.bookingNo}` : l.shipmentCode,
  }));
  const filledContainerTypeIds = form.containerRows
    .map(row => row.containerTypeId)
    .filter(Boolean)
    .map(String);
  const commonContainerTypeId = filledContainerTypeIds.length > 0 &&
    filledContainerTypeIds.every(id => id === filledContainerTypeIds[0])
      ? filledContainerTypeIds[0]
      : '';
  const plannedContainerTypeId = form.plannedContainerTypeId || commonContainerTypeId;
  const searchableRoutes = React.useMemo(
    () => props.routes.map((route) => ({
      value: String(route.id),
      label: route.label,
      searchText: route.name,
    })),
    [props.routes],
  );

  const setPlannedContainerTypeId = (value: string) => {
    form.setPlannedContainerTypeId(value);
    // '' only resets the selector (it happens when a trip is (re)loaded, see
    // usePersistedContainerType). Writing '' into every row would silently blank a
    // saved container type, and the next save would drop it (kanban 20260921_2).
    if (!value) return;
    form.setContainerRows(prev => prev.map(row => ({
      ...row,
      containerTypeId: Number(value),
    })));
  };

  const sel = (value: string, onChange: (v: string) => void, options: SelectOption[], placeholder: string, id?: string, required?: boolean) => (
    <select id={id} name={id} className="input" style={selectStyle} value={value} onChange={(e) => onChange(e.target.value)} disabled={props.loading} required={required}>
      <option value="">{props.loading ? 'Đang tải…' : placeholder}</option>
      {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  );

  const selStatic = (value: string, onChange: (v: string) => void, options: TrailerTypeOption[], placeholder: string, id?: string, required?: boolean) => (
    <select id={id} name={id} className="input" style={selectStyle} value={value} onChange={(e) => onChange(e.target.value)} disabled={props.loading} required={required}>
      <option value="">{props.loading ? 'Đang tải…' : placeholder}</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );

  const marginPreview = getExternalTripPreviewGrossProfit({
    carrierType: form.carrierType,
    revenue: form.revenue,
    externalFreightCost: form.externalFreightCost,
    vatRate: form.vatRate,
    customerCommission: form.customerCommission,
  });

  return (
    <CardSection number={1} title="Thông tin chuyến đi" subtitle="Khách hàng, tuyến, hàng hóa và phương tiện" badge="required">
      <div className="trip-info-card__grid">
        <div className="trip-info-card__group">Khách hàng & tuyến</div>
        <Field label="Khách hàng" required controlId="customerId">
          {sel(form.customerId, (v) => {
            form.setCustomerId(v);
            // Đổi khách hàng -> lô cũ thuộc customer khác, tự gỡ (backend
            // cũng từ chối). Chỉ reset khi đang có chọn để không đụng state thừa.
            if (form.shipmentId) form.setShipmentId('');
          }, props.customers, 'Chọn khách hàng', 'customerId', true)}
        </Field>
        <Field label="Lô hàng" controlId="shipmentId">
          <select
            id="shipmentId"
            name="shipmentId"
            className="input"
            style={selectStyle}
            value={form.shipmentId}
            onChange={(e) => form.setShipmentId(e.target.value)}
            disabled={props.loading || !selectedCustomerId}
          >
            <option value="">
              {selectedCustomerId
                ? (shipmentsQuery.isLoading ? 'Đang tải lô hàng…' : '-- Không gắn lô --')
                : 'Chọn khách hàng để xem lô'}
            </option>
            {shipmentOptions.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Tuyến đường" required controlId="routeId">
          <SearchableSelect
            id="routeId"
            name="routeId"
            value={form.routeId}
            onChange={form.setRouteId}
            options={searchableRoutes}
            suggestedOptions={searchableRoutes.slice(0, 3)}
            suggestedLabel="Chọn nhanh"
            placeholder={props.loading ? 'Đang tải…' : 'Chọn tuyến đường'}
            searchPlaceholder="Tìm tuyến đường…"
            emptyMessage="Không tìm thấy tuyến đường phù hợp."
            disabled={props.loading}
            required
          />
        </Field>
        <Field label="Loại hàng" required controlId="cargoTypeId">
          {sel(form.cargoTypeId, form.setCargoTypeId, props.cargoTypes, 'Chọn loại hàng', 'cargoTypeId', true)}
        </Field>
        <Field label="Mã tham chiếu khách hàng" controlId="customerReference">
          <input id="customerReference" name="customerReference" className="input mono" type="text" placeholder="VD: PO-12345" value={form.customerReference} onChange={(e) => form.setCustomerReference(e.target.value)} maxLength={50} />
        </Field>
        <div className="trip-info-card__group">Phương tiện & lịch</div>
        {/* Tuần tự 5 field (audit 23/10): auto-fill 5 track đặt đủ trên 1 hàng
            ở card ≥1000px; KHÔNG bọc wrapper vì grid con dùng subgrid chia
            band label/control — wrapper làm lệch band của field kế tiếp. */}
        <Field label="Loại xe" required>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => form.setCarrierType('OWN')}
              className={`btn btn--sm${form.carrierType === 'OWN' ? ' btn--primary' : ' btn--secondary'}`}
              aria-pressed={form.carrierType === 'OWN'}
            >
              Xe nhà
            </button>
            <button
              type="button"
              onClick={() => form.setCarrierType('EXTERNAL')}
              className={`btn btn--sm${form.carrierType === 'EXTERNAL' ? ' btn--primary' : ' btn--secondary'}`}
              aria-pressed={form.carrierType === 'EXTERNAL'}
            >
              Xe ngoài
            </button>
          </div>
        </Field>
        <Field label="Ngày khởi hành" required controlId="departureDate">
          <input id="departureDate" name="departureDate" className="input mono" type="date" value={form.departureDate} onChange={(e) => form.setDepartureDate(e.target.value)} required />
        </Field>

        {form.carrierType === 'OWN' && (
          <>
            <Field label="Xe đầu kéo" required controlId="truckId">
              {sel(form.truckId, form.setTruckId, props.trucks, 'Chọn xe đầu kéo', 'truckId', true)}
            </Field>
            <Field label="Loại rơ moóc" required controlId="trailerType">
              {selStatic(form.trailerType, form.setTrailerType, props.trailerTypes, 'Chọn loại rơ moóc', 'trailerType', true)}
            </Field>
            <Field label="Lái xe" required controlId="driverId">
              {sel(form.driverId, form.setDriverId, props.drivers, 'Chọn lái xe', 'driverId', true)}
            </Field>
          </>
        )}

        {form.carrierType === 'EXTERNAL' && (
          <>
            <Field label="Đối tác vận chuyển" required controlId="externalCarrierId">
              <select
                id="externalCarrierId"
                name="externalCarrierId"
                className="input"
                style={selectStyle}
                value={form.externalCarrierId ?? ''}
                onChange={(e) => form.setExternalCarrierId(e.target.value ? Number(e.target.value) : null)}
                disabled={props.loading}
              >
                <option value="">-- Chọn đối tác --</option>
                {props.carrierCustomers.map(c => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Giá cước thuê ngoài (gồm VAT)" required controlId="externalFreightCost">
              <InputWithPrefix
                id="externalFreightCost"
                value={form.externalFreightCost}
                onChange={form.setExternalFreightCost}
                placeholder="VD: 5.000.000"
                prefix="₫"
                type="money"
                mono
              />
            </Field>
          </>
        )}

        <div className="trip-info-card__group">Container &amp; thuế</div>
        {/* 1 hàng chuẩn 3 field (audit Gemini 23/10): số lượng (hẹp) + loại
            container (co giãn) + VAT; hint nằm ngay dưới số lượng, không lơ
            lửng giữa 2 cột. */}
        <div className="trip-info-card__triple">
          <Field label="Số lượng cont" required controlId="containerCount">
            <input id="containerCount" name="containerCount" className="input mono" type="number" min={1} max={10} value={form.containerCount} onChange={(e) => form.setContainerCount(e.target.value)} required />
            <span className="tc-field-hint">Số cont/seal nhập sau</span>
          </Field>
          <Field label="Loại container" required controlId="plannedContainerTypeId">
            {sel(plannedContainerTypeId, setPlannedContainerTypeId, props.containerTypes, 'Chọn loại container', 'plannedContainerTypeId', true)}
          </Field>
          {showRevenue && (
            <Field label="Thuế VAT" controlId="vatRate">
              <select
                id="vatRate"
                name="vatRate"
                className="input"
                style={selectStyle}
                value={form.vatRate}
                onChange={(e) => form.setVatRate(Number(e.target.value))}
              >
                <option value={0.08}>8%</option>
                <option value={0.10}>10%</option>
                <option value={0}>Không VAT</option>
              </select>
            </Field>
          )}
        </div>

        {form.carrierType === 'EXTERNAL' && (
          <>
            {/* The partner assigns the truck after planning, so these three are
                filled in later — they never gate creation. */}
            <div className="trip-info-card__group">Xe & lái xe thuê ngoài (cập nhật sau)</div>
            <Field label="Biển số xe" controlId="externalPlateNumber">
              <input
                id="externalPlateNumber"
                name="externalPlateNumber"
                className="input mono"
                type="text"
                placeholder="VD: 29A-12345"
                value={form.externalPlateNumber}
                onChange={(e) => form.setExternalPlateNumber(e.target.value)}
                maxLength={20}
              />
            </Field>
            <Field label="Tên lái xe" controlId="externalDriverName">
              <input
                id="externalDriverName"
                name="externalDriverName"
                className="input"
                type="text"
                placeholder="Tên lái xe thuê ngoài"
                value={form.externalDriverName}
                onChange={(e) => form.setExternalDriverName(e.target.value)}
              />
            </Field>
            <Field label="SĐT lái xe" controlId="externalDriverPhone">
              <input
                id="externalDriverPhone"
                name="externalDriverPhone"
                className="input mono"
                type="tel"
                placeholder="VD: 0912345678"
                value={form.externalDriverPhone}
                onChange={(e) => form.setExternalDriverPhone(e.target.value)}
              />
            </Field>
            {showRevenue && marginPreview !== null && (
              <div className={`trip-info-card__margin${marginPreview >= 0 ? ' trip-info-card__margin--pos' : ' trip-info-card__margin--neg'}`}>
                Lãi điều xe ngoài (dự kiến): {formatCurrency(marginPreview)}
              </div>
            )}
          </>
        )}
      </div>
    </CardSection>
  );
}
