import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PenaltyStatus } from '@tingting/shared';
import type { PenaltyRow } from '../../hooks/usePenalties';
import { computeStreak } from './utils';

const HIRED_ON = '2026-11-01';

let nextId = 1;
const fine = (driverId: number, date: string, status: PenaltyStatus): PenaltyRow => ({
  id: nextId++, driverId, tripId: null, reasonId: 1, customReason: null, amount: '500000', date, status,
  createdAt: date, updatedAt: date, deletedAt: null,
});

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 11, 11));
});
afterEach(() => {
  vi.useRealTimers();
});

/** Whole days from an ISO date to the pinned clock — what a streak counts. */
const daysSince = (isoDate: string): number =>
  Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 86400000));

describe('computeStreak', () => {
  it('runs from the latest record in force — a later canceled record does not break the streak', () => {
    const fines = [
      fine(1, '2026-11-20', PenaltyStatus.ACTIVE),
      fine(1, '2026-12-05', PenaltyStatus.ACTIVE),
      fine(1, '2026-12-09', PenaltyStatus.CANCELED),
    ];

    expect(computeStreak(1, fines, HIRED_ON)).toBe(daysSince('2026-12-05'));
  });

  it('counts only the given driver\'s records', () => {
    const fines = [
      fine(1, '2026-12-05', PenaltyStatus.ACTIVE),
      fine(2, '2026-12-09', PenaltyStatus.ACTIVE),
    ];

    expect(computeStreak(1, fines, HIRED_ON)).toBe(daysSince('2026-12-05'));
    expect(computeStreak(2, fines, HIRED_ON)).toBe(daysSince('2026-12-09'));
  });

  it('reads a driver whose only records are canceled as never having violated', () => {
    const canceledOnly = [fine(1, '2026-12-09', PenaltyStatus.CANCELED)];

    expect(computeStreak(1, canceledOnly, HIRED_ON)).toBe(computeStreak(1, [], HIRED_ON));
  });
});
