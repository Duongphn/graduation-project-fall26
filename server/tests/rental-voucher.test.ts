import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog, Category, RentalOrder, Toy, Voucher } from '../src/models/index.js';
import {
  authHeader,
  buildRentalApp,
  createRentToy,
  createUser,
  FakeClock,
  fund,
} from './helpers/rental-fixtures.js';
import { resetDatabase, startReplSet, stopReplSet } from './helpers/replset.js';
import { rulingSplit, settlementEntries } from '../src/services/rental-pricing.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

const unwrap = (res: request.Response) => res.body.data;
const errorOf = (res: request.Response) => res.body.error;

describe('UC09: nhập voucher khi thanh toán đơn thuê', () => {
  let app: any;
  let ledger: any;
  let ownerId: string;
  let ownerAuth: Record<string, string>;
  let toyId: string;

  beforeAll(async () => {
    await startReplSet();
  });

  afterAll(async () => {
    await stopReplSet();
  });

  /** Đơn 3 ngày đã được chủ chấp nhận: tiền thuê 150k + cọc 200k = 350k */
  async function acceptedOrder(toy = toyId) {
    const renter = await createUser();
    const renterAuth = authHeader(renter._id.toString());
    const created = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId: toy, startDate: '2026-11-05', endDate: '2026-11-07' });
    expect(created.status).toBe(201);
    const orderId = unwrap(created).id as string;
    const accepted = await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    expect(accepted.status).toBe(200);
    return { renterId: renter._id.toString(), renterAuth, orderId };
  }

  async function seedVoucher(overrides: Record<string, unknown> = {}) {
    return Voucher.create({
      code: 'GIAM20',
      createdBy: new mongoose.Types.ObjectId(),
      discountType: 'percentage',
      discountValue: 20,
      quantity: 5,
      validFrom: new Date('2026-10-01T00:00:00Z'),
      validTo: new Date('2026-12-31T00:00:00Z'),
      ...overrides,
    });
  }

  const pay = (orderId: string, auth: Record<string, string>, voucherCode?: string) =>
    request(app)
      .post(`/api/v1/rentals/${orderId}/pay`)
      .set(auth)
      .send(voucherCode ? { voucherCode } : {});

  beforeEach(async () => {
    await resetDatabase();
    const built = buildRentalApp(new FakeClock('2026-11-01T03:00:00Z'));
    app = built.app;
    ledger = built.ledger;

    const owner = await createUser();
    ownerId = owner._id.toString();
    ownerAuth = authHeader(ownerId);
    toyId = (await createRentToy(ownerId))._id.toString(); // 50k/ngày, cọc 200k
  });

  it('xem trước: chỉ giảm tiền thuê, giữ nguyên cọc, chưa trừ lượt', async () => {
    await seedVoucher();
    const { orderId, renterAuth } = await acceptedOrder();

    const res = await request(app)
      .post(`/api/v1/rentals/${orderId}/voucher-preview`)
      .set(renterAuth)
      .send({ voucherCode: 'giam20' });

    expect(res.status).toBe(200);
    expect(unwrap(res)).toEqual({
      code: 'GIAM20',
      rentalFee: 150_000,
      discountAmount: 30_000,
      rentalFeeAfterDiscount: 120_000,
      depositAmount: 200_000,
      totalPayable: 320_000,
    });
    expect((await Voucher.findOne({ code: 'GIAM20' }))!.usedCount).toBe(0);
  });

  it('thanh toán có voucher: người thuê trả tiền thuê sau giảm + đủ cọc, voucher bị trừ một lượt', async () => {
    await seedVoucher();
    const { orderId, renterId, renterAuth } = await acceptedOrder();
    await fund(renterId, 400_000);

    const res = await pay(orderId, renterAuth, 'GIAM20');

    expect(res.status).toBe(200);
    const pricing = unwrap(res).pricing;
    expect(unwrap(res).status).toBe('PAID');
    // Giá gốc và phí nền tảng giữ nguyên: phần giảm do nền tảng chịu
    expect(pricing).toMatchObject({
      rentalFee: 150_000,
      depositAmount: 200_000,
      totalPayable: 320_000,
      platformFee: Math.round(150_000 * pricing.platformFeeRate),
      voucher: { code: 'GIAM20', discountAmount: 30_000 },
    });

    expect((await ledger.getOrCreateUserWallet(renterId)).balance).toBe(80_000);
    expect((await ledger.getOrCreateSystemWallet('escrow')).balance).toBe(320_000);

    const voucher = await Voucher.findOne({ code: 'GIAM20' });
    expect(voucher!.usedCount).toBe(1);
    expect(voucher!.status).toBe('active');
  });

  it('thanh toán không kèm voucher vẫn như cũ', async () => {
    const { orderId, renterId, renterAuth } = await acceptedOrder();
    await fund(renterId, 350_000);

    const res = await pay(orderId, renterAuth);

    expect(res.status).toBe(200);
    expect(unwrap(res).pricing.totalPayable).toBe(350_000);
    expect(unwrap(res).pricing.voucher).toBeUndefined();
  });

  it('voucher giảm cố định lớn hơn tiền thuê: chỉ giảm tối đa bằng tiền thuê, cọc không bị đụng', async () => {
    await seedVoucher({ code: 'BIG500', discountType: 'fixed', discountValue: 500_000 });
    const { orderId, renterId, renterAuth } = await acceptedOrder();
    await fund(renterId, 200_000);

    const res = await pay(orderId, renterAuth, 'BIG500');

    expect(res.status).toBe(200);
    expect(unwrap(res).pricing).toMatchObject({
      rentalFee: 150_000,
      depositAmount: 200_000,
      totalPayable: 200_000,
      voucher: { discountAmount: 150_000 },
    });
  });

  it('voucher phần trăm bị giới hạn bởi maxDiscount', async () => {
    await seedVoucher({ code: 'HALF', discountValue: 50, maxDiscount: 40_000 });
    const { orderId, renterAuth } = await acceptedOrder();

    const res = await request(app)
      .post(`/api/v1/rentals/${orderId}/voucher-preview`)
      .set(renterAuth)
      .send({ voucherCode: 'HALF' });

    expect(unwrap(res).discountAmount).toBe(40_000);
  });

  it('lượt cuối chuyển voucher sang Used Up; người sau nhận VOUCHER_USED_UP và không bị trừ tiền', async () => {
    await seedVoucher({ quantity: 1 });
    const first = await acceptedOrder();
    const secondToy = (await createRentToy(ownerId, { title: 'Second toy' }))._id.toString();
    const second = await acceptedOrder(secondToy);
    await fund(first.renterId, 400_000);
    await fund(second.renterId, 400_000);

    expect((await pay(first.orderId, first.renterAuth, 'GIAM20')).status).toBe(200);
    const voucher = await Voucher.findOne({ code: 'GIAM20' });
    expect(voucher!.usedCount).toBe(1);
    expect(voucher!.status).toBe('used_up');

    const res = await pay(second.orderId, second.renterAuth, 'GIAM20');
    expect(res.status).toBe(409);
    expect(errorOf(res).code).toBe('VOUCHER_USED_UP');
    expect(errorOf(res).message).toContain('Used Up');
    expect((await ledger.getOrCreateUserWallet(second.renterId)).balance).toBe(400_000);
    expect((await RentalOrder.findById(second.orderId))!.status).toBe('ACCEPTED');
  });

  it('hai người cùng dùng lượt cuối: chỉ một người thành công', async () => {
    await seedVoucher({ quantity: 1 });
    const secondToy = (await createRentToy(ownerId, { title: 'Second toy' }))._id.toString();
    const a = await acceptedOrder();
    const b = await acceptedOrder(secondToy);
    await fund(a.renterId, 400_000);
    await fund(b.renterId, 400_000);

    const results = await Promise.all([
      pay(a.orderId, a.renterAuth, 'GIAM20'),
      pay(b.orderId, b.renterAuth, 'GIAM20'),
    ]);

    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    const voucher = await Voucher.findOne({ code: 'GIAM20' });
    expect(voucher!.usedCount).toBe(1);
    expect(voucher!.status).toBe('used_up');
  });

  it('ví không đủ tiền: không trừ lượt voucher, đơn vẫn chờ thanh toán', async () => {
    await seedVoucher();
    const { orderId, renterId, renterAuth } = await acceptedOrder();
    await fund(renterId, 100_000);

    const res = await pay(orderId, renterAuth, 'GIAM20');

    expect(res.status).toBe(409);
    expect(errorOf(res)).toMatchObject({
      code: 'INSUFFICIENT_BALANCE',
      details: { required: 320_000 },
    });
    expect((await Voucher.findOne({ code: 'GIAM20' }))!.usedCount).toBe(0);
    expect((await RentalOrder.findById(orderId))!.status).toBe('ACCEPTED');
  });

  it.each([
    ['mã không tồn tại', {}, 'KHONGCO', 404, 'VOUCHER_NOT_FOUND'],
    ['voucher đã tắt', { status: 'disabled' }, 'GIAM20', 409, 'VOUCHER_DISABLED'],
    [
      'voucher hết hạn',
      { validTo: new Date('2026-10-15T00:00:00Z') },
      'GIAM20',
      409,
      'VOUCHER_EXPIRED',
    ],
    [
      'voucher chưa đến ngày dùng',
      { validFrom: new Date('2026-11-20T00:00:00Z') },
      'GIAM20',
      409,
      'VOUCHER_NOT_STARTED',
    ],
    ['chưa đạt giá trị tối thiểu', { minOrderValue: 200_000 }, 'GIAM20', 409, 'MIN_ORDER_VALUE_NOT_MET'],
  ])('từ chối khi %s', async (_label, overrides, code, status, errorCode) => {
    await seedVoucher(overrides);
    const { orderId, renterId, renterAuth } = await acceptedOrder();
    await fund(renterId, 400_000);

    const res = await pay(orderId, renterAuth, code);

    expect(res.status).toBe(status);
    expect(errorOf(res).code).toBe(errorCode);
    expect((await ledger.getOrCreateUserWallet(renterId)).balance).toBe(400_000);
  });

  it('voucher do Admin phát hành dùng được cho đồ chơi của mọi chủ', async () => {
    await seedVoucher();
    const otherOwner = await createUser();
    const otherToy = (await createRentToy(otherOwner._id.toString(), { title: 'Other toy' }))._id.toString();
    const renter = await createUser();
    const renterAuth = authHeader(renter._id.toString());
    const created = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId: otherToy, startDate: '2026-11-05', endDate: '2026-11-07' });
    const orderId = unwrap(created).id as string;
    await request(app)
      .post(`/api/v1/rentals/${orderId}/accept`)
      .set(authHeader(otherOwner._id.toString()));
    await fund(renter._id.toString(), 400_000);

    const res = await pay(orderId, renterAuth, 'GIAM20');

    expect(res.status).toBe(200);
    expect(unwrap(res).pricing.voucher).toMatchObject({ code: 'GIAM20', discountAmount: 30_000 });
  });

  it('danh sách voucher chọn được: kèm số tiền giảm cho đơn này, voucher chưa đạt điều kiện bị khoá', async () => {
    await seedVoucher(); // 20% của 150k = 30k
    await seedVoucher({ code: 'GIAM50K', discountType: 'fixed', discountValue: 50_000 });
    await seedVoucher({ code: 'TOITHIEU', discountType: 'fixed', discountValue: 80_000, minOrderValue: 200_000 });
    await seedVoucher({ code: 'HETLUOT', usedCount: 5, status: 'used_up' });
    await seedVoucher({ code: 'DATAT', status: 'disabled' });
    await seedVoucher({ code: 'SAPTOI', validFrom: new Date('2026-11-20T00:00:00Z') });
    const { orderId, renterAuth } = await acceptedOrder();

    const res = await request(app).get(`/api/v1/rentals/${orderId}/vouchers`).set(renterAuth);

    expect(res.status).toBe(200);
    expect(unwrap(res).map((v: { code: string; usable: boolean; discountAmount: number }) => [v.code, v.usable, v.discountAmount])).toEqual([
      ['GIAM50K', true, 50_000],
      ['GIAM20', true, 30_000],
      ['TOITHIEU', false, 0],
    ]);
    expect(unwrap(res)[2].reason).toContain('200.000');

    const ownerView = await request(app).get(`/api/v1/rentals/${orderId}/vouchers`).set(ownerAuth);
    expect(ownerView.status).not.toBe(200);
  });

  it('chỉ xem trước được khi đơn đang chờ thanh toán', async () => {
    await seedVoucher();
    const { orderId, renterId, renterAuth } = await acceptedOrder();
    await fund(renterId, 400_000);
    await pay(orderId, renterAuth);

    const res = await request(app)
      .post(`/api/v1/rentals/${orderId}/voucher-preview`)
      .set(renterAuth)
      .send({ voucherCode: 'GIAM20' });

    expect(res.status).toBe(409);
  });
});

describe('UC09: nền tảng chịu phần giảm voucher, huỷ đơn trả lại voucher', () => {
  let app: any;
  let ledger: any;
  let clock: FakeClock;
  let ownerId: string;
  let ownerAuth: Record<string, string>;
  let renterId: string;
  let renterAuth: Record<string, string>;
  let orderId: string;

  beforeAll(async () => {
    await startReplSet();
  });

  afterAll(async () => {
    await stopReplSet();
  });

  const balanceOf = async (wallet: Promise<{ balance: number }>) => (await wallet).balance;

  /** Đơn 150k thuê + 200k cọc, trả bằng voucher 20% còn đúng 1 lượt: người thuê trả 320k */
  beforeEach(async () => {
    await resetDatabase();
    clock = new FakeClock('2026-11-01T03:00:00Z');
    const built = buildRentalApp(clock);
    app = built.app;
    ledger = built.ledger;

    const owner = await createUser();
    ownerId = owner._id.toString();
    ownerAuth = authHeader(ownerId);
    const renter = await createUser();
    renterId = renter._id.toString();
    renterAuth = authHeader(renterId);
    const toyId = (await createRentToy(ownerId))._id.toString();

    await Voucher.create({
      code: 'GIAM20',
      createdBy: new mongoose.Types.ObjectId(),
      discountType: 'percentage',
      discountValue: 20,
      quantity: 1,
      validFrom: new Date('2026-10-01T00:00:00Z'),
      validTo: new Date('2026-12-31T00:00:00Z'),
    });

    const created = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId, startDate: '2026-11-05', endDate: '2026-11-07' });
    orderId = unwrap(created).id;
    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    await fund(renterId, 400_000);
    const paid = await request(app)
      .post(`/api/v1/rentals/${orderId}/pay`)
      .set(renterAuth)
      .send({ voucherCode: 'GIAM20' });
    expect(paid.status).toBe(200);
    expect((await Voucher.findOne({ code: 'GIAM20' }))!.status).toBe('used_up');
  });

  it('quyết toán GOOD: chủ đồ nhận như đơn không voucher, ví nền tảng bù phần giảm', async () => {
    await request(app)
      .post(`/api/v1/rentals/${orderId}/ship`)
      .set(ownerAuth)
      .attach('photos', JPEG, 'ship.jpg');
    await request(app)
      .post(`/api/v1/rentals/${orderId}/receive`)
      .set(renterAuth)
      .attach('photos', JPEG, 'receive.jpg');
    clock.set('2026-11-07T10:00:00Z');
    await request(app)
      .post(`/api/v1/rentals/${orderId}/return`)
      .set(renterAuth)
      .attach('photos', JPEG, 'return.jpg');

    const res = await request(app)
      .post(`/api/v1/rentals/${orderId}/settle`)
      .set(ownerAuth)
      .send({ result: 'GOOD' });
    expect(res.status).toBe(200);

    const { platformFee } = (await RentalOrder.findById(orderId))!.pricing;
    expect(await balanceOf(ledger.getOrCreateUserWallet(ownerId))).toBe(150_000 - platformFee);
    expect(await balanceOf(ledger.getOrCreateSystemWallet('platform'))).toBe(platformFee - 30_000);
    expect(await balanceOf(ledger.getOrCreateSystemWallet('escrow'))).toBe(0);
    // 400k − 320k đã trả + 200k cọc hoàn lại
    expect(await balanceOf(ledger.getOrCreateUserWallet(renterId))).toBe(280_000);

    const detail = await request(app).get(`/api/v1/rentals/${orderId}`).set(renterAuth);
    expect(unwrap(detail).financialBreakdown.items).toMatchObject({
      rentalFee: 150_000,
      voucherDiscount: 30_000,
      totalActualCost: 120_000,
      depositRefunded: 200_000,
    });
  });

  it('huỷ đơn đã thanh toán: hoàn đúng số đã trả và trả lại lượt voucher', async () => {
    const res = await request(app)
      .post(`/api/v1/rentals/${orderId}/cancel`)
      .set(renterAuth)
      .send({ reason: 'Đổi kế hoạch gia đình' });
    expect(res.status).toBe(200);

    const fee = unwrap(res).cancellation.fee as number;
    expect(await balanceOf(ledger.getOrCreateSystemWallet('escrow'))).toBe(0);
    expect(await balanceOf(ledger.getOrCreateUserWallet(renterId))).toBe(400_000 - fee);
    expect(await balanceOf(ledger.getOrCreateUserWallet(ownerId))).toBe(fee);

    const voucher = await Voucher.findOne({ code: 'GIAM20' });
    expect(voucher!.usedCount).toBe(0);
    expect(voucher!.status).toBe('active');
  });

  it('huỷ đơn không mở lại voucher Admin đã tắt', async () => {
    await Voucher.updateOne({ code: 'GIAM20' }, { status: 'disabled' });

    await request(app)
      .post(`/api/v1/rentals/${orderId}/cancel`)
      .set(renterAuth)
      .send({ reason: 'Đổi kế hoạch gia đình' });

    const voucher = await Voucher.findOne({ code: 'GIAM20' });
    expect(voucher!.usedCount).toBe(0);
    expect(voucher!.status).toBe('disabled');
  });
});

describe('UC09: công thức chia tiền khi có voucher', () => {
  const wallets = { escrow: 'e', owner: 'o', platform: 'p', renter: 'r' };
  const sum = (entries: { amount: number }[]) => entries.reduce((t, e) => t + e.amount, 0);

  it('quyết toán: escrow chỉ trả số người thuê đã nộp, tổng vẫn bằng 0', () => {
    const entries = settlementEntries(
      { rentalFee: 150_000, depositAmount: 200_000, platformFee: 15_000, lateFee: 0, voucherDiscount: 30_000 },
      wallets,
    );
    expect(entries).toEqual([
      { walletId: 'e', amount: -320_000 },
      { walletId: 'o', amount: 135_000 },
      { walletId: 'p', amount: -15_000 },
      { walletId: 'r', amount: 200_000 },
    ]);
    expect(sum(entries)).toBe(0);
  });

  it('phán quyết khiếu nại: chủ đồ không bị ảnh hưởng, nền tảng bù phần giảm', () => {
    const split = rulingSplit({
      rentalFee: 150_000,
      depositAmount: 200_000,
      platformFeeRate: 0.1,
      lateFee: 0,
      compensation: 0,
      rentRefund: 60_000,
      voucherDiscount: 30_000,
    });
    expect(split).toEqual({ frozen: 320_000, owner: 81_000, platform: -21_000, renter: 260_000 });
    expect(split.owner + split.platform + split.renter).toBe(split.frozen);
  });

  it('phán quyết không hoàn quá phần tiền thuê người thuê đã trả', () => {
    expect(() =>
      rulingSplit({
        rentalFee: 150_000,
        depositAmount: 200_000,
        platformFeeRate: 0.1,
        lateFee: 0,
        compensation: 0,
        rentRefund: 130_000,
        voucherDiscount: 30_000,
      }),
    ).toThrow('RULING_EXCEEDS_LIMIT');
  });
});

describe('UC09: voucher không dùng cho đơn mua', () => {
  beforeAll(async () => {
    await startReplSet();
  });

  afterAll(async () => {
    await stopReplSet();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  it('buy-now kèm voucherCode bị từ chối', async () => {
    const app = createApp();
    const seller = await createUser();
    const buyer = await createUser();
    const category = await Category.create({
      name: 'Bán lại',
      slug: 'ban-lai',
      status: 'active',
      displayOrder: 1,
    });
    const toy = await Toy.create({
      ownerId: seller._id,
      categoryId: category._id,
      title: 'Lego bán lại',
      description: 'Lego chính hãng còn mới, đủ hộp',
      condition: 'used_good',
      listingType: 'sell',
      priceOrRate: 100_000,
      status: 'active',
      quantity: 1,
      bookingVersion: 0,
      ageRange: { minAge: 6, maxAge: 12 },
      images: [{ url: 'https://res.cloudinary.com/demo/lego.jpg', publicId: 'lego' }],
    });
    await fund(buyer._id.toString(), 500_000);

    const res = await request(app)
      .post('/api/v1/purchase-orders/buy-now')
      .set(authHeader(buyer._id.toString()))
      .send({ toyId: toy.id, deliveryMethod: 'LOCAL_PICKUP', voucherCode: 'GIAM20' });

    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(errorOf(res))).toContain('Voucher chỉ áp dụng cho đơn thuê');
  });
});

describe('UC36: Admin quản lý voucher đơn thuê', () => {
  const app = createApp();
  let adminAuth: Record<string, string>;

  beforeAll(async () => {
    await startReplSet();
  });

  afterAll(async () => {
    await stopReplSet();
  });

  beforeEach(async () => {
    await resetDatabase();
    const admin = await createUser();
    adminAuth = authHeader(admin._id.toString(), 'ADMIN');
  });

  // Ngày tính theo giờ thật: Admin không tạo được voucher đã hết hạn (VOUCHER_PERIOD_ENDED)
  const DAY = 24 * 60 * 60 * 1000;
  const fromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString();
  const newVoucher = {
    code: 'summer-10',
    discountType: 'percentage',
    discountValue: 10,
    quantity: 3,
    validFrom: fromNow(-1),
    validTo: fromNow(30),
  };

  const seed = (overrides: Record<string, unknown> = {}) =>
    Voucher.create({
      code: 'USED2',
      createdBy: new mongoose.Types.ObjectId(),
      discountType: 'fixed',
      discountValue: 10_000,
      quantity: 5,
      validFrom: new Date('2026-11-01T00:00:00Z'),
      validTo: new Date('2026-12-01T00:00:00Z'),
      ...overrides,
    });

  it('người dùng thường không quản lý được voucher', async () => {
    const user = authHeader((await createUser())._id.toString());

    const create = await request(app).post('/api/v1/admin/vouchers').set(user).send(newVoucher);
    const list = await request(app).get('/api/v1/admin/vouchers').set(user);

    expect(create.status).toBe(403);
    expect(list.status).toBe(403);
    expect(await Voucher.countDocuments()).toBe(0);
  });

  it('tạo, xem danh sách có phân trang, chặn trùng mã và ghi nhật ký hệ thống', async () => {
    const created = await request(app).post('/api/v1/admin/vouchers').set(adminAuth).send(newVoucher);
    expect(created.status).toBe(201);
    expect(unwrap(created)).toMatchObject({
      code: 'SUMMER-10',
      status: 'active',
      usedCount: 0,
      remaining: 3,
    });

    const list = await request(app).get('/api/v1/admin/vouchers?q=summer').set(adminAuth);
    expect(unwrap(list)).toHaveLength(1);
    expect(list.body.pagination).toMatchObject({ page: 1, totalItems: 1 });

    const dup = await request(app).post('/api/v1/admin/vouchers').set(adminAuth).send(newVoucher);
    expect(dup.status).toBe(409);
    expect(errorOf(dup).code).toBe('VOUCHER_CODE_TAKEN');

    const audit = await AuditLog.findOne({ action: 'voucher.create' }).lean();
    expect(audit).toMatchObject({ target_type: 'VOUCHER', details: { code: 'SUMMER-10' } });
  });

  it('lọc theo trạng thái', async () => {
    await seed({ code: 'ACTIVE1' });
    await seed({ code: 'FULL1', usedCount: 5, status: 'used_up' });

    const res = await request(app).get('/api/v1/admin/vouchers?status=used_up').set(adminAuth);

    expect(unwrap(res).map((v: { code: string }) => v.code)).toEqual(['FULL1']);
  });

  it('phần trăm ngoài 1–100 bị từ chối', async () => {
    const res = await request(app)
      .post('/api/v1/admin/vouchers')
      .set(adminAuth)
      .send({ ...newVoucher, discountValue: 150 });

    expect(res.status).toBe(400);
  });

  it('sửa số lượt: không nhỏ hơn số lượt đã dùng; bằng số đã dùng thì thành Used Up, tăng lên thì mở lại', async () => {
    const voucher = await seed({ usedCount: 2 });
    const url = `/api/v1/admin/vouchers/${voucher.id}`;

    const tooLow = await request(app).patch(url).set(adminAuth).send({ quantity: 1 });
    expect(tooLow.status).toBe(400);
    expect(errorOf(tooLow).code).toBe('INVALID_QUANTITY');

    const usedUp = await request(app).patch(url).set(adminAuth).send({ quantity: 2 });
    expect(unwrap(usedUp).status).toBe('used_up');

    const reopened = await request(app).patch(url).set(adminAuth).send({ quantity: 4 });
    expect(unwrap(reopened)).toMatchObject({ status: 'active', remaining: 2 });
  });

  it('voucher đã hết hạn (như HETHAN10) bị từ chối 400 VOUCHER_PERIOD_ENDED, không lưu, không ghi nhật ký', async () => {
    for (const validTo of [fromNow(-1), new Date(Date.now() - 1000).toISOString(), '2026-12-05T16:59:59.999Z']) {
      const res = await request(app)
        .post('/api/v1/admin/vouchers')
        .set(adminAuth)
        .send({ ...newVoucher, code: 'HETHAN10', validFrom: '2026-11-26T00:00:00Z', validTo });
      expect(res.status).toBe(400);
      expect(errorOf(res).code).toBe('VOUCHER_PERIOD_ENDED');
      expect(errorOf(res).details).toEqual([expect.objectContaining({ field: 'validTo' })]);
    }
    expect(await Voucher.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments({ action: 'voucher.create' })).toBe(0);
  });

  it('ngày kết thúc còn trong tương lai (kể cả chỉ vài phút, bắt đầu trong quá khứ) vẫn tạo được', async () => {
    const res = await request(app)
      .post('/api/v1/admin/vouchers')
      .set(adminAuth)
      .send({ ...newVoucher, validFrom: fromNow(-10), validTo: new Date(Date.now() + 5 * 60 * 1000).toISOString() });
    expect(res.status).toBe(201);
  });

  it('ngày bắt đầu sau (hoặc bằng) ngày kết thúc bị từ chối 400 khi tạo và khi sửa', async () => {
    for (const [validFrom, validTo] of [
      [fromNow(20), fromNow(10)],
      [fromNow(10), fromNow(10)],
    ]) {
      const res = await request(app).post('/api/v1/admin/vouchers').set(adminAuth).send({ ...newVoucher, validFrom, validTo });
      expect(res.status).toBe(400);
      expect(errorOf(res).code).toBe('VALIDATION_ERROR');
    }

    const voucher = await seed({ validFrom: new Date(fromNow(-1)), validTo: new Date(fromNow(10)) });
    const res = await request(app)
      .patch(`/api/v1/admin/vouchers/${voucher.id}`)
      .set(adminAuth)
      .send({ validFrom: fromNow(15) });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION_ERROR');
    expect(await Voucher.countDocuments()).toBe(1);
  });

  it('sửa: voucher đang chạy không lùi được ngày kết thúc về quá khứ; voucher đã hết hạn vẫn sửa được ô khác', async () => {
    const running = await seed({ code: 'RUNNING', validFrom: new Date(fromNow(-5)), validTo: new Date(fromNow(5)) });
    const back = await request(app)
      .patch(`/api/v1/admin/vouchers/${running.id}`)
      .set(adminAuth)
      .send({ validTo: fromNow(-1) });
    expect(back.status).toBe(400);
    expect(errorOf(back).code).toBe('VOUCHER_PERIOD_ENDED');
    expect((await Voucher.findById(running.id))?.validTo.toISOString()).toBe(new Date(running.validTo).toISOString());

    // Form Admin gửi lại ngày kết thúc cũ (cuối ngày) khi chỉ đổi số lượt của voucher đã hết hạn
    const expired = await seed({ code: 'HETHAN10', validFrom: new Date('2026-11-26T00:00:00Z'), validTo: new Date('2026-12-05T10:00:00Z') });
    const edit = await request(app)
      .patch(`/api/v1/admin/vouchers/${expired.id}`)
      .set(adminAuth)
      .send({ quantity: 8, validFrom: '2026-11-25T17:00:00.000Z', validTo: '2026-12-05T16:59:59.999Z' });
    expect(edit.status).toBe(200);
    expect(unwrap(edit).quantity).toBe(8);

    // Gia hạn voucher đã hết hạn sang tương lai: được
    const extend = await request(app)
      .patch(`/api/v1/admin/vouchers/${expired.id}`)
      .set(adminAuth)
      .send({ validTo: fromNow(7) });
    expect(extend.status).toBe(200);
  });

  it('tắt rồi bật lại voucher', async () => {
    const voucher = await seed();

    const off = await request(app).post(`/api/v1/admin/vouchers/${voucher.id}/disable`).set(adminAuth);
    expect(unwrap(off).status).toBe('disabled');

    const on = await request(app)
      .patch(`/api/v1/admin/vouchers/${voucher.id}`)
      .set(adminAuth)
      .send({ status: 'active' });
    expect(unwrap(on).status).toBe('active');

    const missing = await request(app)
      .post(`/api/v1/admin/vouchers/${new mongoose.Types.ObjectId()}/disable`)
      .set(adminAuth);
    expect(missing.status).toBe(404);
  });
});
