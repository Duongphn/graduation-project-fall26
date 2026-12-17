import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { OrderStatusHistory, RentalOrder, SystemSetting, Wallet } from '../src/models/index.js';
import {
  authHeader,
  buildRentalApp,
  createRentToy,
  createUser,
  FakeClock,
  fund,
} from './helpers/rental-fixtures.js';
import { resetDatabase, startReplSet, stopReplSet } from './helpers/replset.js';
import { RentalTimerService } from '../src/services/rental-timer.service.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

describe('UC12: Rental Timers and Scheduler', () => {
  let app: any;
  let clock: FakeClock;
  let notifier: any;
  let ledger: any;
  let timerService: RentalTimerService;
  let rentalService: any;
  let repository: any;
  let toyId: string;
  let ownerId: string;
  let renterId: string;
  let renterAuth: any;
  let ownerAuth: any;

  const unwrap = (res: request.Response) => res.body.data;

  const sumBalances = async () => {
    const res = await Wallet.aggregate<{ total: number }>([
      { $group: { _id: null, total: { $sum: '$balance' } } },
    ]);
    return res[0]?.total ?? 0;
  };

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

    const container = (app as any).locals?.container;
    rentalService = container.rentalSystemService;
    repository = container.rentalOrderRepository;
    timerService = new RentalTimerService(rentalService, repository, clock);

    const owner = await createUser();
    ownerId = owner._id.toString();
    ownerAuth = authHeader(ownerId);

    const renter = await createUser();
    renterId = renter._id.toString();
    renterAuth = authHeader(renterId);

    const toy = await createRentToy(ownerId);
    toyId = toy._id.toString();
  });

  // Đơn cũ: có period từ lúc tạo, hạn bị cắt ở 00:00 sau ngày bắt đầu
  const makeLegacy = async (orderId: string, startDate: string, endDate: string) => {
    await RentalOrder.updateOne(
      { _id: orderId },
      { $set: { period: { startDate: new Date(startDate), endDate: new Date(endDate) } } },
    );
  };

  it('expires unanswered requests after 24h and frees the toy', async () => {
    const res = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId, days: 3 });
    const orderId = unwrap(res).id;

    // At +23h: not due yet
    clock.advanceHours(23);
    const firstRun = await timerService.runDue();
    expect(firstRun.processed).toBe(0);

    let checkOrder = await RentalOrder.findById(orderId);
    expect(checkOrder?.status).toBe('PENDING');

    // At +24h: due
    clock.advanceHours(1);
    const secondRun = await timerService.runDue();
    expect(secondRun.processed).toBe(1);

    checkOrder = await RentalOrder.findById(orderId);
    expect(checkOrder?.status).toBe('EXPIRED');
    expect(checkOrder?.timer?.kind).toBeUndefined();

    const history = await OrderStatusHistory.findOne({
      orderId,
      notes: 'system:OWNER_RESPONSE',
    });
    expect(history).not.toBeNull();
    expect(history?.oldStatus).toBe('PENDING');
    expect(history?.newStatus).toBe('EXPIRED');

    // Món đã rảnh: người khác gửi được yêu cầu mới
    const renter2 = await createUser();
    const renter2Auth = authHeader(renter2._id.toString());
    const newRes = await request(app)
      .post('/api/v1/rentals')
      .set(renter2Auth)
      .send({ toyId, days: 3 });
    expect(newRes.status).toBe(201);
  });

  it('expires unpaid orders after 12h', async () => {
    const res = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId, days: 3 });
    const orderId = unwrap(res).id;

    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);

    // Advance 12h
    clock.advanceHours(12);
    notifier.sent.length = 0;
    const run = await timerService.runDue();
    expect(run.processed).toBe(1);

    const checkOrder = await RentalOrder.findById(orderId);
    expect(checkOrder?.status).toBe('EXPIRED');
    // E2E 26/11 bug 4: the status is EXPIRED, so both parties are told it expired, not cancelled
    const sent = notifier.sent.filter((n: any) => n.orderId === orderId);
    expect(sent.map((n: any) => n.userId).sort()).toEqual([ownerId, renterId].sort());
    for (const n of sent) {
      expect(n.body).toContain('Đơn thuê đã hết hạn.');
      expect(n.body).not.toMatch(/hủy|huỷ/);
    }

    // Now try to pay -> 409
    await fund(renterId, 500_000);
    const payRes = await request(app).post(`/api/v1/rentals/${orderId}/pay`).set(renterAuth);
    expect(payRes.status).toBe(409);
  });

  // Test prod 11/12: thuê từ hôm nay thì hạn bị cắt ở 00:00 sau ngày bắt đầu, thông báo không được ghi "24 giờ";
  // người thuê được báo không bị trừ tiền
  it('nói hạn hết theo ngày bắt đầu thuê và không trừ tiền khi hạn bị cắt ở 00:00 sau ngày bắt đầu', async () => {
    const bodiesOf = (userId: string) =>
      notifier.sent.filter((n: any) => n.userId === userId).map((n: any) => n.body).join(' | ');
    // 10:00 VN 01/11, thuê 01/11 → 02/11: chủ đồ phải phản hồi trước 00:00 02/11 (14 giờ)
    const orderId = unwrap(
      await request(app).post('/api/v1/rentals').set(renterAuth).send({ toyId, days: 2 }),
    ).id;
    await makeLegacy(orderId, '2026-11-01', '2026-11-02');
    await RentalOrder.updateOne({ _id: orderId }, { $set: { 'timer.dueAt': new Date('2026-11-01T17:00:00Z') } });
    notifier.sent.length = 0;
    clock.advanceHours(14);
    expect((await timerService.runDue()).processed).toBe(1);
    expect((await RentalOrder.findById(orderId))?.status).toBe('EXPIRED');
    expect(bodiesOf(renterId)).toContain('không phản hồi yêu cầu thuê trước khi hết ngày bắt đầu thuê');
    expect(bodiesOf(renterId)).toContain('Bạn không bị trừ tiền trong ví.');
    expect(bodiesOf(ownerId)).toContain('Đã hết ngày bắt đầu thuê mà bạn chưa phản hồi');
    expect(bodiesOf(renterId) + bodiesOf(ownerId)).not.toMatch(/\d+ giờ/);
  });

  it('báo người thuê không bị trừ tiền khi đơn hết hạn thanh toán sau đủ số giờ', async () => {
    const orderId = unwrap(
      await request(app).post('/api/v1/rentals').set(renterAuth).send({ toyId, days: 3 }),
    ).id;
    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    notifier.sent.length = 0;
    clock.advanceHours(12);
    expect((await timerService.runDue()).processed).toBe(1);
    const renterBody = notifier.sent.find((n: any) => n.userId === renterId)?.body;
    expect(renterBody).toBe('Thời hạn 12 giờ thanh toán đã hết. Đơn thuê đã hết hạn. Bạn không bị trừ tiền trong ví.');
  });

  it('báo người thuê lý do từ chối và không bị trừ tiền', async () => {
    const orderId = unwrap(
      await request(app).post('/api/v1/rentals').set(renterAuth).send({ toyId, days: 3 }),
    ).id;
    notifier.sent.length = 0;
    const res = await request(app)
      .post(`/api/v1/rentals/${orderId}/reject`)
      .set(ownerAuth)
      .send({ reason: 'Đồ chơi đang cần sửa chữa.' });
    expect(res.status).toBe(200);
    expect(notifier.sent.find((n: any) => n.userId === renterId)?.body).toBe(
      'Chủ đồ chơi đã từ chối yêu cầu thuê: Đồ chơi đang cần sửa chữa. Bạn không bị trừ tiền trong ví.',
    );
  });

  // Review 20/11, rental bug 9: the texts said 24 / 12 / 48 giờ whatever the Admin configured.
  it('writes the configured hours in the expiry and auto-confirm notifications', async () => {
    await SystemSetting.create([
      { key: 'rental.ownerResponseHours', value: '6' },
      { key: 'rental.paymentHours', value: '3' },
      { key: 'rental.receiptAutoConfirmHours', value: '24' },
    ]);
    const bodies = () => notifier.sent.map((n: any) => n.body).join(' | ');
    const book = async (days: number) =>
      unwrap(await request(app).post('/api/v1/rentals').set(renterAuth).send({ toyId, days })).id;

    await book(3);
    notifier.sent.length = 0;
    clock.advanceHours(6);
    expect((await timerService.runDue()).processed).toBe(1);
    expect(bodies()).toContain('không phản hồi yêu cầu thuê trong vòng 6 giờ');
    expect(bodies()).toContain('Thời hạn 6 giờ phản hồi đã hết');
    expect(bodies()).not.toMatch(/24 giờ/);

    const unpaid = await book(3);
    await request(app).post(`/api/v1/rentals/${unpaid}/accept`).set(ownerAuth);
    notifier.sent.length = 0;
    clock.advanceHours(3);
    expect((await timerService.runDue()).processed).toBe(1);
    expect(bodies()).toContain('Thời hạn 3 giờ thanh toán đã hết');
    expect(bodies()).toContain('không thanh toán đơn thuê trong vòng 3 giờ');

    const shipped = await book(3);
    await request(app).post(`/api/v1/rentals/${shipped}/accept`).set(ownerAuth);
    await fund(renterId, 500_000);
    await request(app).post(`/api/v1/rentals/${shipped}/pay`).set(renterAuth);
    await request(app).post(`/api/v1/rentals/${shipped}/ship`).set(ownerAuth).attach('photos', JPEG, 'ship.jpg');
    notifier.sent.length = 0;
    clock.advanceHours(24);
    expect((await timerService.runDue()).processed).toBe(1);
    expect(bodies()).toContain('Thời hạn 24 giờ đã hết, đơn thuê tự động chuyển');
    expect(bodies()).not.toMatch(/48 giờ/);
  });

  it('auto-confirms receipt after 48h', async () => {
    const res = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId, days: 3 });
    const orderId = unwrap(res).id;

    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    await fund(renterId, 500_000);
    await request(app).post(`/api/v1/rentals/${orderId}/pay`).set(renterAuth);
    await request(app)
      .post(`/api/v1/rentals/${orderId}/ship`)
      .set(ownerAuth)
      .attach('photos', JPEG, 'ship.jpg');

    // Advance 48h
    clock.advanceHours(48);
    const run = await timerService.runDue();
    expect(run.processed).toBe(1);

    const checkOrder = await RentalOrder.findById(orderId);
    expect(checkOrder?.status).toBe('IN_USE');
    expect(checkOrder?.handover?.autoConfirmed).toBe(true);
    expect(checkOrder?.timer?.kind).toBe('RETURN_REMINDER');
    // GB-41: tự xác nhận được ghi là "Đủ như mô tả" và trả về trong chi tiết đơn
    expect(checkOrder?.handover?.renterCheck).toMatchObject({ complete: true });
    const detail = await request(app).get(`/api/v1/rentals/${orderId}`).set(ownerAuth);
    expect(detail.body.data.handover.renterCheck).toEqual({ complete: true });
  });

  it('hết hạn xác nhận, hệ thống tự nhận đồ và ghi kỳ thuê từ ngày tự xác nhận', async () => {
    const orderId = unwrap(
      await request(app).post('/api/v1/rentals').set(renterAuth).send({ toyId, days: 3 }),
    ).id;
    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    await fund(renterId, 500_000);
    await request(app).post(`/api/v1/rentals/${orderId}/pay`).set(renterAuth);
    await request(app).post(`/api/v1/rentals/${orderId}/ship`).set(ownerAuth).attach('photos', JPEG, 'ship.jpg');

    clock.advanceHours(48); // 2026-11-03T03:00Z = 10:00 giờ VN ngày 03/11
    expect((await timerService.runDue()).processed).toBe(1);

    const order = await RentalOrder.findById(orderId);
    expect(order?.period?.startDate).toEqual(new Date('2026-11-03T00:00:00Z'));
    expect(order?.period?.endDate).toEqual(new Date('2026-11-05T00:00:00Z'));
    expect(order?.timer?.kind).toBe('RETURN_REMINDER');
    // Thông báo cho cả hai bên nêu hạn trả
    const bodies = notifier.sent.map((n: any) => n.body);
    expect(bodies.filter((b: string) => b.includes('Hạn trả: hết ngày 05/11/2026.'))).toHaveLength(2);
  });

  it('đơn mới hết hạn phản hồi không lỗi khi chưa có period', async () => {
    const orderId = unwrap(
      await request(app).post('/api/v1/rentals').set(renterAuth).send({ toyId, days: 3 }),
    ).id;
    expect((await RentalOrder.findById(orderId))?.period?.startDate).toBeUndefined();

    clock.advanceHours(24);
    notifier.sent.length = 0;
    const run = await timerService.runDue();

    expect(run).toEqual({ processed: 1, failed: 0 });
    expect((await RentalOrder.findById(orderId))?.status).toBe('EXPIRED');
    expect(notifier.sent.map((n: any) => n.body).join(' | ')).toContain('trong vòng 24 giờ');
  });

  it('reminds before the end and then daily when overdue', async () => {
    const res = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId, days: 3 });
    const orderId = unwrap(res).id;

    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    await fund(renterId, 500_000);
    await request(app).post(`/api/v1/rentals/${orderId}/pay`).set(renterAuth);
    await request(app)
      .post(`/api/v1/rentals/${orderId}/ship`)
      .set(ownerAuth)
      .attach('photos', JPEG, 'ship.jpg');
    await request(app)
      .post(`/api/v1/rentals/${orderId}/receive`)
      .set(renterAuth)
      .attach('photos', JPEG, 'receive.jpg');

    // Nhận 2026-11-01 (giờ VN) thuê 3 ngày -> hết 2026-11-03T17:00Z.
    // 1. Advance to reminder time: 2026-11-02T17:00:00Z
    clock.set('2026-11-02T17:00:00Z');
    notifier.sent.length = 0;
    const run1 = await timerService.runDue();
    expect(run1.processed).toBe(1);

    let checkOrder = await RentalOrder.findById(orderId);
    expect(checkOrder?.status).toBe('IN_USE');
    expect(checkOrder?.timer).toMatchObject({
      kind: 'OVERDUE',
      dueAt: new Date('2026-11-03T17:00:00.000Z'),
    });
    expect(notifier.sent.some((n: any) => n.userId === renterId)).toBe(true);
    expect(await OrderStatusHistory.countDocuments({ orderId, notes: /remind/i })).toBe(0);

    // 2. Advance to overdue time: 2026-11-03T17:00:00Z
    clock.set('2026-11-03T17:00:00Z');
    notifier.sent.length = 0;
    const run2 = await timerService.runDue();
    expect(run2.processed).toBe(1);

    checkOrder = await RentalOrder.findById(orderId);
    expect(checkOrder?.status).toBe('IN_USE');
    expect(checkOrder?.lastReminderAt).toEqual(new Date('2026-11-03T17:00:00.000Z'));
    // Next dueAt is rescheduled +24h -> 2026-11-04T17:00:00Z
    expect(checkOrder?.timer).toMatchObject({
      kind: 'OVERDUE',
      dueAt: new Date('2026-11-04T17:00:00.000Z'),
    });
    expect(notifier.sent.some((n: any) => n.userId === renterId)).toBe(true);
    expect(notifier.sent.some((n: any) => n.userId === ownerId)).toBe(true);
  });

  it('đơn mới đặt trong ngày: hạn phản hồi của chủ đồ = lúc tạo + ownerResponseHours', async () => {
    const res = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId, days: 2 });
    expect(res.status).toBe(201);

    const order = await RentalOrder.findById(unwrap(res).id);
    expect(order?.timer?.kind).toBe('OWNER_RESPONSE');
    expect(order?.timer?.dueAt).toEqual(new Date(clock.now().getTime() + 24 * 3_600_000));
    // Chưa tới hạn thì timer không xử lý đơn
    expect((await timerService.runDue()).processed).toBe(0);
    expect(order?.status).toBe('PENDING');
  });

  it('sends one overdue reminder, not a backlog, after a late receipt', async () => {
    const res = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId, days: 2 });
    const orderId = unwrap(res).id;

    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    await fund(renterId, 500_000);
    await request(app).post(`/api/v1/rentals/${orderId}/pay`).set(renterAuth);
    await request(app)
      .post(`/api/v1/rentals/${orderId}/ship`)
      .set(ownerAuth)
      .attach('photos', JPEG, 'ship.jpg');

    // Đơn cũ nhận đồ trễ ~6 ngày sau khi hết hạn thuê (hết hạn lúc 2026-11-02T17:00Z)
    await makeLegacy(orderId, '2026-11-01', '2026-11-02');
    clock.set('2026-11-09T03:00:00Z');
    await request(app)
      .post(`/api/v1/rentals/${orderId}/receive`)
      .set(renterAuth)
      .attach('photos', JPEG, 'receive.jpg');

    notifier.sent.length = 0;
    await timerService.runDue();
    await timerService.runDue();
    await timerService.runDue();

    const titles = notifier.sent.map((n: any) => n.title);
    expect(titles.filter((t: string) => /sắp hết hạn/i.test(t))).toHaveLength(0);
    expect(titles.filter((t: string) => /quá hạn/i.test(t))).toHaveLength(2); // Renter + Owner, một lần

    const checkOrder = await RentalOrder.findById(orderId);
    expect(checkOrder?.timer?.kind).toBe('OVERDUE');
    expect(checkOrder!.timer!.dueAt.getTime()).toBeGreaterThan(clock.now().getTime());
    expect(checkOrder?.timer?.dueAt).toEqual(new Date('2026-11-09T17:00:00.000Z'));
  });

  it('rejects a late accept even before the scheduler expires the request', async () => {
    const res = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId, days: 3 });
    const orderId = unwrap(res).id;

    // Đã quá 24h nhưng scheduler chưa chạy
    clock.advanceHours(24);
    const accept = await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    expect(accept.status).toBe(409);
    expect(accept.body.error.code).toBe('INVALID_RENTAL_TRANSITION');
    expect((await RentalOrder.findById(orderId))?.status).toBe('PENDING');

    await timerService.runDue();
    expect((await RentalOrder.findById(orderId))?.status).toBe('EXPIRED');
  });

  it('auto-settles after 72h', async () => {
    const res = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId, days: 3 });
    const orderId = unwrap(res).id;

    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    await fund(renterId, 500_000);
    await request(app).post(`/api/v1/rentals/${orderId}/pay`).set(renterAuth);
    await request(app)
      .post(`/api/v1/rentals/${orderId}/ship`)
      .set(ownerAuth)
      .attach('photos', JPEG, 'ship.jpg');
    await request(app)
      .post(`/api/v1/rentals/${orderId}/receive`)
      .set(renterAuth)
      .attach('photos', JPEG, 'receive.jpg');

    clock.set('2026-11-03T10:00:00Z');
    await request(app)
      .post(`/api/v1/rentals/${orderId}/return`)
      .set(renterAuth)
      .attach('photos', JPEG, 'return.jpg');

    // Advance 72h -> 2026-11-06T10:00:00Z
    clock.advanceHours(72);
    const run = await timerService.runDue();
    expect(run.processed).toBe(1);

    const checkOrder = await RentalOrder.findById(orderId);
    expect(checkOrder?.status).toBe('COMPLETED');
    expect(checkOrder?.settlement?.result).toBe('GOOD');
    expect(checkOrder?.settlement?.autoSettled).toBe(true);
    // GB-41: hết hạn kiểm tra mà chủ đồ chưa trả lời thì tính là "Đủ như mô tả"
    expect(checkOrder?.settlement?.check).toMatchObject({ complete: true });

    const escrowWallet = await ledger.getOrCreateSystemWallet('escrow');
    expect(escrowWallet.balance).toBe(0);
    const ownerWallet = await ledger.getOrCreateUserWallet(ownerId);
    expect(ownerWallet.balance).toBe(135_000);
    expect(await sumBalances()).toBe(0);
  });

  it('one failing order does not stop the batch', async () => {
    // Create 2 pending orders
    const res1 = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId, days: 3 });
    const orderId1 = unwrap(res1).id;

    const toy2 = await createRentToy(ownerId);
    const res2 = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId: toy2._id.toString(), days: 3 });
    const orderId2 = unwrap(res2).id;

    clock.advanceHours(24);

    const errors: any[] = [];
    const mockLogger = {
      error: (...args: any[]) => errors.push(args),
    };

    const originalExpire = rentalService.expire.bind(rentalService);
    rentalService.expire = async (id: string, kind: any) => {
      if (id === orderId1) {
        throw new Error('Database locked');
      }
      return originalExpire(id, kind);
    };

    const customTimer = new RentalTimerService(rentalService, repository, clock, mockLogger);
    const result = await customTimer.runDue();

    expect(result).toEqual({ processed: 1, failed: 1 });
    expect(errors).toHaveLength(1);

    const check1 = await RentalOrder.findById(orderId1);
    const check2 = await RentalOrder.findById(orderId2);
    expect(check1?.status).toBe('PENDING');
    expect(check2?.status).toBe('EXPIRED');
  });

  it('running twice is harmless', async () => {
    const res = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId, days: 3 });
    unwrap(res);

    clock.advanceHours(24);
    const firstRun = await timerService.runDue();
    expect(firstRun.processed).toBe(1);

    const secondRun = await timerService.runDue();
    expect(secondRun.processed).toBe(0);
  });
});
