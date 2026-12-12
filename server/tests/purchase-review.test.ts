import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PurchaseOrder, Review, Toy, User } from '../src/models/index.js';
import {
  authHeader,
  buildRentalApp,
  createRentToy,
  createUser,
  FakeClock,
} from './helpers/rental-fixtures.js';
import { resetDatabase, startReplSet, stopReplSet } from './helpers/replset.js';

const COMPLETED_AT = new Date('2026-11-01T03:00:00Z');
const DAY = 86_400_000;

let orderCounter = 0;

async function createPurchase(opts: {
  buyerId: string;
  sellerId: string;
  toyId: string;
  status?: string;
  completedAt?: Date;
}) {
  orderCounter += 1;
  const status = opts.status ?? 'COMPLETED';
  const completedAt = status === 'COMPLETED' ? (opts.completedAt ?? COMPLETED_AT) : undefined;
  return PurchaseOrder.create({
    code: `PO-REVIEW-${orderCounter}`,
    buyerId: opts.buyerId,
    sellerId: opts.sellerId,
    toyId: opts.toyId,
    itemDetails: JSON.stringify({ title: 'Lego Siêu Xe' }),
    price: 200_000,
    deliveryMethod: 'DELIVERY',
    pricing: {
      itemPrice: 200_000,
      shippingFee: 30_000,
      platformFee: 10_000,
      totalPayable: 230_000,
      sellerNet: 220_000,
    },
    status,
    ...(completedAt
      ? {
          completedAt,
          settlement: { settledAt: completedAt, sellerReceived: 220_000, platformFee: 10_000 },
        }
      : {}),
  });
}

describe('UC24: the Buyer reviews a completed purchase order', () => {
  let app: any;
  let clock: FakeClock;
  let notifier: any;
  let buyerId: string;
  let sellerId: string;
  let buyerAuth: any;
  let sellerAuth: any;
  let toyId: string;
  let orderId: string;

  const post = (id: string, auth: any, body: unknown) =>
    request(app).post(`/api/v1/purchase-orders/${id}/reviews`).set(auth).send(body as object);
  const get = (id: string, auth: any) =>
    request(app).get(`/api/v1/purchase-orders/${id}/reviews`).set(auth);
  const valid = { userRating: 5, toyRating: 4, comment: 'Đóng gói cẩn thận, đúng mô tả' };

  beforeAll(async () => {
    await startReplSet();
  });
  afterAll(async () => {
    await stopReplSet();
  });
  beforeEach(async () => {
    await resetDatabase();
    clock = new FakeClock('2026-11-02T03:00:00Z');
    const built = buildRentalApp(clock);
    app = built.app;
    notifier = built.notifier;
    buyerId = String((await createUser())._id);
    sellerId = String((await createUser())._id);
    buyerAuth = authHeader(buyerId);
    sellerAuth = authHeader(sellerId);
    toyId = String((await createRentToy(sellerId, { listingType: 'sell' }))._id);
    orderId = String((await createPurchase({ buyerId, sellerId, toyId }))._id);
  });

  it('the Buyer rates the Seller and the toy; the Seller is notified', async () => {
    const res = await post(orderId, buyerAuth, valid);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({
      direction: 'BUYER_TO_SELLER',
      userRating: 5,
      toyRating: 4,
      comment: 'Đóng gói cẩn thận, đúng mô tả',
    });
    expect(res.body.data.reviewer.id).toBe(buyerId);
    expect(res.body.data.reviewer.phone).toBeUndefined();

    const saved = await Review.findOne({ orderType: 'purchase_order', orderId });
    expect(saved?.revieweeId.toString()).toBe(sellerId);
    expect((await Toy.findById(toyId))?.rating).toMatchObject({ sum: 4, count: 1 });

    const sent = notifier.sent.filter((n: any) => n.userId === sellerId);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      title: 'Bạn có đánh giá mới',
      type: 'PURCHASE_ORDER',
      link: `/purchases/${orderId}`,
    });
  });

  it("does not change the Seller's or the Buyer's Trust Score", async () => {
    expect((await post(orderId, buyerAuth, { userRating: 1, toyRating: 1 })).status).toBe(201);
    expect((await User.findById(sellerId))?.trust?.score).toBe(80);
    expect((await User.findById(buyerId))?.trust?.score).toBe(80);
  });

  it('refuses the Seller with 403: Sellers do not rate Buyers', async () => {
    const res = await post(orderId, sellerAuth, { userRating: 5 });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
    expect(await Review.countDocuments()).toBe(0);
  });

  it('refuses someone who is not a party with 403', async () => {
    const stranger = authHeader(String((await createUser())._id));
    expect((await post(orderId, stranger, valid)).status).toBe(403);
    expect((await get(orderId, stranger)).status).toBe(403);
  });

  it('answers 400 for a bad id and 404 for an unknown order', async () => {
    expect((await post('abc', buyerAuth, valid)).body.error.code).toBe('INVALID_ORDER_ID');
    const res = await post(String(new mongoose.Types.ObjectId()), buyerAuth, valid);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ORDER_NOT_FOUND');
  });

  it.each(['PAID', 'SHIPPING', 'DELIVERED', 'CANCELLED', 'DISPUTING'])(
    'refuses an order in %s with 409 ORDER_NOT_COMPLETED',
    async (status) => {
      const id = String((await createPurchase({ buyerId, sellerId, toyId, status }))._id);
      const res = await post(id, buyerAuth, valid);
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('ORDER_NOT_COMPLETED');
      const view = await get(id, buyerAuth);
      expect(view.body.data).toMatchObject({ canReview: false, reviewDeadline: null });
    },
  );

  it('accepts on the last moment of the window and refuses after it (409 REVIEW_WINDOW_CLOSED)', async () => {
    clock.set(new Date(COMPLETED_AT.getTime() + 14 * DAY));
    expect((await get(orderId, buyerAuth)).body.data.canReview).toBe(true);

    clock.set(new Date(COMPLETED_AT.getTime() + 14 * DAY + 1));
    const res = await post(orderId, buyerAuth, valid);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('REVIEW_WINDOW_CLOSED');
    expect((await get(orderId, buyerAuth)).body.data.canReview).toBe(false);
  });

  it('refuses a second review with 409 ALREADY_REVIEWED and counts the toy once', async () => {
    expect((await post(orderId, buyerAuth, valid)).status).toBe(201);
    const again = await post(orderId, buyerAuth, { userRating: 1, toyRating: 1 });
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_REVIEWED');
    expect(await Review.countDocuments({ orderId })).toBe(1);
    expect((await Toy.findById(toyId))?.rating).toMatchObject({ sum: 4, count: 1 });
  });

  it.each([
    'Gọi mình 0912 345 678 nhé',
    'Liên hệ +84912345678',
    'Xem thêm tại https://example.com',
    'mail: ban@example.com',
  ])('refuses contact details in the comment: %s', async (comment) => {
    const res = await post(orderId, buyerAuth, { userRating: 4, toyRating: 4, comment });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('CONTACT_DETAILS_NOT_ALLOWED');
    expect(await Review.countDocuments()).toBe(0);
  });

  it('requires both ratings as integers 1 to 5', async () => {
    const noToy = await post(orderId, buyerAuth, { userRating: 5 });
    expect(noToy.status).toBe(400);
    expect(noToy.body.error.code).toBe('VALIDATION_ERROR');
    expect((await post(orderId, buyerAuth, { userRating: 6, toyRating: 4 })).status).toBe(400);
    expect((await post(orderId, buyerAuth, { userRating: 5, toyRating: 0 })).status).toBe(400);
  });

  it('GET: the Buyer sees their review; the Seller sees it as received and cannot review', async () => {
    const before = await get(orderId, buyerAuth);
    expect(before.status).toBe(200);
    expect(before.body.data).toMatchObject({
      myReview: null,
      theirReview: null,
      canReview: true,
      reviewDeadline: new Date(COMPLETED_AT.getTime() + 14 * DAY).toISOString(),
    });
    expect((await get(orderId, sellerAuth)).body.data.canReview).toBe(false);

    await post(orderId, buyerAuth, valid);
    const mine = (await get(orderId, buyerAuth)).body.data;
    expect(mine.myReview.direction).toBe('BUYER_TO_SELLER');
    expect(mine.theirReview).toBeNull();
    expect(mine.canReview).toBe(false);

    const seller = (await get(orderId, sellerAuth)).body.data;
    expect(seller.myReview).toBeNull();
    expect(seller.theirReview.userRating).toBe(5);
    expect(seller.canReview).toBe(false);
  });

  it('lists the review under the Seller (role=seller) and under the toy', async () => {
    await post(orderId, buyerAuth, valid);
    const all = await request(app).get(`/api/v1/users/${sellerId}/reviews`);
    expect(all.body.data.total).toBe(1);
    const asSeller = await request(app).get(`/api/v1/users/${sellerId}/reviews?role=seller`);
    expect(asSeller.body.data.items[0].direction).toBe('BUYER_TO_SELLER');
    const asOwner = await request(app).get(`/api/v1/users/${sellerId}/reviews?role=owner`);
    expect(asOwner.body.data.total).toBe(0);

    const toy = await request(app).get(`/api/v1/toys/${toyId}/reviews`);
    expect(toy.status).toBe(200);
    expect(toy.body.data.items).toHaveLength(1);
    expect(toy.body.data.items[0].toyRating).toBe(4);
  });
});
