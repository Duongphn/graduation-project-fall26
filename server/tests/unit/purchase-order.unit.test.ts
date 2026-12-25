import { describe, expect, it } from 'vitest';
import { computePurchasePricing } from '../../src/services/purchase-order.service.js';
import {
  confirmReceivedSchema,
  confirmShippingSchema,
  createBuyNowSchema,
  quotePurchasePricingSchema,
} from '../../src/validations/purchase-order.validation.js';

const TOY = '64b7f0c2a1b2c3d4e5f60718';
const address = {
  recipientName: 'Trần Văn B',
  recipientPhone: '0933000003',
  province: 'Hà Nội',
  ward: 'Phường Dịch Vọng',
  street: '12 Xuân Thủy',
};

describe('Đơn mua – Mua ngay (UC12/UC13 – purchase orders)', () => {
  it('UT-PO-01 computePurchasePricing giao hàng: cộng phí ship 30.000, hoa hồng 5% trừ vào người bán', () => {
    expect(computePurchasePricing(200_000, 'DELIVERY')).toEqual({
      itemPrice: 200_000,
      shippingFee: 30_000,
      platformFee: 10_000,
      platformFeeRate: 0.05,
      totalPayable: 230_000,
      sellerNet: 220_000,
    });
  });

  it('UT-PO-02 computePurchasePricing nhận tại chỗ: không có phí ship', () => {
    const p = computePurchasePricing(200_000, 'LOCAL_PICKUP');
    expect(p.shippingFee).toBe(0);
    expect(p.totalPayable).toBe(200_000);
    expect(p.sellerNet).toBe(190_000);
  });

  it('UT-PO-03 computePurchasePricing dùng cấu hình truyền vào và làm tròn hoa hồng', () => {
    const p = computePurchasePricing(99_999, 'DELIVERY', { commissionRate: 0.075, shippingFee: 25_000 });
    expect(p.platformFee).toBe(7_500);
    expect(p.totalPayable - p.platformFee).toBe(p.sellerNet);
  });

  it('UT-PO-04 quotePurchasePricingSchema: toyId phải là ObjectId, mặc định DELIVERY', () => {
    expect(quotePurchasePricingSchema.parse({ toyId: TOY })).toMatchObject({ deliveryMethod: 'DELIVERY' });
    expect(quotePurchasePricingSchema.safeParse({ toyId: 'xyz' }).success).toBe(false);
  });

  it('UT-PO-05 createBuyNowSchema DELIVERY đủ địa chỉ: hợp lệ, SĐT +84 đổi về dạng 0xxx', () => {
    const r = createBuyNowSchema.parse({ toyId: TOY, deliveryMethod: 'DELIVERY', ...address, recipientPhone: '+84 933 000 003' });
    expect(r.recipientPhone).toBe('0933000003');
  });

  it('UT-PO-06 createBuyNowSchema DELIVERY thiếu địa chỉ: báo lỗi từng trường', () => {
    const r = createBuyNowSchema.safeParse({ toyId: TOY, deliveryMethod: 'DELIVERY' });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path[0]).sort();
    expect(paths).toEqual(['province', 'recipientName', 'recipientPhone', 'street', 'ward']);
  });

  it('UT-PO-06b createBuyNowSchema: họ tên tối đa 50, địa chỉ tối đa 200 ký tự (R03 5.1.1)', () => {
    const parse = (extra: Record<string, string>) =>
      createBuyNowSchema.safeParse({ toyId: TOY, deliveryMethod: 'DELIVERY', ...address, ...extra }).success;
    expect(parse({ recipientName: 'A'.repeat(50), street: 'x'.repeat(200) })).toBe(true);
    expect(parse({ recipientName: 'A'.repeat(51) })).toBe(false);
    expect(parse({ street: 'x'.repeat(201) })).toBe(false);
  });

  it('UT-PO-07 createBuyNowSchema DELIVERY với SĐT sai định dạng bị từ chối', () => {
    const r = createBuyNowSchema.safeParse({ toyId: TOY, deliveryMethod: 'DELIVERY', ...address, recipientPhone: '12345' });
    expect(r.success).toBe(false);
    expect(r.error!.issues[0]!.path).toEqual(['recipientPhone']);
  });

  it('UT-PO-08 createBuyNowSchema LOCAL_PICKUP không cần địa chỉ; ghi chú tối đa 500 ký tự', () => {
    expect(createBuyNowSchema.safeParse({ toyId: TOY, deliveryMethod: 'LOCAL_PICKUP' }).success).toBe(true);
    expect(createBuyNowSchema.safeParse({ toyId: TOY, deliveryMethod: 'LOCAL_PICKUP', notes: 'x'.repeat(501) }).success).toBe(false);
  });

  it('UT-PO-09 confirmShippingSchema: bắt buộc đơn vị vận chuyển, tối đa 5 ảnh, mặc định trackingCode rỗng', () => {
    expect(confirmShippingSchema.parse({ carrierName: 'GHN' })).toEqual({ carrierName: 'GHN', trackingCode: '', photos: [] });
    expect(confirmShippingSchema.safeParse({ carrierName: '   ' }).success).toBe(false);
    const photos = Array.from({ length: 6 }, (_, i) => ({ url: `https://img/${i}.jpg` }));
    expect(confirmShippingSchema.safeParse({ carrierName: 'GHN', photos }).success).toBe(false);
    expect(confirmShippingSchema.safeParse({ carrierName: 'GHN', photos: [{ url: 'not-a-url' }] }).success).toBe(false);
  });

  it('UT-PO-10 confirmReceivedSchema: ghi chú tùy chọn, tối đa 500 ký tự', () => {
    expect(confirmReceivedSchema.safeParse({}).success).toBe(true);
    expect(confirmReceivedSchema.safeParse({ note: 'x'.repeat(501) }).success).toBe(false);
  });
});
