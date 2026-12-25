import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { RentalOrder, Voucher } from '../src/models/index.js';
import { AuthService } from '../src/services/auth.service.js';
import {
  authHeader,
  buildRentalApp,
  createRentToy,
  createUser,
  FakeClock,
} from './helpers/rental-fixtures.js';
import { resetDatabase, startReplSet, stopReplSet } from './helpers/replset.js';

// DEF-UT-16: Vietnamese texts of the MSG table (R03 V.2).
describe('Message texts of the MSG table', () => {
  beforeAll(async () => {
    await startReplSet();
  });
  afterAll(async () => {
    await stopReplSet();
  });
  beforeEach(async () => {
    await resetDatabase();
  });

  it('MSG13: a sign-in with Google during the 15-minute lock shows the same text as the password sign-in', () => {
    const service = new AuthService({} as never) as unknown as { assertUserActive(user: unknown): void };
    const locked = { status: 'ACTIVE', lock: { until: new Date(Date.now() + 60_000) } };
    expect(() => service.assertUserActive(locked)).toThrow(
      'Bạn đã đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.',
    );
    const passed = { status: 'ACTIVE', lock: { until: new Date(Date.now() - 1) } };
    expect(() => service.assertUserActive(passed)).not.toThrow();
  });

  it('MSG34 names the booking; MSG29 for a voucher that is unknown, turned off or expired', async () => {
    const { app, notifier } = buildRentalApp(new FakeClock('2026-11-01T03:00:00Z'));
    const owner = await createUser();
    const renter = await createUser();
    const toy = await createRentToy(owner.id);
    const created = await request(app).post('/api/v1/rentals').set(authHeader(renter.id)).send({ toyId: toy.id, days: 3 });
    const orderId = created.body.data.id as string;
    await request(app).post(`/api/v1/rentals/${orderId}/accept`).set(authHeader(owner.id)).expect(200);

    const code = (await RentalOrder.findById(orderId))!.code;
    const notice = notifier.sent.find((item) => item.title === 'Yêu cầu thuê đã được chấp nhận');
    expect(notice).toMatchObject({ userId: renter.id });
    expect(notice?.body).toContain(`Đơn thuê ${code} của bạn đã được chấp nhận.`);

    const voucher = (over: Record<string, unknown>) =>
      Voucher.create({
        createdBy: new mongoose.Types.ObjectId(),
        discountType: 'percentage',
        discountValue: 20,
        quantity: 5,
        validFrom: new Date('2026-10-01T00:00:00Z'),
        validTo: new Date('2026-12-31T00:00:00Z'),
        ...over,
      });
    await voucher({ code: 'DATAT', status: 'disabled' });
    await voucher({ code: 'HETHAN', validTo: new Date('2026-10-20T00:00:00Z') });
    for (const voucherCode of ['KHONGCO', 'datat', ' HETHAN ']) {
      const res = await request(app)
        .post(`/api/v1/rentals/${orderId}/voucher-preview`)
        .set(authHeader(renter.id))
        .send({ voucherCode });
      expect(res.body.error.message, voucherCode).toBe('Voucher không hợp lệ hoặc đã hết hạn.');
    }
  });
});
