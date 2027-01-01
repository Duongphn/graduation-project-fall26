import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/models/audit-log.model.js';
import { Category, PurchaseOrder, Toy, Wallet } from '../src/models/index.js';
import { WalletLedgerRepository } from '../src/repositories/wallet-ledger.repository.js';
import { PurchaseOrderService } from '../src/services/purchase-order.service.js';
import { deliverPurchase, purchasePhotos } from './helpers/purchase-fixtures.js';
import { authHeader, createUser, fund } from './helpers/rental-fixtures.js';
import { resetDatabase, startReplSet, stopReplSet } from './helpers/replset.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOTE = 'Người mua báo hàng không đúng mô tả, Admin đang xem xét.';

// Evaluation 15/12/2026 III.C: a buyer who reports the seller (UC28) must be protected. The Admin
// holds the payout of a sent purchase while the report is pending, so JOB-08 does not pay the
// seller after 7 days; the Admin releases it later (UC29).
describe('Admin payout hold of a reported purchase (UC28, UC29, JOB-08)', () => {
  const app = createApp();
  const service = new PurchaseOrderService(new WalletLedgerRepository());
  let admin: { id: string };

  beforeAll(async () => {
    await startReplSet();
  });
  afterAll(async () => {
    await stopReplSet();
  });
  beforeEach(async () => {
    await resetDatabase();
    const created = await createUser({ role: 'ADMIN' });
    admin = { id: String(created._id) };
  });

  const balance = async (filter: Record<string, unknown>) => (await Wallet.findOne(filter))?.balance ?? 0;

  async function buyAndShip({ ship = true } = {}) {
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
      priceOrRate: 200_000,
      status: 'active',
      quantity: 1,
      bookingVersion: 0,
      ageRange: { minAge: 4, maxAge: 8 },
      images: [{ url: 'https://res.cloudinary.com/demo/toy.jpg', publicId: 'toy_1' }],
    });
    await fund(buyer.id, 500_000);
    const bought = await request(app)
      .post('/api/v1/purchase-orders/buy-now')
      .set(authHeader(buyer.id))
      .send({ toyId: toy.id, deliveryMethod: 'LOCAL_PICKUP' })
      .expect(201);
    const orderId = bought.body.data.id as string;
    if (ship) {
      await request(app)
        .post(`/api/v1/purchase-orders/${orderId}/ship`)
        .set(authHeader(seller.id))
        .send({ carrierName: 'Giao trực tiếp', photos: purchasePhotos(seller.id) })
        .expect(200);
    }
    const reported = await request(app)
      .post('/api/v1/violation-reports')
      .set(authHeader(buyer.id))
      .send({ targetKind: 'user', targetId: seller.id, reason: 'scam', description: 'Hàng nhận được không giống ảnh đăng bán.' })
      .expect(201);
    return { seller, buyer, orderId, reportId: reported.body.data.id as string };
  }

  const hold = (reportId: string, body: Record<string, unknown>) =>
    request(app)
      .post(`/api/v1/admin/violation-reports/${reportId}/payout-hold`)
      .set(authHeader(admin.id, 'ADMIN'))
      .send(body);

  it('lists the sent purchase on the report and holds its payout past the 7 days', async () => {
    const { seller, buyer, orderId, reportId } = await buyAndShip();

    const detail = await request(app)
      .get(`/api/v1/admin/violation-reports/${reportId}`)
      .set(authHeader(admin.id, 'ADMIN'))
      .expect(200);
    expect(detail.body.data.purchaseOrders).toEqual([
      expect.objectContaining({ id: orderId, status: 'SHIPPING', totalPayable: 200_000, payoutHold: null }),
    ]);
    expect(detail.body.data.purchaseOrders[0].autoCompleteAt).toEqual(expect.any(String));

    const held = await hold(reportId, { orderId, hold: true, note: NOTE }).expect(200);
    expect(held.body.data.payoutHold).toEqual(expect.objectContaining({ note: NOTE, reportId }));

    // JOB-08 skips the held order
    expect(await service.runDueTimers(new Date(Date.now() + 8 * DAY))).toEqual({ cancelled: 0, autoCompleted: 0, failed: 0 });
    expect((await PurchaseOrder.findById(orderId))?.status).toBe('SHIPPING');
    expect(await balance({ userId: seller.id })).toBe(0);
    expect(await balance({ ownerType: 'escrow' })).toBe(200_000);

    // Both sides see it on the order page
    const seen = await request(app).get(`/api/v1/purchase-orders/${orderId}`).set(authHeader(buyer.id)).expect(200);
    expect(seen.body.data.payoutHold).toEqual(expect.objectContaining({ note: NOTE }));

    // Holding twice is refused
    expect((await hold(reportId, { orderId, hold: true, note: NOTE }).expect(409)).body.error.code).toBe('PAYOUT_ALREADY_HELD');

    // Release: the next JOB-08 run pays the seller
    const released = await hold(reportId, { orderId, hold: false, note: 'Đã xác minh, hàng đúng mô tả.' }).expect(200);
    expect(released.body.data.payoutHold).toBeNull();
    expect(await service.runDueTimers(new Date(Date.now() + 8 * DAY))).toEqual({ cancelled: 0, autoCompleted: 1, failed: 0 });
    expect((await PurchaseOrder.findById(orderId))?.status).toBe('COMPLETED');
    expect(await balance({ userId: seller.id })).toBe(190_000);
    expect((await hold(reportId, { orderId, hold: false, note: NOTE }).expect(409)).body.error.code).toBe('PAYOUT_NOT_HELD');

    const actions = (await AuditLog.find({ target_type: 'PURCHASE_ORDER' }).sort({ created_at: 1 }).lean()).map((row) => row.action);
    expect(actions).toEqual(['purchase.payout_hold', 'purchase.payout_release']);
  });

  it('lets the buyer confirm receipt while the payout is held', async () => {
    const { seller, buyer, orderId, reportId } = await buyAndShip();
    await hold(reportId, { orderId, hold: true, note: NOTE }).expect(200);

    await deliverPurchase(app, orderId, buyer.id).expect(200);
    const received = await request(app)
      .post(`/api/v1/purchase-orders/${orderId}/receive`)
      .set(authHeader(buyer.id))
      .send()
      .expect(200);
    expect(received.body.data.status).toBe('COMPLETED');
    expect(received.body.data.payoutHold).toBeUndefined();
    expect(await balance({ userId: seller.id })).toBe(190_000);
  });

  it('refuses an unsent order, an order of other people and a closed report', async () => {
    const unsent = await buyAndShip({ ship: false });
    expect((await hold(unsent.reportId, { orderId: unsent.orderId, hold: true, note: NOTE }).expect(409)).body.error.code).toBe('ORDER_NOT_HOLDABLE');

    const other = await buyAndShip();
    expect((await hold(unsent.reportId, { orderId: other.orderId, hold: true, note: NOTE }).expect(404)).body.error.code).toBe('ORDER_NOT_FOUND');

    await request(app)
      .post(`/api/v1/admin/violation-reports/${other.reportId}/resolve`)
      .set(authHeader(admin.id, 'ADMIN'))
      .send({ action: 'dismiss', note: 'Không đủ bằng chứng vi phạm.' })
      .expect(200);
    expect((await hold(other.reportId, { orderId: other.orderId, hold: true, note: NOTE }).expect(409)).body.error.code).toBe('REPORT_ALREADY_HANDLED');

    expect((await hold(other.reportId, { orderId: other.orderId, hold: true, note: 'abc' }).expect(400)).body.error.code).toBe('VALIDATION_ERROR');
    await request(app)
      .post(`/api/v1/admin/violation-reports/${other.reportId}/payout-hold`)
      .set(authHeader(other.buyer.id))
      .send({ orderId: other.orderId, hold: true, note: NOTE })
      .expect(403);
  });

  const refund = (reportId: string, body: Record<string, unknown>, auth = authHeader(admin.id, 'ADMIN')) =>
    request(app).post(`/api/v1/admin/violation-reports/${reportId}/purchase-refund`).set(auth).send(body);

  it('refunds the buyer of a held purchase in full, once', async () => {
    const { seller, buyer, orderId, reportId } = await buyAndShip();
    const before = await balance({ userId: buyer.id });

    // Not held yet: the seller was not told, so no refund
    expect((await refund(reportId, { orderId, note: NOTE }).expect(409)).body.error.code).toBe('ORDER_NOT_REFUNDABLE');
    await hold(reportId, { orderId, hold: true, note: NOTE }).expect(200);

    const both = await Promise.all([refund(reportId, { orderId, note: NOTE }), refund(reportId, { orderId, note: NOTE })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(both.find((r) => r.status === 200)?.body.data).toMatchObject({ id: orderId, refund: 200_000 });

    expect(await balance({ userId: buyer.id })).toBe(before + 200_000);
    expect(await balance({ userId: seller.id })).toBe(0);
    expect(await balance({ ownerType: 'escrow' })).toBe(0);
    const seen = (await request(app).get(`/api/v1/purchase-orders/${orderId}`).set(authHeader(buyer.id)).expect(200)).body.data;
    expect(seen).toMatchObject({ status: 'CANCELLED', cancellation: { by: 'ADMIN', reason: NOTE } });
    expect(seen.payoutHold).toBeUndefined();
    expect(seen.timer).toBeUndefined();
    expect(seen.history.at(-1)).toMatchObject({ status: 'CANCELLED', by: 'ADMIN' });

    // The toy can be listed again, but only by the seller
    expect(await Toy.findOne({ ownerId: seller.id })).toMatchObject({ status: 'hidden', quantity: 1 });
    expect(await AuditLog.countDocuments({ action: 'purchase.refund' })).toBe(1);
    expect(await service.runDueTimers(new Date(Date.now() + 8 * DAY))).toEqual({ cancelled: 0, autoCompleted: 0, failed: 0 });
  });

  it('pays only one side when the buyer confirms at the same time as the refund', async () => {
    const { seller, buyer, orderId, reportId } = await buyAndShip();
    await hold(reportId, { orderId, hold: true, note: NOTE }).expect(200);
    await deliverPurchase(app, orderId, buyer.id).expect(200);
    const before = await balance({ userId: buyer.id });
    const [received, refunded] = await Promise.all([
      request(app).post(`/api/v1/purchase-orders/${orderId}/receive`).set(authHeader(buyer.id)).send(),
      refund(reportId, { orderId, note: NOTE }),
    ]);
    expect([received.status, refunded.status].filter((status) => status === 200)).toHaveLength(1);
    expect(await balance({ ownerType: 'escrow' })).toBe(0);
    expect(await balance({ userId: seller.id })).toBe(received.status === 200 ? 190_000 : 0);
    expect(await balance({ userId: buyer.id })).toBe(before + (refunded.status === 200 ? 200_000 : 0));
  });

  it('refuses a refund of an order of other people, a short note and a non-Admin', async () => {
    const mine = await buyAndShip();
    const other = await buyAndShip();
    await hold(other.reportId, { orderId: other.orderId, hold: true, note: NOTE }).expect(200);
    expect((await refund(mine.reportId, { orderId: other.orderId, note: NOTE }).expect(404)).body.error.code).toBe('ORDER_NOT_FOUND');
    await refund(other.reportId, { orderId: other.orderId, note: '  abc  ' }).expect(400);
    await refund(other.reportId, { orderId: other.orderId, note: 'x'.repeat(301) }).expect(400);
    await refund(other.reportId, { orderId: other.orderId, note: NOTE }, authHeader(other.buyer.id)).expect(403);
    expect((await PurchaseOrder.findById(other.orderId))?.status).toBe('SHIPPING');
  });
});
