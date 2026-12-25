import { type ResaleOrderStatus } from '../constants/resale-order-status.js';
import {
  type CancelDecision,
  splitCancelRefund,
} from '../types/order-cancel.types.js';

export interface PurchaseCancelOrderInput {
  status: ResaleOrderStatus;
  pricing?: { totalPayable: number } | null | undefined;
  /** Giá món, dùng cho đơn cũ chưa có pricing */
  price: number;
}

/**
 * Người mua hoặc người bán hủy đơn mua: chỉ được khi chưa gửi hàng (PAID), người mua luôn được hoàn 100%.
 * Người mua và người bán có cùng quy tắc nên hàm không cần biết ai hủy.
 */
export const decidePurchaseCancel = (
  order: PurchaseCancelOrderInput,
): CancelDecision => {
  switch (order.status) {
    case 'PAID': {
      const total = order.pricing?.totalPayable ?? order.price;
      return { allowed: true, ...splitCancelRefund(total, 0) };
    }

    case 'SHIPPING':
    case 'DELIVERED':
    case 'DISPUTING':
      return {
        allowed: false,
        code: 'PURCHASE_CANCEL_NOT_ALLOWED',
        message: 'Đơn đã gửi hàng, không thể hủy. Nếu có vấn đề, vui lòng báo cáo cho ToyFlow.',
      };

    case 'PENDING':
    case 'COMPLETED':
    case 'CANCELLED':
    default:
      return {
        allowed: false,
        code: 'INVALID_PURCHASE_TRANSITION',
        message: 'Trạng thái đơn mua không hợp lệ hoặc đã thay đổi.',
      };
  }
};
