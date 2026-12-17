import type { Model } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import {
  Dispute,
  IdentityVerification,
  Toy,
  User,
  ViolationReport,
  WithdrawalRequest as WithdrawalModel,
} from '../src/models/index.js';
import type { WithdrawalRecord } from '../src/repositories/withdrawal.repository.js';
import { authHeader, createRentToy, createUser } from './helpers/rental-fixtures.js';
import { newId, useTestDatabase } from './support/test-database.js';

useTestDatabase();

/** The model file has no document type */
const WithdrawalRequest = WithdrawalModel as unknown as Model<WithdrawalRecord>;

const BASE = '/api/v1/admin/dashboard';
const app = createApp();

// STC_ADM_02 / UC27: Admin Dashboard workload tiles. Each count must equal the total of the list
// its tile opens (same filter), and be read again on every load.
describe('Admin Dashboard API', () => {
  let adminId: string;
  let userId: string;
  let disputeSeq = 0;

  const admin = () => authHeader(adminId, 'ADMIN');

  const image = (publicId: string) => ({ publicId, deliveryType: 'authenticated' as const });
  const addVerification = async (status: 'pending' | 'verified' | 'rejected') => {
    const owner = await createUser({ verificationStatus: status === 'verified' ? 'verified' : 'pending' });
    await IdentityVerification.create({
      userId: owner._id,
      phone: owner.phone,
      idCardNumber: String(100_000_000_000 + Math.floor(Math.random() * 1e9)),
      frontImage: image('front'),
      backImage: image('back'),
      selfie: image('selfie'),
      status,
    });
  };
  const addDispute = (status: string, orderType = 'rental_order') => {
    disputeSeq += 1;
    return Dispute.create({
      code: `KN-TEST-${disputeSeq}`,
      orderType,
      orderId: newId(),
      claimantId: newId(),
      respondentId: newId(),
      reason: 'damaged',
      description: 'Đồ chơi bị hỏng khi trả',
      status,
    });
  };
  const addReport = (status: 'pending' | 'resolved' | 'dismissed') =>
    ViolationReport.create({
      reporterId: newId(),
      target: { kind: 'toy', id: newId() },
      reason: 'scam',
      description: 'Tin đăng lừa đảo',
      status,
    });
  const addWithdrawal = async (status: 'pending' | 'completed' | 'rejected') => {
    const owner = await createUser();
    await WithdrawalRequest.create({
      userId: owner._id,
      amount: 100_000,
      bankInfo: { bankName: 'Vietcombank', accountNumber: '0123456789', accountHolderName: 'NGUYEN VAN A' },
      status,
    });
  };

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Toy.deleteMany({}),
      IdentityVerification.deleteMany({}),
      Dispute.deleteMany({}),
      ViolationReport.deleteMany({}),
      WithdrawalRequest.deleteMany({}),
    ]);
    adminId = (await createUser({ role: 'ADMIN', fullName: 'Admin Một' }))._id.toString();
    userId = (await createUser())._id.toString();

    // Pending items of every queue, plus items in other statuses the tiles must not count.
    for (const status of ['pending', 'pending', 'pending', 'active', 'hidden']) {
      await createRentToy(userId, { status });
    }
    for (const status of ['pending', 'pending', 'verified', 'rejected'] as const) {
      await addVerification(status);
    }
    await addDispute('open');
    await addDispute('under_review');
    await addDispute('resolved');
    await addDispute('open', 'purchase_order'); // not in the Admin dispute list (rental disputes only)
    for (const status of ['pending', 'pending', 'pending', 'pending', 'resolved', 'dismissed'] as const) {
      await addReport(status);
    }
    for (const status of ['pending', 'completed', 'rejected'] as const) {
      await addWithdrawal(status);
    }
  });

  it('chỉ Admin mới xem được (USER bị 403, khách bị 401)', async () => {
    const asUser = await request(app).get(BASE).set(authHeader(userId));
    expect(asUser.status).toBe(403);
    expect(asUser.body.error.code).toBe('FORBIDDEN');
    expect((await request(app).get(BASE)).status).toBe(401);
  });

  it('trả về số việc đang chờ của từng hàng đợi', async () => {
    const res = await request(app).get(BASE).set(admin());
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        pendingToys: 3,
        pendingIdentityVerifications: 2,
        openDisputes: 2,
        pendingViolationReports: 4,
        pendingWithdrawals: 1,
      },
    });
  });

  it('mỗi số đếm khớp tổng của danh sách mà ô đó mở', async () => {
    const summary = (await request(app).get(BASE).set(admin()).expect(200)).body.data;
    const totalOf = async (path: string, query: Record<string, string>) => {
      const res = await request(app).get(path).query(query).set(admin()).expect(200);
      return res.body.pagination?.totalItems ?? res.body.data.total;
    };

    expect(await totalOf('/api/v1/admin/toys', { status: 'pending' })).toBe(summary.pendingToys);
    expect(await totalOf('/api/v1/admin/identity-verifications', { status: 'pending' })).toBe(
      summary.pendingIdentityVerifications,
    );
    expect(await totalOf('/api/v1/admin/disputes', { status: 'open' })).toBe(summary.openDisputes);
    expect(await totalOf('/api/v1/admin/violation-reports', { status: 'pending' })).toBe(
      summary.pendingViolationReports,
    );
    expect(await totalOf('/api/v1/wallets/admin/withdrawals', { status: 'pending' })).toBe(
      summary.pendingWithdrawals,
    );
    // The list pages open on these tabs by default: the default list has the same total.
    expect(await totalOf('/api/v1/admin/toys', {})).toBe(summary.pendingToys);
    expect(await totalOf('/api/v1/admin/disputes', {})).toBe(summary.openDisputes);
  });

  it('đọc lại số mới mỗi lần tải trang', async () => {
    const before = (await request(app).get(BASE).set(admin()).expect(200)).body.data;
    await Toy.updateOne({ status: 'pending' }, { status: 'active' });
    await ViolationReport.updateOne({ status: 'pending' }, { status: 'resolved' });
    await addWithdrawal('pending');

    const after = (await request(app).get(BASE).set(admin()).expect(200)).body.data;
    expect(after).toEqual({
      ...before,
      pendingToys: before.pendingToys - 1,
      pendingViolationReports: before.pendingViolationReports - 1,
      pendingWithdrawals: before.pendingWithdrawals + 1,
    });
  });

  it('từ chối tham số lạ', async () => {
    const res = await request(app).get(BASE).query({ status: 'all' }).set(admin());
    expect(res.status).toBe(400);
  });
});
