import React from 'react';
import { Wallet } from 'lucide-react';
import { Money } from '../../../components/shared/Money';
import type { TripDerivedData } from '../types';
import { formatVatRate } from '../formatters';

interface FinancialCardProps {
  derived: TripDerivedData;
  customerCommission?: number;
  canViewRevenue?: boolean;
}

/**
 * A cost-row amount: renders the negative sign + styled ₫ when the value is
 * > 0, and a muted "0 ₫" when it is zero. Encapsulates the duplicate
 * `Math.abs(x)` + `<Money sign="−">` pattern that was repeated 5 times in
 * FinancialCard's body.
 */
function NegMoney({ value }: { value: number }) {
  if (value > 0) return <Money value={value} sign="−" />;
  return <Money value={0} />;
}

export function FinancialCard({ derived, customerCommission = 0, canViewRevenue = true }: FinancialCardProps) {
  const {
    freightRevenue, contractRevenue, vatAmount, vatRate,
    fuelCost, roadAllowance, tollCost, tollsDiscount, driverSalary,
    twoPointDeliveryBonus, vehicleShiftAllowance,
    totalCost, grossProfit, externalHireCost,
  } = derived;

  const isExternal = externalHireCost !== null;
  const showCommission = customerCommission > 0;
  const showTwoPointBonus = twoPointDeliveryBonus > 0;
  const showShiftAllowance = vehicleShiftAllowance > 0;
  // An own-truck trip with output VAT states the VAT ladder explicitly: the row
  // above the costs is the VAT-exclusive freight the profit is recorded on, and
  // the two memo rows add the VAT back up to the VAT-inclusive contract value.
  // Without them the card showed 8.466.120 ₫ above a 2.379.475 ₫ profit computed
  // on 7.839.000 ₫ (kanban 101026203100).
  const showVat = !isExternal && vatAmount > 0;

  return (
    <div className="card">
      <div className="card-head">
        <h2><span className="hicon"><Wallet size={15} /></span>{canViewRevenue ? 'Phân tích tài chính' : 'Chi phí chuyến đi'}</h2>
      </div>
      <div className="card-body">
        <div className="pl">
          {canViewRevenue && (
            <>
              <div className="pl-row">
                <span className="k">Doanh thu{showVat ? ' (chưa VAT)' : ''}</span>
                <span className="v"><Money value={freightRevenue} /></span>
              </div>
              {showVat && (
                <>
                  <div className="pl-row pl-row--sub">
                    <span className="k">Thuế VAT đầu ra {formatVatRate(vatRate)}%</span>
                    <span className="v"><Money value={vatAmount} sign="+" /></span>
                  </div>
                  <div className="pl-row pl-row--sub">
                    <span className="k">Doanh thu gồm VAT</span>
                    <span className="v"><Money value={contractRevenue} /></span>
                  </div>
                </>
              )}
              {showCommission && (
                <div className="pl-row">
                  <span className="k"><span className="swatch swatch--commission" />Hoa hồng khách hàng</span>
                  <span className="v neg"><NegMoney value={customerCommission} /></span>
                </div>
              )}
              <div className="pl-divider dashed" />
            </>
          )}
          {isExternal ? (
            <div className="pl-row">
              <span className="k"><span className="swatch swatch--fuel" />Cước thuê xe ngoài</span>
              <span className="v neg"><NegMoney value={externalHireCost} /></span>
            </div>
          ) : (
            <>
              <div className="pl-row">
                <span className="k"><span className="swatch swatch--fuel" />Chi phí nhiên liệu</span>
                <span className="v neg"><NegMoney value={fuelCost} /></span>
              </div>
              <div className="pl-row">
                <span className="k"><span className="swatch swatch--road" />Tiền đi đường{showTwoPointBonus ? ' (đã gồm trả hàng 2 điểm)' : ''}</span>
                <span className={`v ${roadAllowance === 0 ? 'zero' : 'neg'}`}><NegMoney value={roadAllowance} /></span>
              </div>
              {tollsDiscount > 0 && (
                <div className="pl-row">
                  <span className="k"><span className="swatch swatch--road" />Tiền vé (công ty thanh toán)</span>
                  <span className="v neg"><NegMoney value={tollsDiscount} /></span>
                </div>
              )}
              <div className="pl-row">
                <span className="k"><span className="swatch swatch--road" />Tiền vé (trạm thu phí)</span>
                <span className={`v ${tollCost === 0 ? 'zero' : ''}`}><NegMoney value={tollCost} /></span>
              </div>
              <div className="pl-row">
                <span className="k"><span className="swatch swatch--road" />Tiền lương lái xe</span>
                <span className={`v ${driverSalary === 0 ? 'zero' : ''}`}><NegMoney value={driverSalary} /></span>
              </div>
              {showShiftAllowance && (
                <div className="pl-row">
                  <span className="k"><span className="swatch swatch--road" />Lưu ca xe</span>
                  <span className="v neg"><NegMoney value={vehicleShiftAllowance} /></span>
                </div>
              )}
            </>
          )}
          <div className="pl-divider" />
          <div className="pl-row subtotal">
            <span className="k">Tổng chi phí</span>
            <span className="v"><Money value={totalCost} /></span>
          </div>
          {canViewRevenue && (
            <div className="pl-total">
              <span className="k" title="Doanh thu − tổng chi phí theo số đã ghi của chuyến; chưa quyết toán cuối kỳ">Lợi nhuận gộp tạm tính</span>
              <span className="v"><Money value={Math.abs(grossProfit)} sign={grossProfit > 0 ? '+' : grossProfit < 0 ? '−' : undefined} /></span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
