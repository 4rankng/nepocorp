import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Role } from '@tingting/shared';
import {
  redactAdvanceSettlementForForwarder,
  redactLedgerRowForRole,
  redactTripExpenseForRole,
  redactTripForRole,
  redactTripsSummaryForRole,
} from '../lib/revenue-redaction';

describe('revenue-redaction helpers (NEPO-91)', () => {
  test('redactTripForRole strips all revenue, VAT, commission, and profit fields for OPS roles and keeps them for financial roles', () => {
    const sample = {
      id: 10,
      tripCode: 'TRP-010',
      totalCost: '2900000',
      tollsAddition: '500000',
      revenue: '5400000',
      revenueEmptyReturn: '5400000',
      revenueCombine: '0',
      revenueOriginal: '5000000',
      revenueOverriddenBy: 1,
      revenueOverriddenAt: '2026-12-11T00:00:00Z',
      customerCommission: '100000',
      vatRate: '0.08',
      grossProfit: '2100000',
    };

    for (const opsRole of [Role.DISPATCHER, Role.FORWARDER, Role.DRIVER, undefined]) {
      const redacted = redactTripForRole(sample, opsRole);
      assert.equal(redacted.id, 10);
      assert.equal(redacted.totalCost, '2900000');
      assert.equal(redacted.tollsAddition, '500000');
      for (const key of [
        'revenue',
        'revenueEmptyReturn',
        'revenueCombine',
        'revenueOriginal',
        'revenueOverriddenBy',
        'revenueOverriddenAt',
        'customerCommission',
        'vatRate',
        'grossProfit',
      ]) {
        assert.equal(key in redacted, false, `${key} must be omitted for role ${String(opsRole)}`);
      }
    }

    for (const finRole of [Role.ACCOUNTANT, Role.MANAGER, Role.ADMIN]) {
      const kept = redactTripForRole(sample, finRole);
      assert.equal(kept.revenue, '5400000');
      assert.equal(kept.grossProfit, '2100000');
      assert.equal(kept.vatRate, '0.08');
    }
  });

  test('redactTripsSummaryForRole strips totalRevenue only for non-financial roles', () => {
    const summary = { totalKm: 120, totalFuel: 45, totalRevenue: 15_000_000 };
    const opsSummary = redactTripsSummaryForRole(summary, Role.DISPATCHER);
    assert.equal('totalRevenue' in opsSummary, false);
    assert.equal(opsSummary.totalKm, 120);

    const acctSummary = redactTripsSummaryForRole(summary, Role.ACCOUNTANT);
    assert.equal(acctSummary.totalRevenue, 15_000_000);
  });

  test('redactTripExpenseForRole strips sellAmount, submittedSellAmount, and issuedDebitNoteNumber for OPS', () => {
    const exp = {
      id: 5,
      buyAmount: '400000',
      sellAmount: '432000',
      submittedSellAmount: '432000',
      issuedDebitNoteNumber: 'DN-2026-001',
    };
    const opsExp = redactTripExpenseForRole(exp, Role.FORWARDER);
    assert.equal(opsExp.buyAmount, '400000');
    assert.equal('sellAmount' in opsExp, false);
    assert.equal('submittedSellAmount' in opsExp, false);
    assert.equal('issuedDebitNoteNumber' in opsExp, false);

    const acctExp = redactTripExpenseForRole(exp, Role.ACCOUNTANT);
    assert.equal(acctExp.sellAmount, '432000');
    assert.equal(acctExp.issuedDebitNoteNumber, 'DN-2026-001');
  });

  test('redactLedgerRowForRole strips revenue, grossProfit, expenseRollup.sellTotal, and container expense sellAmount for OPS', () => {
    const row = {
      id: 1,
      revenue: '5000000',
      revenueEmptyReturn: '5000000',
      revenueCombine: '0',
      grossProfit: '2000000',
      totalCost: '3000000',
      expenseRollup: [{ expenseType: 'LIFTING', buyTotal: '300000', sellTotal: '350000' }],
      containers: [{
        id: 11,
        expenses: [{ id: 21, buyAmount: '300000', sellAmount: '350000' }],
      }],
    };
    const opsRow = redactLedgerRowForRole(row, Role.DISPATCHER);
    assert.equal('revenue' in opsRow, false);
    assert.equal('grossProfit' in opsRow, false);
    assert.equal(opsRow.totalCost, '3000000');
    assert.equal('sellTotal' in opsRow.expenseRollup[0], false);
    assert.equal(opsRow.expenseRollup[0].buyTotal, '300000');
    assert.equal('sellAmount' in opsRow.containers[0].expenses[0], false);
    assert.equal(opsRow.containers[0].expenses[0].buyAmount, '300000');

    const acctRow = redactLedgerRowForRole(row, Role.ACCOUNTANT);
    assert.equal(acctRow.revenue, '5000000');
    assert.equal(acctRow.expenseRollup[0].sellTotal, '350000');
    assert.equal(acctRow.containers[0].expenses[0].sellAmount, '350000');
  });

  test('redactAdvanceSettlementForForwarder strips sellAmount and submittedSellAmount from linkedExpenses and eligibleExpenses', () => {
    const settlement = {
      id: 7,
      code: 'HU-007',
      linkedExpenses: [
        { id: 1, buyAmount: '400000', sellAmount: '432000', submittedSellAmount: '432000' },
      ],
      eligibleExpenses: [
        { id: 2, buyAmount: '300000', sellAmount: '350000' },
      ],
    };
    const redacted = redactAdvanceSettlementForForwarder(settlement);
    assert.equal(redacted.linkedExpenses[0].buyAmount, '400000');
    assert.equal('sellAmount' in redacted.linkedExpenses[0], false);
    assert.equal('submittedSellAmount' in redacted.linkedExpenses[0], false);
    assert.equal(redacted.eligibleExpenses[0].buyAmount, '300000');
    assert.equal('sellAmount' in redacted.eligibleExpenses[0], false);
  });
});
