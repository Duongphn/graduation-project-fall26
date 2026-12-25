import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { Category, PurchaseOrder, Toy, Wallet } from '../src/models/index.js';
import { Notification } from '../src/models/notification.model.js';
import { WalletLedgerRepository } from '../src/repositories/wallet-ledger.repository.js';
import { subscribeNotifications } from '../src/services/notification.subscriptions.js';
import { PurchaseOrderService } from '../src/services/purchase-order.service.js';
import { deliverPurchase, purchasePhotos } from './helpers/purchase-fixtures.js';
import { authHeader, createUser, fund } from './helpers/rental-fixtures.js';
import { resetDatabase, startReplSet, stopReplSet } from './helpers/replset.js';

const purchases = '/api/v1/purchase-orders';

describe('Purchase Order Deliver & Receive API', () => {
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

  async function createSellToy(ownerId: string, price = 200_000) {
    let category = await Category.findOne();
    if (!category) {
      category = await Category.create({
        name: 'Đồ chơi bán lại',
        slug: 'do-choi-ban-lai',
        status: 'active',
        displayOrder: 1,
      });
    }

    return Toy.create({
      ownerId: new mongoose.Types.ObjectId(ownerId),
      categoryId: category._id,
      title: 'Bộ đồ chơi Lego Siêu Xe',
      description: 'Lego chính hãng còn mới 95%, đầy đủ hộp và sách hướng dẫn',
      condition: 'used_good',
      listingType: 'sell',
      priceOrRate: price,
      status: 'active',
      quantity: 1,
      bookingVersion: 0,
      ageRange: { minAge: 6, maxAge: 12 },
      images: [
        {
          url: 'https://res.cloudinary.com/demo/lego.jpg',
          publicId: 'lego_sample',
        },
      ],
    });
  }

  async function createPaidOrder(buyerId: string, sellerId: string, price = 200_000) {
    const toy = await createSellToy(sellerId, price);
    const shippingFee = 30_000;
    const totalPayable = price + shippingFee;

    // Nạp tiền cho người mua
    await fund(buyerId, totalPayable + 50_000);

    // Mua ngay qua API để tiền vào Escrow và tin bị khóa
    const buyRes = await request(app)
      .post('/api/v1/purchase-orders/buy-now')
      .set(authHeader(buyerId))
      .send({
        toyId: toy._id.toString(),
        deliveryMethod: 'DELIVERY',
        recipientName: 'Nguyễn Văn Mua',
        recipientPhone: '0912345678',
        province: 'Hà Nội',
        ward: 'Phường Bến Nghé',
        street: '123 Đường Cầu Giấy',
      });

    expect(buyRes.status).toBe(201);
    return {
      orderId: buyRes.body.data.id,
      code: buyRes.body.data.code,
      toyId: toy._id.toString(),
      price,
      shippingFee,
      totalPayable,
    };
  }

  describe('GET /api/v1/toys/:toyId với tin bán lại (DEF-ST-87)', () => {
    it('tin đang bán: 200, sold false', async () => {
      const seller = await createUser();
      const onSale = await createSellToy(seller.id);
      const fresh = await request(app).get(`/api/v1/toys/${onSale._id.toString()}`);
      expect(fresh.status).toBe(200);
      expect(fresh.body.sold).toBe(false);
    });

    it('tin bị ẩn mà không có đơn hoàn tất vẫn 404; đơn bị huỷ không làm tin thành đã bán', async () => {
      const seller = await createUser();
      const hidden = await createSellToy(seller.id);
      await Toy.updateOne({ _id: hidden._id }, { status: 'hidden' });
      await PurchaseOrder.create({
        code: 'PO-CANCELLED-1',
        buyerId: new mongoose.Types.ObjectId(),
        sellerId: hidden.ownerId,
        toyId: hidden._id,
        itemDetails: hidden.title,
        price: 200_000,
        deliveryMethod: 'LOCAL_PICKUP',
        status: 'CANCELLED',
      });

      const res = await request(app).get(`/api/v1/toys/${hidden._id.toString()}`);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('tin cho thuê bị ẩn không bao giờ hiện là đã bán', async () => {
      const seller = await createUser();
      const toy = await createSellToy(seller.id);
      await Toy.updateOne({ _id: toy._id }, { listingType: 'rent', depositPrice: 100_000, status: 'hidden' });
      await PurchaseOrder.create({
        code: 'PO-ODD-1',
        buyerId: new mongoose.Types.ObjectId(),
        sellerId: toy.ownerId,
        toyId: toy._id,
        itemDetails: toy.title,
        price: 200_000,
        deliveryMethod: 'LOCAL_PICKUP',
        status: 'COMPLETED',
      });

      const res = await request(app).get(`/api/v1/toys/${toy._id.toString()}`);
      expect(res.status).toBe(404);
    });
  });

  describe('POST /api/v1/purchase-orders/:orderId/ship (Seller gửi hàng)', () => {
    it('từ chối nếu không phải người bán', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const stranger = await createUser();
      const order = await createPaidOrder(buyer.id, seller.id);

      const res = await request(app)
        .post(`/api/v1/purchase-orders/${order.orderId}/ship`)
        .set(authHeader(stranger.id))
        .send({
          carrierName: 'Giao Hàng Nhanh',
          trackingCode: 'GHN123456',
        });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('từ chối nếu người mua cố tình gọi ship', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const order = await createPaidOrder(buyer.id, seller.id);

      const res = await request(app)
        .post(`/api/v1/purchase-orders/${order.orderId}/ship`)
        .set(authHeader(buyer.id))
        .send({
          carrierName: 'Giao Hàng Nhanh',
          trackingCode: 'GHN123456',
        });

      expect(res.status).toBe(403);
    });

    it('seller xác nhận gửi hàng thành công, cập nhật SHIPPING và thông tin vận đơn', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const order = await createPaidOrder(buyer.id, seller.id);

      const res = await request(app)
        .post(`/api/v1/purchase-orders/${order.orderId}/ship`)
        .set(authHeader(seller.id))
        .send({
          carrierName: 'Giao Hàng Tiết Kiệm',
          trackingCode: 'GHTK-HN-998877',
          photos: purchasePhotos(seller.id),
          note: 'Đã giao cho bưu tá tại bưu cục Cầu Giấy',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('SHIPPING');
      expect(res.body.data.shippingInfo.carrierName).toBe('Giao Hàng Tiết Kiệm');
      expect(res.body.data.shippingInfo.trackingCode).toBe('GHTK-HN-998877');
      expect(res.body.data.shippingInfo.photos).toHaveLength(1);
      expect(res.body.data.shippedAt).toBeDefined();
      expect(res.body.data.timer.dueAt).toBeDefined();

      // Kiểm tra DB
      const orderInDb = await PurchaseOrder.findById(order.orderId);
      expect(orderInDb?.status).toBe('SHIPPING');
      expect(orderInDb?.shippingInfo?.trackingCode).toBe('GHTK-HN-998877');
    });
  });

  describe('Ảnh gửi hàng và nhận hàng là ảnh tải lên ToyFlow (DEF-ST-88, GB-20)', () => {
    const post = (orderId: string, step: 'ship' | 'deliver', userId: string, photos: unknown) =>
      request(app)
        .post(`${purchases}/${orderId}/${step}`)
        .set(authHeader(userId))
        .send(step === 'ship' ? { carrierName: 'Viettel Post', trackingCode: 'VT1', photos } : { photos });

    /** Mọi cách gửi ảnh không phải ảnh ToyFlow của chính người gọi */
    const badPhotos = (userId: string, otherId: string) => {
      const own = purchasePhotos(userId)[0]!;
      return {
        'URL ngoài': [{ url: 'https://example.com/not-a-photo.txt', publicId: own.publicId }],
        'URL ngoài, không publicId': [{ url: 'https://example.com/not-a-photo.txt' }],
        'thiếu publicId': [{ url: own.url }],
        'url của ảnh khác': [{ url: purchasePhotos(userId, 'khac')[0]!.url, publicId: own.publicId }],
        'tên miền giả': [{ ...own, url: own.url.replace('res.cloudinary.com', 'res.cloudinary.com.evil.vn') }],
        http: [{ ...own, url: own.url.replace('https:', 'http:') }],
        'không phải ảnh': [{ ...own, url: own.url.replace(/jpg$/, 'pdf') }],
        'sai mục đích': [
          { url: own.url.replace('/toys/', '/avatars/'), publicId: own.publicId.replace('/toys/', '/avatars/') },
        ],
        'một ảnh đúng, một ảnh ngoài': [own, { url: 'https://example.com/a.jpg', publicId: 'a' }],
        'ảnh của người khác': purchasePhotos(otherId),
      };
    };

    it('từ chối ảnh gửi hàng và ảnh nhận hàng không hợp lệ, đơn giữ nguyên trạng thái', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const { orderId } = await createPaidOrder(buyer.id, seller.id);

      for (const [name, photos] of Object.entries(badPhotos(seller.id, buyer.id))) {
        const res = await post(orderId, 'ship', seller.id, photos);
        expect(res.status, name).toBe(name === 'ảnh của người khác' ? 422 : 400);
      }
      expect((await PurchaseOrder.findById(orderId))?.status).toBe('PAID');

      await post(orderId, 'ship', seller.id, purchasePhotos(seller.id)).expect(200);
      for (const [name, photos] of Object.entries(badPhotos(buyer.id, seller.id))) {
        const res = await post(orderId, 'deliver', buyer.id, photos);
        expect(res.status, name).toBe(name === 'ảnh của người khác' ? 422 : 400);
      }
      expect((await PurchaseOrder.findById(orderId))?.status).toBe('SHIPPING');
    });

    it('người mua phải có ảnh nhận hàng trước khi xác nhận nhận hàng (UC14 bước 3)', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const { orderId } = await createPaidOrder(buyer.id, seller.id);
      await post(orderId, 'ship', seller.id, purchasePhotos(seller.id)).expect(200);

      const early = await request(app).post(`${purchases}/${orderId}/receive`).set(authHeader(buyer.id));
      expect(early.status).toBe(400);
      expect(early.body.error.code).toBe('RECEIPT_PHOTO_REQUIRED');

      const noPhoto = await post(orderId, 'deliver', buyer.id, []);
      expect(noPhoto.status).toBe(400);
      expect(noPhoto.body.error.code).toBe('RECEIPT_PHOTO_REQUIRED');

      const delivered = await deliverPurchase(app, orderId, buyer.id).expect(200);
      expect(delivered.body.data.status).toBe('DELIVERED');
      expect(delivered.body.data.receiptPhotos).toHaveLength(1);
      await request(app).post(`${purchases}/${orderId}/receive`).set(authHeader(buyer.id)).expect(200);
    });
  });

  describe('Xem đơn: Admin, lịch sử trạng thái và bộ lọc', () => {
    it('DEF-IT-43: Admin xem được đơn nhưng không thao tác được; người ngoài không xem được', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const stranger = await createUser();
      const admin = await createUser({ role: 'ADMIN' });
      const { orderId, code } = await createPaidOrder(buyer.id, seller.id);
      const asAdmin = authHeader(admin.id, 'ADMIN');

      const seen = await request(app).get(`${purchases}/${orderId}`).set(asAdmin);
      expect(seen.status).toBe(200);
      expect(seen.body.data).toMatchObject({
        code,
        status: 'PAID',
        buyerName: buyer.fullName,
        sellerName: seller.fullName,
      });

      const actions: Record<string, unknown> = {
        ship: { carrierName: 'Viettel Post', trackingCode: 'VT1', photos: purchasePhotos(admin.id) },
        deliver: { photos: purchasePhotos(admin.id) },
        receive: {},
        cancel: { reason: 'Admin muốn huỷ đơn này' },
      };
      for (const [action, body] of Object.entries(actions)) {
        const res = await request(app).post(`${purchases}/${orderId}/${action}`).set(asAdmin).send(body as object);
        expect(res.status, action).toBe(403);
      }
      for (const list of ['mine', 'sold']) {
        expect((await request(app).get(`${purchases}/${list}`).set(asAdmin)).status).toBe(403);
      }
      expect((await PurchaseOrder.findById(orderId))?.status).toBe('PAID');

      expect((await request(app).get(`${purchases}/${orderId}`).set(authHeader(stranger.id))).status).toBe(403);
      expect((await request(app).get(`${purchases}/${orderId}`)).status).toBe(401);
    });

    it('DEF-ST-37: lịch sử ghi trạng thái, thời điểm và người làm; huỷ và tự hoàn tất ghi đúng người', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const detail = async (orderId: string) =>
        (await request(app).get(`${purchases}/${orderId}`).set(authHeader(buyer.id)).expect(200)).body.data.history as Array<{
          status: string;
          at: string;
          by: string;
          userId?: string;
        }>;
      const ship = (orderId: string) =>
        request(app)
          .post(`${purchases}/${orderId}/ship`)
          .set(authHeader(seller.id))
          .send({ carrierName: 'Viettel Post', trackingCode: 'VT1', photos: purchasePhotos(seller.id) })
          .expect(200);

      const done = await createPaidOrder(buyer.id, seller.id);
      await ship(done.orderId);
      await deliverPurchase(app, done.orderId, buyer.id).expect(200);
      await request(app).post(`${purchases}/${done.orderId}/receive`).set(authHeader(buyer.id)).expect(200);
      const history = await detail(done.orderId);
      expect(history.map(({ status, by, userId }) => [status, by, userId])).toEqual([
        ['PAID', 'BUYER', buyer.id],
        ['SHIPPING', 'SELLER', seller.id],
        ['DELIVERED', 'BUYER', buyer.id],
        ['COMPLETED', 'BUYER', buyer.id],
      ]);
      expect(history.every((entry) => !Number.isNaN(Date.parse(entry.at)))).toBe(true);

      const cancelled = await createPaidOrder(buyer.id, seller.id);
      await request(app)
        .post(`${purchases}/${cancelled.orderId}/cancel`)
        .set(authHeader(seller.id))
        .send({ reason: 'Đồ chơi bị hỏng rồi' })
        .expect(200);
      expect((await detail(cancelled.orderId)).at(-1)).toMatchObject({ status: 'CANCELLED', by: 'SELLER', userId: seller.id });

      const auto = await createPaidOrder(buyer.id, seller.id);
      await ship(auto.orderId);
      await new PurchaseOrderService(new WalletLedgerRepository()).runDueTimers(new Date(Date.now() + 8 * 86_400_000));
      const last = (await detail(auto.orderId)).at(-1);
      expect(last).toMatchObject({ status: 'COMPLETED', by: 'SYSTEM' });
      expect(last?.userId).toBeUndefined();
    });

    it('DEF-ST-37: lọc đơn mua và đơn bán theo trạng thái', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const paid = await createPaidOrder(buyer.id, seller.id);
      const cancelled = await createPaidOrder(buyer.id, seller.id);
      await request(app)
        .post(`${purchases}/${cancelled.orderId}/cancel`)
        .set(authHeader(buyer.id))
        .send({ reason: 'Mình đổi ý rồi nhé' })
        .expect(200);
      const get = (list: 'mine' | 'sold', query: string) =>
        request(app).get(`${purchases}/${list}${query}`).set(authHeader(list === 'mine' ? buyer.id : seller.id));

      for (const list of ['mine', 'sold'] as const) {
        expect((await get(list, '')).body.data.total).toBe(2);
        for (const typed of ['PAID', 'paid', '%20Paid%20']) {
          const res = await get(list, `?status=${typed}`);
          expect(res.body.data.items.map((item: { id: string }) => item.id)).toEqual([paid.orderId]);
          expect(res.body.data.total).toBe(1);
        }
        expect((await get(list, '?status=CANCELLED')).body.data.items[0].id).toBe(cancelled.orderId);
        expect((await get(list, '?status=COMPLETED')).body.data).toMatchObject({ items: [], total: 0 });
        for (const bad of ['?status=ABC', '?status=', '?page=0', '?page=abc', '?limit=101']) {
          expect((await get(list, bad)).status, bad).toBe(400);
        }
      }
    });

    it('DEF-IT-42: hoàn tất đơn thì cả người mua và người bán đều có thông báo; mua ngay chỉ báo người bán', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const stop = subscribeNotifications({ mailer: { send: async () => ({ delivered: false }) } });
      try {
        const { orderId } = await createPaidOrder(buyer.id, seller.id);
        await vi.waitFor(async () =>
          expect(await Notification.countDocuments({ userId: seller.id, title: 'Đơn mua mới đã thanh toán' })).toBe(1),
        );
        expect(await Notification.countDocuments({ userId: buyer.id })).toBe(0);

        await request(app)
          .post(`${purchases}/${orderId}/ship`)
          .set(authHeader(seller.id))
          .send({ carrierName: 'Viettel Post', trackingCode: 'VT1', photos: purchasePhotos(seller.id) })
          .expect(200);
        await deliverPurchase(app, orderId, buyer.id).expect(200);
        await request(app).post(`${purchases}/${orderId}/receive`).set(authHeader(buyer.id)).expect(200);
        await vi.waitFor(async () => {
          expect(await Notification.countDocuments({ userId: buyer.id, title: 'Đơn mua đã hoàn tất' })).toBe(1);
          expect(await Notification.countDocuments({ userId: seller.id, title: /^Đơn hàng hoàn tất/ })).toBe(1);
        });
      } finally {
        stop();
      }
    });
  });

  describe('POST /api/v1/purchase-orders/:orderId/receive (Buyer nhận & hài lòng)', () => {
    it('từ chối nếu đơn chưa ở trạng thái SHIPPING (vẫn đang PAID)', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const order = await createPaidOrder(buyer.id, seller.id);

      const res = await request(app)
        .post(`/api/v1/purchase-orders/${order.orderId}/receive`)
        .set(authHeader(buyer.id))
        .send();

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_ORDER_STATUS');
    });

    it('từ chối nếu không phải người mua bấm nhận hàng', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const order = await createPaidOrder(buyer.id, seller.id);

      // Seller ship trước
      await request(app)
        .post(`/api/v1/purchase-orders/${order.orderId}/ship`)
        .set(authHeader(seller.id))
        .send({ carrierName: 'Viettel Post', trackingCode: 'VT123', photos: purchasePhotos(seller.id) });

      // Seller cố bấm receive
      const res = await request(app)
        .post(`/api/v1/purchase-orders/${order.orderId}/receive`)
        .set(authHeader(seller.id))
        .send();

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    });

    it('buyer xác nhận Đã nhận & Hài lòng: chuyển COMPLETED, Seller nhận tiền hàng + phí giao trừ hoa hồng 5%, tin đồ chơi Sold', async () => {
      const seller = await createUser();
      const buyer = await createUser();
      const price = 200_000;
      const order = await createPaidOrder(buyer.id, seller.id, price);

      // 1. Seller xác nhận gửi hàng
      await request(app)
        .post(`/api/v1/purchase-orders/${order.orderId}/ship`)
        .set(authHeader(seller.id))
        .send({ carrierName: 'Viettel Post', trackingCode: 'VT12345678', photos: purchasePhotos(seller.id) });

      // Kiểm tra số dư ví seller trước khi nhận
      const sellerWalletBefore = await Wallet.findOne({ userId: seller.id });
      const sellerBalanceBefore = sellerWalletBefore?.balance ?? 0;

      // 2. Buyer tải ảnh nhận hàng (Đã giao), rồi bấm "Đã nhận & Hài lòng"
      await deliverPurchase(app, order.orderId, buyer.id).expect(200);
      const res = await request(app)
        .post(`/api/v1/purchase-orders/${order.orderId}/receive`)
        .set(authHeader(buyer.id))
        .send({ note: 'Đồ chơi rất đẹp, đúng như hình' });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('COMPLETED');
      expect(res.body.data.completedAt).toBeDefined();
      expect(res.body.data.settlement).toBeDefined();

      const platformFee = Math.round(price * 0.05); // 10.000 VNĐ
      // 220.000 VNĐ: tiền hàng + 30.000 phí giao (người bán tự gửi hàng) − 5% hoa hồng
      const expectedSellerNet = price + order.shippingFee - platformFee;

      expect(res.body.data.settlement.platformFee).toBe(platformFee);
      expect(res.body.data.settlement.sellerReceived).toBe(expectedSellerNet);

      // 3. Kiểm tra số dư ví seller đã được cộng sellerNet
      const sellerWalletAfter = await Wallet.findOne({ userId: seller.id });
      expect(sellerWalletAfter?.balance).toBe(sellerBalanceBefore + expectedSellerNet);
      // ToyFlow chỉ giữ hoa hồng, ký quỹ trả hết
      expect((await Wallet.findOne({ ownerType: 'platform' }))?.balance).toBe(platformFee);
      expect((await Wallet.findOne({ ownerType: 'escrow' }))?.balance).toBe(0);

      // 4. Kiểm tra tin đăng đồ chơi đã bị ẩn / hết hàng (Sold)
      const toyInDb = await Toy.findById(order.toyId);
      expect(toyInDb?.status).toBe('hidden');
      expect(toyInDb?.quantity).toBe(0);

      // DEF-ST-87: trang chi tiết vẫn mở được, đánh dấu đã bán (không còn trả 404 "không còn trên ToyFlow")
      const detailRes = await request(app).get(`/api/v1/toys/${order.toyId}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body).toMatchObject({ id: order.toyId, listingType: 'sell', sold: true });
      // Món đã bán không còn trong danh sách bán lại của trang chủ
      const showcase = await request(app).get('/api/v1/toys/showcase?listingType=sell');
      expect(showcase.body.items.map((toy: { id: string }) => toy.id)).not.toContain(order.toyId);

      // 5. Kiểm tra Escrow ví không còn giữ khoản này
      const buyerWalletRes = await request(app)
        .get('/api/v1/wallets/me')
        .set(authHeader(buyer.id));
      expect(buyerWalletRes.body.data.holdings.purchases).toBe(0);
    });
  });
});
