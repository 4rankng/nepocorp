import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { CoInvestedTruck, DriverTruckExpenseRow, DriverTruckRateRow } from '@tingting/shared';
import { TripStatus } from '@tingting/shared';
import DriverTruckRatesPage from './DriverTruckRatesPage';
import DriverTruckExpensesPage from './DriverTruckExpensesPage';

/**
 * Every amount on the lái xe chung xe "Giá cước" / "Chi phí" screens printed
 * its unit twice ("19.000.000 ₫ ₫"): `formatCurrency` already returns "… ₫"
 * and the card appended another one. The amounts below are the ones QA
 * reported, matched whole — a second ₫ anywhere on screen fails.
 */
const mocks = vi.hoisted(() => ({ investments: vi.fn(), rates: vi.fn(), expenses: vi.fn() }));
vi.mock('../hooks/useDriverQueries', () => ({
  useDriverCoInvestments: mocks.investments,
  useDriverTruckRates: mocks.rates,
  useDriverTruckExpenses: mocks.expenses,
}));

const success = (data: unknown) => ({ data, isLoading: false, isError: false });
const trucks: CoInvestedTruck[] = [
  { truckId: 1, licensePlate: '51C-123.45' },
  { truckId: 2, licensePlate: '51C-678.90' },
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.investments.mockReturnValue(success({ items: trucks }));
});
afterEach(cleanup);

it('Giá cước — cước chưa VAT and the VAT memo each carry exactly one ₫', () => {
  const rows: DriverTruckRateRow[] = [
    // 21.600.000 gồm VAT 8% → 20.000.000 chưa VAT.
    { id: 1, tripCode: 'CĐ-261205-01', departureDate: '2026-12-05', status: TripStatus.COMPLETED, routeName: 'Cát Lái − TCIT', truckPlate: '51C-123.45', revenue: '21600000', vatRate: '0.08' },
    { id: 2, tripCode: 'CĐ-261206-02', departureDate: '2026-12-06', status: TripStatus.IN_TRANSIT, routeName: 'Cát Lái − ICD Phước Long', truckPlate: '51C-678.90', revenue: '19000000', vatRate: null },
    { id: 3, tripCode: 'CĐ-261207-03', departureDate: '2026-12-07', status: TripStatus.CREATED, routeName: 'Cát Lái − Cái Mép', truckPlate: '51C-123.45', revenue: '0', vatRate: null },
  ];
  mocks.rates.mockReturnValue(success({ items: rows }));

  const { container } = render(<DriverTruckRatesPage />);

  expect(screen.getByText('20.000.000 ₫')).toBeTruthy();
  expect(screen.getByText('gồm VAT: 21.600.000 ₫')).toBeTruthy();
  expect(screen.getByText('19.000.000 ₫')).toBeTruthy();
  expect(screen.getByText('0 ₫')).toBeTruthy();
  expect(container.textContent).not.toContain('₫ ₫');
});

it('Chi phí — every recorded expense carries exactly one ₫', () => {
  const rows: DriverTruckExpenseRow[] = [
    { id: 11, expenseDate: '2026-12-06', truckPlate: '51C-123.45', categoryName: 'Đậu bãi', supplierName: 'Bãi Container Cát Lái', amount: '12960000', paymentStatus: 'PAID', note: 'Quý 4/2026' },
    { id: 12, expenseDate: '2026-12-07', truckPlate: '51C-678.90', categoryName: 'Rửa xe', supplierName: null, amount: '0', paymentStatus: 'UNPAID', note: null },
  ];
  mocks.expenses.mockReturnValue(success({ items: rows }));

  const { container } = render(<DriverTruckExpensesPage />);

  expect(screen.getByText('12.960.000 ₫')).toBeTruthy();
  expect(screen.getByText('0 ₫')).toBeTruthy();
  expect(container.textContent).not.toContain('₫ ₫');
});
