import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TripStatus, type TripDetail } from '@tingting/shared';
import { buildTripColumns } from './tripColumns';

describe('trip consumption column', () => {
  it('shows no fuel for external-truck trips (NEPO-80)', () => {
    const trip = {
      id: 16,
      status: TripStatus.COMPLETED,
      carrierType: 'EXTERNAL',
      fuelLiters: '85',
      legs: [{ sequence: 1, origin: 'Hải Phòng', destination: 'Bắc Ninh', km: 240, loadingType: 'HANG' }],
    } as TripDetail;
    const column = buildTripColumns(37).find((item) => item.id === 'consumption');

    if (!column || typeof column.cell !== 'function') {
      throw new Error('Missing consumption cell renderer');
    }

    render(column.cell({ row: { original: trip } } as never));

    expect(screen.queryByText(/L \/ /)).toBeNull();
    expect(screen.queryByText('Chờ khai báo')).toBeNull();
    expect(screen.getByText('—')).toBeTruthy();
  });
});

describe('trip total-cost column', () => {
  it('shows only the road money received by the driver, excluding toll cost', () => {
    const trip = {
      id: 14,
      status: TripStatus.COMPLETED,
      totalRoadAllowance: '2480000',
      tollCost: '980000',
    } as TripDetail;
    const column = buildTripColumns(37).find((item) => item.id === 'road');

    if (!column || typeof column.cell !== 'function') {
      throw new Error('Missing road-money cell renderer');
    }

    expect(column.header).toBe('Tổng tiền đi đường lái xe nhận');
    render(column.cell({ row: { original: trip } } as never));

    expect(screen.getByText('2.480.000')).toBeTruthy();
    expect(screen.queryByText('3.460.000')).toBeNull();
  });

  it('renders vehicle-shift cost below the total without repeating two-point delivery', () => {
    const trip = {
      id: 14,
      status: TripStatus.COMPLETED,
      totalCost: '8626606',
      twoPointDeliveryBonus: '100000',
      vehicleShiftAllowance: '200000',
    } as TripDetail;
    const column = buildTripColumns(37).find((item) => item.id === 'totalCost');

    if (!column || typeof column.cell !== 'function') {
      throw new Error('Missing total-cost cell renderer');
    }

    render(column.cell({ row: { original: trip } } as never));

    expect(screen.getByText('8.626.606')).toBeTruthy();
    expect(screen.queryByText('Trả hàng 2 điểm: 100.000 ₫')).toBeNull();
    expect(screen.getByText('Lưu ca xe: 200.000 ₫')).toBeTruthy();
  });
});

describe('trip money columns share one VAT basis (kanban 101026203100)', () => {
  // Trip 356 / TRP-202610-0002: 8% VAT on a 8.466.120 ₫ contract; stored
  // profit 2.379.475 ₫ = 7.839.000 − 5.459.525 (the ex-VAT basis).
  const vatTrip = {
    id: 356,
    status: TripStatus.COMPLETED,
    carrierType: 'OWN',
    revenue: '8466120',
    vatRate: '0.080',
    customerCommission: '0',
    totalCost: '5459525',
    grossProfit: '2379475',
  } as TripDetail;

  const renderCell = (columnId: string, trip: TripDetail) => {
    const column = buildTripColumns(37).find((item) => item.id === columnId);
    if (!column || typeof column.cell !== 'function') {
      throw new Error(`Missing ${columnId} cell renderer`);
    }
    render(column.cell({ row: { original: trip } } as never));
  };

  it('prints revenue, cost, profit and margin on the ex-VAT basis with the contract value labeled', () => {
    const revenueColumn = buildTripColumns(37).find((item) => item.id === 'revenue');
    expect(revenueColumn?.header).toBe('Doanh thu (chưa VAT)');

    renderCell('revenue', vatTrip);
    renderCell('totalCost', vatTrip);
    renderCell('grossProfit', vatTrip);

    // Doanh thu (chưa VAT) 7.839.000 − Tổng chi phí 5.459.525 = LN gộp 2.379.475,
    // and Biên LN is measured on that same 7.839.000 revenue.
    expect(screen.getByText('7.839.000')).toBeTruthy();
    expect(screen.getByText('gồm VAT: 8.466.120 ₫')).toBeTruthy();
    expect(screen.getByText('5.459.525')).toBeTruthy();
    expect(screen.getByText('2.379.475')).toBeTruthy();
    expect(screen.getByText('Biên LN 30,4%')).toBeTruthy();
    expect(screen.queryByText('8.466.120', { exact: true })).toBeNull();
  });

  it('names the contract basis on the quick-edit editor, which writes the stored value', () => {
    const quickEdit = {
      enabled: true,
      state: { selectedIds: new Set<number>(), drafts: { 356: { fuelLiters: '', roadAllowance: '', driverSalary: '', revenue: '8466120' } }, errors: {} },
      onToggleSelect: () => {},
      onDraftChange: () => {},
    };
    const revenueColumn = buildTripColumns(37, quickEdit).find((item) => item.id === 'revenue');
    expect(revenueColumn?.header).toBe('Doanh thu (gồm VAT)');
  });
});

describe('trip gross-profit column — a loss is a figure, not an empty cell', () => {
  // `moneyCell` prints "—" for anything that is not positive — right for road
  // money, revenue and cost (never negative), wrong for a loss: the list showed
  // "—" on every losing trip while the mobile card, the quick-edit card and the
  // trip detail printed the negative amount.
  const ownTrip = (revenue: string, totalCost: string, grossProfit: string) => ({
    id: 8,
    status: TripStatus.LOCKED,
    departureDate: '2026-11-20',
    carrierType: 'OWN',
    revenue,
    vatRate: '0',
    customerCommission: '0',
    totalCost,
    grossProfit,
  }) as TripDetail;

  const mountGrossProfitCell = (trip: TripDetail) => {
    const column = buildTripColumns(37).find((item) => item.id === 'grossProfit');
    if (!column || typeof column.cell !== 'function') {
      throw new Error('Missing grossProfit cell renderer');
    }
    return render(column.cell({ row: { original: trip } } as never)).container;
  };

  it.each([
    // Loss amounts seen on the demo build's November 2026 list; revenue and
    // cost are picked to add up to them.
    { revenue: '8400000', totalCost: '11924889', grossProfit: '-3524889', printed: '-3.524.889 ₫' },
    { revenue: '9000000', totalCost: '14376741', grossProfit: '-5376741', printed: '-5.376.741 ₫' },
  ])('prints the loss $printed with a leading minus and exactly one ₫', ({ revenue, totalCost, grossProfit, printed }) => {
    const cell = mountGrossProfitCell(ownTrip(revenue, totalCost, grossProfit));

    expect(cell.textContent).toBe(printed);
    expect(cell.querySelector('.money')?.className).toBe('money money-loss');
    expect(cell.querySelector('.money-empty')).toBeNull();
  });

  it('keeps "—" for a zero profit, without the loss colour', () => {
    const cell = mountGrossProfitCell(ownTrip('8400000', '8400000', '0'));

    expect(cell.textContent).toBe('—');
    expect(cell.querySelector('.money-empty')).toBeTruthy();
    expect(cell.querySelector('.money-loss')).toBeNull();
  });

  it('keeps a profit as before: the amount, one ₫ and the margin line', () => {
    const cell = mountGrossProfitCell(ownTrip('5000000', '2000000', '3000000'));

    expect(cell.textContent).toBe('3.000.000 ₫Biên LN 60,0%');
    expect(cell.querySelector('.money')?.className).toBe('money');
    expect(cell.querySelectorAll('.money-unit')).toHaveLength(1);
  });
});
