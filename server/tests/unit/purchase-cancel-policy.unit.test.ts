import { describe, expect, it } from 'vitest';
import { type ResaleOrderStatus } from '../../src/constants/resale-order-status.js';
import { decidePurchaseCancel } from '../../src/services/purchase-cancel-policy.js';

const order = (status: ResaleOrderStatus, pricing: { totalPayable: number } | undefined = { totalPayable: 380_000 }) => ({
  status,
  pricing,
  price: 350_000,
});

describe('Chính sách hủy đơn mua (decidePurchaseCancel)', () => {
  it('UT-PC-01 đơn PAID (người mua hay người bán hủy): không phí, hoàn đủ totalPayable', () => {
    expect(decidePurchaseCancel(order('PAID'))).toEqual({ allowed: true, fee: 0, refund: 380_000 });
  });

  it('UT-PC-02 đơn cũ không có pricing: hoàn số tiền lưu ở price (tổng người mua đã trả)', () => {
    expect(decidePurchaseCancel({ status: 'PAID', pricing: undefined, price: 200_000 })).toEqual({
      allowed: true,
      fee: 0,
      refund: 200_000,
    });
  });

  it.each(['SHIPPING', 'DELIVERED', 'DISPUTING'] as const)(
    'UT-PC-03 đơn %s đã gửi hàng thì không hủy được',
    (status) => {
      expect(decidePurchaseCancel(order(status))).toEqual({
        allowed: false,
        code: 'PURCHASE_CANCEL_NOT_ALLOWED',
        message: 'Đơn đã gửi hàng, không thể hủy. Nếu có vấn đề, vui lòng báo cáo cho ToyFlow.',
      });
    },
  );

  it.each(['PENDING', 'COMPLETED', 'CANCELLED'] as const)(
    'UT-PC-04 đơn %s không ở trạng thái hủy được',
    (status) => {
      expect(decidePurchaseCancel(order(status))).toEqual({
        allowed: false,
        code: 'INVALID_PURCHASE_TRANSITION',
        message: 'Trạng thái đơn mua không hợp lệ hoặc đã thay đổi.',
      });
    },
  );
});
