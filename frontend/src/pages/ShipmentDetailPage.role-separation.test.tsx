import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FeeGroup, LotFeeStatus, Role } from '@tingting/shared';
import ShipmentDetailPage from './ShipmentDetailPage';

const mocks = vi.hoisted(() => ({
  role: 'FORWARDER' as Role,
  addCost: vi.fn(),
  updateCost: vi.fn(),
  deleteCost: vi.fn(),
}));

const sampleShipment = {
  id: 42,
  shipmentCode: 'QA121226001',
  customerId: 7,
  customerName: 'Công ty TNHH Vận tải Kim Thịnh',
  flowType: 'XUAT',
  shippingLine: null,
  bookingNo: 'QA1212-BK-OPS',
  blNo: null,
  vesselVoyage: null,
  pol: null,
  pod: null,
  etd: null,
  eta: null,
  cutoffDate: null,
  containerSeals: null,
  customsDeclarationNo: null,
  customsDeclarationDate: null,
  notes: null,
  documents: [],
  trips: [
    {
      id: 77,
      tripCode: 'TRP-077',
      status: 'COMPLETED',
      departureDate: '2026-12-11',
      plate: '51C-123.45',
      totalCost: 2_000_000,
      revenue: 5_500_000,
      grossProfit: 3_500_000,
      carrierType: 'OWN',
    },
  ],
  billingDocuments: [],
  profit: {
    revenueInclVat: 5_500_000,
    collectTotal: 400_000,
    payTotal: 400_000,
    tripCosts: 2_000_000,
    profit: 3_100_000,
    linkedTripCount: 1,
    billingDocumentCount: 1,
  },
  costSummary: {
    payTotal: 400_000,
    tripCosts: 2_000_000,
    linkedTripCount: 1,
  },
};

const sampleRegister = {
  shipmentId: 42,
  groups: [
    {
      group: FeeGroup.CUSTOMS_SERVICE,
      label: 'Phí DV Hải quan',
      collectTotal: 400_000,
      payTotal: 400_000,
      rows: [
        {
          id: 101,
          costType: FeeGroup.CUSTOMS_SERVICE,
          label: 'Phí DV Hải quan',
          group: FeeGroup.CUSTOMS_SERVICE,
          direction: 'SUPPLIER' as const,
          serviceMode: 'ADVANCE' as const,
          status: LotFeeStatus.PENDING,
          description: 'Ops chi hộ phí hải quan',
          currency: 'VND' as const,
          fxAmount: null,
          exchangeRate: null,
          amount: 400_000,
          vatRate: '0',
          awaitingInvoice: false,
          incurredDate: '2026-12-11',
          note: null,
          supplierId: null,
          supplierName: null,
        },
        {
          id: 102,
          costType: FeeGroup.CUSTOMS_SERVICE,
          label: 'Phí DV Hải quan',
          group: FeeGroup.CUSTOMS_SERVICE,
          direction: 'CUSTOMER' as const,
          serviceMode: 'SERVICE' as const,
          status: LotFeeStatus.PENDING,
          description: 'Kế toán báo khách phí hải quan',
          currency: 'VND' as const,
          fxAmount: null,
          exchangeRate: null,
          amount: 400_000,
          vatRate: '0.08',
          awaitingInvoice: false,
          incurredDate: '2026-12-11',
          note: null,
          supplierId: null,
          supplierName: null,
        },
      ],
    },
  ],
  truckTransfer: { rows: [], total: 0 },
  totals: { collect: 400_000, pay: 400_000 },
};

vi.mock('@tanstack/react-query', () => ({
  keepPreviousData: <T,>(prev: T) => prev,
  useQuery: () => ({
    data: {
      items: [],
      customers: [],
      routes: [],
      trucks: [],
      drivers: [],
      trailers: [],
      cargoTypes: [],
      containerTypes: [],
      suppliers: [],
    },
    isLoading: false,
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { userId: 1, role: mocks.role, username: 'test', fullName: 'Test User' },
  }),
}));

vi.mock('../hooks/useCatalogs', () => ({
  BOOTSTRAP_QUERY_KEY: ['catalogs'],
  useCatalogs: () => ({ data: { suppliers: [], customers: [] } }),
}));

vi.mock('../hooks/useShipmentQueries', () => ({
  useShipmentDetail: () => ({ data: sampleShipment, isLoading: false }),
  useShipmentCostRegister: () => ({ data: sampleRegister }),
  useCreateShipment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateShipment: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAddShipmentCost: () => ({ mutateAsync: mocks.addCost, isPending: false }),
  useUpdateShipmentCost: () => ({ mutateAsync: mocks.updateCost, isPending: false }),
  useDeleteShipmentCost: () => ({ mutateAsync: mocks.deleteCost, isPending: false }),
  useUploadShipmentDocument: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteShipmentDocument: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock('../components/shared/Toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock('../components/useConfirm', () => ({
  useConfirm: () => ({ confirm: vi.fn().mockResolvedValue(true), dialog: null }),
}));

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/shipments/42']}>
      <Routes>
        <Route path="/shipments/:id" element={<ShipmentDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocks.addCost.mockReset();
  mocks.updateCost.mockReset();
  mocks.deleteCost.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('ShipmentDetailPage cost vs revenue role separation', () => {
  it('FORWARDER (Ops) hides Thu khách rows, revenue, and lot profit while keeping Trả NCC editing and cost totals', () => {
    mocks.role = Role.FORWARDER;
    renderPage();

    // SUPPLIER row stays visible with Sửa + Xóa; CUSTOMER (Thu khách) row is hidden completely
    const supplierRow = screen.getByText('Ops chi hộ phí hải quan').closest('tr')!;
    expect(supplierRow).toBeTruthy();
    expect(within(supplierRow).getByTitle('Sửa')).toBeTruthy();
    expect(within(supplierRow).getByTitle('Xóa')).toBeTruthy();
    expect(screen.queryByText('Kế toán báo khách phí hải quan')).toBeNull();
    expect(screen.queryByText('Thu khách')).toBeNull();

    // Profit strip hides Doanh thu, Thu khách, Lợi nhuận lô; keeps Chi trả NCC + Chi chạy xe
    expect(screen.queryByText('Doanh thu')).toBeNull();
    expect(screen.queryByText('Lợi nhuận lô')).toBeNull();
    expect(screen.queryByText('Tổng thu khách')).toBeNull();
    expect(screen.getByText('Chi trả NCC')).toBeTruthy();
    expect(screen.getByText('Chi chạy xe')).toBeTruthy();
    expect(screen.getByText('Tổng trả NCC')).toBeTruthy();

    // Linked trip hides DT revenue and keeps CP cost
    expect(screen.queryByText(/DT\s+5\.500\.000/)).toBeNull();
    expect(screen.getByText(/CP\s+2\.000\.000/)).toBeTruthy();

    // Opening Thêm dòng locks Chiều to SUPPLIER (Thu khách option absent)
    fireEvent.click(screen.getByRole('button', { name: /Thêm dòng/ }));
    const directionSelect = screen.getByLabelText(/Chiều/) as HTMLSelectElement;
    expect(directionSelect.value).toBe('SUPPLIER');
    expect(directionSelect.disabled).toBe(true);
    expect(within(directionSelect).queryByRole('option', { name: 'Thu khách' })).toBeNull();
    expect(within(directionSelect).getByRole('option', { name: 'Trả NCC' })).toBeTruthy();
  });

  it('ACCOUNTANT sees full revenue, profit strip, Thu khách rows, and linked trip DT while lô master stays read-only', () => {
    mocks.role = Role.ACCOUNTANT;
    renderPage();

    // No lot-master edit button
    expect(screen.queryByRole('button', { name: /Sửa lô/ })).toBeNull();

    // Revenue, profit, Thu khách totals, and linked trip DT all visible
    expect(screen.getByText('Doanh thu')).toBeTruthy();
    expect(screen.getByText('Lợi nhuận lô')).toBeTruthy();
    expect(screen.getByText('Tổng thu khách')).toBeTruthy();
    expect(screen.getByText(/DT\s+5\.500\.000/)).toBeTruthy();

    // Thêm dòng is present and opens defaulted to CUSTOMER (Thu khách), unrestricted
    fireEvent.click(screen.getByRole('button', { name: /Thêm dòng/ }));
    const directionSelect = screen.getByLabelText(/Chiều/) as HTMLSelectElement;
    expect(directionSelect.value).toBe('CUSTOMER');
    expect(directionSelect.disabled).toBe(false);
    expect(within(directionSelect).getByRole('option', { name: 'Thu khách' })).toBeTruthy();
    expect(within(directionSelect).getByRole('option', { name: 'Trả NCC' })).toBeTruthy();

    // Both rows have Sửa + Xóa for Accountant
    const supplierRow = screen.getByText('Ops chi hộ phí hải quan').closest('tr')!;
    const customerRow = screen.getByText('Kế toán báo khách phí hải quan').closest('tr')!;
    expect(within(supplierRow).getByTitle('Sửa')).toBeTruthy();
    expect(within(customerRow).getByTitle('Sửa')).toBeTruthy();
    expect(within(customerRow).getByTitle('Xóa')).toBeTruthy();
  });

  it('ADMIN has full permissions: Sửa lô, Thêm dòng with both directions, Sửa/Xóa on all rows', () => {
    mocks.role = Role.ADMIN;
    renderPage();

    expect(screen.getByRole('button', { name: /Sửa lô/ })).toBeTruthy();
    expect(screen.getByText('Lợi nhuận lô')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Thêm dòng/ }));
    const directionSelect = screen.getByLabelText(/Chiều/) as HTMLSelectElement;
    expect(directionSelect.disabled).toBe(false);
    expect(within(directionSelect).getByRole('option', { name: 'Thu khách' })).toBeTruthy();
    expect(within(directionSelect).getByRole('option', { name: 'Trả NCC' })).toBeTruthy();
  });

  it('DISPATCHER hides revenue, profit, Thu khách, and has no edit/add controls on shipment costs', () => {
    mocks.role = Role.DISPATCHER;
    renderPage();

    expect(screen.queryByRole('button', { name: /Thêm dòng/ })).toBeNull();
    expect(screen.queryByTitle('Sửa')).toBeNull();
    expect(screen.queryByTitle('Xóa')).toBeNull();
    expect(screen.queryByText('Doanh thu')).toBeNull();
    expect(screen.queryByText('Lợi nhuận lô')).toBeNull();
    expect(screen.queryByText('Tổng thu khách')).toBeNull();
    expect(screen.queryByText('Kế toán báo khách phí hải quan')).toBeNull();
    expect(screen.queryByText(/DT\s+5\.500\.000/)).toBeNull();
    expect(screen.getByText('Ops chi hộ phí hải quan')).toBeTruthy();
  });
});
