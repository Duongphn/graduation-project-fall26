import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { errorHandler } from '../src/middlewares/error-handler.js';
import {
  Category,
  ChildProfile,
  DonationRequest,
  PurchaseOrder,
  Toy,
  ToyBoxItem,
  User,
} from '../src/models/index.js';
import { createToyBoxRouter } from '../src/routes/toy-box.routes.js';
import { ToyBoxService } from '../src/services/toy-box.service.js';
import { domainEvents, type NotifyEvent } from '../src/utils/domain-events.js';
import { testAuth } from './support/test-auth.js';
import { useTestDatabase } from './support/test-database.js';

useTestDatabase();

// 2026-12-15 17:00 giờ Việt Nam
const FIXED_NOW = new Date('2026-12-15T10:00:00Z');
const ACQUIRED_AT = new Date('2026-10-01T03:00:00Z');
const service = new ToyBoxService(() => FIXED_NOW);

const app = express();
app.use(express.json());
app.use(testAuth);
app.use('/api/v1/toy-box', createToyBoxRouter(service));
app.use(errorHandler);

let buyerId: string;
let sellerId: string;
let otherId: string;
let activeCatId: string;
let hiddenCatId: string;
let counter = 0;
let notifications: NotifyEvent[] = [];
let stopListening: (() => void) | undefined;

const asUser = (id: string) => ({ 'x-test-user': id, 'x-test-role': 'USER' });
const flushEvents = () => new Promise((resolve) => setImmediate(resolve));

const createToy = (opts: {
  ownerId: string;
  title: string;
  maxAge: number;
  categoryId?: string;
  listingType?: 'rent' | 'sell' | 'donate';
}) =>
  Toy.create({
    ownerId: opts.ownerId,
    categoryId: opts.categoryId ?? activeCatId,
    title: opts.title,
    description: `Mô tả chi tiết của ${opts.title}, còn mới khoảng chín mươi phần trăm, đủ phụ kiện.`,
    condition: 'like_new',
    listingType: opts.listingType ?? 'sell',
    priceOrRate: 200_000,
    status: 'active',
    ageRange: { minAge: 0, maxAge: opts.maxAge },
    images: [{ url: `https://img.example/${opts.title}.jpg`, publicId: `toys/${counter}` }],
  });

const createPurchase = (toyId: string, status = 'COMPLETED', price = 200_000) => {
  counter += 1;
  return PurchaseOrder.create({
    code: `PO-TOYBOX-${counter}`,
    buyerId,
    sellerId,
    toyId,
    itemDetails: 'Đồ chơi',
    price,
    deliveryMethod: 'DELIVERY',
    status,
    ...(status === 'COMPLETED' ? { completedAt: ACQUIRED_AT } : {}),
  });
};

const createDonation = (toyId: string, status = 'completed') => {
  counter += 1;
  return DonationRequest.create({
    code: `DN-TOYBOX-${counter}`,
    donorId: sellerId,
    requestedBy: buyerId,
    toyId,
    receiver: { userId: buyerId },
    itemDetails: 'Đồ chơi tặng',
    deliveryMethod: 'drop_off',
    status,
    ...(status === 'completed' ? { completedAt: ACQUIRED_AT } : {}),
  });
};

const addChild = (userId: string, birthYear: number, birthMonth: number, isDefault = true) =>
  ChildProfile.create({ userId, nickname: 'Bé', birthYear, birthMonth, isDefault });

interface ItemBody {
  id: string;
  source: string;
  title: string;
  status: string;
  outgrown: boolean;
  price: number;
  categoryName: string;
  imageUrls: string[];
  relistedToyId?: string;
  relistedAs?: string;
}

const listBox = async (id = buyerId, filter?: string) => {
  const response = await request(app)
    .get('/api/v1/toy-box')
    .query(filter ? { filter } : {})
    .set(asUser(id));
  expect(response.status).toBe(200);
  return response.body.data as ItemBody[];
};

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    Category.deleteMany({}),
    Toy.deleteMany({}),
    PurchaseOrder.deleteMany({}),
    DonationRequest.deleteMany({}),
    ChildProfile.deleteMany({}),
    ToyBoxItem.deleteMany({}),
  ]);
  const [buyer, seller, other] = await User.create([
    { email: 'buyer@example.com', phone: '0911111111', passwordHash: 'x', fullName: 'Người mua' },
    { email: 'seller@example.com', phone: '0922222222', passwordHash: 'x', fullName: 'Người bán' },
    { email: 'other@example.com', phone: '0933333333', passwordHash: 'x', fullName: 'Người khác' },
  ]);
  buyerId = buyer!._id.toString();
  sellerId = seller!._id.toString();
  otherId = other!._id.toString();
  const [active, hidden] = await Category.create([
    { name: 'Lắp ráp', slug: 'lap-rap', status: 'active', displayOrder: 1 },
    { name: 'Danh mục ẩn', slug: 'danh-muc-an', status: 'hidden', displayOrder: 2 },
  ]);
  activeCatId = active!._id.toString();
  hiddenCatId = hidden!._id.toString();

  notifications = [];
  stopListening = domainEvents.subscribe('NOTIFY', (event) => {
    notifications.push(event);
  });
});

afterEach(() => {
  stopListening?.();
});

/** Người mua có: 1 đơn mua 1-3 tuổi, 1 quà tặng 0-1 tuổi, 1 đơn mua 12+, 1 đơn mua chưa hoàn tất. */
const seedAcquisitions = async () => {
  const lego = await createToy({ ownerId: sellerId, title: 'Lego Duplo', maxAge: 3 });
  const rattle = await createToy({
    ownerId: sellerId,
    title: 'Xúc xắc',
    maxAge: 1,
    listingType: 'donate',
  });
  const chess = await createToy({ ownerId: sellerId, title: 'Cờ vua', maxAge: 99 });
  const pending = await createToy({ ownerId: sellerId, title: 'Xe đang giao', maxAge: 3 });
  await createPurchase(lego._id.toString());
  await createDonation(rattle._id.toString());
  await createPurchase(chess._id.toString());
  await createPurchase(pending._id.toString(), 'SHIPPING');
  return { lego, rattle, chess };
};

describe('Toy box /api/v1/toy-box (UC38)', () => {
  it('đưa đồ đã mua / được tặng (đã hoàn tất) vào Toy box, sync lặp lại không tạo trùng', async () => {
    await seedAcquisitions();
    await addChild(buyerId, 2022, 6); // 4 tuổi 6 tháng

    const items = await listBox();
    expect(items.map((item) => item.title).sort()).toEqual(['Cờ vua', 'Lego Duplo', 'Xúc xắc']);
    const byTitle = new Map(items.map((item) => [item.title, item]));
    expect(byTitle.get('Lego Duplo')).toMatchObject({
      source: 'purchase',
      price: 200_000,
      outgrown: true,
      status: 'in_box',
      categoryName: 'Lắp ráp',
    });
    expect(byTitle.get('Xúc xắc')).toMatchObject({ source: 'donation', price: 0, outgrown: true });
    expect(byTitle.get('Cờ vua')!.outgrown).toBe(false);

    await listBox();
    expect(await ToyBoxItem.countDocuments({})).toBe(3);

    const outgrown = await listBox(buyerId, 'outgrown');
    expect(outgrown.map((item) => item.title).sort()).toEqual(['Lego Duplo', 'Xúc xắc']);
  });

  it('chỉ chật tuổi khi mọi hồ sơ trẻ đều đã quá tuổi; không có hồ sơ thì không chật', async () => {
    await seedAcquisitions();
    expect((await listBox()).every((item) => !item.outgrown)).toBe(true);

    await addChild(buyerId, 2022, 6);
    await addChild(buyerId, 2025, 6, false); // 1 tuổi 6 tháng: vẫn chơi được Lego 1-3
    const byTitle = new Map((await listBox()).map((item) => [item.title, item]));
    expect(byTitle.get('Lego Duplo')!.outgrown).toBe(false);
    expect(byTitle.get('Xúc xắc')!.outgrown).toBe(true);
  });

  it('vẫn giữ bản chụp khi người bán xóa tin gốc', async () => {
    const { lego } = await seedAcquisitions();
    await listBox();
    await Toy.deleteOne({ _id: lego._id });
    const item = (await listBox()).find((entry) => entry.title === 'Lego Duplo');
    expect(item?.imageUrls).toEqual(['https://img.example/Lego Duplo.jpg']);
  });

  it('System Scheduler nhắc mỗi người một thông báo cho các món chật tuổi, mỗi món chỉ một lần', async () => {
    await seedAcquisitions();
    await addChild(buyerId, 2022, 6);

    const first = await service.remindOutgrown();
    await flushEvents();
    expect(first).toEqual({ synced: 3, usersNotified: 1, itemsNotified: 2 });
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      notificationType: 'REMINDER',
      to: buyerId,
      title: 'Đồ chơi đã chật tuổi',
      link: '/toy-box',
    });
    expect(notifications[0]!.body).toContain('2 món');

    const second = await service.remindOutgrown();
    await flushEvents();
    expect(second).toEqual({ synced: 0, usersNotified: 0, itemsNotified: 0 });
    expect(notifications).toHaveLength(1);
  });

  it('không nhắc người dùng chưa có hồ sơ trẻ và không nhắc món đã đăng lại / đã bỏ', async () => {
    await seedAcquisitions();
    const result = await service.remindOutgrown();
    expect(result.usersNotified).toBe(0);

    await addChild(buyerId, 2022, 6);
    await ToyBoxItem.updateMany({}, { $set: { status: 'removed' } });
    expect((await service.remindOutgrown()).itemsNotified).toBe(0);
  });

  it('trả form điền sẵn từ tin cũ; danh mục đã ẩn thì để người dùng chọn lại', async () => {
    const hiddenToy = await createToy({
      ownerId: sellerId,
      title: 'Búp bê',
      maxAge: 6,
      categoryId: hiddenCatId,
    });
    await createPurchase(hiddenToy._id.toString(), 'COMPLETED', 350_000);
    await seedAcquisitions();
    const items = await listBox();

    const lego = items.find((item) => item.title === 'Lego Duplo')!;
    const draft = await request(app)
      .get(`/api/v1/toy-box/${lego.id}/relist-draft`)
      .set(asUser(buyerId));
    expect(draft.status).toBe(200);
    expect(draft.body.data).toMatchObject({
      itemId: lego.id,
      title: 'Lego Duplo',
      condition: 'like_new',
      categoryId: activeCatId,
      categoryName: 'Lắp ráp',
      ageRange: { minAge: 0, maxAge: 3 },
      originalListingType: 'sell',
      referencePrice: 200_000,
      referenceImageUrls: ['https://img.example/Lego Duplo.jpg'],
    });
    expect(draft.body.data.description).toContain('Lego Duplo');

    const doll = items.find((item) => item.title === 'Búp bê')!;
    const dollDraft = await request(app)
      .get(`/api/v1/toy-box/${doll.id}/relist-draft`)
      .set(asUser(buyerId));
    expect(dollDraft.body.data).toMatchObject({ categoryId: null, referencePrice: 350_000 });

    const foreign = await request(app)
      .get(`/api/v1/toy-box/${lego.id}/relist-draft`)
      .set(asUser(otherId));
    expect(foreign.status).toBe(404);
    expect(foreign.body.error.code).toBe('TOY_BOX_ITEM_NOT_FOUND');
  });

  it('gắn tin đăng lại với món đồ: chỉ tin mới của chính mình, mỗi tin một món', async () => {
    await seedAcquisitions();
    const items = await listBox();
    const lego = items.find((item) => item.title === 'Lego Duplo')!;
    const rattle = items.find((item) => item.title === 'Xúc xắc')!;

    const othersToy = await createToy({ ownerId: otherId, title: 'Tin người khác', maxAge: 3 });
    const forbidden = await request(app)
      .post(`/api/v1/toy-box/${lego.id}/relisted`)
      .set(asUser(buyerId))
      .send({ toyId: othersToy._id.toString() });
    expect(forbidden.status).toBe(403);

    const oldToy = await createToy({ ownerId: buyerId, title: 'Tin cũ', maxAge: 3 });
    await Toy.collection.updateOne(
      { _id: oldToy._id },
      { $set: { createdAt: new Date('2026-09-01T00:00:00Z') } },
    );
    const tooOld = await request(app)
      .post(`/api/v1/toy-box/${lego.id}/relisted`)
      .set(asUser(buyerId))
      .send({ toyId: oldToy._id.toString() });
    expect(tooOld.status).toBe(400);
    expect(tooOld.body.error.code).toBe('RELIST_LISTING_INVALID');

    const relist = await createToy({
      ownerId: buyerId,
      title: 'Lego Duplo cho thuê',
      maxAge: 3,
      listingType: 'rent',
    });
    const linked = await request(app)
      .post(`/api/v1/toy-box/${lego.id}/relisted`)
      .set(asUser(buyerId))
      .send({ toyId: relist._id.toString() });
    expect(linked.status).toBe(200);
    expect(linked.body.data).toMatchObject({
      status: 'relisted',
      relistedToyId: relist._id.toString(),
      relistedAs: 'rent',
      outgrown: false,
    });

    const again = await request(app)
      .get(`/api/v1/toy-box/${lego.id}/relist-draft`)
      .set(asUser(buyerId));
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('TOY_BOX_ITEM_ALREADY_RELISTED');

    const reused = await request(app)
      .post(`/api/v1/toy-box/${rattle.id}/relisted`)
      .set(asUser(buyerId))
      .send({ toyId: relist._id.toString() });
    expect(reused.status).toBe(409);
    expect(reused.body.error.code).toBe('RELIST_LISTING_ALREADY_LINKED');
  });

  // DEF-ST-118: tin đăng lại đã bị xóa.
  describe('khi tin đăng lại đã bị xóa', () => {
    const relistLego = async () => {
      await seedAcquisitions();
      const lego = (await listBox()).find((item) => item.title === 'Lego Duplo')!;
      const post = async (title: string) => {
        const toy = await createToy({ ownerId: buyerId, title, maxAge: 3, listingType: 'sell' });
        const linked = await request(app)
          .post(`/api/v1/toy-box/${lego.id}/relisted`)
          .set(asUser(buyerId))
          .send({ toyId: toy._id.toString() });
        return { toyId: toy._id.toString(), status: linked.status };
      };
      const draft = () =>
        request(app).get(`/api/v1/toy-box/${lego.id}/relist-draft`).set(asUser(buyerId));
      const current = async () => (await listBox()).find((item) => item.id === lego.id)!;
      return { lego, post, draft, current };
    };

    it('món đồ về lại Tủ đồ chơi và đăng lại được; còn tin (kể cả đang ẩn) thì vẫn chặn', async () => {
      const { post, draft, current } = await relistLego();
      const first = await post('Lego đăng lại');
      expect(first.status).toBe(200);
      await Toy.updateOne({ _id: first.toyId }, { $set: { status: 'hidden' } });
      expect((await draft()).status).toBe(409);
      expect((await post('Lego lần hai')).status).toBe(409);

      await Toy.deleteOne({ _id: first.toyId });
      const item = await current();
      expect(item.status).toBe('in_box');
      expect(item).not.toHaveProperty('relistedToyId');
      expect(item).not.toHaveProperty('relistedAs');
      expect((await draft()).status).toBe(200);

      const second = await post('Lego lần ba');
      expect(second.status).toBe(200);
      expect(await current()).toMatchObject({ status: 'relisted', relistedToyId: second.toyId });
      expect((await draft()).status).toBe(409);
    });

    it('mở thẳng form đăng lại cũng được, không cần xem danh sách trước', async () => {
      const { post, draft } = await relistLego();
      const first = await post('Lego đăng lại');
      await Toy.deleteOne({ _id: first.toyId });
      expect((await draft()).status).toBe(200);
    });

    it('tin đã bán xong rồi mới xóa: vẫn là đã đăng lại nhưng không còn link', async () => {
      const { post, draft, current } = await relistLego();
      const first = await post('Lego đăng lại');
      counter += 1;
      await PurchaseOrder.create({
        code: `PO-TOYBOX-${counter}`,
        buyerId: otherId,
        sellerId: buyerId,
        toyId: first.toyId,
        itemDetails: 'Đồ chơi',
        price: 100_000,
        deliveryMethod: 'DELIVERY',
        status: 'COMPLETED',
        completedAt: FIXED_NOW,
      });
      await Toy.deleteOne({ _id: first.toyId });
      const item = await current();
      expect(item).toMatchObject({ status: 'relisted', relistedAs: 'sell' });
      expect(item).not.toHaveProperty('relistedToyId');
      expect((await draft()).status).toBe(409);
    });
  });

  it('bỏ món khỏi Toy box: không hiện lại kể cả khi sync chạy tiếp', async () => {
    await seedAcquisitions();
    const lego = (await listBox()).find((item) => item.title === 'Lego Duplo')!;

    const removed = await request(app).delete(`/api/v1/toy-box/${lego.id}`).set(asUser(buyerId));
    expect(removed.status).toBe(200);

    const items = await listBox();
    expect(items.map((item) => item.title)).not.toContain('Lego Duplo');
    expect(await ToyBoxItem.countDocuments({})).toBe(3);
  });

  it('kiểm tra đầu vào và đăng nhập', async () => {
    expect((await request(app).get('/api/v1/toy-box')).status).toBe(401);
    const badFilter = await request(app)
      .get('/api/v1/toy-box')
      .query({ filter: 'abc' })
      .set(asUser(buyerId));
    expect(badFilter.status).toBe(400);
    const badId = await request(app)
      .post('/api/v1/toy-box/not-an-id/relisted')
      .set(asUser(buyerId))
      .send({ toyId: 'x' });
    expect(badId.status).toBe(400);
  });
});
