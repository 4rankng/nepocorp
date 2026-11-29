/**
 * Thêm lô hàng dialog layout — QA report: dialog quá hẹp, mọi trường xếp một
 * cột nên thân dialog phải cuộn. Contract: dialog mở rộng 960px và form dùng
 * lưới 2 cột (grid CSS co-located trong ShipmentFormModal.css), để toàn bộ
 * form vừa viewport laptop 1440px không cần cuộn nội bộ.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Shipment } from '@tingting/shared';
import { ToastProvider } from '../../components/shared/Toast';
import ShipmentFormModal from './ShipmentFormModal';

function row(): Shipment {
  return {
    id: 4,
    shipmentCode: 'PTF26015',
    customerId: 42,
    customerName: 'HTX Chè N Tân',
    customerShortName: 'CNT',
    flowType: 'XUAT',
    shippingLine: 'MSC',
    bookingNo: null,
    blNo: null,
    vesselVoyage: null,
    pol: null,
    pod: null,
    etd: null,
    eta: null,
    cutoffDate: null,
    containerSeals: null,
    customsDeclarationNo: null,
    customsDeclarationDate: null,
    notes: null,
    createdAt: '2026-11-23T00:00:00.000Z',
    updatedAt: '2026-11-23T00:00:00.000Z',
    deletedAt: null,
  } as Shipment;
}

vi.mock('../../hooks/useTripOptions', () => ({
  useTripOptions: () => ({ customers: [], loading: false }),
}));

vi.mock('../../hooks/useShipmentQueries', () => ({
  useCreateShipment: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useUpdateShipment: () => ({ isPending: false, mutateAsync: vi.fn() }),
}));

afterEach(cleanup);

describe('NEPO-78 user-set Mã lô', () => {
  it('offers the Mã lô input when creating', () => {
    render(
      <ToastProvider>
        <ShipmentFormModal isOpen onClose={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByLabelText('Mã lô')).toBeTruthy();
  });

  it('prefills the current code when editing', () => {
    render(
      <ToastProvider>
        <ShipmentFormModal isOpen onClose={vi.fn()} shipment={row()} />
      </ToastProvider>,
    );
    expect((screen.getByLabelText('Mã lô') as HTMLInputElement).value).toBe('PTF26015');
  });
});

describe('ShipmentFormModal layout', () => {
  it('opens wide (960px) so the 2-column grid fits without scrolling', () => {
    render(
      <ToastProvider>
        <ShipmentFormModal isOpen onClose={vi.fn()} />
      </ToastProvider>,
    );
    expect(screen.getByText('Thêm lô hàng')).toBeTruthy();
    const dialog = document.querySelector('.modal__content') as HTMLElement | null;
    expect(dialog).toBeTruthy();
    expect(dialog!.style.getPropertyValue('--modal-max-w')).toBe('960px');
    // Field pairs: customer/flowType, hãng tàu/tàu, booking/BL, POL/POD, tờ khai.
    const grids = document.querySelectorAll('.shipment-form__grid');
    expect(grids.length).toBeGreaterThanOrEqual(5);
  });
});
