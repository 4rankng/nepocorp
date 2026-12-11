/**
 * NEPO-63 (QA 3b fail, build eb668fd 24/11) — GET /api/shipments/:id must not
 * hand the per-lô Báo nợ to roles outside the billing-documents policy:
 * Giao nhận (FORWARDER) gets billingDocuments: [] from the server itself (not
 * just a UI hide) while Kế toán still sees the full embedded list (3a kept).
 * r4 (QA 14:47 24/11): GET /:id/costs/register likewise strips the per-row
 * billing status ('Chưa lên/Đã lên Báo nợ') to null for those roles.
 *
 * Integration-tier: needs the local dev Postgres (docker, :5440).
 */
import assert from 'node:assert/strict';
import { inArray } from 'drizzle-orm';
import { LotFeeStatus, Role } from '@tingting/shared';
import { db, client } from '../db';
import * as s from '../db/schema';
import { getLotCostRegister, getShipmentDetail } from '../services/shipment.service';
import { disconnectRedis } from '../lib/redis';
import { describe, test, after, before } from './payment-ledger-test-utils';

const customerIds: number[] = [];
const shipmentIds: number[] = [];
const billingDocIds: number[] = [];
const shipmentCostIds: number[] = [];
let costOnNoteId = 0;     // CUSTOMER row on debit note → hidden from OPS, ON_DEBIT_NOTE for accounting
let costPendingId = 0;    // CUSTOMER row pending → hidden from OPS, PENDING for accounting
let supplierCostId = 0;   // SUPPLIER row → stays visible to OPS (with null billing status)

describe('shipment detail & register strip Báo nợ, revenue, and profit for OPS (NEPO-63 / NEPO-91)', () => {
  before(async () => {
    const suffix = `fwd63${Date.now()}`;
    const [customer] = await db.insert(s.customers)
      .values({ name: `Forwarder scoping customer ${suffix}` })
      .returning();
    customerIds.push(customer.id);

    const [shipment] = await db.insert(s.shipments)
      .values({
        shipmentCode: `FWD63${String(Date.now()).slice(-6)}`,
        customerId: customer.id,
        cutoffDate: '2026-11-20',
      })
      .returning();
    shipmentIds.push(shipment.id);

    const [doc] = await db.insert(s.billingDocuments)
      .values({
        type: 'DEBIT_NOTE',
        entityType: 'CUSTOMER',
        entityId: customer.id,
        entityName: customer.name,
        shipmentId: shipment.id,
        documentNumber: `DNFWD63${String(Date.now()).slice(-6)}`,
        rangeFrom: '2026-11-01',
        rangeTo: '2026-11-30',
        totalInclVat: '12345000',
      })
      .returning({ id: s.billingDocuments.id });
    billingDocIds.push(doc.id);

    // Seed both CUSTOMER (Thu khách) and SUPPLIER (Trả NCC) rows: OPS must see
    // only SUPPLIER rows (with status=null) and zero revenue/profit; ACCOUNTANT
    // keeps all rows, collect totals, profit summary, and billing status.
    const costs = await db.insert(s.shipmentCosts).values([
      { shipmentId: shipment.id, costType: 'DOCUMENT_SERVICE', direction: 'CUSTOMER', description: 'Phí chứng từ B/L và C/O', amount: '1200000', incurredDate: '2026-11-18' },
      { shipmentId: shipment.id, costType: 'OTHER', direction: 'CUSTOMER', description: 'Phí chờ tại cảng Hải Phòng (2 ngày)', amount: '3500000', incurredDate: '2026-11-18' },
      { shipmentId: shipment.id, costType: 'CUSTOMS_SERVICE', direction: 'SUPPLIER', description: 'Chi hộ hải quan trả NCC', amount: '400000', incurredDate: '2026-11-18' },
    ]).returning({ id: s.shipmentCosts.id });
    costOnNoteId = costs[0].id;
    costPendingId = costs[1].id;
    supplierCostId = costs[2].id;
    shipmentCostIds.push(...costs.map((c) => c.id));

    await db.insert(s.billingDocumentLines).values({
      documentId: doc.id,
      sourceType: 'SHIPMENT_COST',
      sourceId: costOnNoteId,
      lineType: 'SERVICE_FEE',
      typeLabel: 'Phí DV Chứng từ',
      unit: 'lần',
      description: 'Phí chứng từ (đã lên báo nợ chính)',
      baseAmount: '1200000',
      sortOrder: 0,
    });
  });

  after(async () => {
    if (billingDocIds.length) {
      await db.delete(s.billingDocumentLines).where(inArray(s.billingDocumentLines.documentId, billingDocIds));
      await db.delete(s.billingDocuments).where(inArray(s.billingDocuments.id, billingDocIds));
    }
    if (shipmentCostIds.length) await db.delete(s.shipmentCosts).where(inArray(s.shipmentCosts.id, shipmentCostIds));
    if (shipmentIds.length) await db.delete(s.shipments).where(inArray(s.shipments.id, shipmentIds));
    if (customerIds.length) await db.delete(s.customers).where(inArray(s.customers.id, customerIds));
    await disconnectRedis();
    await client.end();
  });

  test('FORWARDER payload carries no Báo nợ, no CUSTOMER rows, and no profit (keeps SUPPLIER + costSummary)', async () => {
    const detail = await getShipmentDetail(shipmentIds[0], Role.FORWARDER);
    assert.equal(detail.id, shipmentIds[0]);
    assert.equal(detail.billingDocuments.length, 0);
    assert.equal('profit' in detail, false, 'profit must be omitted for FORWARDER');
    assert.equal(detail.costSummary?.payTotal, 400_000);
    assert.equal(detail.costs.length, 1);
    assert.equal(detail.costs[0].id, supplierCostId);
    assert.equal(detail.costs[0].direction, 'SUPPLIER');
  });

  test('DISPATCHER is denied revenue/profit/Báo nợ too — deny-by-default outside financial roles', async () => {
    const detail = await getShipmentDetail(shipmentIds[0], Role.DISPATCHER);
    assert.equal(detail.billingDocuments.length, 0);
    assert.equal('profit' in detail, false, 'profit must be omitted for DISPATCHER');
    assert.equal(detail.costs.every((c) => c.direction === 'SUPPLIER'), true);
  });

  test('ACCOUNTANT still sees embedded notes, CUSTOMER rows, and full profit summary', async () => {
    const detail = await getShipmentDetail(shipmentIds[0], Role.ACCOUNTANT);
    assert.equal(detail.billingDocuments.length, 1);
    assert.equal(detail.billingDocuments[0].totalInclVat, 12345000);
    assert.ok(detail.profit, 'ACCOUNTANT keeps profit summary');
    assert.equal(detail.profit.revenueInclVat, 12_345_000);
    assert.equal(detail.profit.collectTotal, 4_700_000);
    assert.equal(detail.profit.payTotal, 400_000);
    assert.equal(detail.costs.length, 3);
  });

  test('FORWARDER register excludes CUSTOMER rows, omits collect totals, and nulls billing status', async () => {
    const register = await getLotCostRegister(shipmentIds[0], Role.FORWARDER);
    const rows = register.groups.flatMap((g) => g.rows);
    assert.equal(rows.length, 1, 'only SUPPLIER cost rows stay visible to FORWARDER');
    assert.equal(rows[0].id, supplierCostId);
    assert.equal(rows[0].direction, 'SUPPLIER');
    assert.equal(rows[0].status, null);
    assert.equal('collect' in register.totals, false, 'totals.collect omitted for FORWARDER');
    assert.equal(register.totals.pay, 400_000);
    for (const g of register.groups) {
      assert.equal('collectTotal' in g, false, 'group.collectTotal omitted for FORWARDER');
    }
  });

  test('deny-by-default: no role (internal callers) gets no CUSTOMER rows, collect totals, or billing status', async () => {
    const register = await getLotCostRegister(shipmentIds[0]);
    const rows = register.groups.flatMap((g) => g.rows);
    assert.equal(rows.every((r) => r.direction === 'SUPPLIER' && r.status === null), true);
    assert.equal('collect' in register.totals, false);
  });

  test('ACCOUNTANT keeps all rows, collect totals, and derived status vocabulary', async () => {
    const register = await getLotCostRegister(shipmentIds[0], Role.ACCOUNTANT);
    const rows = register.groups.flatMap((g) => g.rows);
    assert.equal(rows.length, 3);
    assert.equal(register.totals.collect, 4_700_000);
    assert.equal(register.totals.pay, 400_000);
    assert.equal(rows.find((r) => r.id === costOnNoteId)?.status, LotFeeStatus.ON_DEBIT_NOTE);
    assert.equal(rows.find((r) => r.id === costPendingId)?.status, LotFeeStatus.PENDING);
    assert.equal(rows.find((r) => r.id === supplierCostId)?.status, LotFeeStatus.PENDING);
  });
});
