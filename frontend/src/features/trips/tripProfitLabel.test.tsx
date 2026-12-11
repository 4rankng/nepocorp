// Mọi mặt trong văn phòng in lợi nhuận gộp của TỪNG chuyến phải ghi rõ
// "tạm tính": số đọc trên dữ liệu đã ghi của chuyến, chưa quyết toán cuối kỳ.
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { TripStatus, type TripDetail } from '@tingting/shared';
import { describe, expect, it } from 'vitest';
import type { LedgerCellContext } from '../ledger/ledgerCellTypes';
import { buildLedgerColumns } from '../ledger/ledgerColumns';
import { TripMobileCard } from './TripMobileCard';
import { QuickEditTripSummary } from './tripQuickEditCard';
import { buildTripColumns } from './tripColumns';
import { TRIP_LIST_EXPORT_HEADERS, buildTripListExportRows } from './tripListExport';

// Trip 356: 8% VAT on a 8.466.120 ₫ contract; profit 2.379.475 ₫ = 7.839.000 − 5.459.525.
const trip = {
  id: 356,
  status: TripStatus.COMPLETED,
  departureDate: '2026-10-02',
  carrierType: 'OWN',
  revenue: '8466120',
  vatRate: '0.080',
  customerCommission: '0',
  totalCost: '5459525',
  grossProfit: '2379475',
} as TripDetail;

describe('lợi nhuận gộp tạm tính của từng chuyến — nhãn "tạm tính" ở mọi danh sách', () => {
  it('cột danh sách chuyến, file xuất CSV và cột Sổ chuyến đi', () => {
    expect(buildTripColumns(37).find((item) => item.id === 'grossProfit')?.header).toBe('LN gộp tạm tính');

    const costColumn = TRIP_LIST_EXPORT_HEADERS.indexOf('Tổng chi phí');
    expect(TRIP_LIST_EXPORT_HEADERS.slice(costColumn + 1, costColumn + 4)).toEqual([
      'Trả hàng 2 điểm', 'Lưu ca xe', 'LN gộp tạm tính',
    ]);

    const ledger = buildLedgerColumns({ canPlan: false, canMoney: false } as LedgerCellContext);
    const resultGroup = ledger.find((entry) => entry.id === 'g-result');
    const ledgerHeaders = resultGroup && 'columns' in resultGroup
      ? (resultGroup.columns ?? []).map((column) => column.header)
      : [];
    expect(ledgerHeaders).toContain('(LN gộp tạm tính)');
  });

  it('thẻ chuyến bản mobile — một ký hiệu ₫', () => {
    render(
      <MemoryRouter>
        <TripMobileCard trip={trip} warnThreshold={37} />
      </MemoryRouter>,
    );
    expect(screen.getByText('LN gộp tạm tính')).toBeTruthy();
    expect(screen.getByText('2.379.475 ₫')).toBeTruthy();
    expect(screen.queryByText('LN gộp')).toBeNull();
  });

  it('thẻ sửa nhanh — một ký hiệu ₫', () => {
    render(<QuickEditTripSummary trip={trip} />);
    expect(screen.getByText('LN gộp tạm tính')).toBeTruthy();
    expect(screen.getByText('2.379.475 ₫')).toBeTruthy();
  });
});

describe('một chuyến lỗ — cùng một số âm ở mọi danh sách', () => {
  // Chuyến mẫu: lỗ 3.524.889 ₫ = doanh thu chưa VAT 8.400.000 − tổng chi phí 11.924.889.
  const lossTrip = {
    id: 8,
    status: TripStatus.LOCKED,
    departureDate: '2026-11-20',
    carrierType: 'OWN',
    revenue: '8400000',
    vatRate: '0',
    customerCommission: '0',
    totalCost: '11924889',
    grossProfit: '-3524889',
  } as TripDetail;
  const printedLoss = '-3.524.889 ₫';

  const surfaces: Array<[string, () => HTMLElement]> = [
    ['cột bảng desktop', () => {
      const column = buildTripColumns(37).find((item) => item.id === 'grossProfit');
      if (!column || typeof column.cell !== 'function') {
        throw new Error('Missing grossProfit cell renderer');
      }
      return render(column.cell({ row: { original: lossTrip } } as never)).container;
    }],
    ['thẻ điện thoại', () => render(
      <MemoryRouter>
        <TripMobileCard trip={lossTrip} warnThreshold={37} />
      </MemoryRouter>,
    ).container],
    ['thẻ sửa nhanh', () => render(<QuickEditTripSummary trip={lossTrip} />).container],
    ['Sổ chuyến đi', () => {
      const ledger = buildLedgerColumns({ canPlan: false, canMoney: false } as LedgerCellContext);
      const resultGroup = ledger.find((entry) => entry.id === 'g-result');
      const column = resultGroup && 'columns' in resultGroup
        ? (resultGroup.columns ?? []).find((item) => item.id === 'grossProfit')
        : undefined;
      if (!column || typeof column.cell !== 'function') {
        throw new Error('Missing ledger grossProfit cell renderer');
      }
      return render(column.cell({ row: { original: lossTrip } } as never)).container;
    }],
  ];

  it.each(surfaces)('%s in đúng số lỗ', (_name, mount) => {
    expect(mount().textContent).toContain(printedLoss);
  });

  it('file Xuất Excel của danh sách chuyến giữ số âm', () => {
    const profitColumn = TRIP_LIST_EXPORT_HEADERS.indexOf('LN gộp tạm tính');
    expect(buildTripListExportRows([lossTrip])[0][profitColumn]).toBe(-3524889);
  });
});
