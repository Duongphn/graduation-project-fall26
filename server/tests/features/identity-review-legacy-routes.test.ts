import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import type { IdentityImageStorage } from '../../src/interfaces/identity-verification.ports.js';
import { AuditLog } from '../../src/models/audit-log.model.js';
import { IdentityVerification } from '../../src/models/identity-verification.model.js';
import { User } from '../../src/models/user.model.js';
import { newId, useTestDatabase } from '../support/test-database.js';

// DEF-IT-18 / ITC_MOD_18: the older Admin review API under /api/v1/identity-verifications wrote
// no audit log. Only /api/v1/admin/identity-verifications (audited) may decide or show photos.
// Real container, routers and JWT `authenticate`; only the identity photo storage is fake.

useTestDatabase();

const ADMIN_ID = newId().toString();
const bearer = (userId: string, role: 'USER' | 'ADMIN') =>
  `Bearer ${jwt.sign({ userId, role }, env.jwtAccessSecret, { expiresIn: '1h' })}`;

const fakeStorage: IdentityImageStorage = {
  async upload() {
    return { publicId: 'toyflow/identity/x', deliveryType: 'authenticated' };
  },
  async delete() {},
  async getAuthorizedDelivery(publicId: string) {
    return {
      url: `https://res.cloudinary.com/demo/image/authenticated/s--sig--/${publicId}`,
      expiresAt: new Date(Date.now() + 5 * 60_000),
    };
  },
};

const app = createApp({ identityImageStorage: fakeStorage });
const admin = bearer(ADMIN_ID, 'ADMIN');

const image = (name: string) => ({
  publicId: `toyflow/identity/${name}`,
  deliveryType: 'authenticated' as const,
});

let counter = 0;
const createRequest = async (overrides: Record<string, unknown> = {}) => {
  counter += 1;
  const user = await User.create({
    phone: `+8491300${String(counter).padStart(4, '0')}`,
    email: `legacy-review-${counter}@example.com`,
    passwordHash: 'hash',
    fullName: 'Nguyễn Văn An',
    verificationStatus: 'pending',
  });
  const verification = await IdentityVerification.create({
    userId: user._id,
    phone: '+84913000000',
    idCardNumber: `0013${String(counter).padStart(8, '0')}`,
    frontImage: image('front'),
    backImage: image('back'),
    selfie: image('selfie'),
    ...overrides,
  });
  return { userId: String(user._id), id: String(verification._id) };
};

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    IdentityVerification.deleteMany({}),
    AuditLog.collection.deleteMany({}),
  ]);
});

describe('ITC_MOD_18 API duyệt CCCD cũ không ghi nhật ký đã bị gỡ', () => {
  it('ITC_MOD_18 từ chối PATCH /identity-verifications/:id/review của Admin, yêu cầu vẫn chờ duyệt', async () => {
    const { id, userId } = await createRequest();

    const response = await request(app)
      .patch(`/api/v1/identity-verifications/${id}/review`)
      .set('Authorization', admin)
      .send({ action: 'reject', rejectionReason: 'x' });

    expect(response.status).toBe(404);
    expect((await IdentityVerification.findById(id).lean())?.status).toBe('pending');
    expect((await User.findById(userId).lean())?.verificationStatus).toBe('pending');
    expect(await AuditLog.countDocuments({})).toBe(0);
  });

  it('ITC_MOD_18 GET /identity-verifications/:id và hàng đợi cũ không còn trả link ảnh', async () => {
    const { id } = await createRequest({ status: 'rejected', rejectionReason: 'Ảnh mờ', reviewedAt: new Date() });

    const detail = await request(app).get(`/api/v1/identity-verifications/${id}`).set('Authorization', admin);
    expect(detail.status).toBe(404);
    expect(JSON.stringify(detail.body)).not.toMatch(/https?:\/\//);

    const queue = await request(app).get('/api/v1/identity-verifications').set('Authorization', admin);
    expect(queue.status).toBe(404);
  });

  it('ITC_MOD_18 mỗi quyết định của Admin qua API mới đều có một dòng audit_logs', async () => {
    const approved = await createRequest();
    const rejected = await createRequest();

    const approve = await request(app)
      .post(`/api/v1/admin/identity-verifications/${approved.id}/approve`)
      .set('Authorization', admin)
      .send({});
    expect(approve.status, JSON.stringify(approve.body)).toBe(200);
    const reject = await request(app)
      .post(`/api/v1/admin/identity-verifications/${rejected.id}/reject`)
      .set('Authorization', admin)
      .send({ reason: 'Ảnh CCCD bị mờ, vui lòng chụp lại.' });
    expect(reject.status, JSON.stringify(reject.body)).toBe(200);

    const audits = await AuditLog.find({ action: { $in: ['identity.verify', 'identity.reject'] } }).lean();
    expect(audits.map((row) => [row.action, String(row.target_id), String(row.actor_id)]).sort()).toEqual(
      [
        ['identity.reject', rejected.id, ADMIN_ID],
        ['identity.verify', approved.id, ADMIN_ID],
      ],
    );
  });

  it('người dùng xem yêu cầu của mình: chỉ có link ảnh khi còn chờ duyệt, đã xử lý thì không', async () => {
    const pending = await createRequest();
    const mine = await request(app)
      .get('/api/v1/identity-verifications/my-latest')
      .set('Authorization', bearer(pending.userId, 'USER'));
    expect(mine.status).toBe(200);
    expect(mine.body.data.documents.frontImage).toContain('/image/authenticated/');

    await request(app)
      .post(`/api/v1/admin/identity-verifications/${pending.id}/reject`)
      .set('Authorization', admin)
      .send({ reason: 'Ảnh CCCD bị mờ, vui lòng chụp lại.' });

    const decided = await request(app)
      .get('/api/v1/identity-verifications/my-latest')
      .set('Authorization', bearer(pending.userId, 'USER'));
    expect(decided.status).toBe(200);
    expect(decided.body.data.status).toBe('rejected');
    expect(decided.body.data.documents).toBeUndefined();
    expect(JSON.stringify(decided.body)).not.toMatch(/https?:\/\//);
  });
});
