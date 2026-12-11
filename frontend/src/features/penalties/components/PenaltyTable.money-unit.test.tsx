import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DriverStatus, PenaltyStatus, type Driver, type PenaltyReason } from '@tingting/shared';
import type { PenaltyRow } from '../../../hooks/usePenalties';
import { PenaltyTable } from './PenaltyTable';

/**
 * "Phạt YTD" on the discipline scoreboard's mobile card printed its unit
 * twice ("900.000 ₫ ₫"): `formatCurrency` already returns "… ₫" and the card's
 * template literal appended another one. The desktop row in the same file was
 * already right; only the card was missed. The amount below is the one QA
 * reported, matched whole — a second ₫ anywhere fails.
 */
vi.mock('../../../hooks/useMonth', () => ({
  useMonth: () => ({ month: 12, year: 2026, goPrev: vi.fn(), goNext: vi.fn(), setMonthYear: vi.fn() }),
}));
vi.mock('../../../hooks/useQueries', () => ({
  useSalaryPeriod: () => ({
    data: { month: 12, year: 2026, start: '2026-12-01', end: '2026-12-31' },
    isLoading: false,
  }),
}));

const driver = (id: number, name: string): Driver => ({
  id, userId: null, name, phone: null, assignedTruckId: null, baseSalary: null, socialInsurance: null,
  status: DriverStatus.ACTIVE, createdAt: '2026-12-11', updatedAt: '2026-12-11', deletedAt: null,
});
const drivers = [driver(1, 'Nguyễn Văn An'), driver(2, 'Trần Văn Bình')];
const reasons: PenaltyReason[] = [
  { id: 1, reasonText: 'Đi trễ', defaultAmount: '500000', severity: 'low', createdAt: '2026-01-01', updatedAt: '2026-01-01', deletedAt: null },
];
// Một biên bản 900.000 ₫ trong năm → "Phạt YTD" của lái xe 1; lái xe 2 không có.
const fines: PenaltyRow[] = [
  { id: 100, driverId: 1, tripId: null, reasonId: 1, customReason: null, amount: '900000', date: '2026-12-05', status: PenaltyStatus.ACTIVE, createdAt: '2026-12-05', updatedAt: '2026-12-05', deletedAt: null },
];

beforeEach(() => {
  // YTD is measured against the wall clock's year — pin it so the fixture
  // never falls out of "this year".
  vi.setSystemTime(new Date(2026, 11, 11));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function mount() {
  return render(
    <MemoryRouter>
      <PenaltyTable
        penalties={fines}
        drivers={drivers}
        reasons={reasons}
        trucks={[]}
        listLoading={false}
        canCancel={false}
        onOpenDrawer={() => {}}
        onCancelPenalty={() => {}}
      />
    </MemoryRouter>,
  );
}

/** The value cell of one "label → value" row on a driver's mobile card. */
function cardValue(container: HTMLElement, driverName: string, label: string): string {
  const card = Array.from(container.querySelectorAll<HTMLElement>('.penalty-m-card'))
    .find(c => c.querySelector('.penalty-m-card__name')?.textContent === driverName)!;
  const cell = Array.from(card.querySelectorAll<HTMLElement>('.mm'))
    .find(mm => mm.querySelector('.lab')?.textContent === label)!;
  return cell.querySelector('.val')?.textContent ?? '';
}

it('thẻ mobile — Phạt YTD carries exactly one ₫, and a clean year reads "—"', () => {
  const { container } = mount();

  expect(cardValue(container, 'Nguyễn Văn An', 'Phạt YTD')).toBe('900.000 ₫');
  expect(cardValue(container, 'Trần Văn Bình', 'Phạt YTD')).toBe('—');
  expect(container.textContent).not.toContain('₫ ₫');
});

it('bảng desktop — the Phạt YTD cell still reads "900.000 ₫"', () => {
  const { container } = mount();

  const row = Array.from(container.querySelectorAll<HTMLElement>('.desktop-only tbody tr'))
    .find(tr => tr.textContent?.includes('Nguyễn Văn An'))!;
  expect(row.querySelector('.penalty-money')?.textContent).toBe('900.000 ₫');
});
