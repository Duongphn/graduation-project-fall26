import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Dispute, RentalOrder } from '../src/models/index.js';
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
const DAMAGE = 'Nhận lại đồ chơi bị thiếu bộ phận so với ảnh lúc giao.';

type Check = { complete: 'true' | 'false'; missingNote?: string };

// GB-41, GB-42 (STC_CSF_07, STC_CSF_08): chủ đồ trả lời đủ/thiếu khi nhận lại đồ; bộ phận đã ghi thiếu ở
// lần bàn giao trước thì không báo thiếu lại được.
describe('GB-41, GB-42: kiểm tra đủ/thiếu khi chủ đồ nhận lại đồ và chặn báo thiếu trùng', () => {
  let app: any;
  let clock: FakeClock;
  let notifier: any;
  let photoStorage: any;
  let ownerId: string;
  let renterId: string;
  let ownerAuth: any;
  let renterAuth: any;

  const withCheck = (req: request.Test, check?: Check) => {
    if (!check) return req;
    let next = req.field('complete', check.complete);
    if (check.missingNote) next = next.field('missingNote', check.missingNote);
    return next;
  };

  /** Đơn đã qua giao (chủ đồ), nhận (người thuê) và trả (người thuê), với câu trả lời của từng lần */
  const returnedOrder = async (checks: { ship?: Check; receive?: Check; ret?: Check } = {}) => {
    const toy = await createRentToy(ownerId);
    const created = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId: toy._id.toString(), days: 3 });
    const orderId = created.body.data.id as string;
    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    await fund(renterId, 500_000);
    await request(app).post(`/api/v1/rentals/${orderId}/pay`).set(renterAuth);
    const shipped = await withCheck(
      request(app).post(`/api/v1/rentals/${orderId}/ship`).set(ownerAuth),
      checks.ship,
    ).attach('photos', JPEG, 's.jpg');
    expect(shipped.status).toBe(200);
    const received = await withCheck(
      request(app).post(`/api/v1/rentals/${orderId}/receive`).set(renterAuth),
      checks.receive,
    ).attach('photos', JPEG, 'r.jpg');
    expect(received.status).toBe(200);
    clock.set('2026-11-03T10:00:00Z');
    const returned = await withCheck(
      request(app).post(`/api/v1/rentals/${orderId}/return`).set(renterAuth),
      checks.ret,
    ).attach('photos', JPEG, 't.jpg');
    expect(returned.status).toBe(200);
    return orderId;
  };

  /** Chủ đồ báo thiếu các bộ phận khi nhận lại đồ (settle DAMAGED + complete=false) */
  const reportMissing = (orderId: string, parts: string[], note = 'Thiếu bộ phận như danh sách.') => {
    let req = request(app)
      .post(`/api/v1/rentals/${orderId}/settle`)
      .set(ownerAuth)
      .field('result', 'DAMAGED')
      .field('description', DAMAGE)
      .field('complete', 'false')
      .field('missingNote', note);
    for (const part of parts) req = req.field('missingParts', part);
    return req.attach('photos', JPEG, 'd.jpg');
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
    photoStorage = built.photoStorage;
    ownerId = (await createUser({ fullName: 'Chủ Đồ' }))._id.toString();
    renterId = (await createUser({ fullName: 'Người Thuê' }))._id.toString();
    ownerAuth = authHeader(ownerId);
    renterAuth = authHeader(renterId);
  });

  it('lưu câu trả lời "Đủ như mô tả" của chủ đồ khi quyết toán Còn tốt', async () => {
    const orderId = await returnedOrder();
    const res = await request(app)
      .post(`/api/v1/rentals/${orderId}/settle`)
      .set(ownerAuth)
      .send({ result: 'GOOD', complete: true });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('COMPLETED');
    expect(res.body.data.settlement.check).toEqual({ complete: true });
    expect((await RentalOrder.findById(orderId))?.settlement?.check).toMatchObject({ complete: true });
  });

  it('không cho quyết toán Còn tốt khi chủ đồ trả lời có thiếu chi tiết', async () => {
    const orderId = await returnedOrder();
    const res = await request(app)
      .post(`/api/v1/rentals/${orderId}/settle`)
      .set(ownerAuth)
      .send({ result: 'GOOD', complete: 'false', missingNote: 'Thiếu bánh xe' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toContain('mở khiếu nại');
    expect((await RentalOrder.findById(orderId))?.status).toBe('RETURNING');
  });

  it('báo thiếu thì bắt buộc ghi chú và tên bộ phận', async () => {
    const orderId = await returnedOrder();
    const noNote = await reportMissing(orderId, ['Bánh xe'], '');
    expect(noNote.status).toBe(400);
    expect(noNote.body.error.message).toContain('Ghi rõ thiếu chi tiết gì');

    const noParts = await reportMissing(orderId, []);
    expect(noParts.status).toBe(400);
    expect(noParts.body.error.message).toBe('Vui lòng liệt kê ít nhất một bộ phận bị thiếu.');
    expect(photoStorage.uploaded).toHaveLength(3);
    expect((await RentalOrder.findById(orderId))?.status).toBe('RETURNING');
  });

  it('STC_CSF_08 bước 1: người thuê đã ghi thiếu bánh xe lúc nhận, chủ đồ báo thiếu bánh xe lúc trả bị từ chối', async () => {
    const orderId = await returnedOrder({
      receive: { complete: 'false', missingNote: 'Thiếu 1 BÁNH XE trước bên trái.' },
    });
    const uploadedBefore = photoStorage.uploaded.length;

    const res = await reportMissing(orderId, ['banh xe']);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PART_ALREADY_REPORTED_MISSING');
    expect(res.body.error.message).toBe(
      'Không thể báo thiếu "banh xe": bộ phận này đã được ghi thiếu lúc người thuê nhận. Chỉ báo thiếu được bộ phận chưa được ghi thiếu ở lần bàn giao trước.',
    );
    expect(res.body.error.details).toMatchObject({ field: 'missingParts', part: 'banh xe' });
    // Từ chối trước khi tải ảnh, không mở khiếu nại
    expect(photoStorage.uploaded).toHaveLength(uploadedBefore);
    expect((await RentalOrder.findById(orderId))?.status).toBe('RETURNING');
    expect(await Dispute.countDocuments({ orderId })).toBe(0);
  });

  it('chặn cả bộ phận chủ đồ tự ghi thiếu lúc giao hoặc người thuê ghi thiếu lúc trả', async () => {
    const orderId = await returnedOrder({
      ship: { complete: 'false', missingNote: 'Không kèm pin sạc.' },
      ret: { complete: 'false', missingNote: 'Làm mất sách hướng dẫn.' },
    });

    const ship = await reportMissing(orderId, ['Pin sạc']);
    expect(ship.body.error.code).toBe('PART_ALREADY_REPORTED_MISSING');
    expect(ship.body.error.message).toContain('lúc chủ đồ giao');

    const ret = await reportMissing(orderId, ['Điều khiển', 'Sách hướng dẫn']);
    expect(ret.body.error.code).toBe('PART_ALREADY_REPORTED_MISSING');
    expect(ret.body.error.message).toContain('"Sách hướng dẫn"');
    expect(ret.body.error.message).toContain('lúc người thuê trả');
  });

  it('STC_CSF_08 bước 2: bộ phận chưa được nhắc tới thì mở khiếu nại như thường', async () => {
    const orderId = await returnedOrder({
      receive: { complete: 'false', missingNote: 'Thiếu 1 bánh xe trước.' },
    });

    const res = await reportMissing(orderId, ['Điều khiển từ xa'], 'Không thấy điều khiển từ xa trong hộp.');

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('DISPUTING');
    expect(res.body.data.settlement.check).toEqual({
      complete: false,
      missingNote: 'Không thấy điều khiển từ xa trong hộp.',
      missingParts: ['Điều khiển từ xa'],
    });
    const dispute = await Dispute.findOne({ orderId });
    expect(dispute?.reason).toBe('DAMAGED_ON_RETURN');
    expect(dispute?.missingParts).toEqual(['Điều khiển từ xa']);
    expect(dispute?.status).toBe('open');
    const toRenter = notifier.sent.filter((n: any) => n.userId === renterId).at(-1);
    expect(toRenter.body).toContain('thiếu: Điều khiển từ xa');
  });

  it('lần bàn giao trước "Đủ như mô tả" thì bộ phận nào cũng báo thiếu được', async () => {
    const orderId = await returnedOrder({
      ship: { complete: 'true' },
      receive: { complete: 'true' },
      ret: { complete: 'true' },
    });

    const res = await reportMissing(orderId, ['Bánh xe']);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('DISPUTING');
  });

  it('người thuê không khiếu nại thiếu bộ phận mà chủ đồ đã ghi thiếu lúc giao', async () => {
    const toy = await createRentToy(ownerId);
    const created = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId: toy._id.toString(), days: 3 });
    const orderId = created.body.data.id as string;
    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    await fund(renterId, 500_000);
    await request(app).post(`/api/v1/rentals/${orderId}/pay`).set(renterAuth);
    await request(app)
      .post(`/api/v1/rentals/${orderId}/ship`)
      .set(ownerAuth)
      .field('complete', 'false')
      .field('missingNote', 'Thiếu nắp pin phía sau.')
      .attach('photos', JPEG, 's.jpg');
    await request(app).post(`/api/v1/rentals/${orderId}/receive`).set(renterAuth).attach('photos', JPEG, 'r.jpg');

    const complain = (part: string) =>
      request(app)
        .post(`/api/v1/rentals/${orderId}/complaints`)
        .set(renterAuth)
        .field('reason', 'MISSING_PARTS')
        .field('description', 'Đồ chơi thiếu bộ phận so với mô tả của tin.')
        .field('missingParts', part)
        .attach('photos', JPEG, 'e.jpg');

    const refused = await complain('Nắp pin');
    expect(refused.status).toBe(400);
    expect(refused.body.error.code).toBe('PART_ALREADY_REPORTED_MISSING');
    expect(refused.body.error.message).toContain('lúc chủ đồ giao');
    expect((await RentalOrder.findById(orderId))?.status).toBe('IN_USE');

    const accepted = await complain('Bánh xe');
    expect(accepted.status).toBe(201);
  });
});
