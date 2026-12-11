import React from 'react';
import { CardSection } from './CardSection';
import { FuelModeToggle } from './FuelModeToggle';
import { InputWithPrefix } from './InputWithPrefix';
import { CheckboxCard } from './CheckboxCard';
import { SectionDivider } from './SectionDivider';
import { useAuth } from '../../hooks/useAuth';
import { useTripFormContext } from '../../hooks/useTripFormContext';
import { FuelAllocationEditor } from './FuelAllocationEditor';
import { canEditTripRevenue, canViewRevenue, computeDriverRoadAllowance } from '@tingting/shared';

interface FuelTollsRevenueCardProps {
  collapsible?: boolean;
  defaultCollapsed?: boolean;
}

export function FuelTollsRevenueCard({ collapsible, defaultCollapsed }: FuelTollsRevenueCardProps) {
  const auth = useAuth();
  const canEditRevenue = auth?.user ? canEditTripRevenue(auth.user.role) : true;
  const showRevenue = auth?.user ? canViewRevenue(auth.user.role) : true;
  const form = useTripFormContext();
  return (
    <CardSection
      number={3}
      title={showRevenue ? "Nhiên liệu, vé đường & doanh thu" : "Nhiên liệu & chi phí đường bộ"}
      subtitle={showRevenue ? "Định mức, chi phí đường bộ và doanh thu chuyến" : "Định mức và chi phí đường bộ chuyến"}
      badge="optional"
      collapsible={collapsible}
      defaultCollapsed={defaultCollapsed}
    >
      <div className="field" style={{ marginBottom: 8 }}>
        <label style={{ fontSize: 'var(--fs-body)', fontWeight: 600, color: 'var(--fg-2)' }}>Chế độ tính dầu</label>
      </div>
      <FuelModeToggle value={form.fuelMode} onChange={form.setFuelMode} />

      {form.fuelMode === 'FLAT_RATE' && (
        <div className="tc-form-row">
          <div className="field">
            <label>Số lít dầu khoán</label>
            <InputWithPrefix value={form.fuelLitersOverride} onChange={form.setFuelLitersOverride} placeholder="VD: 55" prefix="L" type="number" />
          </div>
          <div className="field">
            <label>Số lít bổ sung</label>
            <InputWithPrefix value={form.fuelSupplementLiters} onChange={form.setFuelSupplementLiters} placeholder="0" prefix="L" type="number" />
          </div>
          <div className="field">
            <label>Lý do bổ sung</label>
            <input className="input" type="text" placeholder="VD: Chạy máy lạnh kéo dài" value={form.fuelSupplementReason} onChange={(e) => form.setFuelSupplementReason(e.target.value)} />
          </div>
          <div className="field">
            <label>Đơn giá nhiên liệu thực tế (₫/lít)</label>
            <InputWithPrefix
              id="fuelActualUnitPrice"
              value={form.fuelActualUnitPrice}
              onChange={form.setFuelActualUnitPrice}
              placeholder="Để trống = dùng giá cấu hình"
              prefix="₫"
              type="money"
              mono
            />
          </div>
        </div>
      )}

      {form.fuelMode !== 'FLAT_RATE' && (
        <div className="tc-form-row">
          <div className="field">
            <label>Số lít bổ sung</label>
            <InputWithPrefix value={form.fuelSupplementLiters} onChange={form.setFuelSupplementLiters} placeholder="0" prefix="L" type="number" />
          </div>
          <div className="field">
            <label>Lý do bổ sung</label>
            <input className="input" type="text" placeholder="VD: Chạy máy lạnh kéo dài" value={form.fuelSupplementReason} onChange={(e) => form.setFuelSupplementReason(e.target.value)} />
          </div>
          <div className="field">
            <label>Đơn giá nhiên liệu thực tế (₫/lít)</label>
            <InputWithPrefix
              id="fuelActualUnitPrice"
              value={form.fuelActualUnitPrice}
              onChange={form.setFuelActualUnitPrice}
              placeholder="Để trống = dùng giá cấu hình"
              prefix="₫"
              type="money"
              mono
            />
          </div>
        </div>
      )}

      {form.carrierType === 'OWN' && (
        <FuelAllocationEditor />
      )}

      <SectionDivider label={showRevenue ? "Vé đường bộ & doanh thu" : "Vé đường bộ & phụ cấp"} />

      {/* The whole road-fee block is one grid: the three fields share a row
          instead of leaving "Số trạm thu phí" alone beside empty space. */}
      <div className="tc-form-row">
        <div className="field">
          <label>Tổng tiền đi đường</label>
          <InputWithPrefix value={form.tollsAddition} onChange={form.setTollsAddition} placeholder="2.700.000" prefix="₫" mono type="money" />
        </div>
        <div className="field">
          <label>Tiền vé (công ty) đã thanh toán</label>
          <InputWithPrefix value={form.tollsDiscount} onChange={form.setTollsDiscount} placeholder="400.000" prefix="₫" mono type="money" />
        </div>
        <div className="field">
          <label>Số trạm thu phí</label>
          <input className="input mono" type="number" placeholder="4" value={form.tollsStations} onChange={(e) => form.setTollsStations(e.target.value)} />
        </div>
      </div>

      <div style={{ fontSize: 'var(--fs-body)', color: 'var(--fg-2)', marginTop: 8, fontWeight: 600, display: "flex", gap: 6 }}>
        <span>Lái xe thực lĩnh:</span>
        <span className="mono" style={{ color: 'var(--brand, #10B981)' }}>
          {(() => {
            const roadAllowance = computeDriverRoadAllowance({
              base: Number(form.roadAllowanceBaseApplied) || 0,
              tollsDiscount: Number(form.tollsDiscount) || 0,
              tollsAddition: Number(form.tollsAddition) || 0,
              tollsStations: Number(form.tollsStations) || 0,
              tollPerStation: form.tollPerStationApplied ?? 55000,
              returnCargoBonus: form.returnCargoBonusApplied ?? 300000,
              hasReturnCargo: form.hasReturnCargo,
              roadAllowanceOverride: form.roadAllowanceOverride === '' ? null : Number(form.roadAllowanceOverride),
              twoPointDeliveryBonus: Number(form.twoPointDeliveryBonus) || 0,
            });
            const salary = Number(form.driverSalary) || 0;
            const shift = Number(form.vehicleShiftAllowance) || 0;
            return Math.max(0, roadAllowance + salary + shift).toLocaleString("vi-VN");
          })()} ₫
        </span>
      </div>

      <div className="tc-form-row" style={{ marginTop: 16 }}>
        <div className="field">
          <label>Số ngày tính lương</label>
          <input className="input mono" type="number" placeholder="1" min="1" max="31"
            value={form.tripWageDays} onChange={(e) => form.setTripWageDays(e.target.value)} />
          <div className="tc-field-hint">
            Số ngày tính lương (mặc định = ngày đi → ngày về + 1)
          </div>
        </div>
        <div className="field">
          <label>Tiền lương lái xe</label>
          <InputWithPrefix value={form.driverSalary} onChange={form.setDriverSalary} placeholder="850.000" prefix="₫" mono type="money" />
        </div>
      </div>

      <div className="tc-form-row" style={{ marginTop: 16 }}>
        <CheckboxCard
          checked={form.hasReturnCargo}
          onChange={form.setHasReturnCargo}
          label="Chuyến về có hàng"
          description="Áp dụng định mức chuyến đôi"
          id="cb-return"
        />
      </div>

      {/* Payment and revenue fields flow in one grid: a wide screen shows three
          per row, and no field ever sits alone with empty space beside it. */}
      <div className="tc-form-row" style={{ marginTop: 16 }}>
        <div className="field">
          <label>Trả hàng 2 điểm (₫)</label>
          <InputWithPrefix value={form.twoPointDeliveryBonus} onChange={form.setTwoPointDeliveryBonus} placeholder="200.000" prefix="₫" mono type="money" />
        </div>
        <div className="field">
          <label>Lưu ca xe (₫)</label>
          <InputWithPrefix value={form.vehicleShiftAllowance} onChange={form.setVehicleShiftAllowance} placeholder="200.000" prefix="₫" mono type="money" />
        </div>
        {showRevenue && (
          <>
            <div className="field">
              <label>Doanh thu đóng/ trả hàng</label>
              <InputWithPrefix value={form.revenueEmptyReturn} onChange={form.setRevenueEmptyReturn} placeholder="4.200.000" prefix="₫" mono type="money" disabled={!canEditRevenue} />
              {!canEditRevenue && (
                <div className="tc-field-hint">Chỉ Kế toán được nhập/sửa doanh thu.</div>
              )}
              {form.suggestedPrice !== null && (
                <div style={{ fontSize: 'var(--fs-body)', color: 'var(--fg-3)', marginTop: 4 }}>
                  Gợi ý từ bảng giá: {form.suggestedPrice.toLocaleString('vi-VN')} ₫{Number(form.containerCount) > 1 ? ` × ${form.containerCount} cont = ${(form.suggestedPrice * Number(form.containerCount)).toLocaleString('vi-VN')} ₫` : ''}
                </div>
              )}
            </div>
            <div className="field">
              <label>Doanh thu kết hợp</label>
              <InputWithPrefix value={form.revenueCombine} onChange={form.setRevenueCombine} placeholder="2.000.000" prefix="₫" mono type="money" disabled={!canEditRevenue} />
            </div>
            <div className="field">
              <label>Hoa hồng khách hàng (₫)</label>
              <InputWithPrefix value={form.customerCommission} onChange={form.setCustomerCommission} placeholder="0" prefix="₫" mono type="money" disabled={!canEditRevenue} />
              <div className="tc-field-hint">
                Trừ trực tiếp vào doanh thu chuyến. Mặc định 0 = không có hoa hồng.
              </div>
            </div>
          </>
        )}
      </div>
    </CardSection>
  );
}
