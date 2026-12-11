import { useEffect, useRef, useState } from 'react';
import { TRUCK_CAP_ROLE_LABELS } from '@tingting/shared';
import type { CapLinkGroup } from '@tingting/shared';
import { matchCapGroupByName } from '../capLinks';
import { formatDate } from '../../../lib/format';

/** What the parent needs to build `truckCapRowIds` on save. */
export interface CapLinksChange {
  /** False = "Lái xe thường" (clears any links on save). */
  shared: boolean;
  /** Flattened truck_cap_table row ids of the checked contribution groups. */
  rowIds: number[];
}

/**
 * "Loại tài khoản" field of the driver form: Lái xe thường vs Lái xe chung xe,
 * with the contribution-group picker behind the latter ("gắn tài khoản đăng
 * nhập với dòng góp vốn").
 *
 * Prefill rule — "ưu tiên khớp tên + chọn tay nếu trùng": while the admin has
 * not toggled anything manually, a full name matching exactly ONE group
 * partnerName preselects that group (and re-preselects as the name is typed).
 * Zero or several matches select nothing — the admin picks by hand. Every
 * interaction reports upward so the panel can validate and build the payload;
 * the untouched initial state reports nothing (the save then omits
 * `truckCapRowIds` and leaves existing links alone).
 *
 * A group already linked to ANOTHER account is disabled and named — the
 * server refuses to take it over anyway (409).
 */
export function CapLinksField({ fullName, initialRowIds, groups, currentUserId, onChange, error }: {
  fullName: string;
  initialRowIds?: number[];
  groups: CapLinkGroup[];
  currentUserId?: number;
  onChange: (value: CapLinksChange) => void;
  error?: string | null;
}) {
  const [shared, setShared] = useState<boolean>((initialRowIds?.length ?? 0) > 0);
  const [selected, setSelected] = useState<Set<number>>(new Set(initialRowIds ?? []));
  const touchedRef = useRef(false);

  // "Ưu tiên khớp tên": unique name match preselects its group until the admin
  // touches a checkbox. A partial state is impossible — toggling a group adds
  // or removes all of its snapshot rows at once.
  useEffect(() => {
    if (!shared || touchedRef.current || selected.size > 0) return;
    const match = matchCapGroupByName(groups, fullName);
    if (match) {
      setSelected(new Set(match.rowIds));
      onChange({ shared: true, rowIds: [...match.rowIds].sort((a, b) => a - b) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- selected.size is the guard, not a retrigger
  }, [groups, fullName, shared]);

  const emit = (isShared: boolean, next: Set<number>) =>
    onChange({ shared: isShared, rowIds: [...next].sort((a, b) => a - b) });

  const handleModeChange = (isShared: boolean) => {
    setShared(isShared);
    emit(isShared, isShared ? selected : new Set<number>());
  };

  const toggleGroup = (group: CapLinkGroup) => {
    touchedRef.current = true;
    const next = new Set(selected);
    const nowChecked = !group.rowIds.every(id => next.has(id));
    for (const id of group.rowIds) {
      if (nowChecked) next.add(id);
      else next.delete(id);
    }
    setSelected(next);
    emit(true, next);
  };

  return (
    <>
      <div className="users-form-divider" />
      <div className="users-form-section__title">Loại tài khoản</div>
      <div className="cap-links">
        <div className="cap-links__mode" role="radiogroup" aria-label="Loại tài khoản">
          <button
            type="button"
            role="radio"
            aria-checked={!shared}
            className={`cap-links__mode-btn ${!shared ? 'cap-links__mode-btn--active' : ''}`}
            onClick={() => handleModeChange(false)}
          >
            Lái xe thường
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={shared}
            className={`cap-links__mode-btn ${shared ? 'cap-links__mode-btn--active' : ''}`}
            onClick={() => handleModeChange(true)}
          >
            Lái xe chung xe
          </button>
        </div>

        {shared && (
          <div className="cap-links__body">
            <p className="cap-links__hint">
              Chọn các dòng góp vốn của tài khoản này. Tài khoản chỉ xem được giá cước và chi phí của xe đã chọn.
            </p>
            {groups.length === 0 ? (
              <p className="cap-links__empty">Chưa có dòng góp vốn nào trong bảng sở hữu xe.</p>
            ) : (
              <div className="cap-links__list">
                {groups.map(group => {
                  const checked = group.rowIds.length > 0 && group.rowIds.every(id => selected.has(id));
                  const takenByOther = group.linkedUserId != null && group.linkedUserId !== currentUserId;
                  return (
                    <label
                      key={`${group.truckId}|${group.partnerName}`}
                      className={`cap-links__row ${takenByOther ? 'cap-links__row--taken' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={takenByOther}
                        onChange={() => toggleGroup(group)}
                      />
                      <span className="cap-links__row-main">
                        <span className="cap-links__row-title">
                          {group.licensePlate} — {group.partnerName}
                        </span>
                        <span className="cap-links__row-meta">
                          {group.percentage}% · {TRUCK_CAP_ROLE_LABELS[group.role]} · hiệu lực {formatDate(group.latestEffectiveDate)}
                          {takenByOther && ` · đã gán cho ${group.linkedUserName ?? 'tài khoản khác'}`}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
            {error && <p className="cap-links__error">{error}</p>}
          </div>
        )}
      </div>
    </>
  );
}
