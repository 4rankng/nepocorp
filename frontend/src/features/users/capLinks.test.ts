import { describe, expect, it } from 'vitest';
import type { CapLinkGroup } from '@tingting/shared';
import { matchCapGroupByName, normalizeName } from './capLinks';

function group(truckId: number, partnerName: string, rowIds: number[]): CapLinkGroup {
  return {
    rowIds,
    truckId,
    licensePlate: `51C-${truckId}.00`,
    partnerName,
    role: 'INVESTOR' as CapLinkGroup['role'],
    percentage: '50.00',
    latestEffectiveDate: '2026-06-01',
    linkedUserId: null,
    linkedUserName: null,
  };
}

describe('khớp tên dòng góp vốn — ưu tiên khớp tên, chọn tay nếu trùng', () => {
  const groups = [
    group(1, 'Nguyễn Văn A', [11, 12]),
    group(2, 'Trần Thị B', [21]),
    group(3, 'Nguyễn Văn A', [31]), // same partnerName on ANOTHER truck — two groups, one name
  ];

  it('matches one group across case and diacritics', () => {
    expect(normalizeName('  NGUYỄN văn a ')).toBe('nguyen van a');
    expect(matchCapGroupByName([groups[0]], 'nguyen van a')?.rowIds).toEqual([11, 12]);
    expect(matchCapGroupByName([groups[1]], 'Trần Thị B')?.rowIds).toEqual([21]);
  });

  it('selects nothing when the name is duplicated (trùng) — manual pick', () => {
    expect(matchCapGroupByName(groups, 'Nguyễn Văn A')).toBeNull();
  });

  it('selects nothing without a match or without a name', () => {
    expect(matchCapGroupByName(groups, 'Lê Văn C')).toBeNull();
    expect(matchCapGroupByName(groups, '   ')).toBeNull();
  });
});
