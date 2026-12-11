import { TripStatus } from '../constants';
import type { ProvisionalGrossProfitSummary, ProvisionalProfitWindow } from '../types';
import { computeExVatAmount } from './tripTotals';

/** Số liệu đã ghi của một chuyến, đủ để tính lợi nhuận gộp tạm tính. */
export interface ProvisionalProfitTripInput {
  /** Cước vận chuyển hợp đồng, gồm VAT (trips.revenue). */
  revenue: string | number | null | undefined;
  /** Thuế suất VAT đầu ra dạng phân số (0.08 = 8%). */
  vatRate: string | number | null | undefined;
  /** Hoa hồng khách hàng, trừ thẳng vào doanh thu ghi nhận. */
  customerCommission?: string | number | null;
  /** 'EXTERNAL' = xe ngoài (trả cước thuê); mọi giá trị khác = xe nhà. */
  carrierType?: string | null;
  /** Xe nhà: tổng chi phí chạy xe đã ghi (trips.total_cost). */
  totalCost?: string | number | null;
  /** Xe ngoài: cước thuê xe ngoài, gồm VAT (trips.external_freight_cost). */
  externalFreightCost?: string | number | null;
}

/**
 * Doanh thu ghi nhận của chuyến: cước chưa VAT trừ hoa hồng khách hàng — cùng
 * cơ sở với cột "Doanh thu (chưa VAT)" của trang chuyến và với sổ P&L.
 */
export function computeRecordedTripRevenue(
  trip: Pick<ProvisionalProfitTripInput, 'revenue' | 'vatRate' | 'customerCommission'>,
): number {
  const freightExVat = computeExVatAmount(Number(trip.revenue ?? 0), Number(trip.vatRate ?? 0));
  return freightExVat - Number(trip.customerCommission ?? 0);
}

/**
 * Chi phí của chuyến: xe nhà trả đủ chi phí chạy xe đã ghi; xe ngoài trả cước
 * thuê (chuẩn hóa chưa VAT để trừ với cước thu của khách cùng một cơ sở).
 */
export function computeTripCost(
  trip: Pick<ProvisionalProfitTripInput, 'carrierType' | 'totalCost' | 'externalFreightCost' | 'vatRate'>,
): number {
  if (trip.carrierType === 'EXTERNAL') {
    return computeExVatAmount(Number(trip.externalFreightCost ?? 0), Number(trip.vatRate ?? 0));
  }
  return Number(trip.totalCost ?? 0);
}

/**
 * Cửa sổ "từ đầu tháng đến hiện tại", tính theo ngày chuyến (ngày khởi hành):
 * tháng hiện tại → mùng 1 đến hôm nay; tháng đã qua → cả tháng; tháng tương
 * lai → null. Ngày theo YYYY-MM-DD nên so sánh chuỗi chính xác theo lịch.
 */
export function provisionalProfitWindow(month: number, year: number, today: string): ProvisionalProfitWindow | null {
  const pad = (n: number) => String(n).padStart(2, '0');
  const from = `${year}-${pad(month)}-01`;
  if (today < from) return null;
  // Day 0 of the next month is the last day of `month` (leap years included).
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const end = `${year}-${pad(month)}-${pad(lastDay)}`;
  return { from, to: today < end ? today : end };
}

/** Một chuyến đủ dữ liệu để cộng vào tổng lợi nhuận gộp tạm tính. */
export interface ProvisionalGrossProfitTrip extends ProvisionalProfitTripInput {
  /** Ngày khởi hành (YYYY-MM-DD) — ngày quyết định chuyến thuộc tháng nào. */
  departureDate: string;
  status?: string | null;
}

/**
 * Tổng lợi nhuận gộp tạm tính các chuyến trong cửa sổ, theo ngày khởi hành:
 * doanh thu ghi nhận − chi phí của từng chuyến chưa hủy, đọc trên số đã ghi
 * hiện có.
 *
 * Cùng công thức với lợi nhuận gộp sổ P&L ghi cho từng chuyến
 * (computeTripTotals.grossProfit); "tạm tính" vì lấy cả chuyến chưa chốt và
 * chưa qua quyết toán cuối kỳ. Phí đi kèm (trip_expenses) là khoản hộ chi lên
 * báo nợ — không nằm trong lợi nhuận vận chuyển, đúng như sổ P&L.
 *
 * Chuyến thuộc đúng một tháng — tháng chứa ngày khởi hành — nên chuyến trải
 * ngang hai tháng (khởi hành cuối tháng trước, kết thúc sang tháng này) chỉ
 * đếm một lần và không sót. Chuyến đã hủy không có số.
 */
export function sumProvisionalGrossProfit(
  trips: readonly ProvisionalGrossProfitTrip[],
  window: ProvisionalProfitWindow | null,
): ProvisionalGrossProfitSummary {
  const summary: ProvisionalGrossProfitSummary = { window, revenue: 0, costs: 0, profit: 0, tripCount: 0 };
  if (!window) return summary;

  for (const trip of trips) {
    if (trip.status === TripStatus.CANCELED) continue;
    if (trip.departureDate < window.from || trip.departureDate > window.to) continue;
    summary.revenue += computeRecordedTripRevenue(trip);
    summary.costs += computeTripCost(trip);
    summary.tripCount += 1;
  }
  summary.profit = summary.revenue - summary.costs;
  return summary;
}
