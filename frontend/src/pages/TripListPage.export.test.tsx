import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ExcelJS from 'exceljs';
import { Role, TripStatus, type TripDetail } from '@tingting/shared';
import TripListPage from './TripListPage';
import { TRIP_LIST_EXPORT_HEADERS } from '../features/trips/tripListExport';
import * as csvModule from '../lib/csv';
import { downloadBlob } from '../lib/download';

const mocks = vi.hoisted(() => ({ listTrips: vi.fn(), summary: vi.fn(), bulk: vi.fn() }));

vi.mock('../api/tripClient', () => ({
  tripClient: {
    listTrips: mocks.listTrips,
    getTripsSummary: mocks.summary,
    bulkUpdateTripFigures: mocks.bulk,
  },
}));
vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 1, username: 'admin', role: Role.ADMIN } }),
}));
vi.mock('../hooks/useMonth', () => ({
  useMonth: () => ({ month: 11, year: 2026, setMonthYear: vi.fn() }),
}));
vi.mock('../hooks/useQueries', () => ({ useFuelConfig: () => ({ data: undefined }) }));
vi.mock('../hooks/animations', () => ({
  usePageAnimations: () => ({ rootRef: { current: null } }),
  useListAnimations: () => ({ rootRef: { current: null } }),
}));
vi.mock('../lib/download', () => ({ downloadBlob: vi.fn() }));

const LOSS_TRIP = {
  id: 8,
  tripCode: 'TRP-202611-0008',
  status: TripStatus.COMPLETED,
  departureDate: '2026-11-20',
  customer: { id: 3, name: 'CÔNG TY TNHH VẬN TẢI BIỂN ĐÔNG' },
  route: { id: 7, name: 'Hải Phòng - Hà Nội' },
  carrierType: 'OWN',
  truck: { id: 5, licensePlate: '15C-123.45' },
  fuelLiters: '75',
  fuelSupplier: { id: 2, name: 'Petrolimex' },
  totalFuelCost: '1500000',
  totalRoadAllowance: '2480000',
  revenue: '8400000',
  vatRate: '0',
  customerCommission: '0',
  totalCost: '11924889',
  twoPointDeliveryBonus: '100000',
  vehicleShiftAllowance: '200000',
  grossProfit: '-3524889',
  shipmentCode: 'MCT26001',
  containers: [],
  legs: [{ sequence: 1, origin: 'Hải Phòng', destination: 'Hà Nội', km: 120, loadingType: 'HANG' }],
} as unknown as TripDetail;

const MONEY_HEADERS = [
  'Giá trị dầu',
  'Tổng tiền đi đường lái xe nhận',
  'Doanh thu (chưa VAT)',
  'Thuế VAT đầu ra',
  'Doanh thu (gồm VAT)',
  'Tổng chi phí',
  'Trả hàng 2 điểm',
  'Lưu ca xe',
  'LN gộp tạm tính',
] as const;

async function triggerExport(initialEntry: string) {
  const spy = vi.spyOn(csvModule, 'downloadCSV');
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <TripListPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

  await vi.waitFor(() => {
    expect(mocks.listTrips).toHaveBeenCalled();
    expect(mocks.summary).toHaveBeenCalled();
  });
  fireEvent.click(screen.getByRole('button', { name: 'Xuất danh sách chuyến ra Excel' }));
  await vi.waitFor(() => expect(downloadBlob).toHaveBeenCalled());

  const options = spy.mock.calls.at(-1)?.[3];
  const blob = vi.mocked(downloadBlob).mock.calls.at(-1)?.[0];
  if (!blob) throw new Error('downloadBlob was not called');
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await blob.arrayBuffer());
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('workbook has no sheet');
  spy.mockRestore();
  return { options, sheet };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listTrips.mockResolvedValue({ items: [LOSS_TRIP], total: 1, pageSize: 100 });
  mocks.summary.mockResolvedValue({ statusCounts: {}, truckOptions: [], customerOptions: [] });
});

afterEach(cleanup);

describe('TripListPage Excel export contract', () => {
  it('passes columnTypes matching every header: currency on all money columns and text on MÃ LÔ HÀNG & Trạng thái', async () => {
    const { options } = await triggerExport('/trips');
    const columnTypes = options?.columnTypes ?? [];

    expect(columnTypes).toHaveLength(TRIP_LIST_EXPORT_HEADERS.length);
    for (const header of MONEY_HEADERS) {
      const idx = TRIP_LIST_EXPORT_HEADERS.indexOf(header);
      expect(idx, `missing header ${header}`).toBeGreaterThan(-1);
      expect(columnTypes[idx], `columnTypes[${idx}] (${header})`).toBe('currency');
    }
    expect(columnTypes[TRIP_LIST_EXPORT_HEADERS.indexOf('MÃ LÔ HÀNG')]).toBe('text');
    expect(columnTypes[TRIP_LIST_EXPORT_HEADERS.indexOf('Nhà CC Dầu')]).toBe('text');
    expect(columnTypes[TRIP_LIST_EXPORT_HEADERS.indexOf('Trạng thái')]).toBe('text');
  });

  it('formats all money columns with ₫, keeps text columns General, preserves negative profit and SUM totals', async () => {
    const { sheet } = await triggerExport('/trips');

    // Data row is row 6; totals row is row 7.
    for (const header of MONEY_HEADERS) {
      const col = TRIP_LIST_EXPORT_HEADERS.indexOf(header) + 1;
      expect(sheet.getRow(6).getCell(col).numFmt, `data numFmt for ${header}`).toBe('#,##0" ₫"');
    }

    // Text columns keep default General format (ExcelJS reads built-in General back as undefined or 'General').
    expect([undefined, 'General']).toContain(sheet.getRow(6).getCell(TRIP_LIST_EXPORT_HEADERS.indexOf('Nhà CC Dầu') + 1).numFmt);
    expect([undefined, 'General']).toContain(sheet.getRow(6).getCell(TRIP_LIST_EXPORT_HEADERS.indexOf('MÃ LÔ HÀNG') + 1).numFmt);

    // Negative profit stays numeric and formatted with ₫; totals row sums all money totals except two-point audit column.
    const profitCol = TRIP_LIST_EXPORT_HEADERS.indexOf('LN gộp tạm tính') + 1;
    expect(sheet.getRow(6).getCell(profitCol).value).toBe(-3524889);
    expect(sheet.getRow(7).getCell(profitCol).numFmt).toBe('#,##0" ₫"');
    expect(sheet.getRow(7).getCell(profitCol).value).toEqual({ formula: 'SUM(S6:S6)' });

    const twoPointCol = TRIP_LIST_EXPORT_HEADERS.indexOf('Trả hàng 2 điểm') + 1;
    expect(sheet.getRow(7).getCell(twoPointCol).value).toBeNull();
  });

  it('prints Vietnamese status label in both data column and filter subtitle', async () => {
    const { sheet } = await triggerExport('/trips?status=COMPLETED');

    const subtitle = String(sheet.getCell(2, 1).value ?? '');
    expect(subtitle).toContain('Trạng thái: Hoàn thành');
    expect(subtitle).not.toContain('COMPLETED');

    const statusCol = TRIP_LIST_EXPORT_HEADERS.indexOf('Trạng thái') + 1;
    expect(sheet.getRow(6).getCell(statusCol).value).toBe('Hoàn thành');
  });
});
