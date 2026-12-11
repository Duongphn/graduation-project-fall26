import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DamageAssessmentAi, DamageImageLoader } from '../src/interfaces/damage-assessment.ports.js';
import type { DamageAssessmentAiResult } from '../src/types/damage-assessment.types.js';
import { createApp } from '../src/app.js';
import {
  authHeader,
  createRentToy,
  createUser,
  FakeClock,
  fakeNotifier,
  fakePhotoStorage,
  fund,
} from './helpers/rental-fixtures.js';
import { resetDatabase, startReplSet, stopReplSet } from './helpers/replset.js';
import { WalletLedgerRepository } from '../src/repositories/wallet-ledger.repository.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

describe('End-to-End: AI đối chiếu ảnh giao/trả & Tranh chấp Admin', () => {
  let clock: FakeClock;
  let ownerId: string;
  let renterId: string;
  let adminId: string;
  let ownerAuth: Record<string, string>;
  let renterAuth: Record<string, string>;
  let adminAuth: Record<string, string>;

  beforeAll(async () => {
    await startReplSet();
  });

  afterAll(async () => {
    await stopReplSet();
  });

  beforeEach(async () => {
    await resetDatabase();
    clock = new FakeClock('2026-11-01T03:00:00Z');
    const owner = await createUser({ fullName: 'Chủ đồ' });
    const renter = await createUser({ fullName: 'Người thuê' });
    const admin = await createUser({ role: 'ADMIN', fullName: 'Quản trị viên' });
    ownerId = owner._id.toString();
    renterId = renter._id.toString();
    adminId = admin._id.toString();
    ownerAuth = authHeader(ownerId, 'USER');
    renterAuth = authHeader(renterId, 'USER');
    adminAuth = authHeader(adminId, 'ADMIN');
    await fund(renterId, 1_000_000);
  });

  function buildE2eApp(aiImpl: DamageAssessmentAi) {
    const photos = fakePhotoStorage();
    const notif = fakeNotifier();
    const ledger = new WalletLedgerRepository();
    const imageLoader: DamageImageLoader = {
      async load() {
        return { data: JPEG.toString('base64'), mimeType: 'image/jpeg', byteLength: JPEG.length };
      },
    };
    return createApp({
      clock,
      rentalPhotoStorage: photos.storage,
      rentalNotifier: notif.notifier,
      walletLedger: ledger,
      damageAssessmentAi: aiImpl,
      damageImageLoader: imageLoader,
      damageAssessmentSettings: {
        enabled: true,
        confidenceThreshold: 0.8,
        maxTotalBytes: 40 * 1024 * 1024,
        maxAttemptsPerOrder: 3,
        promptVersion: 'v2',
      },
    } as unknown as Record<string, unknown>);
  }

  async function advanceToReturning(app: ReturnType<typeof createApp>) {
    clock.set('2026-11-01T03:00:00Z');
    const toy = await createRentToy(ownerId);
    const created = await request(app)
      .post('/api/v1/rentals')
      .set(renterAuth)
      .send({ toyId: toy._id.toString(), startDate: '2026-11-05', endDate: '2026-11-07' });
    const orderId = created.body.data.id as string;
    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(ownerAuth);
    await request(app).post(`/api/v1/rentals/${orderId}/pay`).set(renterAuth).send({});

    clock.set('2026-11-05T03:00:00Z');
    await request(app).post(`/api/v1/rentals/${orderId}/ship`).set(ownerAuth).attach('photos', JPEG, 'ship.jpg');
    await request(app).post(`/api/v1/rentals/${orderId}/receive`).set(renterAuth).attach('photos', JPEG, 'receive.jpg');

    clock.set('2026-11-07T10:00:00Z');
    await request(app)
      .post(`/api/v1/rentals/${orderId}/return`)
      .set(renterAuth)
      .attach('photos', JPEG, 'return1.jpg')
      .attach('photos', JPEG, 'return2.jpg');

    return orderId;
  }

  it('luồng đầy đủ: RETURNING -> AI -> reload GET -> mở khiếu nại -> người thuê phản hồi -> Admin xem AI & phán quyết ngay', async () => {
    const compareImages = vi.fn<() => Promise<DamageAssessmentAiResult>>(async () => ({
      analysisPossible: true,
      sameToy: true,
      comparableViews: true,
      confidence: 0.95,
      assessment: 'POSSIBLE_DAMAGE',
      summary: 'Ảnh trả số 2 cho thấy thiếu một bánh xe bên phải.',
      findings: [
        {
          category: 'MISSING_PART',
          severity: 'HIGH',
          description: 'Thiếu bánh xe bên phải ở ảnh trả số 2.',
          deliveryPhotoIndexes: [1],
          returnPhotoIndexes: [2],
        },
      ],
      usage: { input: 100, output: 40, thoughts: 10 },
    }));
    const app = buildE2eApp({ modelName: 'gemini-test', compareImages });
    const orderId = await advanceToReturning(app);

    // 1. Chưa chạy AI -> GET trả null
    const beforeGet = await request(app).get(`/api/v1/rentals/${orderId}/damage-assessment`).set(ownerAuth);
    expect(beforeGet.status).toBe(200);
    expect(beforeGet.body.data).toBeNull();

    // 2. Người thuê không có quyền gọi AI
    const renterPost = await request(app).post(`/api/v1/rentals/${orderId}/damage-assessment`).set(renterAuth);
    expect(renterPost.status).toBe(404);

    // 3. Chủ đồ chạy AI
    const ownerPost = await request(app).post(`/api/v1/rentals/${orderId}/damage-assessment`).set(ownerAuth);
    expect(ownerPost.status).toBe(200);
    expect(ownerPost.body.data).toMatchObject({
      status: 'COMPLETED',
      assessment: 'POSSIBLE_DAMAGE',
      confidence: 0.95,
      cached: false,
    });
    expect(compareImages).toHaveBeenCalledTimes(1);

    // 4. Reload trang (GET) -> trả kết quả đã lưu, không mất
    const reloadGet = await request(app).get(`/api/v1/rentals/${orderId}/damage-assessment`).set(ownerAuth);
    expect(reloadGet.status).toBe(200);
    expect(reloadGet.body.data).toMatchObject({
      status: 'COMPLETED',
      confidence: 0.95,
      summary: 'Ảnh trả số 2 cho thấy thiếu một bánh xe bên phải.',
      cached: true,
    });

    // 5. Chủ đồ báo hư hỏng -> mở tranh chấp
    const settleRes = await request(app)
      .post(`/api/v1/rentals/${orderId}/settle`)
      .set(ownerAuth)
      .field('result', 'DAMAGED')
      .field('description', 'Đồ chơi bị thiếu bánh xe bên phải khi trả.')
      .attach('photos', JPEG, 'damage.jpg');
    expect(settleRes.status).toBe(200);

    const disputesRes = await request(app).get('/api/v1/admin/disputes?status=open').set(adminAuth);
    expect(disputesRes.status).toBe(200);
    const disputeId = disputesRes.body.data[0].id as string;

    // 6. Admin xem AI trên đơn đang tranh chấp (DISPUTING) -> lấy được kết quả từ cache
    const adminAi = await request(app).post(`/api/v1/rentals/${orderId}/damage-assessment`).set(adminAuth);
    expect(adminAi.status).toBe(200);
    expect(adminAi.body.data).toMatchObject({ status: 'COMPLETED', confidence: 0.95, cached: true });
    expect(compareImages).toHaveBeenCalledTimes(1);

    // 7. Người thuê phản hồi khiếu nại trước hạn
    const respondRes = await request(app)
      .post(`/api/v1/rentals/${orderId}/dispute/response`)
      .set(renterAuth)
      .field('message', 'Khi trả lại đồ chơi vẫn đầy đủ bánh xe, có thể rơi lúc vận chuyển.')
      .attach('photos', JPEG, 'reply.jpg');
    expect(respondRes.status).toBe(200);

    // 8. Admin ra phán quyết ngay sau khi người thuê phản hồi (không bị chặn bởi replyDueAt)
    const resolveRes = await request(app)
      .post(`/api/v1/admin/disputes/${disputeId}/resolve`)
      .set(adminAuth)
      .send({
        ruling: 'RENTER_AT_FAULT',
        compensationRate: 50,
        adminDecision: 'Đối chiếu ảnh giao và ảnh trả xác nhận thiếu bánh xe bên phải.',
      });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.status).toBe('resolved');

    // 9. Sau khi tranh chấp đã đóng, Admin vẫn xem lại được kết quả AI qua GET
    const adminAfterGet = await request(app).get(`/api/v1/rentals/${orderId}/damage-assessment`).set(adminAuth);
    expect(adminAfterGet.status).toBe(200);
    expect(adminAfterGet.body.data).toMatchObject({ status: 'COMPLETED', confidence: 0.95, cached: true });
  });

  it('STC_AI_17 & giới hạn thử lại: trả confidence + ngưỡng 80% khi không chắc và chặn gọi quá 3 lần khi lỗi', async () => {
    // Ca 1: LOW_CONFIDENCE (72% < 80%)
    const lowConfApp = buildE2eApp({
      modelName: 'gemini-test',
      compareImages: async () => ({
        analysisPossible: true,
        sameToy: true,
        comparableViews: true,
        confidence: 0.72,
        assessment: 'NO_VISIBLE_DAMAGE',
        summary: 'Ảnh hơi mờ.',
        findings: [],
        usage: { input: 10, output: 5, thoughts: 0 },
      }),
    });
    const order1 = await advanceToReturning(lowConfApp);
    const lowConfRes = await request(lowConfApp).post(`/api/v1/rentals/${order1}/damage-assessment`).set(ownerAuth);
    expect(lowConfRes.status).toBe(200);
    expect(lowConfRes.body.data).toMatchObject({
      status: 'NEEDS_MANUAL_REVIEW',
      message: 'cần kiểm tra bằng mắt',
      reason: 'LOW_CONFIDENCE',
      confidence: 0.72,
      threshold: 0.8,
    });

    // Ca 2: GEMINI_ERROR giới hạn tối đa 3 lần gọi
    const failingAi = vi.fn(async () => {
      throw new Error('429 Resource Exhausted');
    });
    const errApp = buildE2eApp({ modelName: 'gemini-test', compareImages: failingAi });
    const order2 = await advanceToReturning(errApp);

    for (let i = 1; i <= 3; i += 1) {
      const res = await request(errApp).post(`/api/v1/rentals/${order2}/damage-assessment`).set(ownerAuth);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({
        status: 'NEEDS_MANUAL_REVIEW',
        reason: 'GEMINI_ERROR',
        attempts: i,
        maxAttempts: 3,
      });
    }
    expect(failingAi).toHaveBeenCalledTimes(3);

    // Lần 4 không gọi Gemini nữa
    const fourth = await request(errApp).post(`/api/v1/rentals/${order2}/damage-assessment`).set(ownerAuth);
    expect(fourth.status).toBe(200);
    expect(fourth.body.data).toMatchObject({
      status: 'NEEDS_MANUAL_REVIEW',
      attemptsExhausted: true,
      attempts: 3,
      maxAttempts: 3,
      cached: true,
    });
    expect(failingAi).toHaveBeenCalledTimes(3);
  });
});
