import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Dispute, RentalOrder, Toy, Wallet } from '../src/models/index.js';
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
const DESCRIPTION = 'Đã nhắn và gọi nhiều lần nhưng người thuê không trả lời.';
const DECISION = 'Người thuê không phản hồi và không có bằng chứng đã gửi trả đồ chơi.';
// Nhận 01/11, thuê 3 ngày: hạn trả hết 03/11 (17:00Z), báo được từ 06/11 17:00Z
const FROM = '2026-11-06T17:00:00.000Z';

describe('Chủ đồ báo người thuê không trả đồ', () => {
  let app: any;
  let clock: FakeClock;
  let notifier: any;
  let ledger: any;
  let ownerId: string;
  let renterId: string;
  let toyId: string;
  let owner: any;
  let renter: any;
  let admin: any;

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
    ({ app, notifier, ledger } = built as any);
    ownerId = (await createUser()).id;
    renterId = (await createUser()).id;
    owner = authHeader(ownerId);
    renter = authHeader(renterId);
    admin = authHeader((await createUser({ role: 'ADMIN' })).id, 'ADMIN');
  });

  /** R = 150k, D = 200k, F = 15k, phí trễ 50k một ngày */
  const inUse = async (toy: Record<string, unknown> = {}) => {
    toyId = (await createRentToy(ownerId, toy)).id;
    const created = await request(app).post('/api/v1/rentals').set(renter).send({ toyId, days: 3 });
    const id = created.body.data.id as string;
    await request(app).post(`/api/v1/rentals/${id}/accept`).set(owner).expect(200);
    await fund(renterId, 500_000);
    await request(app).post(`/api/v1/rentals/${id}/pay`).set(renter).expect(200);
    await request(app).post(`/api/v1/rentals/${id}/ship`).set(owner).attach('photos', JPEG, 'a.jpg').expect(200);
    await request(app).post(`/api/v1/rentals/${id}/receive`).set(renter).attach('photos', JPEG, 'b.jpg').expect(200);
    return id;
  };
  const report = (id: string, auth = owner, description: unknown = DESCRIPTION) =>
    request(app).post(`/api/v1/rentals/${id}/not-returned`).set(auth).send({ description });
  const resolve = (disputeId: string, ruling: string, compensationRate: number) =>
    request(app)
      .post(`/api/v1/admin/disputes/${disputeId}/resolve`)
      .set(admin)
      .send({ ruling, compensationRate, adminDecision: DECISION });
  const balances = async () => ({
    escrow: (await ledger.getOrCreateSystemWallet('escrow')).balance,
    owner: (await ledger.getOrCreateUserWallet(ownerId)).balance,
    platform: (await ledger.getOrCreateSystemWallet('platform')).balance,
    renter: (await ledger.getOrCreateUserWallet(renterId)).balance,
  });
  const disputeOf = async (id: string) => (await Dispute.findOne({ orderId: id }))!;

  it('chỉ báo được khi quá hạn đủ 72 giờ, đúng mốc thì được', async () => {
    const id = await inUse();
    const detail = await request(app).get(`/api/v1/rentals/${id}`).set(owner).expect(200);
    expect(detail.body.data.notReturnedFrom).toBe(FROM);

    clock.set(new Date(Date.parse(FROM) - 1));
    const early = await report(id).expect(409);
    expect(early.body.error).toMatchObject({ code: 'NOT_RETURNED_TOO_EARLY', details: { availableFrom: FROM } });
    expect((await RentalOrder.findById(id))?.status).toBe('IN_USE');

    clock.set(FROM);
    const res = await report(id).expect(201);
    expect(res.body.data).toMatchObject({ status: 'DISPUTING', notReturned: { lateDays: 3, lateFee: 150_000 } });
    expect(res.body.data.returnInfo).toBeUndefined();
    expect(res.body.data.settlement).toBeUndefined();
    expect(res.body.data.timer).toBeUndefined();
    expect(await disputeOf(id)).toMatchObject({ reason: 'NOT_RETURNED', status: 'open', description: DESCRIPTION });
    expect(notifier.sent).toContainEqual(expect.objectContaining({ userId: renterId, type: 'DISPUTE', title: 'Chủ đồ báo bạn không trả đồ chơi' }));
    // Tiền vẫn nguyên trong ký quỹ cho đến khi có phán quyết
    expect((await balances()).escrow).toBe(350_000);
  });

  it('người thuê, người lạ và Admin không báo được; mô tả phải từ 5 đến 500 ký tự', async () => {
    const id = await inUse();
    clock.set(FROM);
    await report(id, renter).expect(403);
    const stranger = await report(id, authHeader((await createUser()).id));
    expect([403, 404]).toContain(stranger.status);
    expect((await report(id, admin)).status).toBeGreaterThanOrEqual(400);
    for (const bad of ['', '   ngắn   ', 'x'.repeat(501), null, 123]) {
      await report(id, owner, bad).expect(400);
    }
    expect(await Dispute.countDocuments()).toBe(0);
    await report(id, owner, `  ${'x'.repeat(5)}  `).expect(201);
  });

  it('không báo được đơn người thuê đã gửi trả; đã báo thì không gửi trả hay báo lại được', async () => {
    const returned = await inUse();
    clock.set(FROM);
    await request(app).post(`/api/v1/rentals/${returned}/return`).set(renter).attach('photos', JPEG, 'c.jpg').expect(200);
    await report(returned).expect(409);

    clock.set('2026-11-01T03:00:00Z');
    const id = await inUse();
    clock.set(FROM);
    const both = await Promise.all([report(id), report(id)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await Dispute.countDocuments({ orderId: id })).toBe(1);
    const late = await request(app).post(`/api/v1/rentals/${id}/return`).set(renter).attach('photos', JPEG, 'd.jpg');
    expect(late.status).toBe(409);
  });

  it('người thuê có lỗi 100%: chủ đồ nhận hết cọc, đơn hoàn tất, tin bị ẩn', async () => {
    const id = await inUse();
    clock.set(FROM);
    await report(id).expect(201);
    const dispute = await disputeOf(id);
    expect((await resolve(dispute.id, 'RENTER_AT_FAULT', 100)).body.error.code).toBe('DISPUTE_REPLY_PENDING');

    clock.advanceHours(72);
    const res = await resolve(dispute.id, 'RENTER_AT_FAULT', 100).expect(200);
    // L = 150k nên K chỉ còn 50k: L + K = D
    expect(res.body.data.resolution).toMatchObject({ compensationAmount: 50_000, ownerAmount: 335_000, renterAmount: 0 });
    expect(await balances()).toEqual({ escrow: 0, owner: 335_000, platform: 15_000, renter: 150_000 });
    const [total] = await Wallet.aggregate([{ $group: { _id: null, sum: { $sum: '$balance' } } }]);
    expect(total.sum).toBe(0);
    expect((await RentalOrder.findById(id))?.status).toBe('COMPLETED');
    expect((await Toy.findById(toyId))?.status).toBe('hidden');
    // Thông báo nêu đủ phí trả trễ lẫn bồi thường
    const bodyTo = (userId: string) =>
      notifier.sent.find((n: any) => n.userId === userId && n.title === 'Khiếu nại đơn thuê đã được giải quyết').body;
    expect(bodyTo(renterId)).toContain('(đã trừ 150.000 VND phí trả trễ và 50.000 VND bồi thường cho chủ đồ)');
    expect(bodyTo(ownerId)).toContain('(gồm 150.000 VND phí trả trễ và 50.000 VND bồi thường)');
    await resolve(dispute.id, 'RENTER_AT_FAULT', 100).expect(409);

    // Nhận lại đồ rồi thì chủ đồ tự hiện tin lại được
    await request(app).post(`/api/v1/toys/${toyId}/show`).set(owner).expect(200);
  });

  it('phí trễ đã bằng cọc thì bồi thường thêm là 0, chủ đồ vẫn chỉ nhận tối đa tiền cọc', async () => {
    const id = await inUse();
    clock.set('2026-11-20T00:00:00Z');
    const res = await report(id).expect(201);
    expect(res.body.data.notReturned.lateFee).toBe(200_000);
    clock.advanceHours(72);
    await resolve((await disputeOf(id)).id, 'RENTER_AT_FAULT', 100).expect(200);
    expect(await balances()).toEqual({ escrow: 0, owner: 335_000, platform: 15_000, renter: 150_000 });
  });

  it('người thuê chứng minh đã trả: phản hồi xong Admin quyết ngay, không mất phí trễ, tin không bị ẩn', async () => {
    const id = await inUse();
    clock.set(FROM);
    await report(id).expect(201);
    await request(app)
      .post(`/api/v1/rentals/${id}/dispute/response`)
      .set(renter)
      .field('message', 'Tôi đã gửi trả ngày 03/11, có biên nhận kèm theo.')
      .attach('photos', JPEG, 'e.jpg')
      .expect(200);
    await resolve((await disputeOf(id)).id, 'OWNER_AT_FAULT', 0).expect(200);
    expect(await balances()).toEqual({ escrow: 0, owner: 135_000, platform: 15_000, renter: 350_000 });
    expect(notifier.sent.filter((n: any) => n.userId === renterId).at(-1).body).not.toContain('đã trừ');
    expect((await Toy.findById(toyId))?.status).toBe('active');
    const order = await RentalOrder.findById(id);
    expect(order?.returnInfo).toMatchObject({ lateDays: 0, lateFee: 0 });
    const detail = await request(app).get(`/api/v1/rentals/${id}`).set(renter).expect(200);
    expect(detail.body.data.notReturned).toBeUndefined();
    expect(detail.body.data.financialBreakdown.items).toMatchObject({ lateFee: 0, depositRefunded: 200_000 });
  });

  it('đồ thuê không cọc vẫn kết thúc được đơn', async () => {
    const id = await inUse({ depositPrice: 0 });
    clock.set(FROM);
    expect((await report(id).expect(201)).body.data.notReturned).toEqual({ lateDays: 3, lateFee: 0 });
    clock.advanceHours(72);
    await resolve((await disputeOf(id)).id, 'RENTER_AT_FAULT', 100).expect(200);
    expect(await balances()).toEqual({ escrow: 0, owner: 135_000, platform: 15_000, renter: 350_000 });
  });
});
