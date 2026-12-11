import { describe, expect, it } from 'vitest';
import { getNavItems } from './Layout';
import { getSearchItems } from '../data/searchRegistry';
import { Role } from '@tingting/shared';

/**
 * Lái xe chung xe menu gating — requirement: "tài khoản lái xe thường KHÔNG
 * thấy mục giá cước/chi phí; tài khoản chung xe thấy". The labels are the
 * contract ("mục giá cước/chi phí"), so they are pinned verbatim.
 */
describe('driver nav — mục Giá cước / Chi phí chỉ hiện cho lái xe chung xe', () => {
  it('lái xe thường: only the three driver items, no money screens', () => {
    const items = getNavItems(Role.DRIVER);
    expect(items.map(i => i.key)).toEqual(['my-trips', 'my-earnings', 'my-penalties']);
    expect(items.some(i => i.label === 'Giá cước')).toBe(false);
    expect(items.some(i => i.label === 'Chi phí')).toBe(false);
  });

  it('lái xe chung xe: adds exactly the Giá cước + Chi phí items', () => {
    const items = getNavItems(Role.DRIVER, undefined, undefined, { isSharedDriver: true });
    expect(items.map(i => i.key)).toEqual([
      'my-trips', 'my-earnings', 'my-penalties', 'my-truck-rates', 'my-truck-expenses',
    ]);
    expect(items.find(i => i.key === 'my-truck-rates')?.label).toBe('Giá cước');
    expect(items.find(i => i.key === 'my-truck-expenses')?.label).toBe('Chi phí');
    expect(items.find(i => i.key === 'my-truck-rates')?.path).toBe('/my-truck-rates');
    expect(items.find(i => i.key === 'my-truck-expenses')?.path).toBe('/my-truck-expenses');
  });

  it('the flag never leaks the screens into other roles', () => {
    for (const role of [Role.MANAGER, Role.ACCOUNTANT, Role.FORWARDER, Role.DISPATCHER]) {
      expect(getNavItems(role, undefined, undefined, { isSharedDriver: true }).some(i => i.label === 'Giá cước')).toBe(false);
    }
  });
});

describe('command palette — same menu gating as the sidebar', () => {
  it('hides the two screens from a lái xe thường and shows them to a lái xe chung xe', () => {
    expect(getSearchItems('DRIVER').some(i => i.path === '/my-truck-rates')).toBe(false);
    expect(getSearchItems('DRIVER').some(i => i.path === '/my-truck-expenses')).toBe(false);
    const shared = getSearchItems('DRIVER', { isSharedDriver: true });
    expect(shared.some(i => i.path === '/my-truck-rates')).toBe(true);
    expect(shared.some(i => i.path === '/my-truck-expenses')).toBe(true);
    expect(getSearchItems('MANAGER', { isSharedDriver: true }).some(i => i.path === '/my-truck-rates')).toBe(false);
  });
});
