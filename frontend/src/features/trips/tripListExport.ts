import {
  getTripDistance, getTripDisplayGrossProfit, getTripDisplayRevenue, getTripDisplayTotalCost,
  getTripRevenueBasis, type TripListRow,
} from './tripHelpers';

/**
 * Revenue columns carry both bases, each labeled (kanban 101026203100): the
 * "(chưa VAT)" figure is the one "LN gộp tạm tính" and the margin reconcile on, and the
 * "(gồm VAT)" column keeps the invoiced contract value accountants read.
 */
export const TRIP_LIST_EXPORT_HEADERS = ['Mã', 'Khách hàng', 'Tuyến', 'Xe', 'Ngày khởi hành', 'KM', 'Loại cont', 'Số cont', 'Dầu (L)', 'Nhà CC Dầu', 'Giá trị dầu', 'Tổng tiền đi đường lái xe nhận', 'Doanh thu (chưa VAT)', 'Thuế VAT đầu ra', 'Doanh thu (gồm VAT)', 'Tổng chi phí', 'Trả hàng 2 điểm', 'Lưu ca xe', 'LN gộp tạm tính', 'MÃ LÔ HÀNG', 'Trạng thái'];

export function buildTripListExportRows(allTrips: TripListRow[]) {
  return allTrips.map((t) => {
    const containers = t.containers ?? [];
    const typeCodes = Array.from(new Set(containers.map((c) => c.containerTypeCode || c.containerTypeName).filter(Boolean))).join(', ');
    const numbers = containers.map((c) => c.containerNumber).join(', ');
    const basis = getTripRevenueBasis(t);
    return [
      t.tripCode ?? '—',
      t.customer?.name ?? '',
      t.route?.name ?? '',
      t.carrierType === 'EXTERNAL' ? (t.externalPlateNumber ?? 'Xe ngoài') : (t.truck?.licensePlate ?? ''),
      t.departureDate ?? '',
      getTripDistance(t) || '',
      typeCodes, numbers,
      t.fuelLiters ?? '',
      t.fuelSupplier?.name ?? '',
      t.totalFuelCost ?? '',
      Number(t.totalRoadAllowance ?? 0) || '',
      getTripDisplayRevenue(t),
      basis.vatAmount,
      basis.contract,
      getTripDisplayTotalCost(t),
      t.twoPointDeliveryBonus ?? '',
      t.vehicleShiftAllowance ?? '',
      getTripDisplayGrossProfit(t),
      t.shipmentCode ?? '',
      t.status,
    ];
  });
}
