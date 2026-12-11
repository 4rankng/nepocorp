import { test, describe } from 'node:test';
import assert from 'node:assert';
import { computeTripTotals } from './tripTotals';
import {
  computeRecordedTripRevenue,
  computeTripCost,
  provisionalProfitWindow,
  sumProvisionalGrossProfit,
} from './provisionalProfit';

const december = { from: '2026-12-01', to: '2026-12-11' };

describe('lợi nhuận gộp tạm tính của 1 chuyến có doanh thu + chi phí biết trước', () => {
  test('xe nhà không VAT: doanh thu − tổng chi phí', () => {
    assert.deepEqual(sumProvisionalGrossProfit([
      { departureDate: '2026-12-05', status: 'COMPLETED', revenue: '10000000', vatRate: '0.000', totalCost: '4000000' },
    ], december), { window: december, revenue: 10_000_000, costs: 4_000_000, profit: 6_000_000, tripCount: 1 });
  });

  test('xe nhà có VAT 8% + hoa hồng: tính trên cước chưa VAT trừ hoa hồng', () => {
    const trip = { revenue: '10800000', vatRate: '0.080', customerCommission: '200000' };
    assert.equal(computeRecordedTripRevenue(trip), 9_800_000);
  });

  test('xe ngoài: chi phí là cước thuê xe ngoài chưa VAT, không lấy total_cost', () => {
    assert.equal(computeTripCost({
      carrierType: 'EXTERNAL', externalFreightCost: '3240000', totalCost: '3240000', vatRate: '0.080',
    }), 3_000_000);
  });

  test('chưa nhập doanh thu: chi phí đã ghi thành số âm', () => {
    assert.equal(sumProvisionalGrossProfit([
      { departureDate: '2026-12-05', status: 'IN_TRANSIT', revenue: null, vatRate: '0', totalCost: '1500000' },
    ], december).profit, -1_500_000);
  });

  test('không có số liệu gì: 0', () => {
    assert.equal(sumProvisionalGrossProfit([
      { departureDate: '2026-12-05', status: 'CREATED', revenue: null, vatRate: null, totalCost: null },
    ], december).profit, 0);
  });

  test('trùng công thức lợi nhuận gộp đã ghi của chuyến (computeTripTotals.grossProfit)', () => {
    const base = {
      legs: [], fuelMode: 'FLAT_RATE' as const, fuelLitersOverride: 50, fuelSupplementLiters: 0,
      fuelLoadedNorm: 0, fuelEmptyNorm: 0, fuelPerTripSupplement: 0, fuelUnitPrice: 20_000,
      isMountainRoute: false, mountainFixedAllowance: null, roadAllowanceBase: 800_000,
      tollsDiscount: 0, tollsAddition: 0, tollsStations: 0, tollPerStation: 0,
      hasReturnCargo: false, returnCargoBonus: 0, driverSalary: 500_000,
      twoPointDeliveryBonus: 0, vehicleShiftAllowance: 0,
      revenue: 10_800_000, vatRate: 0.08, customerCommission: 200_000,
    };
    const own = computeTripTotals(base);
    assert.equal(
      computeRecordedTripRevenue(base) - computeTripCost({ ...base, carrierType: 'OWN', totalCost: own.totalCost }),
      own.grossProfit,
    );

    const external = computeTripTotals({ ...base, carrierType: 'EXTERNAL', externalFreightCost: 3_240_000 });
    assert.equal(
      computeRecordedTripRevenue(base) - computeTripCost({
        ...base, carrierType: 'EXTERNAL', externalFreightCost: 3_240_000, totalCost: external.totalCost,
      }),
      external.grossProfit,
    );
  });
});

describe('provisionalProfitWindow — từ đầu tháng đến hiện tại', () => {
  test('tháng hiện tại: mùng 1 đến hôm nay', () => {
    assert.deepEqual(provisionalProfitWindow(12, 2026, '2026-12-11'), { from: '2026-12-01', to: '2026-12-11' });
  });

  test('mùng 1: cửa sổ đúng một ngày', () => {
    assert.deepEqual(provisionalProfitWindow(12, 2026, '2026-12-01'), { from: '2026-12-01', to: '2026-12-01' });
  });

  test('tháng đã qua: cả tháng, "hiện tại" không cắt ngắn', () => {
    assert.deepEqual(provisionalProfitWindow(11, 2026, '2026-12-11'), { from: '2026-11-01', to: '2026-11-30' });
  });

  test('ngày cuối tháng đủ 28/29/30/31', () => {
    assert.equal(provisionalProfitWindow(2, 2028, '2028-03-01')?.to, '2028-02-29');
    assert.equal(provisionalProfitWindow(2, 2027, '2027-03-01')?.to, '2027-02-28');
    assert.equal(provisionalProfitWindow(4, 2027, '2027-05-02')?.to, '2027-04-30');
    assert.equal(provisionalProfitWindow(12, 2026, '2027-01-05')?.to, '2026-12-31');
  });

  test('tháng tương lai: chưa có cửa sổ', () => {
    assert.equal(provisionalProfitWindow(1, 2027, '2026-12-11'), null);
    assert.equal(provisionalProfitWindow(12, 2027, '2026-12-11'), null);
  });

  test('ngày cuối tháng nhuận không lệch ngày', () => {
    assert.deepEqual(provisionalProfitWindow(2, 2028, '2028-02-29'), { from: '2028-02-01', to: '2028-02-29' });
  });
});

describe('sumProvisionalGrossProfit — tổng tháng theo ngày chuyến', () => {
  const trip = (departureDate: string, status: string, profit: number) => ({
    departureDate,
    status,
    revenue: String(profit),
    vatRate: '0',
    carrierType: 'OWN',
    totalCost: '0',
  });

  test('cộng đúng các chuyến chưa hủy có ngày khởi hành trong cửa sổ', () => {
    const summary = sumProvisionalGrossProfit([
      trip('2026-12-01', 'COMPLETED', 1_000_000),
      trip('2026-12-05', 'IN_TRANSIT', 2_000_000),
      trip('2026-12-11', 'CREATED', 400_000),
      trip('2026-12-12', 'COMPLETED', 9_000_000),      // sau hôm nay
      trip('2026-11-30', 'COMPLETED', 5_000_000),      // tháng trước
      trip('2026-12-03', 'CANCELED', 7_000_000),       // đã hủy
    ], december);

    assert.deepEqual(summary, {
      window: december,
      revenue: 3_400_000,
      costs: 0,
      profit: 3_400_000,
      tripCount: 3,
    });
  });

  test('chuyến trải ngang tháng chỉ về tháng chứa ngày khởi hành — không đếm đôi, không sót', () => {
    // Khởi hành 30/11, kết thúc 02/12: thuộc tháng 11.
    const crossingIn = trip('2026-11-30', 'COMPLETED', 5_000_000);
    // Khởi hành 09/12, kết thúc 03/01 năm sau: thuộc tháng 12.
    const crossingOut = trip('2026-12-09', 'IN_TRANSIT', 2_000_000);

    const november = sumProvisionalGrossProfit(
      [crossingIn, crossingOut], provisionalProfitWindow(11, 2026, '2026-12-11'));
    const decemberTotal = sumProvisionalGrossProfit(
      [crossingIn, crossingOut], provisionalProfitWindow(12, 2026, '2026-12-11'));

    assert.equal(november.profit, 5_000_000);
    assert.equal(november.tripCount, 1);
    assert.equal(decemberTotal.profit, 2_000_000);
    assert.equal(decemberTotal.tripCount, 1);
    assert.equal(november.profit + decemberTotal.profit, 7_000_000, 'mỗi chuyến đích thị đếm một lần');
  });

  test('doanh thu và chi phí cộng riêng, lợi nhuận = doanh thu − chi phí', () => {
    const summary = sumProvisionalGrossProfit([
      { departureDate: '2026-12-02', status: 'COMPLETED', revenue: '10800000', vatRate: '0.080', customerCommission: '200000', carrierType: 'OWN', totalCost: '4000000' },
      { departureDate: '2026-12-03', status: 'COMPLETED', revenue: '5400000', vatRate: '0.080', carrierType: 'EXTERNAL', externalFreightCost: '3240000', totalCost: '3240000' },
    ], december);

    assert.deepEqual(summary, {
      window: december,
      revenue: 14_800_000,
      costs: 7_000_000,
      profit: 7_800_000,
      tripCount: 2,
    });
  });

  test('cửa sổ rỗng (tháng tương lai): tất cả bằng 0', () => {
    assert.deepEqual(sumProvisionalGrossProfit([trip('2027-01-05', 'COMPLETED', 9_000_000)], null), {
      window: null,
      revenue: 0,
      costs: 0,
      profit: 0,
      tripCount: 0,
    });
  });
});
