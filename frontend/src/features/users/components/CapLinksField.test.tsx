import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CapLinkGroup } from '@tingting/shared';
import { CapLinksField, type CapLinksChange } from './CapLinksField';

function group(truckId: number, partnerName: string, rowIds: number[], linkedUserId: number | null = null): CapLinkGroup {
  return {
    rowIds,
    truckId,
    licensePlate: `51C-${truckId}.00`,
    partnerName,
    role: 'DRIVER' as CapLinkGroup['role'],
    percentage: '70.00',
    latestEffectiveDate: '2026-06-01',
    linkedUserId,
    linkedUserName: linkedUserId ? 'Đã Gán' : null,
  };
}

const GROUP_A = group(1, 'Nguyễn Văn A', [11, 12]);
const GROUP_B = group(2, 'Trần Thị B', [21]);

function setup(props: Partial<Parameters<typeof CapLinksField>[0]> = {}) {
  const onChange = vi.fn<(v: CapLinksChange) => void>();
  const merged = {
    fullName: '',
    groups: [GROUP_A, GROUP_B] as CapLinkGroup[],
    onChange,
    ...props,
  };
  render(<CapLinksField {...merged} />);
  return { onChange };
}

const sharedModeButton = () => screen.getByRole('radio', { name: 'Lái xe chung xe' });
const checkboxOf = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;

describe('trường Loại tài khoản — liên kết user ↔ dòng góp vốn', () => {
  it('ưu tiên khớp tên: switching to chung xe preselects the unique name match', () => {
    const { onChange } = setup({ fullName: 'nguyen van a' });
    // The contribution list appears only for the "Lái xe chung xe" mode.
    expect(screen.queryByLabelText(/51C-1/)).toBeNull();

    fireEvent.click(sharedModeButton());
    expect(checkboxOf(/51C-1/).checked).toBe(true);
    expect(checkboxOf(/51C-2/).checked).toBe(false);
    expect(onChange).toHaveBeenLastCalledWith({ shared: true, rowIds: [11, 12] });
  });

  it('trùng tên: nothing preselects and the admin picks by hand', () => {
    const { onChange } = setup({
      fullName: 'Nguyễn Văn A',
      groups: [GROUP_A, group(3, 'Nguyễn Văn A', [31])],
    });
    fireEvent.click(sharedModeButton());
    expect(checkboxOf(/51C-1/).checked).toBe(false);
    expect(checkboxOf(/51C-3/).checked).toBe(false);

    fireEvent.click(checkboxOf(/51C-3/));
    expect(onChange).toHaveBeenLastCalledWith({ shared: true, rowIds: [31] });
  });

  it('one group toggle covers every snapshot row of that partner', () => {
    const { onChange } = setup({ fullName: '' });
    fireEvent.click(sharedModeButton());
    fireEvent.click(checkboxOf(/51C-2/));
    fireEvent.click(checkboxOf(/51C-1/));
    expect(onChange).toHaveBeenLastCalledWith({ shared: true, rowIds: [11, 12, 21] });

    fireEvent.click(checkboxOf(/51C-1/));
    expect(onChange).toHaveBeenLastCalledWith({ shared: true, rowIds: [21] });
  });

  it('"Lái xe thường" emits an empty replace set (unlink on save)', () => {
    const { onChange } = setup({ fullName: '', initialRowIds: [11, 12] });
    expect(checkboxOf(/51C-1/).checked).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: 'Lái xe thường' }));
    expect(onChange).toHaveBeenLastCalledWith({ shared: false, rowIds: [] });
  });

  it('a group already linked to ANOTHER account cannot be taken over from the form', () => {
    setup({ groups: [group(4, 'Lê Văn C', [41], 99)], currentUserId: 1 });
    fireEvent.click(sharedModeButton());
    expect(checkboxOf(/51C-4/).disabled).toBe(true);
    expect(screen.getByText(/đã gán cho Đã Gán/)).toBeTruthy();
  });
});
