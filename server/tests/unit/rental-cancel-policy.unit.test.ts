import { describe, expect, it } from 'vitest';
import { decideRentalCancel, type RentalCancelOrderInput } from '../../src/services/rental-cancel-policy.js';
import { rentalPolicyOf, withOrderPolicy } from '../../src/services/rental-policy.js';
import { splitCancelRefund } from '../../src/types/order-cancel.types.js';
import { DEFAULT_RENTAL_SETTINGS, RENTAL_POLICY_FIELDS } from '../../src/types/rental-order.types.js';
import type { RentalOrderStatus } from '../../src/constants/rental-order-status.js';

const settings = { cancelFeeRate: 0.2 };
const order = (status: RentalOrderStatus) => ({
  status,
  pricing: { rentalFee: 100_000, totalPayable: 300_000 },
  period: { startDate: new Date('2026-12-10T00:00:00Z') }, // bắt đầu 00:00 VN = 2026-12-09T17:00Z
});
const before = new Date('2026-12-05T00:00:00Z');
const afterStart = new Date('2026-12-09T17:00:00Z');

describe('Hủy đơn thuê (UC14 – rental-cancel-policy)', () => {
  it('UT-RC-01 PENDING: người thuê hủy miễn phí', () => {
    expect(decideRentalCancel(order('PENDING'), 'RENTER', before, settings)).toEqual({ allowed: true, fee: 0, refund: 0 });
  });

  it('UT-RC-02 PENDING: chủ đồ phải dùng "Từ chối" chứ không được hủy', () => {
    const r = decideRentalCancel(order('PENDING'), 'OWNER', before, settings);
    expect(r).toMatchObject({ allowed: false, code: 'RENTAL_CANCEL_USE_REJECT' });
  });

  it('UT-RC-03 ACCEPTED (chưa thanh toán): hai bên đều hủy miễn phí', () => {
    expect(decideRentalCancel(order('ACCEPTED'), 'RENTER', before, settings)).toEqual({ allowed: true, fee: 0, refund: 0 });
    expect(decideRentalCancel(order('ACCEPTED'), 'OWNER', before, settings)).toEqual({ allowed: true, fee: 0, refund: 0 });
  });

  it('UT-RC-04 PAID: chủ đồ hủy thì hoàn toàn bộ cho người thuê', () => {
    expect(decideRentalCancel(order('PAID'), 'OWNER', before, settings)).toEqual({ allowed: true, fee: 0, refund: 300_000 });
  });

  it('UT-RC-05 PAID: người thuê hủy trước ngày bắt đầu mất 20% tiền thuê', () => {
    expect(decideRentalCancel(order('PAID'), 'RENTER', before, settings)).toEqual({ allowed: true, fee: 20_000, refund: 280_000 });
  });

  it('UT-RC-06 PAID: từ 00:00 ngày bắt đầu mà chủ đồ chưa giao, người thuê hủy miễn phí', () => {
    expect(decideRentalCancel(order('PAID'), 'RENTER', afterStart, settings)).toEqual({ allowed: true, fee: 0, refund: 300_000 });
    const oneMsBefore = new Date(afterStart.getTime() - 1);
    expect(decideRentalCancel(order('PAID'), 'RENTER', oneMsBefore, settings)).toMatchObject({ fee: 20_000 });
  });

  it.each(['SHIPPING', 'IN_USE', 'RETURNING', 'DISPUTING'] as const)(
    'UT-RC-07 %s: đã giao hàng nên không được hủy (RENTAL_CANCEL_NOT_ALLOWED)',
    (status) => {
      expect(decideRentalCancel(order(status), 'RENTER', before, settings)).toMatchObject({
        allowed: false,
        code: 'RENTAL_CANCEL_NOT_ALLOWED',
      });
    },
  );

  it.each(['COMPLETED', 'REJECTED', 'EXPIRED', 'CANCELLED'] as const)(
    'UT-RC-08 %s: trạng thái kết thúc, trả INVALID_RENTAL_TRANSITION',
    (status) => {
      expect(decideRentalCancel(order(status), 'OWNER', before, settings)).toMatchObject({
        allowed: false,
        code: 'INVALID_RENTAL_TRANSITION',
      });
    },
  );

  it('UT-RC-09 splitCancelRefund kẹp phí trong [0, tổng]', () => {
    expect(splitCancelRefund(100, 30)).toEqual({ fee: 30, refund: 70 });
    expect(splitCancelRefund(100, 150)).toEqual({ fee: 100, refund: 0 });
    expect(splitCancelRefund(100, -5)).toEqual({ fee: 0, refund: 100 });
    expect(splitCancelRefund(0, 10)).toEqual({ fee: 0, refund: 0 });
  });
});

describe('Huỷ đơn đã thanh toán theo hạn gửi hàng (shipDueAt)', () => {
  const at = (iso: string) => new Date(iso);
  const paidOrder = (overrides: Partial<RentalCancelOrderInput> = {}): RentalCancelOrderInput => ({
    status: 'PAID',
    pricing: { rentalFee: 100_000, totalPayable: 300_000 },
    ...overrides,
  });

  it('UT-CP-20: người thuê huỷ đơn PAID trước hạn gửi hàng thì mất phí huỷ', () => {
    const d = decideRentalCancel(paidOrder({ shipDueAt: at('2026-12-12T00:00:00Z') }), 'RENTER', at('2026-12-11T00:00:00Z'), { cancelFeeRate: 0.2 });
    expect(d).toMatchObject({ allowed: true, fee: 20_000 });
  });

  it('UT-CP-21: quá hạn gửi hàng mà chủ đồ chưa gửi thì người thuê huỷ không mất phí', () => {
    const d = decideRentalCancel(paidOrder({ shipDueAt: at('2026-12-12T00:00:00Z') }), 'RENTER', at('2026-12-12T00:00:00Z'), { cancelFeeRate: 0.2 });
    expect(d).toMatchObject({ allowed: true, fee: 0, refund: 300_000 });
  });

  it('UT-CP-22: đơn cũ không có shipDueAt vẫn theo ngày bắt đầu', () => {
    const oldPaid = paidOrder({ period: { startDate: at('2026-12-10T00:00:00Z') } });
    // ngày bắt đầu 00:00 VN = 2026-12-09T17:00Z; đã qua nên không mất phí
    expect(decideRentalCancel(oldPaid, 'RENTER', at('2026-12-11T00:00:00Z'), settings)).toMatchObject({
      allowed: true,
      fee: 0,
      refund: 300_000,
    });
    // trước ngày bắt đầu nên vẫn mất phí
    expect(decideRentalCancel(oldPaid, 'RENTER', at('2026-12-05T00:00:00Z'), settings)).toMatchObject({
      allowed: true,
      fee: 20_000,
    });
  });
});

describe('Chính sách thời hạn lưu trên đơn (GB-38 – rental-policy)', () => {
  it('UT-RC-10 rentalPolicyOf chỉ chép các trường thời hạn và hệ số phí trễ', () => {
    const p = rentalPolicyOf(DEFAULT_RENTAL_SETTINGS);
    expect(Object.keys(p).sort()).toEqual([...RENTAL_POLICY_FIELDS].sort());
    expect(p).not.toHaveProperty('platformFeeRate');
  });

  it('UT-RC-11 withOrderPolicy dùng giá trị trên đơn cho các trường thời hạn, giá trị mới cho phần còn lại', () => {
    const current = { ...DEFAULT_RENTAL_SETTINGS, ownerResponseHours: 6, platformFeeRate: 0.2 };
    const merged = withOrderPolicy(current, { ownerResponseHours: 24, lateFeeMultiplier: 2 });
    expect(merged.ownerResponseHours).toBe(24);
    expect(merged.lateFeeMultiplier).toBe(2);
    expect(merged.platformFeeRate).toBe(0.2);
  });

  it('UT-RC-12 withOrderPolicy: đơn cũ không có policy dùng cấu hình hiện tại; bỏ qua giá trị NaN', () => {
    expect(withOrderPolicy(DEFAULT_RENTAL_SETTINGS, null)).toBe(DEFAULT_RENTAL_SETTINGS);
    const merged = withOrderPolicy(DEFAULT_RENTAL_SETTINGS, { paymentHours: Number.NaN });
    expect(merged.paymentHours).toBe(DEFAULT_RENTAL_SETTINGS.paymentHours);
  });
});
