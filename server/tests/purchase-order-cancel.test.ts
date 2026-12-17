import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Category, PurchaseOrder, Toy, Wallet, WalletTransaction } from '../src/models/index.js';
import { WalletLedgerRepository } from '../src/repositories/wallet-ledger.repository.js';
import { PurchaseOrderService } from '../src/services/purchase-order.service.js';
import { domainEvents, type NotifyEvent } from '../src/utils/domain-events.js';
import { authHeader, createUser, fund } from './helpers/rental-fixtures.js';
import { resetDatabase, startReplSet, stopReplSet } from './helpers/replset.js';

const PHOTOS = [{ url: 'https://res.cloudinary.com/demo/pack.jpg', publicId: 'pack_1' }];
const HOUR = 60 * 60 * 1000;
const REASON = 'Gia đình đổi kế hoạch, không cần nữa.';

describe('Đơn mua: hủy trước khi gửi hàng (POST /purchase-orders/:orderId/cancel)', () => {
  const app = createApp();
  const service = new PurchaseOrderService(new WalletLedgerRepository());

  beforeAll(async () => {
    await startReplSet();
  });
  afterAll(async () => {
    await stopReplSet();
  });
  beforeEach(async () => {
    await resetDatabase();
  });

  const balance = async (filter: Record<string, unknown>) => (await Wallet.findOne(filter))?.balance ?? 0;

  async function buy(price = 200_000) {
    const seller = await createUser();
    const buyer = await createUser();
    const category =
      (await Category.findOne({ slug: 'ban-lai' })) ??
      (await Category.create({ name: 'Bán lại', slug: 'ban-lai', status: 'active', displayOrder: 1 }));
    const toy = await Toy.create({
      ownerId: new mongoose.Types.ObjectId(seller.id),
      categoryId: category._id,
      title: 'Xe cứu hoả LEGO',
      description: 'Còn mới, đủ chi tiết và hộp.',
      condition: 'used_good',
      listingType: 'sell',
      priceOrRate: price,
      status: 'active',
      quantity: 1,
      bookingVersion: 0,
      ageRange: { minAge: 4, maxAge: 8 },
      images: [{ url: 'https://res.cloudinary.com/demo/toy.jpg', publicId: 'toy_1' }],
    });
    await fund(buyer.id, 500_000);
    const res = await request(app)
      .post('/api/v1/purchase-orders/buy-now')
      .set(authHeader(buyer.id))
      .send({ toyId: toy.id, deliveryMethod: 'DELIVERY', recipientName: 'Người Mua', recipientPhone: '0912345678', province: 'Hà Nội', ward: 'Phường Cầu Giấy', street: '1 Trần Thái Tông' });
    expect(res.status).toBe(201);
    return { seller, buyer, toyId: toy.id as string, orderId: res.body.data.id as string, code: res.body.data.code as string, total: res.body.data.pricing.totalPayable as number };
  }

  const cancel = (orderId: string, userId: string, reason: string = REASON) =>
    request(app).post(`/api/v1/purchase-orders/${orderId}/cancel`).set(authHeader(userId)).send({ reason });

  const ship = (orderId: string, sellerId: string) =>
    request(app)
      .post(`/api/v1/purchase-orders/${orderId}/ship`)
      .set(authHeader(sellerId))
      .send({ carrierName: 'Viettel Post', trackingCode: 'VT1', photos: PHOTOS });

  const refundEntries = (orderId: string) => WalletTransaction.countDocuments({ postingKey: `purchase_order_refund_${orderId}` });

  it('người mua hủy đơn PAID: hoàn đủ tiền và mở bán lại tin', async () => {
    const { buyer, toyId, orderId, total } = await buy();
    expect(await balance({ ownerType: 'escrow' })).toBe(total);

    const res = await cancel(orderId, buyer.id);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('CANCELLED');
    expect(res.body.data.cancellation).toEqual({ by: 'BUYER', reason: REASON });
    expect(res.body.data.cancelledAt).toBeDefined();

    expect(await balance({ userId: buyer.id })).toBe(500_000);
    expect(await balance({ ownerType: 'escrow' })).toBe(0);
    expect(await refundEntries(orderId)).toBe(2);
    const toy = await Toy.findById(toyId);
    expect(toy?.status).toBe('active');
    expect(toy?.quantity).toBe(1);
    const order = await PurchaseOrder.findById(orderId);
    expect(order?.timer?.dueAt).toBeUndefined();
    expect(order?.cancellation?.userId?.toString()).toBe(buyer.id);
  });

  it('người bán hủy đơn PAID: hoàn đủ tiền, tin vẫn ẩn và hiện lại được', async () => {
    const { seller, buyer, toyId, orderId } = await buy();

    const res = await cancel(orderId, seller.id, 'Đồ chơi bị hỏng, không bán được.');
    expect(res.status).toBe(200);
    expect(res.body.data.cancellation).toEqual({ by: 'SELLER', reason: 'Đồ chơi bị hỏng, không bán được.' });
    expect(await balance({ userId: buyer.id })).toBe(500_000);

    const toy = await Toy.findById(toyId);
    expect(toy?.status).toBe('hidden');
    expect(toy?.quantity).toBe(1);

    const shown = await request(app).post(`/api/v1/toys/${toyId}/show`).set(authHeader(seller.id)).send({});
    expect(shown.status).toBe(200);
    // Tin mẫu chưa từng được duyệt nên show() đưa về hàng chờ duyệt; điều cần kiểm là không còn ẩn
    expect((await Toy.findById(toyId))?.status).not.toBe('hidden');
  });

  it('vẫn hủy được khi đã quá hạn gửi mà job chưa chạy', async () => {
    const { buyer, orderId } = await buy();
    await PurchaseOrder.updateOne({ _id: orderId }, { $set: { 'timer.dueAt': new Date(Date.now() - 1000) } });
    const res = await cancel(orderId, buyer.id);
    expect(res.status).toBe(200);
    expect(await balance({ userId: buyer.id })).toBe(500_000);
  });

  it('chặn hủy khi đơn đã gửi hàng', async () => {
    const { seller, buyer, orderId } = await buy();
    await ship(orderId, seller.id).expect(200);
    for (const userId of [buyer.id, seller.id]) {
      const res = await cancel(orderId, userId);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('PURCHASE_CANCEL_NOT_ALLOWED');
    }
    expect((await PurchaseOrder.findById(orderId))?.status).toBe('SHIPPING');
  });

  it('người ngoài đơn không hủy được', async () => {
    const { orderId } = await buy();
    const stranger = await createUser();
    const res = await cancel(orderId, stranger.id);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect((await PurchaseOrder.findById(orderId))?.status).toBe('PAID');
  });

  it('lý do quá ngắn hoặc quá dài bị từ chối', async () => {
    const { buyer, orderId } = await buy();
    for (const reason of ['abc', '   abcd   ', 'a'.repeat(501)]) {
      const res = await cancel(orderId, buyer.id, reason);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect((await PurchaseOrder.findById(orderId))?.status).toBe('PAID');
  });

  it('hủy sau khi job đã hủy: 409 và không hoàn tiền lần hai', async () => {
    const { buyer, orderId } = await buy();
    expect((await service.runDueTimers(new Date(Date.now() + 49 * HOUR))).cancelled).toBe(1);

    const res = await cancel(orderId, buyer.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_PURCHASE_TRANSITION');
    expect(await balance({ userId: buyer.id })).toBe(500_000);
    expect(await refundEntries(orderId)).toBe(2);
    expect((await PurchaseOrder.findById(orderId))?.cancellation?.by).toBe('SYSTEM');
  });

  it('người bán không gửi hàng được sau khi người mua đã hủy', async () => {
    const { seller, buyer, orderId } = await buy();
    await cancel(orderId, buyer.id).expect(200);
    const res = await ship(orderId, seller.id);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_ORDER_STATUS');
    expect((await PurchaseOrder.findById(orderId))?.status).toBe('CANCELLED');
  });

  it('đơn cũ không có pricing hoàn đúng số tiền lưu ở price', async () => {
    const { buyer, orderId, total } = await buy(200_000);
    // price lưu số tiền người mua đã trả (giá món + phí giao)
    expect((await PurchaseOrder.findById(orderId))?.price).toBe(total);
    await PurchaseOrder.updateOne({ _id: orderId }, { $unset: { pricing: 1 } });
    const before = await balance({ userId: buyer.id });
    await cancel(orderId, buyer.id).expect(200);
    expect((await balance({ userId: buyer.id })) - before).toBe(total);
  });

  it('thông báo cho bên còn lại kèm lý do', async () => {
    const { seller, buyer, orderId, code } = await buy();
    const sent: NotifyEvent[] = [];
    const stop = domainEvents.subscribe('NOTIFY', (event) => {
      sent.push(event);
    });
    try {
      await cancel(orderId, buyer.id).expect(200);
      await new Promise((resolve) => setImmediate(resolve));
    } finally {
      stop();
    }
    const toSeller = sent.find((e) => Array.isArray(e.to) && e.to.includes(seller.id));
    expect(toSeller).toBeDefined();
    expect(toSeller?.body).toContain(code);
    expect(toSeller?.body).toContain(REASON);
    // Lý do đã có dấu chấm cuối thì không thêm dấu chấm thứ hai
    expect(toSeller?.body).toContain(`Lý do: ${REASON} Tiền`);
    expect(toSeller?.body).not.toContain('..');
    expect(toSeller?.actorId).toBe(buyer.id);
    expect(sent.some((e) => Array.isArray(e.to) && e.to.includes(buyer.id))).toBe(false);
  });
});
