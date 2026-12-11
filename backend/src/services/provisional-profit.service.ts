/**
 * Tổng lợi nhuận gộp tạm tính từ đầu tháng đến hiện tại — số trên màn Tổng
 * quan. Là lợi nhuận gộp của từng chuyến (doanh thu ghi nhận − chi phí của
 * chuyến) cộng theo ngày khởi hành, lấy cả chuyến chưa chốt; xem
 * sumProvisionalGrossProfit cho quy tắc chọn chuyến.
 *
 * `today` (YYYY-MM-DD) là điểm cuối "đến hiện tại": runtime lấy ngày Việt Nam
 * — server chạy UTC nên new Date() chậm 7 tiếng cuối ngày; test tiêm ngày cố định.
 */
import { and, gte, isNull, lte, ne } from 'drizzle-orm';
import {
  TripStatus,
  provisionalProfitWindow,
  sumProvisionalGrossProfit,
  type ProvisionalGrossProfitSummary,
} from '@tingting/shared';
import { db } from '../db';
import * as s from '../db/schema';
import { todayIsoVn } from './agent/tools/period';

export async function getProvisionalGrossProfitSummary(
  month: number,
  year: number,
  today: string = todayIsoVn(),
): Promise<ProvisionalGrossProfitSummary> {
  const window = provisionalProfitWindow(month, year, today);
  if (!window) return sumProvisionalGrossProfit([], null);

  const trips = await db.select({
    departureDate: s.trips.departureDate,
    status: s.trips.status,
    revenue: s.trips.revenue,
    vatRate: s.trips.vatRate,
    customerCommission: s.trips.customerCommission,
    carrierType: s.trips.carrierType,
    totalCost: s.trips.totalCost,
    externalFreightCost: s.trips.externalFreightCost,
  })
    .from(s.trips)
    .where(and(
      isNull(s.trips.deletedAt),
      ne(s.trips.status, TripStatus.CANCELED),
      gte(s.trips.departureDate, window.from),
      lte(s.trips.departureDate, window.to),
    ));
  return sumProvisionalGrossProfit(trips, window);
}
