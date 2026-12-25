import { describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { computeFinancialBreakdown } from '../../src/services/rental-financial-breakdown.js';
import { rulingSplit } from '../../src/services/rental-pricing.js';
import type { IRentalOrder } from '../../src/models/rental-order.model.js';

const baseOrder: IRentalOrder = {
  _id: new Types.ObjectId(),
  code: 'RO261118A1B2C3',
  renterId: new Types.ObjectId(),
  ownerId: new Types.ObjectId(),
  toyId: new Types.ObjectId(),
  period: { startDate: new Date('2026-11-20'), endDate: new Date('2026-11-25') },
  pricing: {
    days: 6,
    dailyRate: 50000,
    rentalFee: 300000,
    depositAmount: 500000,
    platformFeeRate: 0.1,
    platformFee: 30000,
    totalPayable: 800000,
  },
  status: 'PENDING',
  createdAt: new Date(),
  updatedAt: new Date(),
};

const completedOrder: IRentalOrder = {
  ...baseOrder,
  status: 'COMPLETED',
  settlement: { result: 'GOOD', settledAt: new Date('2026-11-26') },
};

describe('computeFinancialBreakdown', () => {
  describe('COMPLETED state', () => {
    it('computes correct settlement breakdown for renter when completed without late fee', () => {
      const res = computeFinancialBreakdown(completedOrder, 'renter');
      expect(res.role).toBe('renter');
      expect(res.currency).toBe('VND');
      expect(res.isEstimated).toBe(false);
      expect(res.settlementStatus).toBe('SETTLED');
      expect(res.items.rentalFee).toBe(300000);
      expect(res.items.depositPaid).toBe(500000);
      expect(res.items.lateFee).toBe(0);
      expect(res.items.depositRefunded).toBe(500000);
      expect(res.items.totalActualCost).toBe(300000);
      expect(res.summary.status).toBe('SETTLED');
      expect(res.summary.description).toBeTruthy();
    });

    it('computes owner earnings with platform fee deduction when completed without late fee', () => {
      const res = computeFinancialBreakdown(completedOrder, 'owner');
      expect(res.role).toBe('owner');
      expect(res.currency).toBe('VND');
      expect(res.isEstimated).toBe(false);
      expect(res.payoutStatus).toBe('PAID_OUT');
      expect(res.items.grossRentalFee).toBe(300000);
      expect(res.items.platformFeeRate).toBe(0.1);
      expect(res.items.platformFee).toBe(30000);
      expect(res.items.lateCompensation).toBe(0);
      expect(res.items.netEarnings).toBe(270000);
      expect(res.summary.status).toBe('PAID_OUT');
      expect(res.summary.description).toBeTruthy();
    });

    it('accounts for late fee and late compensation on completed order', () => {
      const completedWithLate: IRentalOrder = {
        ...completedOrder,
        returnInfo: {
          requestedAt: new Date('2026-11-26T10:00:00.000Z'),
          lateDays: 1,
          lateFee: 50000,
          photos: [],
        },
      };

      const renterRes = computeFinancialBreakdown(completedWithLate, 'renter');
      expect(renterRes.items.lateFee).toBe(50000);
      expect(renterRes.items.depositRefunded).toBe(450000);
      expect(renterRes.items.totalActualCost).toBe(350000);

      const ownerRes = computeFinancialBreakdown(completedWithLate, 'owner');
      expect(ownerRes.items.lateCompensation).toBe(50000);
      expect(ownerRes.items.netEarnings).toBe(320000); // 300000 - 30000 + 50000
    });
  });

  describe('DISPUTING state', () => {
    const disputedOrder: IRentalOrder = {
      ...baseOrder,
      status: 'DISPUTING',
    };

    it('freezes deposit with 0 refund and flags isEstimated for renter', () => {
      const renterRes = computeFinancialBreakdown(disputedOrder, 'renter');
      expect(renterRes.role).toBe('renter');
      expect(renterRes.settlementStatus).toBe('DISPUTED');
      expect(renterRes.isEstimated).toBe(true);
      expect(renterRes.items.depositPaid).toBe(500000);
      expect(renterRes.items.depositRefunded).toBe(0);
      expect(renterRes.items.totalActualCost).toBe(300000);
      expect(renterRes.summary.status).toBe('DISPUTED');
      expect(renterRes.summary.description.toLowerCase()).toContain('khiếu nại');
    });

    it('freezes netEarnings at 0 and flags isEstimated for owner', () => {
      const ownerRes = computeFinancialBreakdown(disputedOrder, 'owner');
      expect(ownerRes.role).toBe('owner');
      expect(ownerRes.payoutStatus).toBe('DISPUTED');
      expect(ownerRes.isEstimated).toBe(true);
      expect(ownerRes.items.grossRentalFee).toBe(300000);
      expect(ownerRes.items.netEarnings).toBe(0);
      expect(ownerRes.summary.status).toBe('DISPUTED');
      expect(ownerRes.summary.description.toLowerCase()).toContain('khiếu nại');
    });
  });

  describe('RETURNING state with late days', () => {
    const lateOrder: IRentalOrder = {
      ...baseOrder,
      status: 'RETURNING',
      returnInfo: {
        requestedAt: new Date(),
        lateDays: 2,
        lateFee: 100000,
        photos: [],
      },
    };

    it('deducts late fee from estimated refund for renter', () => {
      const renterRes = computeFinancialBreakdown(lateOrder, 'renter');
      expect(renterRes.settlementStatus).toBe('HELD_IN_ESCROW');
      expect(renterRes.isEstimated).toBe(true);
      expect(renterRes.items.lateFee).toBe(100000);
      expect(renterRes.items.depositRefunded).toBe(400000);
      expect(renterRes.items.totalActualCost).toBe(400000);
    });

    it('includes late compensation in estimated net earnings for owner', () => {
      const ownerRes = computeFinancialBreakdown(lateOrder, 'owner');
      expect(ownerRes.payoutStatus).toBe('ESCROW_HELD');
      expect(ownerRes.isEstimated).toBe(true);
      expect(ownerRes.items.lateCompensation).toBe(100000);
      expect(ownerRes.items.netEarnings).toBe(370000); // 300000 - 30000 + 100000
    });
  });

  describe('In-flight states (PENDING, ACCEPTED, PAID, SHIPPING, IN_USE)', () => {
    it('handles PENDING and ACCEPTED before payment', () => {
      const pendingOrder: IRentalOrder = {
        ...baseOrder,
        status: 'PENDING',
      };

      const renterRes = computeFinancialBreakdown(pendingOrder, 'renter');
      expect(renterRes.settlementStatus).toBe('PENDING_PAYMENT');
      expect(renterRes.isEstimated).toBe(true);
      expect(renterRes.items.depositPaid).toBe(0);
      expect(renterRes.items.depositRefunded).toBe(0);
      expect(renterRes.items.totalActualCost).toBe(300000);

      const ownerRes = computeFinancialBreakdown(pendingOrder, 'owner');
      expect(ownerRes.payoutStatus).toBe('WAITING_PAYMENT');
      expect(ownerRes.isEstimated).toBe(true);
      expect(ownerRes.items.netEarnings).toBe(270000);
    });

    // Test prod 11/12: đơn Chờ duyệt đang chờ chủ đồ, không phải chờ người thuê thanh toán
    it('tells the owner a Pending request waits for their answer, an Approved one for the payment', () => {
      const pending = computeFinancialBreakdown({ ...baseOrder, status: 'PENDING' }, 'owner');
      expect(pending.summary.description).toBe(
        'Yêu cầu đang chờ bạn duyệt. Người thuê chỉ thanh toán sau khi bạn chấp nhận.',
      );
      const accepted = computeFinancialBreakdown({ ...baseOrder, status: 'ACCEPTED' }, 'owner');
      expect(accepted.summary.description).toBe('Đang chờ người thuê thực hiện thanh toán.');
    });

    it('handles PAID and IN_USE when funds are held in escrow', () => {
      const inUseOrder: IRentalOrder = {
        ...baseOrder,
        status: 'IN_USE',
      };

      const renterRes = computeFinancialBreakdown(inUseOrder, 'renter');
      expect(renterRes.settlementStatus).toBe('HELD_IN_ESCROW');
      expect(renterRes.isEstimated).toBe(true);
      expect(renterRes.items.depositPaid).toBe(500000);
      expect(renterRes.items.depositRefunded).toBe(500000);
      expect(renterRes.items.totalActualCost).toBe(300000);

      const ownerRes = computeFinancialBreakdown(inUseOrder, 'owner');
      expect(ownerRes.payoutStatus).toBe('ESCROW_HELD');
      expect(ownerRes.isEstimated).toBe(true);
      expect(ownerRes.items.netEarnings).toBe(270000);
    });
  });

  describe('Cancelled and terminal failure states', () => {
    it('handles CANCELLED before payment (no money deposited)', () => {
      const cancelledBeforePay: IRentalOrder = {
        ...baseOrder,
        status: 'CANCELLED',
      };

      const renterRes = computeFinancialBreakdown(cancelledBeforePay, 'renter');
      expect(renterRes.settlementStatus).toBe('CANCELLED');
      expect(renterRes.isEstimated).toBe(false);
      expect(renterRes.items.depositPaid).toBe(0);
      expect(renterRes.items.depositRefunded).toBe(0);
      expect(renterRes.items.totalActualCost).toBe(0);

      const ownerRes = computeFinancialBreakdown(cancelledBeforePay, 'owner');
      expect(ownerRes.payoutStatus).toBe('CANCELLED');
      expect(ownerRes.isEstimated).toBe(false);
      expect(ownerRes.items.netEarnings).toBe(0);
    });

    it('handles CANCELLED after payment (reflects full refund)', () => {
      const cancelledAfterPay: IRentalOrder & { isPaid: boolean } = {
        ...baseOrder,
        status: 'CANCELLED',
        isPaid: true,
      };

      const renterRes = computeFinancialBreakdown(cancelledAfterPay, 'renter');
      expect(renterRes.settlementStatus).toBe('REFUNDED');
      expect(renterRes.isEstimated).toBe(false);
      expect(renterRes.items.depositPaid).toBe(500000);
      expect(renterRes.items.depositRefunded).toBe(500000);
      expect(renterRes.items.totalActualCost).toBe(0);

      const ownerRes = computeFinancialBreakdown(cancelledAfterPay, 'owner');
      expect(ownerRes.payoutStatus).toBe('CANCELLED');
      expect(ownerRes.isEstimated).toBe(false);
      expect(ownerRes.items.netEarnings).toBe(0);
    });

    it('handles REJECTED and EXPIRED states', () => {
      const rejectedOrder: IRentalOrder = {
        ...baseOrder,
        status: 'REJECTED',
      };

      const renterRes = computeFinancialBreakdown(rejectedOrder, 'renter');
      expect(renterRes.settlementStatus).toBe('CANCELLED');
      expect(renterRes.isEstimated).toBe(false);
      expect(renterRes.items.totalActualCost).toBe(0);
      expect(renterRes.summary.description).toMatch(/^Chủ đồ đã từ chối yêu cầu thuê/);

      const expiredOrder: IRentalOrder = {
        ...baseOrder,
        status: 'EXPIRED',
      };
      const ownerRes = computeFinancialBreakdown(expiredOrder, 'owner');
      expect(ownerRes.payoutStatus).toBe('CANCELLED');
      expect(ownerRes.items.netEarnings).toBe(0);
      const expiredRenter = computeFinancialBreakdown(expiredOrder, 'renter').summary.description;
      expect(expiredRenter).toMatch(/hết hạn trước khi thanh toán/);
      expect(expiredRenter).not.toMatch(/huỷ|hủy/);
    });
  });

  // E2E 26/11 bug 2: a paid order cancelled later shows the refund and the cancel fee (cancel ledger)
  describe('CANCELLED after payment with a cancel fee', () => {
    const cancelled = (fee: number): IRentalOrder => ({
      ...baseOrder,
      status: 'CANCELLED',
      cancellation: {
        by: fee > 0 ? 'RENTER' : 'OWNER',
        userId: new Types.ObjectId(),
        reason: 'Đổi kế hoạch',
        fee,
        cancelledAt: new Date('2026-11-18'),
      },
    });

    it('renter: paid, rent refunded minus the fee, deposit back; owner receives the fee', () => {
      // Without the status history the fee alone shows the order was paid
      const renter = computeFinancialBreakdown(cancelled(60_000), 'renter');
      expect(renter.settlementStatus).toBe('REFUNDED');
      expect(renter.items).toMatchObject({
        rentalFee: 300_000,
        depositPaid: 500_000,
        depositRefunded: 500_000,
        rentRefunded: 240_000,
        cancelFee: 60_000,
        totalRefunded: 740_000,
        totalActualCost: 60_000,
      });
      expect(renter.summary.description).toContain('740.000');
      expect(renter.summary.description).toContain('60.000');
      expect(renter.summary.description).not.toContain('đầy đủ');

      const owner = computeFinancialBreakdown(cancelled(60_000), 'owner');
      expect(owner.payoutStatus).toBe('PAID_OUT');
      expect(owner.items).toMatchObject({ cancelFee: 60_000, netEarnings: 60_000, platformFee: 0 });
      expect(owner.summary.description).toContain('60.000');

      const admin = computeFinancialBreakdown(cancelled(60_000), 'admin');
      expect(admin.platformRevenue).toBe(0);
      expect(admin.items.escrowBalance).toBe(0);
    });

    it('owner cancel without fee: paid status comes from the history (wasPaid)', () => {
      const unknown = computeFinancialBreakdown(cancelled(0), 'renter');
      expect(unknown.settlementStatus).toBe('CANCELLED');

      const renter = computeFinancialBreakdown(cancelled(0), 'renter', { wasPaid: true });
      expect(renter.settlementStatus).toBe('REFUNDED');
      expect(renter.items).toMatchObject({
        depositPaid: 500_000,
        depositRefunded: 500_000,
        rentRefunded: 300_000,
        cancelFee: 0,
        totalRefunded: 800_000,
        totalActualCost: 0,
      });
      const owner = computeFinancialBreakdown(cancelled(0), 'owner', { wasPaid: true });
      expect(owner.payoutStatus).toBe('CANCELLED');
      expect(owner.items.netEarnings).toBe(0);
    });

    it('a fee above the rent is taken from the deposit (clamped to what was paid)', () => {
      const renter = computeFinancialBreakdown(cancelled(350_000), 'renter');
      expect(renter.items).toMatchObject({ rentRefunded: 0, depositRefunded: 450_000, totalRefunded: 450_000 });
      const huge = computeFinancialBreakdown(cancelled(900_000), 'renter');
      expect(huge.items).toMatchObject({ cancelFee: 800_000, totalRefunded: 0, depositRefunded: 0 });
    });
  });

  // E2E 26/11 bug 3: after a dispute ruling the breakdown follows settlement.resolution
  describe('COMPLETED by a dispute ruling', () => {
    const ruled = (
      pricing: { rentalFee: number; depositAmount: number },
      lateFee: number,
      ruling: 'RENTER_AT_FAULT' | 'OWNER_AT_FAULT',
      compensation: number,
      rentRefund: number,
    ): IRentalOrder => {
      const platformFeeRate = 0.1;
      const split = rulingSplit({ ...pricing, platformFeeRate, lateFee, compensation, rentRefund });
      return {
        ...baseOrder,
        pricing: {
          ...baseOrder.pricing,
          ...pricing,
          platformFeeRate,
          platformFee: Math.round(platformFeeRate * pricing.rentalFee),
          totalPayable: pricing.rentalFee + pricing.depositAmount,
        },
        status: 'COMPLETED',
        returnInfo: { requestedAt: new Date(), lateDays: lateFee > 0 ? 2 : 0, lateFee, photos: [] },
        settlement: {
          result: 'DAMAGED',
          settledAt: new Date('2026-11-26'),
          resolution: {
            ruling,
            compensationAmount: compensation,
            rentRefundAmount: rentRefund,
            ownerAmount: split.owner,
            renterAmount: split.renter,
            platformFee: split.platform,
            adminDecision: 'Quyết định của quản trị viên',
            resolvedAt: new Date('2026-11-26'),
          },
        },
      };
    };

    it('E2E case: 2 days × 30k, deposit 400k, 2 days late, renter at fault 50%', () => {
      const order = ruled({ rentalFee: 60_000, depositAmount: 400_000 }, 60_000, 'RENTER_AT_FAULT', 200_000, 0);

      const renter = computeFinancialBreakdown(order, 'renter');
      expect(renter.settlementStatus).toBe('SETTLED');
      expect(renter.items).toMatchObject({
        lateFee: 60_000,
        compensation: 200_000,
        depositRefunded: 140_000,
        totalRefunded: 140_000,
        totalActualCost: 320_000,
      });
      expect(renter.summary.description).toContain('140.000');

      const owner = computeFinancialBreakdown(order, 'owner');
      expect(owner.items).toMatchObject({
        grossRentalFee: 60_000,
        platformFee: 6_000,
        lateCompensation: 60_000,
        compensation: 200_000,
        netEarnings: 314_000,
      });
      expect(owner.summary.description).toContain('314.000');

      const admin = computeFinancialBreakdown(order, 'admin');
      expect(admin.platformRevenue).toBe(6_000);
      expect(admin.items.netEarnings).toBe(314_000);
    });

    it('owner at fault 100%: rent back to the renter, the platform keeps nothing', () => {
      const order = ruled({ rentalFee: 300_000, depositAmount: 500_000 }, 0, 'OWNER_AT_FAULT', 0, 300_000);

      const renter = computeFinancialBreakdown(order, 'renter');
      expect(renter.items).toMatchObject({
        rentRefunded: 300_000,
        depositRefunded: 500_000,
        totalRefunded: 800_000,
        totalActualCost: 0,
      });

      const owner = computeFinancialBreakdown(order, 'owner');
      expect(owner.items).toMatchObject({ rentRefund: 300_000, platformFee: 0, netEarnings: 0 });

      const admin = computeFinancialBreakdown(order, 'admin');
      expect(admin.platformRevenue).toBe(0);
      expect(admin.items.platformRevenue).toBe(0);
    });
  });

  describe('admin view', () => {
    it('computes combined breakdown with platform revenue and 0 escrow balance for COMPLETED order', () => {
      const adminRes = computeFinancialBreakdown(completedOrder, 'admin');
      expect(adminRes.role).toBe('admin');
      expect(adminRes.currency).toBe('VND');
      expect(adminRes.isEstimated).toBe(false);
      expect(adminRes.settlementStatus).toBe('SETTLED');
      expect(adminRes.payoutStatus).toBe('PAID_OUT');
      expect(adminRes.platformRevenue).toBe(30000);
      expect(adminRes.items.escrowBalance).toBe(0);
      expect(adminRes.items.platformRevenue).toBe(30000);
      expect(adminRes.items.rentalFee).toBe(300000);
      expect(adminRes.items.depositRefunded).toBe(500000);
      expect(adminRes.items.grossRentalFee).toBe(300000);
      expect(adminRes.items.netEarnings).toBe(270000);

      // Nested views
      expect(adminRes.renter?.role).toBe('renter');
      expect(adminRes.owner?.role).toBe('owner');
    });

    it('shows active escrow balance for in-flight PAID/IN_USE order', () => {
      const inFlightOrder: IRentalOrder = {
        ...baseOrder,
        status: 'IN_USE',
      };

      const adminRes = computeFinancialBreakdown(inFlightOrder, 'admin');
      expect(adminRes.isEstimated).toBe(true);
      expect(adminRes.items.escrowBalance).toBe(800000);
      expect(adminRes.settlementStatus).toBe('HELD_IN_ESCROW');
      expect(adminRes.payoutStatus).toBe('ESCROW_HELD');
      // Platform fee is only realised at settlement
      expect(adminRes.platformRevenue).toBe(0);
      expect(adminRes).not.toHaveProperty('renterView');
      expect(adminRes).not.toHaveProperty('escrowStatus');
    });

    it('shows frozen escrow balance and 0 platform revenue for DISPUTING order', () => {
      const disputedOrder: IRentalOrder = {
        ...baseOrder,
        status: 'DISPUTING',
      };

      const adminRes = computeFinancialBreakdown(disputedOrder, 'admin');
      expect(adminRes.settlementStatus).toBe('DISPUTED');
      expect(adminRes.payoutStatus).toBe('DISPUTED');
      expect(adminRes.items.escrowBalance).toBe(800000);
      expect(adminRes.platformRevenue).toBe(0);
      expect(adminRes.items.netEarnings).toBe(0);
    });
  });
});
