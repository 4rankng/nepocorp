import type { CapLinkGroup } from '@tingting/shared';

/**
 * Lái xe chung xe — pure helpers for the user form's contribution linking.
 *
 * The admin flow is "ưu tiên khớp tên + chọn tay nếu trùng": the typed full
 * name is matched against the contribution groups' partnerName (diacritics and
 * case insensitive) and a UNIQUE match preselects that group. Zero matches or
 * several (trùng tên) preselect nothing — the admin picks by hand. The
 * selection itself is authoritative only through truck_cap_row_ids on save;
 * nothing here reaches the network.
 */

/** Lowercase, trim and strip Vietnamese diacritics for name comparison. */
export function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * The one group whose partnerName equals `fullName`, or null when the name
 * matches none or several (the "trùng" case the admin resolves by hand).
 */
export function matchCapGroupByName(groups: CapLinkGroup[], fullName: string): CapLinkGroup | null {
  const needle = normalizeName(fullName);
  if (!needle) return null;
  const matches = groups.filter(g => normalizeName(g.partnerName) === needle);
  return matches.length === 1 ? matches[0] : null;
}
