import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FuelMode, TripStatus, type TripDetail } from '@tingting/shared';
import { TripMobileCard } from './TripMobileCard';
import { buildTripColumns } from './tripColumns';
import { TripQuickEditMobileCard } from './tripQuickEditCard';
import { getTripListExportSpec } from './tripListExport';
import { TripListHero } from '../../pages/trip-list-hero';
import { KpiStrip } from '../trip-detail/components/KpiStrip';
import { FinancialCard } from '../trip-detail/components/FinancialCard';
import { ExternalCarrierCard } from '../trip-detail/components/ExternalCarrierCard';
import { ForwarderExpenseForm } from '../forwarder/ForwarderExpenseForm';
import type { TripDerivedData } from '../trip-detail/types';

afterEach(() => {
  cleanup();
});

const sampleTrip = {
  id: 101,
  tripCode: 'TRP-2026-101',
  customerId: 1,
  customerReference: null,
  truckId: 1,
  driverId: 1,
  routeId: 1,
  trailerId: null,
  trailerType: null,
  cargoTypeId: 1,
  containerCount: 1,
  status: TripStatus.COMPLETED,
  departureDate: '2026-12-11',
  fuelMode: FuelMode.AUTO,
  fuelLitersOverride: null,
  fuelSupplementLiters: null,
  fuelSupplementReason: null,
  fuelPriceApplied: '20000',
  fuelActualUnitPrice: null,
  fuelSupplierId: 1,
  tollsDiscount: '0',
  tollsAddition: '500000',
  tollsStations: 2,
  hasReturnCargo: false,
  driverSalary: '800000',
  fuelLiters: '80',
  totalFuelCost: '1600000',
  totalRoadAllowance: '500000',
  roadAllowanceOverride: null,
  totalCost: '2900000',
  revenue: '5400000',
  revenueEmptyReturn: '5400000',
  revenueCombine: '0',
  customerCommission: '100000',
  tripWageDays: 1,
  twoPointDeliveryBonus: '0',
  vehicleShiftAllowance: '0',
  grossProfit: '2100000',
  tollCost: '0',
  revenueOriginal: '5400000',
  revenueOverriddenBy: null,
  revenueOverriddenAt: null,
  photoUrls: null,
  notes: null,
  version: 1,
  createdBy: 1,
  roadAllowanceBaseApplied: null,
  fuelLoadedNormApplied: null,
  fuelEmptyNormApplied: null,
  fuelFixedAllowanceApplied: null,
  fuelSupplementNormApplied: null,
  tollPerStationApplied: null,
  returnCargoBonusApplied: null,
  vatRate: '0.08',
  carrierType: 'OWN',
  externalCarrierId: null,
  externalFreightCost: null,
  externalPlateNumber: null,
  externalDriverName: null,
  externalDriverPhone: null,
  completedAt: '2026-12-11T10:00:00Z',
  createdAt: '2026-12-11T00:00:00Z',
  updatedAt: '2026-12-11T10:00:00Z',
  deletedAt: null,
  customer: { id: 1, name: 'Công ty Kim Thịnh' },
  truck: { id: 1, licensePlate: '51C-123.45' },
  driver: { id: 1, name: 'Nguyễn Văn A' },
  route: { id: 1, name: 'Cát Lái - Bình Dương', distanceKm: 60 },
  legs: [{ id: 1, tripId: 101, sequence: 1, origin: 'Cát Lái', destination: 'Bình Dương', km: 60, loadingType: 'HANG' }],
} as unknown as TripDetail;

const sampleDerived: TripDerivedData = {
  revenue: 5_000_000,
  freightRevenue: 5_000_000,
  contractRevenue: 5_400_000,
  vatAmount: 400_000,
  vatRate: 0.08,
  fuelCost: 1_600_000,
  roadAllowance: 500_000,
  tollCost: 0,
  tollsDiscount: 0,
  driverSalary: 800_000,
  twoPointDeliveryBonus: 0,
  vehicleShiftAllowance: 0,
  totalCost: 2_900_000,
  grossProfit: 2_100_000,
  marginPct: '42.0',
  externalHireCost: null,
  externalCarrierName: 'Vận tải Đối tác',
  externalMargin: 1_200_000,
  totalKm: 60,
  fuelLiters: 80,
  fuelNormLiters: 80,
  fuelVarianceLiters: 0,
  fuelPer100Km: 133.3,
  fuelUnitPrice: 20_000,
} as unknown as TripDerivedData;

describe('OPS revenue and profit/loss hiding across trip cards, tables, exports, summaries, and detail cards', () => {
  it('TripMobileCard hides revenue, gross profit, margin, and missing-revenue warnings when canViewRevenue=false', () => {
    const { rerender } = render(
      <MemoryRouter>
        <TripMobileCard trip={{ ...sampleTrip, revenue: undefined, grossProfit: undefined }} warnThreshold={40} canViewRevenue={false} />
      </MemoryRouter>,
    );
    expect(screen.queryByText(/Doanh thu/)).toBeNull();
    expect(screen.queryByText(/LN gộp tạm tính/)).toBeNull();
    expect(screen.queryByText(/Biên LN/)).toBeNull();
    expect(screen.queryByText(/Chưa nhập doanh thu/)).toBeNull();
    expect(screen.getByText('Tổng chi phí')).toBeTruthy();

    rerender(
      <MemoryRouter>
        <TripMobileCard trip={sampleTrip} warnThreshold={40} canViewRevenue={true} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Doanh thu (chưa VAT)')).toBeTruthy();
    expect(screen.getByText('LN gộp tạm tính')).toBeTruthy();
  });

  it('buildTripColumns omits revenue and grossProfit in both normal and quick-edit modes when canViewRevenue=false', () => {
    const opsCols = buildTripColumns(40, undefined, { canViewRevenue: false });
    expect(opsCols.some((c) => c.id === 'revenue')).toBe(false);
    expect(opsCols.some((c) => c.id === 'grossProfit')).toBe(false);
    expect(opsCols.some((c) => c.id === 'totalCost')).toBe(true);

    const opsQuickCols = buildTripColumns(40, {
      enabled: true,
      canEditRevenue: false,
      state: { selectedIds: new Set(), drafts: {}, errors: {} },
      onToggleSelect: vi.fn(),
      onDraftChange: vi.fn(),
    }, { canViewRevenue: false });
    expect(opsQuickCols.some((c) => c.id === 'revenue')).toBe(false);
    expect(opsQuickCols.some((c) => c.id === 'grossProfit')).toBe(false);

    const acctCols = buildTripColumns(40, undefined, { canViewRevenue: true });
    expect(acctCols.some((c) => c.id === 'revenue')).toBe(true);
    expect(acctCols.some((c) => c.id === 'grossProfit')).toBe(true);
  });

  it('TripQuickEditMobileCard hides revenue input and LN gộp tạm tính when canViewRevenue=false', () => {
    const { rerender } = render(
      <TripQuickEditMobileCard
        trip={sampleTrip}
        draft={{ fuelLiters: '80', roadAllowance: '500000', driverSalary: '800000', revenue: '5400000' }}
        selected={false}
        editable={true}
        canEditRevenue={false}
        canViewRevenue={false}
        style={{}}
        onToggleSelect={vi.fn()}
        onDraftChange={vi.fn()}
      />,
    );
    expect(screen.queryByText(/Doanh thu/)).toBeNull();
    expect(screen.queryByText(/LN gộp tạm tính/)).toBeNull();
    expect(screen.getByText('Tổng chi phí')).toBeTruthy();
    expect(screen.getByText('Dầu')).toBeTruthy();

    rerender(
      <TripQuickEditMobileCard
        trip={sampleTrip}
        draft={{ fuelLiters: '80', roadAllowance: '500000', driverSalary: '800000', revenue: '5400000' }}
        selected={false}
        editable={true}
        canEditRevenue={true}
        canViewRevenue={true}
        style={{}}
        onToggleSelect={vi.fn()}
        onDraftChange={vi.fn()}
      />,
    );
    expect(screen.getByText('Doanh thu (gồm VAT)')).toBeTruthy();
    expect(screen.getByText('LN gộp tạm tính')).toBeTruthy();
  });

  it('getTripListExportSpec(false) strips all 4 revenue/VAT/profit columns and remaps totals indices', () => {
    const opsSpec = getTripListExportSpec(false);
    expect(opsSpec.headers).not.toContain('Doanh thu (chưa VAT)');
    expect(opsSpec.headers).not.toContain('Thuế VAT đầu ra');
    expect(opsSpec.headers).not.toContain('Doanh thu (gồm VAT)');
    expect(opsSpec.headers).not.toContain('LN gộp tạm tính');
    expect(opsSpec.headers).toContain('Tổng chi phí');
    expect(opsSpec.headers.length).toBe(opsSpec.columnTypes.length);
    const rows = opsSpec.buildRows([sampleTrip]);
    expect(rows[0].length).toBe(opsSpec.headers.length);
    for (const idx of opsSpec.totalsColumns) {
      expect(idx).toBeLessThan(opsSpec.headers.length);
    }

    const acctSpec = getTripListExportSpec(true);
    expect(acctSpec.headers).toContain('Doanh thu (chưa VAT)');
    expect(acctSpec.headers).toContain('LN gộp tạm tính');
  });

  it('TripListHero hides Tổng giá trị lệnh metric when canViewRevenue=false', () => {
    const commonProps = {
      todayLabel: 'Tháng 12/2026',
      statusCounts: { all: 5, CREATED: 1, IN_TRANSIT: 2, COMPLETED: 2, LOCKED: 0, CANCELED: 0 },
      summary: {
        statusCounts: { all: 5 },
        totalKm: 300,
        totalFuel: 120,
        totalRoad: 1_500_000,
        totalRevenue: 25_000_000,
        missingFuel: 0,
        avgPer100: 40,
        truckOptions: [],
        customerOptions: [],
      },
      quickEdit: false,
      toggleQuickEdit: vi.fn(),
      handleExport: vi.fn(),
      onAdd: vi.fn(),
      warnThreshold: 40,
      month: 12,
    };

    const { rerender } = render(<TripListHero {...commonProps} canViewRevenue={false} />);
    expect(screen.queryByText('Tổng giá trị lệnh')).toBeNull();
    expect(screen.queryByText(/25\.000\.000/)).toBeNull();
    expect(screen.getByText('Tổng chuyến')).toBeTruthy();

    rerender(<TripListHero {...commonProps} canViewRevenue={true} />);
    expect(screen.getByText('Tổng giá trị lệnh')).toBeTruthy();
    expect(screen.getByText(/25\.000\.000/)).toBeTruthy();
  });

  it('KpiStrip, FinancialCard, and ExternalCarrierCard hide revenue, VAT, commission, and profit when canViewRevenue=false', () => {
    const { rerender } = render(
      <>
        <KpiStrip
          variant="rail"
          revenue={5_000_000}
          totalCost={2_900_000}
          grossProfit={2_100_000}
          marginPct="42.0"
          contractRevenue={5_400_000}
          vatAmount={400_000}
          vatRate={0.08}
          canViewRevenue={false}
        />
        <FinancialCard derived={sampleDerived} customerCommission={100_000} canViewRevenue={false} />
        <ExternalCarrierCard
          derived={sampleDerived}
          carrierName="Đối tác A"
          plateNumber="51C-999.99"
          driverName="Lái xe B"
          driverPhone="0909123456"
          freightCost={3_800_000}
          canViewRevenue={false}
        />
      </>,
    );
    expect(screen.queryByText(/Doanh thu/)).toBeNull();
    expect(screen.queryByText(/Lợi nhuận gộp tạm tính/)).toBeNull();
    expect(screen.queryByText(/Biên LN/)).toBeNull();
    expect(screen.queryByText(/Hoa hồng khách hàng/)).toBeNull();
    expect(screen.queryByText(/Lãi điều xe ngoài/)).toBeNull();
    expect(screen.getAllByText('Tổng chi phí').length).toBeGreaterThan(0);
    expect(screen.getByText('Cước thuê ngoài')).toBeTruthy();

    rerender(
      <>
        <KpiStrip
          variant="rail"
          revenue={5_000_000}
          totalCost={2_900_000}
          grossProfit={2_100_000}
          marginPct="42.0"
          contractRevenue={5_400_000}
          vatAmount={400_000}
          vatRate={0.08}
          canViewRevenue={true}
        />
        <FinancialCard derived={sampleDerived} customerCommission={100_000} canViewRevenue={true} />
        <ExternalCarrierCard
          derived={sampleDerived}
          carrierName="Đối tác A"
          plateNumber="51C-999.99"
          driverName="Lái xe B"
          driverPhone="0909123456"
          freightCost={3_800_000}
          canViewRevenue={true}
        />
      </>,
    );
    expect(screen.getAllByText(/Doanh thu/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Lợi nhuận gộp tạm tính').length).toBeGreaterThan(0);
    expect(screen.getByText('Lãi điều xe ngoài')).toBeTruthy();
  });

  it('ForwarderExpenseForm renders Giá mua vào and never renders Giá bán ra', () => {
    render(
      <ForwarderExpenseForm
        form={{
          expenseType: 'CUSTOMS',
          buyAmount: '400000',
          settlementMethod: 'FORWARDER_ADVANCE',
          supplierId: '',
          tripContainerId: '',
          invoiceNumber: '',
          invoiceDate: '',
          declarationNumber: 'TK-01',
          note: '',
        }}
        setForm={vi.fn()}
        errors={{}}
        setErrors={vi.fn()}
        submitError={null}
        supplierOptions={[]}
        containers={[]}
        editing={true}
        saving={false}
        onTypeChange={vi.fn()}
        onBuyAmountChange={vi.fn()}
        onSubmit={vi.fn()}
        onCancel={vi.fn()}
      />,
    );
    expect(screen.getByText(/Giá mua vào/)).toBeTruthy();
    expect(screen.queryByText(/Giá bán ra/)).toBeNull();
  });
});
