// NEPO-32 (id 625) — widget "Đơn hàng cần điều vận": tên khách hàng / lái xe /
// tuyến dài phải hiển thị TRỌN (wrap nhiều dòng), không dấu "…"; pill biển số
// giữ nguyên 1 dòng. Cặp với pages/dispatch-orders-no-truncate.test.ts (CSS contract).

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { formatDayMonth } from '../../../lib/date';
import { DispatchTripCard } from './DispatchTripCard';
import type { NormalizedTrip } from '../../../hooks/useTripQueries';
import { isToday, type ReassignState } from '../utils';

/**
 * "Hôm nay" của app là ngày NGHIỆP VỤ (Asia/Ho_Chi_Minh — businessDateKey ở
 * utils.ts), KHÔNG phải ngày địa phương của máy chạy test: từ 00:00 tới 01:00
 * GMT+7+1 hai ngày lệch nhau, và badge "Hôm nay" đỏ oan suốt giờ đầu mỗi ngày.
 */
function businessTodayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

afterEach(cleanup);

const LONG_CUSTOMER = 'CÔNG TY CỔ PHẦN THƯƠNG MẠI VÀ DỊCH VỤ VẬN TẢI ĐA QUỐC GIA HOA SEN VIỆT NAM';
const LONG_DRIVER = 'Trần Văn Minh Quang Bình Nguyên';
const ROUTE_FROM = 'Zaitoon tea, Trạm Thần, Phú Thọ, Vĩnh Yên';
const ROUTE_TO = 'Cảng Hải Phòng, Đình Vũ, Lê Lợi';
const PLATE = '15C-180.99';

const reassignState: ReassignState = {
  carrierType: 'OWN', truckId: '', driverId: '', externalCarrierId: '',
  externalPlateNumber: '', externalDriverName: '', externalDriverPhone: '',
  loading: false, error: '',
};

function renderCard(overrides: Partial<NormalizedTrip> = {}) {
  const trip = {
    id: 901,
    status: 'CREATED',
    departureDate: '2026-12-01',
    tripCode: 'TRP-202612-9001',
    customerName: LONG_CUSTOMER,
    customerReference: 'KH-0042',
    truckPlate: PLATE,
    driverName: LONG_DRIVER,
    routeName: `${ROUTE_FROM} → ${ROUTE_TO}`,
    ...overrides,
  } as unknown as NormalizedTrip;
  return render(
    <DispatchTripCard
      trip={trip}
      isEditing={false}
      reassignState={reassignState}
      setReassignState={() => {}}
      trucks={[]}
      drivers={[]}
      carrierCustomers={[]}
      onDispatch={() => {}}
      onOpenReassign={() => {}}
      onCloseReassign={() => {}}
      onReassign={() => {}}
      dispatching={false}
      actionLoadingId={null}
    />,
  );
}

it('renders long customer / driver / route names in full — zero ellipsis', () => {
  const { container } = renderCard();

  // getByText fail nếu markup cắt/biến đổi tên — tên phải TRỌN vẹn trong DOM.
  expect(screen.getByText(LONG_CUSTOMER)).toBeTruthy();
  expect(screen.getByText(LONG_DRIVER)).toBeTruthy();
  expect(screen.getByText(ROUTE_FROM)).toBeTruthy();
  expect(screen.getByText(ROUTE_TO)).toBeTruthy();

  // Không dấu "…" ở bất kỳ cell nào của widget.
  expect(container.textContent ?? '').not.toContain('…');

  // Pill biển số giữ plate nguyên vẹn — không tách, không cắt.
  expect(container.querySelector('.assign-card .ap')?.textContent).toBe(PLATE);
});

it('never names Mã KH on the UI — reference shows as Mã tham chiếu (NEPO-66)', () => {
  const { container } = renderCard();

  expect(screen.getByText(/Mã tham chiếu: KH-0042/)).toBeTruthy();
  // Frank 25/11: chuỗi "Mã KH" không được xuất hiện ở bất kỳ đâu trên web UI.
  expect(container.textContent ?? '').not.toContain('Mã KH');
});

it('keeps the NGÀY cell intact: badge Hôm nay + ngày đầy đủ', () => {
  const todayIso = businessTodayIso();
  const { container } = renderCard({ departureDate: todayIso });

  expect(screen.getByText('Hôm nay')).toBeTruthy();
  expect(container.querySelector('.o-date .day')?.textContent).toBe(formatDayMonth(todayIso));
});

it('business day is Asia/Ho_Chi_Minh — 00:30 GMT+8 on the 12th is still the 11th', () => {
  // 2026-12-11T16:30:00Z = 00:30 ngày 12/12 giờ Singapore (GMT+8), nhưng vẫn là 23:30 ngày 11/12 giờ Việt Nam (GMT+7).
  const justPastMidnightSingapore = new Date('2026-12-11T16:30:00Z');
  expect(isToday('2026-12-11', justPastMidnightSingapore)).toBe(true);
  expect(isToday('2026-12-12', justPastMidnightSingapore)).toBe(false);
  expect(businessTodayIso(justPastMidnightSingapore)).toBe('2026-12-11');
});
