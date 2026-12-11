import { TRIP_STATUS_LABELS, type TripStatus } from '@tingting/shared';
import type { ColumnType } from '../../lib/csv';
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

export const TRIP_LIST_EXPORT_COLUMN_TYPES: ColumnType[] = [
  'text',     // Mã
  'text',     // Khách hàng
  'text',     // Tuyến
  'text',     // Xe
  'date',     // Ngày khởi hành
  'km',       // KM
  'text',     // Loại cont
  'text',     // Số cont
  'liters',   // Dầu (L)
  'text',     // Nhà CC Dầu
  'currency', // Giá trị dầu
  'currency', // Tổng tiền đi đường lái xe nhận
  'currency', // Doanh thu (chưa VAT)
  'currency', // Thuế VAT đầu ra
  'currency', // Doanh thu (gồm VAT)
  'currency', // Tổng chi phí
  'currency', // Trả hàng 2 điểm
  'currency', // Lưu ca xe
  'currency', // LN gộp tạm tính
  'text',     // MÃ LÔ HÀNG
  'text',     // Trạng thái
];

// "Trả hàng 2 điểm" (col 16) remains an audit column, already included in
// "Tổng tiền đi đường lái xe nhận" (col 11), so it must not be summed twice.
export const TRIP_LIST_EXPORT_TOTALS_COLUMNS = [5, 8, 10, 11, 12, 13, 14, 15, 17, 18];

const TRIP_LIST_REVENUE_COL_INDICES: Record<number, true> = {
  12: true, // Doanh thu (chưa VAT)
  13: true, // Thuế VAT đầu ra
  14: true, // Doanh thu (gồm VAT)
  18: true, // LN gộp tạm tính
};

export function getTripListExportSpec(includeRevenue = true): {
  headers: string[];
  columnTypes: ColumnType[];
  totalsColumns: number[];
  buildRows: (allTrips: TripListRow[]) => (string | number)[][];
} {
  if (includeRevenue) {
    return {
      headers: TRIP_LIST_EXPORT_HEADERS,
      columnTypes: TRIP_LIST_EXPORT_COLUMN_TYPES,
      totalsColumns: TRIP_LIST_EXPORT_TOTALS_COLUMNS,
      buildRows: buildTripListExportRows,
    };
  }
  const keepIndices = TRIP_LIST_EXPORT_HEADERS
    .map((_, idx) => idx)
    .filter((idx) => !TRIP_LIST_REVENUE_COL_INDICES[idx]);
  const indexMap = new Map<number, number>(keepIndices.map((oldIdx, newIdx) => [oldIdx, newIdx]));
  return {
    headers: keepIndices.map((idx) => TRIP_LIST_EXPORT_HEADERS[idx]),
    columnTypes: keepIndices.map((idx) => TRIP_LIST_EXPORT_COLUMN_TYPES[idx]),
    totalsColumns: TRIP_LIST_EXPORT_TOTALS_COLUMNS
      .map((oldIdx) => indexMap.get(oldIdx))
      .filter((idx): idx is number => idx !== undefined),
    buildRows: (allTrips) => buildTripListExportRows(allTrips).map((row) => keepIndices.map((idx) => row[idx])),
  };
}
export function buildTripListExportSubtitle(filters: {
  dateFrom?: string;
  dateTo?: string;
  status?: TripStatus | '';
  truckId?: number | '';
  customerId?: number | '';
  search?: string;
}): string {
  const parts: string[] = [];
  if (filters.dateFrom && filters.dateTo) parts.push(`Từ ${filters.dateFrom} đến ${filters.dateTo}`);
  else if (filters.dateFrom) parts.push(`Từ ${filters.dateFrom}`);
  else if (filters.dateTo) parts.push(`Đến ${filters.dateTo}`);
  if (filters.status) parts.push(`Trạng thái: ${TRIP_STATUS_LABELS[filters.status] ?? filters.status}`);
  if (filters.truckId) parts.push(`Xe: #${filters.truckId}`);
  if (filters.customerId) parts.push(`Khách hàng: #${filters.customerId}`);
  if (filters.search) parts.push(`Tìm kiếm: "${filters.search}"`);
  return parts.join(' · ') || 'Tất cả chuyến trong kỳ';
}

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
      TRIP_STATUS_LABELS[t.status] ?? t.status,
    ];
  });
}
