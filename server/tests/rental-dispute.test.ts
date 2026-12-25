import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AuditLog, Conversation, Dispute, Message, RentalOrder, Review, Wallet, WalletTransaction } from '../src/models/index.js';
import { rulingSplit } from '../src/services/rental-pricing.js';
import {
  authHeader,
  buildRentalApp,
  createRentToy,
  createUser,
  FakeClock,
  fund,
} from './helpers/rental-fixtures.js';
import { resetDatabase, startReplSet, stopReplSet } from './helpers/replset.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const DECISION = 'Ảnh lúc trả cho thấy càng xe bị gãy, ảnh lúc nhận thì còn nguyên vẹn.';

describe('rulingSplit (R03 I.2.6.6)', () => {
  const base = { rentalFee: 150_000, depositAmount: 200_000, platformFeeRate: 0.1, lateFee: 0 };

  it('R03 example 1b: 25% of the deposit as compensation', () => {
    expect(rulingSplit({ ...base, compensation: 50_000, rentRefund: 0 })).toEqual({
      frozen: 350_000,
      owner: 185_000,
      platform: 15_000,
      renter: 150_000,
    });
  });

  it('takes the platform fee only on the rent the owner keeps', () => {
    const split = rulingSplit({ ...base, compensation: 0, rentRefund: 75_000 });
    expect(split).toEqual({ frozen: 350_000, owner: 67_500, platform: 7_500, renter: 275_000 });
    expect(split.owner + split.platform + split.renter).toBe(split.frozen);
  });

  it('keeps L + K within the deposit and G within the rent', () => {
    expect(() => rulingSplit({ ...base, lateFee: 100_000, compensation: 100_001, rentRefund: 0 })).toThrow(
      'RULING_EXCEEDS_LIMIT',
    );
    expect(() => rulingSplit({ ...base, compensation: 0, rentRefund: 150_001 })).toThrow(
      'RULING_EXCEEDS_LIMIT',
    );
    expect(rulingSplit({ ...base, lateFee: 100_000, compensation: 100_000, rentRefund: 0 })).toEqual({
      frozen: 350_000,
      owner: 335_000,
      platform: 15_000,
      renter: 0,
    });
  });
});

describe('UC19: Admin resolves a rental dispute', () => {
  let app: any;
  let clock: FakeClock;
  let notifier: any;
  let ledger: any;
  let ownerId: string;
  let renterId: string;
  let adminId: string;
  let ownerAuth: any;
  let renterAuth: any;
  let adminAuth: any;

  const unwrap = (res: request.Response) => res.body.data;
  const errorOf = (res: request.Response) => res.body.error;

  const sumBalances = async () => {
    const res = await Wallet.aggregate<{ total: number }>([
      { $group: { _id: null, total: { $sum: '$balance' } } },
    ]);
    return res[0]?.total ?? 0;
  };

  const balances = async () => ({
    escrow: (await ledger.getOrCreateSystemWallet('escrow')).balance,
    owner: (await ledger.getOrCreateUserWallet(ownerId)).balance,
    platform: (await ledger.getOrCreateSystemWallet('platform')).balance,
    renter: (await ledger.getOrCreateUserWallet(renterId)).balance,
  });

  /** Đơn 3 ngày, nhận 01/11 -> hạn trả hết 03/11 (R = 150k, D = 200k), trả ngày `returnAt`, chủ đồ báo hư hỏng. */
  const disputedOrder = async (returnAt = '2026-11-03T10:00:00Z') => {
    clock.set('2026-11-01T03:00:00Z');
    const toy = await createRentToy(ownerId);
    const created = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId: toy._id.toString(), days: 3 });
    const orderId = unwrap(created).id as string;
    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    await fund(renterId, 500_000);
    await request(app).post(`/api/v1/rentals/${orderId}/pay`).set(renterAuth);
    await request(app).post(`/api/v1/rentals/${orderId}/ship`).set(ownerAuth).attach('photos', JPEG, 'ship.jpg');
    await request(app).post(`/api/v1/rentals/${orderId}/receive`).set(renterAuth).attach('photos', JPEG, 'recv.jpg');
    clock.set(returnAt);
    await request(app)
      .post(`/api/v1/rentals/${orderId}/return`)
      .set(renterAuth)
      .field('note', 'Trả đủ hộp và phụ kiện')
      .attach('photos', JPEG, 'ret.jpg');
    const damaged = await request(app)
      .post(`/api/v1/rentals/${orderId}/settle`)
      .set(ownerAuth)
      .field('result', 'DAMAGED')
      .field('description', 'Đồ chơi bị gãy càng trước khi nhận lại.')
      .attach('photos', JPEG, 'damage.jpg');
    expect(unwrap(damaged).status).toBe('DISPUTING');
    return { orderId, disputeId: unwrap(damaged).settlement.disputeId as string };
  };

  const resolve = (disputeId: string, body: Record<string, unknown>, auth = adminAuth) =>
    request(app).post(`/api/v1/admin/disputes/${disputeId}/resolve`).set(auth).send(body);

  /** Hết 72 giờ phản hồi của người thuê (GB-24). */
  const afterReplyWindow = () => clock.advanceHours(72);

  beforeAll(async () => {
    await startReplSet();
  });

  afterAll(async () => {
    await stopReplSet();
  });

  beforeEach(async () => {
    await resetDatabase();
    clock = new FakeClock('2026-11-01T03:00:00Z');
    const built = buildRentalApp(clock);
    app = built.app;
    notifier = built.notifier;
    ledger = built.ledger;

    ownerId = (await createUser({ fullName: 'Chủ Đồ' }))._id.toString();
    renterId = (await createUser({ fullName: 'Người Thuê' }))._id.toString();
    adminId = (await createUser({ role: 'ADMIN' }))._id.toString();
    ownerAuth = authHeader(ownerId);
    renterAuth = authHeader(renterId);
    adminAuth = authHeader(adminId, 'ADMIN');
  });

  it('links the Admin notification to the case and sets the 72-hour reply deadline', async () => {
    const { disputeId } = await disputedOrder();
    const toAdmin = notifier.sent.find((n: any) => n.userId === adminId);
    expect(toAdmin.link).toBe(`/admin/disputes/${disputeId}`);
    const dispute = await Dispute.findById(disputeId);
    expect(dispute?.timer?.dueAt?.toISOString()).toBe('2026-11-06T10:00:00.000Z');
  });

  it('lists open disputes and shows the evidence of both sides, Admin only', async () => {
    const { orderId, disputeId } = await disputedOrder();

    expect((await request(app).get('/api/v1/admin/disputes').set(ownerAuth)).status).toBe(403);

    const list = await request(app).get('/api/v1/admin/disputes').set(adminAuth);
    expect(list.status).toBe(200);
    expect(list.body.pagination.totalItems).toBe(1);
    expect(list.body.data[0]).toMatchObject({
      id: disputeId,
      status: 'open',
      claimant: 'owner',
      frozenAmount: 350_000,
      replyDueAt: '2026-11-06T10:00:00.000Z',
      order: { id: orderId, status: 'DISPUTING' },
      owner: { fullName: 'Chủ Đồ' },
      renter: { fullName: 'Người Thuê', trustScore: 80 },
      toy: { title: 'Test Lego Toy' },
    });

    const resolved = await request(app).get('/api/v1/admin/disputes?status=resolved').set(adminAuth);
    expect(resolved.body.data).toEqual([]);

    const detail = unwrap(await request(app).get(`/api/v1/admin/disputes/${disputeId}`).set(adminAuth));
    expect(detail.description).toBe('Đồ chơi bị gãy càng trước khi nhận lại.');
    expect(detail.rentalOrder.handover.ownerPhotos).toHaveLength(1);
    expect(detail.rentalOrder.handover.renterPhotos).toHaveLength(1);
    expect(detail.rentalOrder.returnInfo).toMatchObject({ note: 'Trả đủ hộp và phụ kiện', lateFee: 0 });
    expect(detail.rentalOrder.settlement.evidencePhotos).toHaveLength(1);
    expect(detail.history.map((h: any) => h.newStatus)).toEqual([
      'PENDING',
      'ACCEPTED',
      'PAID',
      'SHIPPING',
      'IN_USE',
      'RETURNING',
      'DISPUTING',
    ]);
    expect(detail.resolution).toBeUndefined();

    expect((await request(app).get('/api/v1/admin/disputes/000000000000000000000000').set(adminAuth)).status).toBe(404);
  });

  it('shows the star rating of the Owner, as Owner or Seller only (DEF-ST-33)', async () => {
    const { disputeId } = await disputedOrder();
    const detail = async () =>
      unwrap(await request(app).get(`/api/v1/admin/disputes/${disputeId}`).set(adminAuth));
    expect((await detail()).owner.rating).toEqual({ average: null, count: 0 });

    const rate = (direction: string, userRating: number) =>
      Review.create({
        orderType: direction === 'BUYER_TO_SELLER' ? 'purchase_order' : 'rental_order',
        orderId: new Types.ObjectId(),
        direction,
        reviewerId: renterId,
        revieweeId: ownerId,
        toyId: new Types.ObjectId(),
        userRating,
      });
    await rate('RENTER_TO_OWNER', 5);
    await rate('RENTER_TO_OWNER', 4);
    await rate('BUYER_TO_SELLER', 4);
    // Received as a Renter: part of the Trust Score, not of the Owner rating.
    await rate('OWNER_TO_RENTER', 1);

    expect((await detail()).owner).toMatchObject({ fullName: 'Chủ Đồ', rating: { average: 4.3, count: 3 } });
    const list = await request(app).get('/api/v1/admin/disputes').set(adminAuth);
    expect(list.body.data[0].owner.rating).toEqual({ average: 4.3, count: 3 });
  });

  it('gives the Admin the booking chat read-only and logs each reading (DEF-ST-33)', async () => {
    const { orderId, disputeId } = await disputedOrder();
    const url = `/api/v1/admin/disputes/${disputeId}/conversation`;
    const logs = () => AuditLog.find({ action: 'dispute.view_conversation' }).lean();

    // No chat about this order: nothing to read, nothing logged.
    const none = await request(app).get(url).set(adminAuth);
    expect(none.status).toBe(200);
    expect(unwrap(none)).toBeNull();
    expect(await logs()).toHaveLength(0);

    const participants = [{ userId: ownerId }, { userId: renterId }];
    const room = await Conversation.create({
      participants,
      context: { kind: 'RENTAL_ORDER', id: orderId },
    });
    const otherRoom = await Conversation.create({ participants, listingKey: `x:${renterId}` });
    const say = (conversationId: unknown, senderId: string, content: string, createdAt: string) =>
      Message.collection.insertOne({
        conversationId,
        senderId: new Types.ObjectId(senderId),
        content,
        images: [],
        hasSensitiveInfo: content.includes('***'),
        maskedKinds: [],
        isRead: false,
        createdAt: new Date(createdAt),
        updatedAt: new Date(createdAt),
      } as never);
    await say(room._id, renterId, 'Gọi tôi số *** nhé', '2026-11-02T01:00:00Z');
    await say(room._id, ownerId, 'Càng xe bị gãy rồi', '2026-11-04T01:00:00Z');
    await say(otherRoom._id, ownerId, 'Chat của tin đăng', '2026-11-02T02:00:00Z');

    expect((await request(app).get(url)).status).toBe(401);
    expect((await request(app).get(url).set(ownerAuth)).status).toBe(403);
    expect(await logs()).toHaveLength(0);

    const res = await request(app).get(url).set(adminAuth);
    expect(res.status).toBe(200);
    expect(unwrap(res)).toMatchObject({
      id: room._id.toString(),
      hasEarlier: false,
      hasLater: false,
      messages: [
        { senderId: renterId, senderName: 'Người Thuê', text: 'Gọi tôi số *** nhé', masked: true },
        { senderId: ownerId, senderName: 'Chủ Đồ', text: 'Càng xe bị gãy rồi', masked: false },
      ],
    });
    // Reading does not mark anything as read.
    expect(await Message.countDocuments({ isRead: true })).toBe(0);
    const [log, ...more] = await logs();
    expect(more).toHaveLength(0);
    expect(log).toMatchObject({ target_type: 'DISPUTE', details: { messageCount: 2 } });
    expect(String(log?.actor_id)).toBe(adminId);
    expect(String(log?.target_id)).toBe(disputeId);
    // The log holds no message text.
    expect(JSON.stringify(log)).not.toContain('gãy');

    expect((await request(app).get('/api/v1/admin/disputes/000000000000000000000000/conversation').set(adminAuth)).status).toBe(404);
  });

  it('trừ voucher khỏi tiền đang giữ của khiếu nại (BUG-01 test prod 11/12)', async () => {
    const { orderId } = await disputedOrder();
    await RentalOrder.updateOne(
      { _id: orderId },
      { $set: { 'pricing.voucher': { voucherId: 'v1', code: 'GIAM15K', discountAmount: 15_000 } } },
    );

    const list = await request(app).get('/api/v1/admin/disputes').set(adminAuth);
    expect(list.body.data[0].frozenAmount).toBe(335_000);
  });

  it('waits for the reply window, then pays out R + D as decided (R03 example 1b)', async () => {
    const { orderId, disputeId } = await disputedOrder();
    const body = { ruling: 'RENTER_AT_FAULT', compensationRate: 25, adminDecision: DECISION };

    const early = await resolve(disputeId, body);
    expect(early.status).toBe(409);
    expect(errorOf(early).code).toBe('DISPUTE_REPLY_PENDING');

    afterReplyWindow();
    expect((await resolve(disputeId, body, ownerAuth)).status).toBe(403);

    const res = await resolve(disputeId, body);
    expect(res.status).toBe(200);
    expect(unwrap(res).resolution).toMatchObject({
      ruling: 'RENTER_AT_FAULT',
      compensationRate: 25,
      compensationAmount: 50_000,
      rentRefundAmount: 0,
      ownerAmount: 185_000,
      renterAmount: 150_000,
      platformFee: 15_000,
      adminDecision: DECISION,
      resolvedBy: adminId,
    });

    // Escrow trả hết 350k: chủ đồ R − F + K, nền tảng F, người thuê D − K
    expect(await balances()).toEqual({ escrow: 0, owner: 185_000, platform: 15_000, renter: 300_000 });
    expect(await sumBalances()).toBe(0);
    const txs = await WalletTransaction.find({ postingKey: `rental:${orderId}:ruling` });
    expect(txs).toHaveLength(4);

    const order = await RentalOrder.findById(orderId);
    expect(order?.status).toBe('COMPLETED');
    expect(order?.settlement?.resolution).toMatchObject({ ownerAmount: 185_000, renterAmount: 150_000 });
    const dispute = await Dispute.findById(disputeId);
    expect(dispute?.status).toBe('resolved');
    expect(dispute?.resolvedBy?.toString()).toBe(adminId);

    const ruling = notifier.sent.filter((n: any) => n.type === 'DISPUTE');
    expect(ruling.map((n: any) => [n.userId, n.party])).toEqual([
      [ownerId, 'owner'],
      [renterId, 'renter'],
    ]);
    expect(ruling[0].body).toContain('185.000 VND');
    expect(ruling[1].body).toContain('150.000 VND');
    expect(ruling[1].body).toContain(DECISION);

    // Phán quyết không sửa được (GB-26)
    const again = await resolve(disputeId, { ...body, compensationRate: 100 });
    expect(again.status).toBe(409);
    expect(errorOf(again).code).toBe('DISPUTE_ALREADY_RESOLVED');
    expect(await balances()).toEqual({ escrow: 0, owner: 185_000, platform: 15_000, renter: 300_000 });

    const list = await request(app).get('/api/v1/admin/disputes?status=resolved').set(adminAuth);
    expect(list.body.data[0]).toMatchObject({ id: disputeId, status: 'resolved' });
  });

  it('caps the compensation at the deposit left after the late fee (L + K ≤ D)', async () => {
    // Trả trễ 2 ngày: L = 100k
    const { orderId, disputeId } = await disputedOrder('2026-11-05T03:00:00Z');
    afterReplyWindow();
    const res = await resolve(disputeId, {
      ruling: 'RENTER_AT_FAULT',
      compensationRate: 100,
      adminDecision: DECISION,
    });
    expect(res.status).toBe(200);
    expect(unwrap(res).resolution).toMatchObject({ compensationAmount: 100_000, renterAmount: 0 });
    // Chủ đồ: 150k − 15k + L 100k + K 100k; người thuê không nhận gì (dòng 0 đồng bị bỏ)
    expect(await balances()).toEqual({ escrow: 0, owner: 335_000, platform: 15_000, renter: 150_000 });
    expect(await sumBalances()).toBe(0);
    expect(await WalletTransaction.countDocuments({ postingKey: `rental:${orderId}:ruling` })).toBe(3);
  });

  // E2E 26/11 bug 3: after a ruling the cost breakdown follows the ruling, like the wallets
  it('shows the ruling split in the order breakdown for renter, owner and Admin', async () => {
    // Late 2 days (L = 100k), renter at fault 50%: K = min(100k, 200k − 100k) = 100k
    const { orderId, disputeId } = await disputedOrder('2026-11-05T03:00:00Z');
    afterReplyWindow();
    const res = await resolve(disputeId, { ruling: 'RENTER_AT_FAULT', compensationRate: 50, adminDecision: DECISION });
    expect(res.status).toBe(200);
    const wallets = await balances();
    expect(wallets).toEqual({ escrow: 0, owner: 335_000, platform: 15_000, renter: 150_000 });

    const breakdown = async (auth: any) =>
      unwrap(await request(app).get(`/api/v1/rentals/${orderId}`).set(auth)).financialBreakdown;

    const renter = await breakdown(renterAuth);
    expect(renter.settlementStatus).toBe('SETTLED');
    expect(renter.items).toMatchObject({
      rentalFee: 150_000,
      depositPaid: 200_000,
      lateFee: 100_000,
      compensation: 100_000,
      rentRefunded: 0,
      depositRefunded: 0,
      totalRefunded: 0,
      totalActualCost: 350_000,
    });
    // Renter funded 500k: 500k − 350k paid + 0 back = 150k
    expect(wallets.renter).toBe(500_000 - 350_000 + renter.items.totalRefunded);
    expect(renter.summary.description).toContain('phán quyết');

    const owner = await breakdown(ownerAuth);
    expect(owner.payoutStatus).toBe('PAID_OUT');
    expect(owner.items).toMatchObject({
      grossRentalFee: 150_000,
      platformFee: 15_000,
      lateCompensation: 100_000,
      compensation: 100_000,
      rentRefund: 0,
      netEarnings: 335_000,
    });
    expect(owner.items.netEarnings).toBe(wallets.owner);

    const all = await breakdown(adminAuth);
    expect(all.platformRevenue).toBe(wallets.platform);
    expect(all.owner.items.netEarnings).toBe(335_000);
    expect(all.renter.items.totalRefunded).toBe(0);
  });

  it('a no-fault ruling refunds the whole deposit and allows no compensation', async () => {
    const { disputeId } = await disputedOrder();
    afterReplyWindow();

    const withRate = await resolve(disputeId, {
      ruling: 'FAIR_WEAR_AND_TEAR',
      compensationRate: 50,
      adminDecision: DECISION,
    });
    expect(withRate.status).toBe(400);

    const res = await resolve(disputeId, {
      ruling: 'FAIR_WEAR_AND_TEAR',
      compensationRate: 0,
      adminDecision: DECISION,
    });
    expect(res.status).toBe(200);
    expect(await balances()).toEqual({ escrow: 0, owner: 135_000, platform: 15_000, renter: 350_000 });
  });

  it('validates the ruling, the rate and a 30–500 character reason', async () => {
    const { disputeId } = await disputedOrder();
    afterReplyWindow();
    const bad = [
      { ruling: 'RENTER_AT_FAULT', compensationRate: 25, adminDecision: 'Quá ngắn' },
      { ruling: 'RENTER_AT_FAULT', compensationRate: 30, adminDecision: DECISION },
      { ruling: 'SOMEONE', compensationRate: 0, adminDecision: DECISION },
      { ruling: 'RENTER_AT_FAULT', compensationRate: 25, adminDecision: 'x'.repeat(501) },
    ];
    for (const body of bad) {
      const res = await resolve(disputeId, body);
      expect(res.status).toBe(400);
      expect(errorOf(res).code).toBe('VALIDATION_ERROR');
    }
    expect(await balances()).toMatchObject({ escrow: 350_000, owner: 0 });
  });

  it('pays out only once when two Admins decide at the same time', async () => {
    const { orderId, disputeId } = await disputedOrder();
    afterReplyWindow();
    const body = { ruling: 'RENTER_AT_FAULT', compensationRate: 50, adminDecision: DECISION };
    const results = await Promise.all([resolve(disputeId, body), resolve(disputeId, body)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    // K = 100k: chủ đồ 135k + 100k, người thuê 500k − 350k + 100k
    expect(await balances()).toEqual({ escrow: 0, owner: 235_000, platform: 15_000, renter: 250_000 });
    expect(await WalletTransaction.countDocuments({ postingKey: `rental:${orderId}:ruling` })).toBe(4);
    // Nhật ký hệ thống (UC31): đúng một dòng cho phán quyết đã ghi, kèm số tiền mỗi bên
    const logs = await AuditLog.find({ action: 'dispute.resolve' }).lean();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      target_type: 'DISPUTE',
      details: { ruling: 'RENTER_AT_FAULT', ownerAmount: 235_000, renterAmount: 100_000, compensation: 100_000 },
    });
    expect(String(logs[0]!.target_id)).toBe(disputeId);
  });
});
