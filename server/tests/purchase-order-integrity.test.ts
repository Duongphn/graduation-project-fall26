import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { Category, PurchaseOrder, Toy, Wallet } from '../src/models/index.js';
import { authHeader, createUser, fund } from './helpers/rental-fixtures.js';
import { resetDatabase, startReplSet, stopReplSet } from './helpers/replset.js';

// UC12 / UC13 – money and stock integrity when requests arrive together or twice: one toy is
// sold once (anti double sale), the seller is paid once, and money only moves between wallets.

const PHOTOS = [{ url: 'https://res.cloudinary.com/demo/box.jpg', publicId: 'box_1' }];
const DELIVERY = {
  deliveryMethod: 'DELIVERY',
  recipientName: 'Nguyễn Văn Mua',
  recipientPhone: '0912345678',
  province: 'Hà Nội',
  ward: 'Dịch Vọng Hậu',
  street: '144 Xuân Thủy',
};

describe('Purchase order integrity (UC12, UC13)', () => {
  const app = createApp();

  beforeAll(async () => {
    await startReplSet();
  });

  afterAll(async () => {
    await stopReplSet();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  const createSellToy = async (ownerId: string, price = 200_000) => {
    const category =
      (await Category.findOne()) ??
      (await Category.create({ name: 'Đồ chơi bán lại', slug: 'do-choi-ban-lai', status: 'active', displayOrder: 1 }));
    return Toy.create({
      ownerId: new mongoose.Types.ObjectId(ownerId),
      categoryId: category._id,
      title: 'Bộ Lego Siêu Xe',
      description: 'Lego chính hãng còn mới 95%, đầy đủ hộp và sách hướng dẫn lắp ráp.',
      condition: 'used_good',
      listingType: 'sell',
      priceOrRate: price,
      status: 'active',
      quantity: 1,
      bookingVersion: 0,
      ageRange: { minAge: 6, maxAge: 12 },
      images: [{ url: 'https://res.cloudinary.com/demo/lego.jpg', publicId: 'lego_sample' }],
    });
  };

  /** Every wallet's balance summed: escrow, platform and users. Buying or paying out never changes it. */
  const totalMoney = async () => {
    const [row] = await Wallet.aggregate<{ total: number }>([{ $group: { _id: null, total: { $sum: '$balance' } } }]);
    return row?.total ?? 0;
  };

  const walletOf = async (userId: string) =>
    (await request(app).get('/api/v1/wallets/me').set(authHeader(userId))).body.data as {
      availableBalance: number;
      holdingBalance: number;
    };

  const buy = (buyerId: string, toyId: string) =>
    request(app).post('/api/v1/purchase-orders/buy-now').set(authHeader(buyerId)).send({ toyId, ...DELIVERY });

  const shippedOrder = async () => {
    const seller = await createUser();
    const buyer = await createUser();
    const toy = await createSellToy(seller.id, 200_000);
    await fund(buyer.id, 300_000);
    const bought = await buy(buyer.id, toy.id);
    expect(bought.status).toBe(201);
    const orderId = bought.body.data.id as string;
    const shipped = await request(app)
      .post(`/api/v1/purchase-orders/${orderId}/ship`)
      .set(authHeader(seller.id))
      .send({ carrierName: 'Giao Hàng Nhanh (GHN)', trackingCode: 'GHN12345678', photos: PHOTOS });
    expect(shipped.status).toBe(200);
    return { seller, buyer, toy, orderId };
  };

  it('UC12: two buyers pressing "Mua ngay" together – one order, one payment, the other keeps their money', async () => {
    const seller = await createUser();
    const [first, second] = await Promise.all([createUser(), createUser()]);
    const toy = await createSellToy(seller.id, 200_000);
    await Promise.all([fund(first.id, 500_000), fund(second.id, 500_000)]);
    const before = await totalMoney();

    const results = await Promise.all([buy(first.id, toy.id), buy(second.id, toy.id)]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    const loser = results.find((res) => res.status === 409)!;
    expect(loser.body.error.code).toBe('TOY_ALREADY_SOLD');
    expect(await PurchaseOrder.countDocuments({ toyId: toy._id })).toBe(1);
    expect(await Toy.findById(toy.id).lean()).toMatchObject({ status: 'hidden', quantity: 0 });

    // The winner has 230k held; the loser's wallet is untouched
    const winnerId = results[0]!.status === 201 ? first.id : second.id;
    const loserId = winnerId === first.id ? second.id : first.id;
    expect(await walletOf(winnerId)).toMatchObject({ availableBalance: 270_000, holdingBalance: 230_000 });
    expect(await walletOf(loserId)).toMatchObject({ availableBalance: 500_000, holdingBalance: 0 });
    expect(await totalMoney()).toBe(before);
  });

  it('UC12: the same buyer double-clicking gets one order and pays once', async () => {
    const seller = await createUser();
    const buyer = await createUser();
    const toy = await createSellToy(seller.id, 200_000);
    await fund(buyer.id, 1_000_000);

    const results = await Promise.all([buy(buyer.id, toy.id), buy(buyer.id, toy.id)]);

    expect(results.filter((res) => res.status === 201)).toHaveLength(1);
    expect(await PurchaseOrder.countDocuments()).toBe(1);
    expect((await walletOf(buyer.id)).availableBalance).toBe(770_000);
  });

  it('UC13: "Đã nhận & hài lòng" pressed twice pays the seller once', async () => {
    const { seller, buyer, orderId } = await shippedOrder();
    const before = await totalMoney();

    const results = await Promise.all([
      request(app).post(`/api/v1/purchase-orders/${orderId}/receive`).set(authHeader(buyer.id)).send(),
      request(app).post(`/api/v1/purchase-orders/${orderId}/receive`).set(authHeader(buyer.id)).send(),
    ]);

    expect(results.filter((res) => res.status === 200)).toHaveLength(1);
    // 200k item + 30k delivery − 5% commission on 200k = 220k, paid once
    expect((await walletOf(seller.id)).availableBalance).toBe(220_000);
    expect((await walletOf(buyer.id)).holdingBalance).toBe(0);
    expect(await totalMoney()).toBe(before);

    const again = await request(app).post(`/api/v1/purchase-orders/${orderId}/receive`).set(authHeader(buyer.id)).send();
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('INVALID_ORDER_STATUS');
    expect((await walletOf(seller.id)).availableBalance).toBe(220_000);
  });

  it('UC13: the completed order shows the toy as sold to its owner and keeps it off the market', async () => {
    const { seller, buyer, toy, orderId } = await shippedOrder();
    await request(app).post(`/api/v1/purchase-orders/${orderId}/receive`).set(authHeader(buyer.id)).send();

    expect(await PurchaseOrder.findById(orderId).lean()).toMatchObject({ status: 'COMPLETED' });
    // "Sold" is derived from the completed order: the toy itself stays hidden with no stock
    expect(await Toy.findById(toy.id).lean()).toMatchObject({ status: 'hidden', quantity: 0 });
    const mine = await request(app).get('/api/v1/toys/mine').set(authHeader(seller.id));
    expect(mine.status).toBe(200);
    const listed = (mine.body.items ?? mine.body.data?.items ?? []) as Array<{ id: string; status: string }>;
    expect(listed.find((item) => item.id === toy.id)?.status).toBe('sold');
    const other = await createUser();
    await fund(other.id, 500_000);
    expect((await buy(other.id, toy.id)).status).toBe(409);
  });

  it('UC13: the seller cannot ship twice, and a shipped order keeps its first tracking code', async () => {
    const { seller, orderId } = await shippedOrder();

    const again = await request(app)
      .post(`/api/v1/purchase-orders/${orderId}/ship`)
      .set(authHeader(seller.id))
      .send({ carrierName: 'Viettel Post', trackingCode: 'VTP99999999', photos: PHOTOS });

    expect(again.status).toBeGreaterThanOrEqual(400);
    expect((await PurchaseOrder.findById(orderId).lean())?.shippingInfo?.trackingCode).toBe('GHN12345678');
  });
});
