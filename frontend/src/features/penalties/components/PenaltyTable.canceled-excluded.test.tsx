import { cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DriverStatus, PenaltyStatus, type Driver, type PenaltyReason } from '@tingting/shared';
import type { PenaltyRow } from '../../../hooks/usePenalties';
import { PenaltyTable } from './PenaltyTable';

/**
 * A canceled record is void: it must not reach any figure on this screen —
 * month incidents and money, the previous-month comparison, YTD, a driver's
 * card, the safety streak. The log is a ledger, not a statistic: it keeps
 * listing the canceled record under "Đã hủy".
 */
vi.mock('../../../hooks/useMonth', () => ({
  useMonth: () => ({ month: 12, year: 2026, goPrev: vi.fn(), goNext: vi.fn(), setMonthYear: vi.fn() }),
}));
vi.mock('../../../hooks/useQueries', () => ({
  // Each call answers with its own month's period — the previous-month
  // comparison needs two different periods to mean anything.
  useSalaryPeriod: (month: number, year: number) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    const lastDay = new Date(year, month, 0).getDate();
    return {
      data: { month, year, start: `${year}-${pad(month)}-01`, end: `${year}-${pad(month)}-${pad(lastDay)}` },
      isLoading: false,
    };
  },
}));

const driver = (id: number, name: string): Driver => ({
  id, userId: null, name, phone: null, assignedTruckId: null, baseSalary: null, socialInsurance: null,
  status: DriverStatus.ACTIVE, createdAt: '2026-11-01', updatedAt: '2026-11-01', deletedAt: null,
});
const drivers = [driver(1, 'Nguyễn Văn An'), driver(2, 'Trần Văn Bình')];
const reasons: PenaltyReason[] = [
  { id: 1, reasonText: 'Đi trễ', defaultAmount: '500000', severity: 'low', createdAt: '2026-01-01', updatedAt: '2026-01-01', deletedAt: null },
];

let nextId = 100;
const fine = (driverId: number, date: string, amount: string, status: PenaltyStatus): PenaltyRow => ({
  id: nextId++, driverId, tripId: null, reasonId: 1, customReason: null, amount, date, status,
  createdAt: date, updatedAt: date, deletedAt: null,
});
// Same salary period (12/2026), same driver: one record in force (500.000 ₫,
// earlier) and one canceled record (900.000 ₫, later).
const activeFine = fine(1, '2026-12-05', '500000', PenaltyStatus.ACTIVE);
const canceledFine = fine(1, '2026-12-09', '900000', PenaltyStatus.CANCELED);

beforeEach(() => {
  // The streak and the YTD window are measured against the wall clock — pin
  // it the way PenaltyTable.money-unit.test.tsx does.
  vi.setSystemTime(new Date(2026, 11, 11));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** Whole days from an ISO date to the pinned clock — what a streak counts. */
const daysSince = (isoDate: string): number =>
  Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 86400000));

function mount(fines: PenaltyRow[], roster: Driver[] = drivers) {
  return render(
    <MemoryRouter>
      <PenaltyTable
        penalties={fines}
        drivers={roster}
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

function kpiCard(container: HTMLElement, label: string): HTMLElement {
  return Array.from(container.querySelectorAll<HTMLElement>('.kpi'))
    .find(card => card.querySelector('.kpi__label')?.textContent === label)!;
}

/** The value cell of one "label → value" row on a driver's mobile card. */
function cardValue(container: HTMLElement, driverName: string, label: string): string {
  const card = Array.from(container.querySelectorAll<HTMLElement>('.penalty-m-card'))
    .find(c => c.querySelector('.penalty-m-card__name')?.textContent === driverName)!;
  const cell = Array.from(card.querySelectorAll<HTMLElement>('.mm'))
    .find(mm => mm.querySelector('.lab')?.textContent === label)!;
  return cell.querySelector('.val')?.textContent ?? '';
}

/** A log tab: "Tất cả", "Chờ duyệt" or "Đã hủy". */
function logTab(container: HTMLElement, label: string): HTMLButtonElement {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('.penalty-chip'))
    .find(button => button.textContent?.startsWith(label))!;
}

/** One figure of the year-summary block shown when the log has nothing to list. */
function summaryStat(container: HTMLElement, label: string): string {
  const stat = Array.from(container.querySelectorAll<HTMLElement>('.penalty-empty-stat'))
    .find(el => el.querySelector('.lbl')?.textContent === label)!;
  return stat.querySelector('.val')?.textContent ?? '';
}

it('KPI tháng — số vụ, số tiền và dòng YTD chỉ tính bản còn hiệu lực', () => {
  const { container } = mount([activeFine, canceledFine]);

  const incidents = kpiCard(container, 'Vi phạm 12/26');
  expect(incidents.querySelector('.kpi__value')?.textContent).toMatch(/^1\s*vụ$/);
  const money = kpiCard(container, 'Tổng phạt 12/26');
  expect(money.querySelector('.kpi__value')?.textContent).toBe('500.000 ₫');
  expect(money.querySelector('.kpi__meta')?.textContent).toMatch(/YTD 500\.000 ₫$/);
});

it('thẻ mobile — Vi phạm (tháng), Phạt YTD và Chuỗi an toàn bỏ qua bản đã hủy', () => {
  const { container } = mount([activeFine, canceledFine]);

  expect(cardValue(container, 'Nguyễn Văn An', 'Vi phạm (tháng)')).toBe('1 vụ');
  expect(cardValue(container, 'Nguyễn Văn An', 'Phạt YTD')).toBe('500.000 ₫');
  // The streak runs from the latest record still in force (05/12); the
  // canceled record of 09/12 does not break it.
  expect(cardValue(container, 'Nguyễn Văn An', 'Chuỗi an toàn')).toBe(`${daysSince('2026-12-05')} ngày`);
});

it('so sánh tháng trước — cả tháng này lẫn tháng trước chỉ đếm bản còn hiệu lực', () => {
  // 12/2026: 1 in force + 1 canceled. 11/2026: 2 in force + 1 canceled.
  const { container } = mount([
    activeFine,
    canceledFine,
    fine(2, '2026-11-10', '300000', PenaltyStatus.ACTIVE),
    fine(2, '2026-11-20', '300000', PenaltyStatus.ACTIVE),
    fine(2, '2026-11-25', '300000', PenaltyStatus.CANCELED),
  ]);

  expect(kpiCard(container, 'Vi phạm 12/26').querySelector('.pos')?.textContent).toBe('Giảm 50% so với 11/26');
});

it('thẻ tổng hợp năm — bản đã hủy không vào số vụ YTD, tổng tiền YTD và chuỗi an toàn', () => {
  const { container } = mount([canceledFine], drivers.slice(0, 1));
  fireEvent.click(logTab(container, 'Chờ duyệt')); // nothing in force → the summary block shows

  // The block prints the team's longest streak, so the penalized driver is
  // mounted alone. His only record is canceled: he reads as never having
  // violated and the streak counts from his hire date (01/11/2026).
  expect(summaryStat(container, 'Chuỗi an toàn')).toMatch(new RegExp(`^${daysSince('2026-11-01')}\\s*ngày$`));
  expect(summaryStat(container, 'Vi phạm YTD')).toMatch(/^0\s*vụ$/);
  expect(summaryStat(container, 'Tiết kiệm phạt')).toBe('~0 ₫');
});

it('nhật ký biên bản — vẫn liệt kê đủ 2 bản, tab "Đã hủy" đếm 1 và hiện đúng bản đã hủy', () => {
  const { container } = mount([activeFine, canceledFine]);

  expect(container.querySelectorAll('.plog-item')).toHaveLength(2);
  expect(container.querySelectorAll('.plog-item--canceled')).toHaveLength(1);
  expect(logTab(container, 'Tất cả').querySelector('.count')?.textContent).toBe('2');
  expect(logTab(container, 'Chờ duyệt').querySelector('.count')?.textContent).toBe('1');
  expect(logTab(container, 'Đã hủy').querySelector('.count')?.textContent).toBe('1');

  fireEvent.click(logTab(container, 'Đã hủy'));
  const listed = container.querySelectorAll('.plog-item');
  expect(listed).toHaveLength(1);
  expect(listed[0].classList.contains('plog-item--canceled')).toBe(true);
  expect(listed[0].querySelector('.plog-amount')?.textContent).toBe('-900.000 ₫');
});
