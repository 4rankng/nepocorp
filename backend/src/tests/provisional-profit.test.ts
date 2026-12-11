/**
 * Lợi nhuận gộp tạm tính — tổng từ đầu tháng đến hiện tại trên màn Tổng quan.
 *
 * The total is the per-trip figure the trip pages already show (doanh thu ghi
 * nhận − chi phí của chuyến) summed over every non-canceled trip by departure
 * date, finalized or not. Pinned here:
 *
 *   - a trip with known revenue + costs lands in the total with the exact
 *     expected figures; canceled, deleted, future and previous-month trips do
 *     not;
 *   - a trip that straddles a month boundary belongs to the month it departed
 *     in — counted once, never dropped;
 *   - the dashboard payload carries the same total the service computes;
 *   - the endpoint that carries it stays behind the financial gate: DRIVER
 *     (the role of a lái xe chung xe account) and FORWARDER are refused.
 *
 * Integration-tier: needs the local dev Postgres + Redis. The dev DB carries
 * real trips, so every assertion is "baseline + seeded delta".
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'net';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { and, eq, inArray } from 'drizzle-orm';
import { Role, TripStatus, type ProvisionalGrossProfitSummary } from '@tingting/shared';
import { db, client } from '../db';
import * as s from '../db/schema';
import { config } from '../config';
import { initEnforcer } from '../casbin/enforcer';
import { cacheInvalidatePattern, disconnectRedis } from '../lib/redis';
import { authMiddleware } from '../middleware/auth';
import { casbinAuthz } from '../middleware/casbin';
import { globalErrorHandler } from '../middleware/errorHandler';
import financialRoutes from '../routes/financial';
import { getDashboardStats } from '../services/dashboard-stats.service';
import { getProvisionalGrossProfitSummary } from '../services/provisional-profit.service';

const app = express();
app.use(express.json());
// Same mount as index.ts for the dashboard report: the financial Casbin gate.
app.use('/api', authMiddleware, casbinAuthz('financial'), financialRoutes);
app.use(globalErrorHandler);

const TODAY = '2026-12-11';
const SUFFIX = `prov${Date.now()}${Math.floor(Math.random() * 1000)}`;
const ids = { customer: 0, trips: [] as number[] };
let server: http.Server;
let baseUrl = '';
/** Captured before the seeded trips exist. */
let baseline: {
  december: ProvisionalGrossProfitSummary;
  november: ProvisionalGrossProfitSummary;
  firstDay: ProvisionalGrossProfitSummary;
};

async function get(path: string, token: string) {
  const res = await fetch(`${baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

before(async () => {
  await initEnforcer();
  await new Promise<void>((resolve) => {
    server = http.createServer(app);
    server.listen(0, () => {
      baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;
      resolve();
    });
  });

  baseline = {
    december: await getProvisionalGrossProfitSummary(12, 2026, TODAY),
    november: await getProvisionalGrossProfitSummary(11, 2026, TODAY),
    firstDay: await getProvisionalGrossProfitSummary(12, 2026, '2026-12-01'),
  };

  const [customer] = await db.insert(s.customers).values({ name: `KH LN tạm tính ${SUFFIX}` }).returning();
  ids.customer = customer.id;

  const trips = await db.insert(s.trips).values([
    // Doanh thu 10.800.000 gồm VAT 8% → 10.000.000, trừ hoa hồng 200.000 → 9.800.000; chi phí 4.000.000.
    { tripCode: `${SUFFIX}-A`, customerId: customer.id, departureDate: '2026-12-05', status: TripStatus.COMPLETED, carrierType: 'OWN', revenue: '10800000', vatRate: '0.080', customerCommission: '200000', totalCost: '4000000', completedAt: new Date('2026-12-07T08:00:00Z') },
    // Xe ngoài: cước thu 5.400.000 → 5.000.000; cước thuê 3.240.000 → 3.000.000. Đang chạy, chưa chốt.
    { tripCode: `${SUFFIX}-B`, customerId: customer.id, departureDate: '2026-12-10', status: TripStatus.IN_TRANSIT, carrierType: 'EXTERNAL', revenue: '5400000', vatRate: '0.080', customerCommission: '0', totalCost: '3240000', externalFreightCost: '3240000' },
    // Đã hủy → không có số.
    { tripCode: `${SUFFIX}-C`, customerId: customer.id, departureDate: '2026-12-03', status: TripStatus.CANCELED, carrierType: 'OWN', revenue: '9000000', vatRate: '0', customerCommission: '0', totalCost: '1000000' },
    // Đã xóa → không có số.
    { tripCode: `${SUFFIX}-D`, customerId: customer.id, departureDate: '2026-12-03', status: TripStatus.COMPLETED, carrierType: 'OWN', revenue: '9000000', vatRate: '0', customerCommission: '0', totalCost: '1000000', deletedAt: new Date() },
    // Khởi hành sau hôm nay → chưa tới "hiện tại".
    { tripCode: `${SUFFIX}-E`, customerId: customer.id, departureDate: '2026-12-20', status: TripStatus.CREATED, carrierType: 'OWN', revenue: '8000000', vatRate: '0', customerCommission: '0', totalCost: '2000000' },
    // Trải ngang vào tháng: khởi hành 28/11, kết thúc 02/12 → thuộc tháng 11.
    { tripCode: `${SUFFIX}-F`, customerId: customer.id, departureDate: '2026-11-28', status: TripStatus.COMPLETED, carrierType: 'OWN', revenue: '7000000', vatRate: '0', customerCommission: '0', totalCost: '3000000', completedAt: new Date('2026-12-02T08:00:00Z') },
    // Trải ngang sang tháng sau: khởi hành 09/12, vẫn đang chạy → đã thuộc tháng 12.
    { tripCode: `${SUFFIX}-G`, customerId: customer.id, departureDate: '2026-12-09', status: TripStatus.IN_TRANSIT, carrierType: 'OWN', revenue: '6000000', vatRate: '0', customerCommission: '0', totalCost: '2500000' },
  ]).returning({ id: s.trips.id });
  ids.trips = trips.map(t => t.id);
});

after(async () => {
  server?.close();
  if (ids.trips.length) await db.delete(s.trips).where(inArray(s.trips.id, ids.trips));
  if (ids.customer) await db.delete(s.customers).where(eq(s.customers.id, ids.customer));
  await cacheInvalidatePattern('reports:dashboard:*');
  await disconnectRedis();
  await client.end();
});

describe('tổng lợi nhuận gộp tạm tính từ đầu tháng đến hiện tại', () => {
  test('tháng hiện tại: đúng các chuyến có ngày khởi hành từ mùng 1 đến hôm nay', async () => {
    const december = await getProvisionalGrossProfitSummary(12, 2026, TODAY);
    // A + B + G: doanh thu 9.800.000 + 5.000.000 + 6.000.000; chi phí 4.000.000 + 3.000.000 + 2.500.000.
    // C (hủy), D (xóa), E (sau hôm nay), F (tháng trước) không đóng góp.
    assert.deepEqual(december.window, { from: '2026-12-01', to: TODAY });
    assert.equal(december.revenue - baseline.december.revenue, 20_800_000);
    assert.equal(december.costs - baseline.december.costs, 9_500_000);
    assert.equal(december.profit - baseline.december.profit, 11_300_000);
    assert.equal(december.tripCount - baseline.december.tripCount, 3);
    assert.equal(december.profit, december.revenue - december.costs);
  });

  test('tháng đã qua: cả tháng; chuyến trải ngang vào tháng này vẫn về tháng nó khởi hành', async () => {
    const november = await getProvisionalGrossProfitSummary(11, 2026, TODAY);
    // Chỉ F: 7.000.000 − 3.000.000.
    assert.deepEqual(november.window, { from: '2026-11-01', to: '2026-11-30' });
    assert.equal(november.profit - baseline.november.profit, 4_000_000);
    assert.equal(november.tripCount - baseline.november.tripCount, 1);

    const december = await getProvisionalGrossProfitSummary(12, 2026, TODAY);
    const countedTwiceOrDropped = (november.profit - baseline.november.profit) + (december.profit - baseline.december.profit);
    assert.equal(countedTwiceOrDropped, 4_000_000 + 11_300_000, 'mỗi chuyến đích thị đếm một lần');
  });

  test('mùng 1: chưa có chuyến nào của bộ dữ liệu này', async () => {
    const firstDay = await getProvisionalGrossProfitSummary(12, 2026, '2026-12-01');
    assert.deepEqual(firstDay.window, { from: '2026-12-01', to: '2026-12-01' });
    assert.equal(firstDay.tripCount, baseline.firstDay.tripCount);
    assert.equal(firstDay.profit, baseline.firstDay.profit);
  });

  test('tháng tương lai: chưa có cửa sổ, tất cả bằng 0', async () => {
    assert.deepEqual(await getProvisionalGrossProfitSummary(1, 2027, TODAY), {
      window: null, revenue: 0, costs: 0, profit: 0, tripCount: 0,
    });
  });

  test('dashboard payload mang đúng tổng mà service tính', async () => {
    await cacheInvalidatePattern('reports:dashboard:*');
    for (const [month, year] of [[11, 2026], [12, 2026], [1, 2027]] as const) {
      const stats = await getDashboardStats(month, year);
      assert.deepEqual(stats.provisionalGrossProfit, await getProvisionalGrossProfitSummary(month, year));
    }
  });
});

describe('phân quyền: lợi nhuận gộp tạm tính đứng sau cổng financial', () => {
  test('DRIVER (vai trò của tài khoản lái xe chung xe) và FORWARDER bị từ chối', async () => {
    for (const role of [Role.DRIVER, Role.FORWARDER]) {
      const token = jwt.sign({ id: 0, role, username: `${role.toLowerCase()}-probe` }, config.jwtSecret, { expiresIn: '1h' });
      const res = await get('/api/reports/dashboard?month=11&year=2026', token);
      assert.equal(res.status, 403, `${role} không được đọc /reports/dashboard`);
      assert.equal(res.data.provisionalGrossProfit, undefined);
    }
  });

  test('ADMIN nhận tổng lợi nhuận gộp tạm tính qua HTTP', async () => {
    let [admin] = await db.select().from(s.users)
      .where(and(eq(s.users.username, 'admin'), eq(s.users.role, Role.ADMIN)))
      .limit(1);
    let createdAdmin = false;
    if (!admin) {
      [admin] = await db.insert(s.users).values({
        username: 'admin', passwordHash: await bcrypt.hash('admin123', 10), role: Role.ADMIN,
      }).returning();
      createdAdmin = true;
    }
    try {
      const token = jwt.sign({ id: admin.id, role: admin.role, username: admin.username }, config.jwtSecret, { expiresIn: '1h' });
      const res = await get('/api/reports/dashboard?month=11&year=2026', token);
      assert.equal(res.status, 200);
      assert.deepEqual(res.data.provisionalGrossProfit, await getProvisionalGrossProfitSummary(11, 2026));
      assert.equal(typeof res.data.provisionalGrossProfit.profit, 'number');
    } finally {
      if (createdAdmin) await db.delete(s.users).where(eq(s.users.id, admin.id));
    }
  });
});
