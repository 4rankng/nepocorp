import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, Save } from 'lucide-react';
import { ApiError } from '../lib/api';
import { canEditTripRevenue, canViewRevenue, Role, TripStatus, TRIP_STATUS_LABELS } from '@tingting/shared';
import { useConfirm } from '../components/useConfirm';
import { Spinner } from '../components/shared/Spinner';
import { useTripDetail, useLinkTripShipment } from '../hooks/useQueries';
import { useAuth } from '../hooks/useAuth';
import { useCatalogs } from '../hooks/useCatalogs';
import { useTripForm } from '../hooks/useTripForm';
import { isAnyUploading } from '../hooks/useTripFormPhotos';
import { TripFormProvider } from '../hooks/useTripFormContext';
import { FuelSection } from '../components/trip/FuelSection';
import { AllowanceSection } from '../components/trip/AllowanceSection';
import { TotalsPanel } from '../components/trip/TotalsPanel';
import { PhotoUploader } from '../components/trip/PhotoUploader';
import { JourneyLegsCard } from '../components/trip/JourneyLegsCard';
import { CardSection } from '../components/trip/CardSection';
import { InputWithPrefix } from '../components/trip/InputWithPrefix';
import { ContainerInstancesCard } from '../components/trip/ContainerInstancesCard';
import { AncillaryFeesCard } from '../components/trip/AncillaryFeesCard';
import { TripInstructionsCard } from '../components/trip/TripInstructionsCard';
import { usePageAnimations } from '../hooks/animations';
import { useBackShortcut } from '../hooks/useBackShortcut';
import { useDirtyGuard } from '../hooks/useDirtyGuard';
import type { TripOptions } from '../hooks/useTripOptions';
import { SearchableSelect } from '../design-system';
import { useQuery } from '@tanstack/react-query';
import { shipmentClient } from '../api/shipmentClient';
import { qk } from '../api/keys';
import { useToast } from '../components/shared/Toast';
import { isTripEditReturnState } from '../features/trips';
import './TripForm.css';
import './TripEditPage.css';

export default function TripEditPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const cameFromTripDetail = isTripEditReturnState(location.state);
  const { user } = useAuth();
  const { confirm, dialog: confirmDialog } = useConfirm();
  const { data: trip, isLoading: loading, refetch: refetchTrip } = useTripDetail(id);
  const { data: catalogData } = useCatalogs();
  const { rootRef } = usePageAnimations({ ready: !loading });

  // Lô biển đang mở (NEPO-63) — select gắn chuyến vào lô trên trang sửa.
  const { data: shipmentOptions } = useQuery({
    queryKey: qk.shipments.options,
    queryFn: () => shipmentClient.list({ pageSize: 300 }),
    staleTime: 2 * 60 * 1000,
  });

  const editOptions: TripOptions = useMemo(() => ({
    shipments: (shipmentOptions?.items ?? []).map((l) => ({
      id: l.id,
      label: `${l.shipmentCode}${l.customerName ? ` — ${l.customerName}` : ''}`,
    })),
    customers: catalogData?.customers.map((c) => ({ id: c.id, label: c.name })) ?? [],
    carrierCustomers: catalogData?.customers.filter(c => c.isCarrier).map(c => ({ id: c.id, label: c.name })) ?? [],
    routes: catalogData?.routes.map(r => ({
      id: r.id,
      label: `${r.name}${r.distanceKm ? ` (${r.distanceKm} km)` : ''}`,
      name: r.name,
      distanceKm: r.distanceKm ?? undefined,
      isMountain: r.isMountain,
      fixedFuelAllowance: r.fixedFuelAllowance,
    })) ?? [],
    trucks: catalogData?.trucks.map((t) => ({ id: t.id, label: t.licensePlate, currentTrailerId: t.currentTrailerId ?? null })) ?? [],
    trailerTypes: [{ value: '20FT', label: '20FT' }, { value: '40FT', label: '40FT' }],
    drivers: catalogData?.drivers.map((d) => ({
      id: d.id,
      label: d.name,
      baseSalary: Number(d.baseSalary) || 0,
    })) ?? [],
    trailers: catalogData?.trailers?.map((t) => ({ id: t.id, label: t.licensePlate, type: t.type })) ?? [],
    cargoTypes: catalogData?.cargoTypes.map((c) => ({ id: c.id, label: c.name })) ?? [],
    containerTypes: catalogData?.containerTypes.map((c) => ({ id: c.id, label: c.name || c.code || `Loại #${c.id}` })) ?? [],
    pricingTables: [],
    loading: !catalogData,
  }), [catalogData, shipmentOptions]);

  const form = useTripForm({ options: editOptions, mode: 'edit', existingTrip: trip });
  const searchableRoutes = useMemo(
    () => editOptions.routes.map((route) => ({
      value: String(route.id),
      label: route.label,
      searchText: route.name,
    })),
    [editOptions.routes],
  );
  const canChangeCustomer = user?.role === Role.ADMIN || user?.role === Role.MANAGER;
  const canEditRevenue = canEditTripRevenue(user?.role);
  const showRevenue = canViewRevenue(user?.role);
  const { error, submitting, uploading, handleSubmit, routeId, setRouteId, notes, setNotes, departureDate, setDepartureDate, completedAt, setCompletedAt } = form;
  const filledContainerTypeIds = form.containerRows
    .map(row => row.containerTypeId)
    .filter(Boolean)
    .map(String);
  const commonContainerTypeId = filledContainerTypeIds.length > 0 &&
    filledContainerTypeIds.every(typeId => typeId === filledContainerTypeIds[0])
      ? filledContainerTypeIds[0]
      : '';
  const plannedContainerTypeId = form.plannedContainerTypeId || commonContainerTypeId;
  const setPlannedContainerTypeId = (value: string) => {
    form.setPlannedContainerTypeId(value);
    // '' only resets the selector — never blank the rows' saved type
    // (kanban 20260921_2).
    if (!value) return;
    form.setContainerRows(prev => prev.map(row => ({
      ...row,
      containerTypeId: Number(value),
    })));
  };

  // NEPO-61 — lô gắn/sửa qua PATCH /trips/:id/shipment riêng (không nằm trong
  // figures payload): state cục bộ của trang, commit cùng lượt bấm lưu.
  // Options chỉ lô của đúng customer của chuyến (backend cũng từ chối lô khác
  // customer). DISPATCHER vẫn mở được form — quyền chỉ khóa ở backend; nếu tải
  // lô lỗi/thiếu quyền, select vẫn dùng được với option "Không gắn lô".
  const { toast: showToast } = useToast();
  const linkShipment = useLinkTripShipment();
  const editCustomerId = trip?.customerId ?? 0;
  const shipmentsQuery = useQuery({
    queryKey: qk.shipments.list(editCustomerId ? { customerId: editCustomerId, pageSize: 100 } : {}),
    queryFn: () => shipmentClient.list({ customerId: editCustomerId, pageSize: 100 }),
    enabled: editCustomerId > 0,
  });
  const [shipmentId, setShipmentId] = useState('');
  // Hydrate lại từ server sau load/refetch (409 "tải lại?" đồng bộ về giá trị
  // đã lưu; sau khi gắn lô thành công, invalidation ['trips'] refetch và
  // select phản chiếu giá trị đã commit).
  useEffect(() => {
    if (!trip) return;
    setShipmentId(trip.shipmentId != null ? String(trip.shipmentId) : '');
  }, [trip]);

  // The trip form hydrates from `existingTrip` via an effect inside the form
  // hook (one render after `trip` arrives), so gate the dirty baseline on a
  // `formHydrated` flag that flips the render *after* population — otherwise
  // the populate pass would read as a spurious "dirty" on every load.
  const [formHydrated, setFormHydrated] = useState(false);
  useEffect(() => { setFormHydrated(!!trip && !!catalogData); }, [trip, catalogData]);
  const guard = useDirtyGuard([form], formHydrated);
  const handleBack = () => {
    if (!trip) return;
    if (cameFromTripDetail) {
      navigate(-1);
      return;
    }
    navigate(`/trips/${trip.id}`, { state: location.state });
  };
  useBackShortcut(handleBack, {
    isDirty: guard.isDirty,
    confirmDiscard: () => confirm('Thoát mà không lưu? Các thay đổi chưa lưu sẽ bị mất.', { variant: 'warning', confirmLabel: 'Thoát' }),
  });

  const onSubmit = async (e: React.FormEvent) => {
    // NEPO-61 — lô KHÔNG nằm trong figures payload: sau khi số liệu commit,
    // gọi PATCH /trips/:id/shipment qua useLinkTripShipment nếu lựa chọn đổi.
    // Lỗi lô không rollback số liệu đã lưu — giữ lại trang + toast để sửa thử lại.
    const savedShipmentId = trip?.shipmentId != null ? String(trip.shipmentId) : '';
    const shipmentChanged = trip != null && shipmentId !== savedShipmentId;
    try {
      const result = await handleSubmit(e);
      if (result !== undefined) {
        if (shipmentChanged) {
          try {
            await linkShipment.mutateAsync({
              tripId: trip.id,
              shipmentId: shipmentId ? Number(shipmentId) : null,
            });
          } catch (linkErr) {
            console.error('Trip shipment link failed:', linkErr);
            showToast({ kind: 'error', message: 'Số liệu đã lưu nhưng cập nhật lô thất bại — thử lưu lại.' });
            document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
            return;
          }
        }
        if (cameFromTripDetail) {
          navigate(-1);
        } else {
          navigate(`/trips/${result}`, { state: location.state });
        }
      } else {
        // The document scroll is locked (base.css) — reveal the top of the
        // form through the shell's own scroller instead.
        document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
      }
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409) {
        if (await confirm("Có người khác đã cập nhật chuyến này. Tải lại?")) {
          await refetchTrip();
          form.resetForm?.();
        }
      }
      document.getElementById('main-content')?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  // Bounce the user off the edit page if the trip can't actually be edited
  // (LOCKED or CANCELED). Without this guard the form lets you fill in
  // everything and only fails at submit time with "Chuyến đi đã chốt hoặc đã
  // hủy, không thể sửa" — confusing because the page looked editable.
  useEffect(() => {
    if (trip && (trip.status === TripStatus.LOCKED || trip.status === TripStatus.CANCELED)) {
      if (cameFromTripDetail) {
        navigate(-1);
      } else {
        navigate(`/trips/${trip.id}`, { replace: true, state: location.state });
      }
    }
  }, [cameFromTripDetail, trip, navigate, location.state]);

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 80, gap: 10, color: 'var(--fg-3)' }}>
        <Spinner size={20} />
        <span style={{ fontSize: 'var(--fs-body)' }}>Đang tải dữ liệu…</span>
      </div>
    );
  }

  if (!trip) return null;
  if (trip.status === TripStatus.LOCKED || trip.status === TripStatus.CANCELED) {
    // useEffect above will redirect; render nothing in the meantime to avoid a flash.
    return null;
  }

  return (
    <TripFormProvider form={form}>
      <div ref={rootRef} className="trip-edit-page">
        <header className="tc-page-head">
          <button className="tc-back-btn" onClick={handleBack} aria-label="Quay lại">
            <ArrowLeft size={18} />
          </button>
          <div className="tc-title-wrap">
            <h1 className="tc-page-title" style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <img src="/assets/icons/03-trip-log-so-chuyen-chuyen-xe.png" alt="" style={{ width: 32, height: 32, flexShrink: 0 }} />
              {trip.tripCode || 'Cập nhật số liệu'}
              <span
                className={`tc-status-pill tc-status-pill--${trip.status === TripStatus.IN_TRANSIT ? 'in-transit' : trip.status === TripStatus.COMPLETED ? 'completed' : 'draft'}`}
                aria-label={`Trạng thái: ${trip.status}`}
              >
                {TRIP_STATUS_LABELS[trip.status]}
              </span>
            </h1>
            <p className="tc-page-sub">{trip.customer?.name ?? ''} · {trip.route?.name ?? ''}</p>
          </div>
        </header>

        <form id="trip-edit-form" onSubmit={onSubmit}>
          <div className="tc-content">
            <div className="tc-bento">
              <CardSection number={1} title="Tuyến đường & ngày" subtitle="Thời gian và tuyến vận chuyển">
                <div className="tc-field-row tc-field-row--2">
                  <div className="tc-field">
                    <label className="tc-field-label" htmlFor="customerId">Khách hàng <span style={{ color: 'var(--danger)', marginLeft: 3 }}>*</span></label>
                    <select
                      id="customerId"
                      className="input"
                      value={form.customerId}
                      onChange={(e) => form.setCustomerId(e.target.value)}
                      disabled={!catalogData || !canChangeCustomer}
                      required
                    >
                      <option value="">{catalogData ? '-- Chọn khách hàng --' : 'Đang tải khách hàng…'}</option>
                      {editOptions.customers.map((customer) => (
                        <option key={customer.id} value={customer.id}>{customer.label}</option>
                      ))}
                    </select>
                    <div className="tc-field-hint">
                      {canChangeCustomer
                        ? 'Đổi khách hàng không tự cập nhật giá cước.'
                        : 'Chỉ Quản lý hoặc Quản trị viên được đổi khách hàng.'}
                    </div>
                  </div>
                  <div className="tc-field">
                    <label className="tc-field-label" htmlFor="shipmentId">Lô hàng</label>
                    <select
                      id="shipmentId"
                      className="input"
                      value={shipmentId}
                      onChange={(e) => setShipmentId(e.target.value)}
                    >
                      <option value="">
                        {shipmentsQuery.isLoading ? 'Đang tải lô hàng…' : '-- Không gắn lô --'}
                      </option>
                      {(shipmentsQuery.data?.items ?? []).map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.bookingNo ? `${l.shipmentCode} — ${l.bookingNo}` : l.shipmentCode}
                        </option>
                      ))}
                    </select>
                    <div className="tc-field-hint">Chỉ lô của cùng khách hàng; gỡ lô cũng lưu khi bấm lưu.</div>
                  </div>
                  <div className="tc-field">
                    <label className="tc-field-label">Ngày khởi hành <span style={{ color: 'var(--danger)', marginLeft: 3 }}>*</span></label>
                    <input
                      id="departureDate"
                      className="input"
                      type="date"
                      value={departureDate}
                      onChange={(e) => setDepartureDate(e.target.value)}
                      required
                    />
                  </div>
                  <div className="tc-field">
                    <label className="tc-field-label" htmlFor="routeId">Tuyến đường <span style={{ color: 'var(--danger)', marginLeft: 3 }}>*</span></label>
                    <SearchableSelect
                      id="routeId"
                      value={routeId}
                      onChange={setRouteId}
                      options={searchableRoutes}
                      placeholder="Chọn tuyến đường"
                      searchPlaceholder="Tìm tuyến đường…"
                      emptyMessage="Không tìm thấy tuyến đường phù hợp."
                      disabled={!catalogData}
                      required
                    />
                  </div>
                  {(trip.status === TripStatus.IN_TRANSIT || trip.status === TripStatus.COMPLETED) && (
                    <div className="tc-field">
                      <label className="tc-field-label">Ngày hoàn thành</label>
                      <input
                        id="completedAt"
                        className="input"
                        type="date"
                        value={completedAt}
                        onChange={(e) => setCompletedAt(e.target.value)}
                        max={`${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`}
                      />
                      <div className="tc-field-hint">Để trống nếu chưa hoàn thành</div>
                    </div>
                  )}
                  <div className="tc-trip-types-row">
                    <div className="tc-field">
                      <label className="tc-field-label">Loại xe</label>
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          onClick={() => form.setCarrierType('OWN')}
                          className={`btn btn--sm${form.carrierType === 'OWN' ? ' btn--primary' : ' btn--secondary'}`}
                        >
                          Xe nhà
                        </button>
                        <button
                          type="button"
                          onClick={() => form.setCarrierType('EXTERNAL')}
                          className={`btn btn--sm${form.carrierType === 'EXTERNAL' ? ' btn--primary' : ' btn--secondary'}`}
                        >
                          Xe ngoài
                        </button>
                      </div>
                    </div>
                    <div className="tc-field">
                      <label className="tc-field-label">Loại container <span style={{ color: 'var(--danger)', marginLeft: 3 }}>*</span></label>
                      <select
                        id="plannedContainerTypeId"
                        className="input"
                        value={plannedContainerTypeId}
                        onChange={(e) => setPlannedContainerTypeId(e.target.value)}
                        required
                      >
                        <option value="">-- Chọn loại container --</option>
                        {editOptions.containerTypes.map((type) => (
                          <option key={type.id} value={type.id}>{type.label}</option>
                        ))}
                      </select>
                      <div className="tc-field-hint">Số container/seal cập nhật ở Chi tiết container.</div>
                    </div>
                  </div>
                </div>

                {form.carrierType === 'OWN' && (
                  <div className="tc-field-row tc-field-row--3" style={{ marginTop: 14 }}>
                    <div className="tc-field">
                      <label className="tc-field-label">Xe đầu kéo <span style={{ color: 'var(--danger)', marginLeft: 3 }}>*</span></label>
                      <select
                        id="truckId"
                        className="input"
                        value={form.truckId}
                        onChange={(e) => form.setTruckId(e.target.value)}
                      >
                        <option value="">-- Chọn xe đầu kéo --</option>
                        {editOptions.trucks.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="tc-field">
                      <label className="tc-field-label">Loại rơ moóc <span style={{ color: 'var(--danger)', marginLeft: 3 }}>*</span></label>
                      <select
                        id="trailerType"
                        className="input"
                        value={form.trailerType}
                        onChange={(e) => form.setTrailerType(e.target.value)}
                      >
                        <option value="">-- Chọn loại rơ moóc --</option>
                        {editOptions.trailerTypes.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="tc-field">
                      <label className="tc-field-label">Lái xe <span style={{ color: 'var(--danger)', marginLeft: 3 }}>*</span></label>
                      <select
                        id="driverId"
                        className="input"
                        value={form.driverId}
                        onChange={(e) => form.setDriverId(e.target.value)}
                      >
                        <option value="">-- Chọn lái xe --</option>
                        {editOptions.drivers.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </CardSection>

              <JourneyLegsCard number={2} />

              {form.carrierType === 'EXTERNAL' ? (
                <>
                  <CardSection number={3} title="Thông tin xe ngoài" subtitle="Đối tác vận tải, biển số và lái xe ngoài">
                    <div className="tc-field-row tc-field-row--2">
                      <div className="tc-field">
                        <label className="tc-field-label">Đối tác vận chuyển</label>
                        <select
                          id="externalCarrierId"
                          className="input"
                          value={form.externalCarrierId ?? ''}
                          onChange={(e) => form.setExternalCarrierId(e.target.value ? Number(e.target.value) : null)}
                        >
                          <option value="">-- Chọn đối tác --</option>
                          {editOptions.carrierCustomers.map(c => (
                            <option key={c.id} value={c.id}>{c.label}</option>
                          ))}
                        </select>
                      </div>
                      <div className="tc-field">
                        <label className="tc-field-label">Giá cước thuê ngoài (gồm VAT) <span style={{ color: 'var(--danger)', marginLeft: 3 }}>*</span></label>
                        <InputWithPrefix
                          id="externalFreightCost"
                          value={form.externalFreightCost}
                          onChange={form.setExternalFreightCost}
                          placeholder="VD: 5.000.000"
                          prefix="₫"
                          type="money"
                          mono
                        />
                      </div>
                    </div>
                    <div className="tc-field-row tc-field-row--3">
                      <div className="tc-field">
                        <label className="tc-field-label">Biển số xe</label>
                        <input
                          id="externalPlateNumber"
                          className="input mono"
                          type="text"
                          placeholder="VD: 29A-12345"
                          value={form.externalPlateNumber}
                          onChange={(e) => form.setExternalPlateNumber(e.target.value)}
                          maxLength={20}
                        />
                      </div>
                      <div className="tc-field">
                        <label className="tc-field-label">Tên lái xe</label>
                        <input
                          id="externalDriverName"
                          className="input"
                          type="text"
                          placeholder="Tên lái xe"
                          value={form.externalDriverName}
                          onChange={(e) => form.setExternalDriverName(e.target.value)}
                        />
                      </div>
                      <div className="tc-field">
                        <label className="tc-field-label">SĐT lái xe</label>
                        <input
                          id="externalDriverPhone"
                          className="input mono"
                          type="tel"
                          placeholder="VD: 0912345678"
                          value={form.externalDriverPhone}
                          onChange={(e) => form.setExternalDriverPhone(e.target.value)}
                        />
                      </div>
                    </div>
                  </CardSection>

                  {showRevenue && (
                    <CardSection number={4} title="Doanh thu &amp; Hoa hồng" subtitle="Doanh thu đóng/trả cont, kết hợp và hoa hồng">
                      <div className="tc-field-row tc-field-row--2">
                        <div className="tc-field">
                          <label className="tc-field-label">Doanh thu đóng/ trả hàng (₫)</label>
                          <InputWithPrefix
                            placeholder="VD: 4.200.000"
                            value={form.revenueEmptyReturn}
                            onChange={form.setRevenueEmptyReturn}
                            prefix="₫"
                            type="money"
                            mono
                            disabled={!canEditRevenue}
                          />
                          {!canEditRevenue && (
                            <div className="tc-field-hint">Chỉ Kế toán được nhập/sửa doanh thu.</div>
                          )}
                        </div>
                        <div className="tc-field">
                          <label className="tc-field-label">Doanh thu kết hợp (₫)</label>
                          <InputWithPrefix
                            placeholder="VD: 2.000.000"
                            value={form.revenueCombine}
                            onChange={form.setRevenueCombine}
                            prefix="₫"
                            type="money"
                            mono
                            disabled={!canEditRevenue}
                          />
                        </div>
                      </div>
                      <div className="tc-field-row">
                        <div className="tc-field">
                          <label className="tc-field-label">Hoa hồng khách hàng (₫)</label>
                          <InputWithPrefix
                            placeholder="0"
                            value={form.customerCommission}
                            onChange={form.setCustomerCommission}
                            prefix="₫"
                            type="money"
                            mono
                            disabled={!canEditRevenue}
                          />
                        </div>
                      </div>
                    </CardSection>
                  )}
                </>
              ) : (
                <>
                  <CardSection number={3} title="Nhiên liệu" subtitle="Chế độ tính và bổ sung">
                    <FuelSection />
                  </CardSection>

                  <CardSection number={4} title={showRevenue ? "Chi phí & Doanh thu" : "Chi phí đường bộ & Lương"} subtitle="Vé BOT, phụ cấp, lương lái xe">
                    <AllowanceSection />
                  </CardSection>
                </>
              )}

              <CardSection number={5} span={2} title="Chi tiết container" subtitle="Số container, số seal, trọng lượng — nhập tay từng cont">
                <ContainerInstancesCard
                  tripId={trip.id}
                  expectedCount={trip.containerCount ?? 1}
                  requiresPhotos={!!trip.cargoType?.requiresPhotos}
                />
              </CardSection>

              <CardSection number={6} title="Ảnh & Ghi chú" subtitle="Ảnh đính kèm & ghi chú chuyến">
                <PhotoUploader tripId={trip.id} />
                <div className="tc-field">
                  <label className="tc-field-label">Ghi chú chuyến đi</label>
                  <textarea
                    className="input tc-textarea"
                    placeholder="Ghi chú chi tiết chuyến đi, các sự cố phát sinh…"
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                  />
                </div>
              </CardSection>

              <CardSection number={7} span={2} title="Dịch vụ đi kèm" subtitle={showRevenue ? "Phí nâng/hạ, hải quan, cân hàng, kiểm hóa… để lên giấy báo nợ" : "Phí nâng/hạ, hải quan, cân hàng, kiểm hóa… phát sinh theo chuyến"}>
                <AncillaryFeesCard tripId={trip.id} canEditRevenue={canEditRevenue} canViewRevenue={showRevenue} />
              </CardSection>

              <CardSection number={8} span={2} title="Liên hệ & hướng dẫn" subtitle="Thông tin liên hệ và dặn dò cho lái xe (N2)">
                <TripInstructionsCard />
              </CardSection>
            </div>

            <aside className="tc-rail">
              <TotalsPanel />

              <div className="tc-rail-actions desktop-only">
                {error ? (
                  <div role="alert" className="tc-rail-error">
                    <div className="tc-rail-error-title">Không lưu được</div>
                    <div>{error}</div>
                  </div>
                ) : (
                  <div className="tc-rail-notice">
                    <div className="tc-rail-notice-title">Cập nhật số liệu</div>
                    <div>Lệnh vận chuyển {trip.tripCode || 'Lệnh vận chuyển'}</div>
                  </div>
                )}

                <button
                  type="submit"
                  form="trip-edit-form"
                  data-tour-id="trip-edit-financial-submit"
                  className="btn btn--primary tc-rail-btn tc-rail-btn--primary"
                  disabled={submitting || isAnyUploading(uploading)}
                >
                  {submitting ? (
                    <><Loader2 size={16} className="spin" /> Đang lưu…</>
                  ) : (
                    <><Save size={16} /> Lưu cập nhật</>
                  )}
                </button>
                <button
                  type="button"
                  className="btn btn--secondary tc-rail-btn tc-rail-btn--secondary"
                  onClick={handleBack}
                  disabled={submitting}
                >
                  Hủy bỏ
                </button>
              </div>
            </aside>
          </div>
        </form>

        {confirmDialog}

        <div className="tc-edit-mobile-bar">
          <button
            type="button"
            className="btn btn--secondary tc-mobile-btn"
            onClick={handleBack}
            disabled={submitting}
          >
            Hủy
          </button>
          <button
            type="submit"
            form="trip-edit-form"
            data-tour-id="trip-edit-financial-submit"
            className="btn btn--primary tc-mobile-btn tc-mobile-btn--primary"
            disabled={submitting || isAnyUploading(uploading)}
          >
            {submitting ? <><Loader2 size={16} className="spin" /> Đang lưu…</> : <><Save size={16} /> Lưu</>}
          </button>
        </div>
      </div>
    </TripFormProvider>
  );
}
