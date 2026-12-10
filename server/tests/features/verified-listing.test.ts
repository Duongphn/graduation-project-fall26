import jwt from 'jsonwebtoken';
import { Types } from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import type { ToyImageStorage } from '../../src/interfaces/toy-listing.ports.js';
import { Category } from '../../src/models/category.model.js';
import { IdentityVerification } from '../../src/models/identity-verification.model.js';
import { Toy } from '../../src/models/toy.model.js';
import { User } from '../../src/models/user.model.js';
import { newId, useTestDatabase } from '../support/test-database.js';

// GB-06: one rule for "verified" on every feature. users.verificationStatus (R04 users.ekyc_status)
// is the source of truth; the Admin approval of a CCCD request sets it. POST /toys and
// POST /donation-posts used to read the identity_verifications collection instead, so a user that
// rent, buy and donation requests treat as verified got 403 USER_NOT_VERIFIED on a listing.
// The real container, routers and JWT `authenticate`; only the toy image storage is fake.

useTestDatabase();

const ADMIN_ID = newId().toString();
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

const bearer = (userId: string, role: 'USER' | 'ADMIN') =>
  `Bearer ${jwt.sign({ userId, role }, env.jwtAccessSecret, { expiresIn: '1h' })}`;

let uploads = 0;
const imageStorage: ToyImageStorage = {
  async upload() {
    uploads += 1;
    return { url: `https://cdn.test/${uploads}.jpg`, publicId: `toyflow/toys/${uploads}` };
  },
  async delete() {},
};

const app = createApp({ toyImageStorage: imageStorage });

let categoryId = '';
let counter = 0;

const createUser = async (verificationStatus: string) => {
  counter += 1;
  const user = await User.create({
    phone: `+8491200${String(counter).padStart(4, '0')}`,
    email: `verified-listing-${counter}@example.com`,
    passwordHash: 'hash',
    fullName: 'Nguyễn Văn An',
    verificationStatus,
  });
  return String(user._id);
};

const image = (name: string) => ({
  publicId: `toyflow/identity/${name}`,
  deliveryType: 'authenticated' as const,
});

/** The user's CCCD request, as POST /identity-verifications leaves it (user pending). */
const submitIdentity = async (userId: string) => {
  counter += 1;
  await User.updateOne({ _id: userId }, { $set: { verificationStatus: 'pending' } });
  const doc = await IdentityVerification.create({
    userId,
    phone: '+84912000000',
    idCardNumber: `0012${String(counter).padStart(8, '0')}`,
    frontImage: image('front'),
    backImage: image('back'),
    selfie: image('selfie'),
  });
  return String(doc._id);
};

const review = (verificationId: string, action: 'approve' | 'reject') =>
  request(app)
    .post(`/api/v1/admin/identity-verifications/${verificationId}/${action}`)
    .set('Authorization', bearer(ADMIN_ID, 'ADMIN'))
    .send(action === 'reject' ? { reason: 'Ảnh CCCD bị mờ, vui lòng chụp lại.' } : {});

const postToy = (userId: string) =>
  request(app)
    .post('/api/v1/toys')
    .set('Authorization', bearer(userId, 'USER'))
    .field('title', 'Tàu gỗ')
    .field('description', 'Bộ tàu gỗ 20 chi tiết, đủ toa và đường ray, sơn còn đẹp, đã lau sạch.')
    .field('condition', 'good')
    .field('categoryId', categoryId)
    .field('listingType', 'rent')
    .field('priceOrRate', '20000')
    .field('depositPrice', '300000')
    .field('ageRange', JSON.stringify({ minAge: 3, maxAge: 8 }))
    .field('safetyDeclaration', 'true')
    .attach('images', JPEG, { filename: 'toy-1.jpg', contentType: 'image/jpeg' })
    .attach('images', JPEG, { filename: 'toy-2.jpg', contentType: 'image/jpeg' })
    .attach('images', JPEG, { filename: 'toy-3.jpg', contentType: 'image/jpeg' });

const postDonation = (userId: string) =>
  request(app)
    .post('/api/v1/donation-posts')
    .set('Authorization', bearer(userId, 'USER'))
    .field('title', 'Gấu bông')
    .field('description', 'Gấu bông còn mới, đã giặt sạch và phơi khô, không rách chỉ hay bong mắt.')
    .field('condition', 'like_new')
    .field('categoryId', categoryId)
    .field('ageRange', JSON.stringify({ minAge: 1, maxAge: 5 }))
    .field('safetyDeclaration', 'true')
    .attach('images', JPEG, { filename: 'gau-1.jpg', contentType: 'image/jpeg' })
    .attach('images', JPEG, { filename: 'gau-2.jpg', contentType: 'image/jpeg' })
    .attach('images', JPEG, { filename: 'gau-3.jpg', contentType: 'image/jpeg' });

const expectBothRefused = async (userId: string) => {
  for (const res of [await postToy(userId), await postDonation(userId)]) {
    expect(res.status, JSON.stringify(res.body)).toBe(403);
    expect(res.body.error?.code ?? res.body.code).toBe('USER_NOT_VERIFIED');
  }
};

const expectBothCreated = async (userId: string) => {
  const toy = await postToy(userId);
  expect(toy.status, JSON.stringify(toy.body)).toBe(201);
  const donation = await postDonation(userId);
  expect(donation.status, JSON.stringify(donation.body)).toBe(201);
  expect(await Toy.countDocuments({ ownerId: userId })).toBe(2);
};

beforeEach(async () => {
  await Promise.all([
    User.deleteMany({}),
    IdentityVerification.deleteMany({}),
    Toy.deleteMany({}),
    Category.deleteMany({}),
  ]);
  categoryId = String(
    (await Category.create({ name: 'Tàu hỏa', slug: newId().toString(), status: 'active' }))._id,
  );
});

describe('GB-06 verified identity for POST /toys and POST /donation-posts', () => {
  it('lets a user approved through the Admin CCCD review create a listing and a donation post', async () => {
    const userId = await createUser('unverified');
    await expectBothRefused(userId);

    const verificationId = await submitIdentity(userId);
    // Pending review is not verified yet.
    await expectBothRefused(userId);

    const approved = await review(verificationId, 'approve');
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect((await User.findById(userId).lean())?.verificationStatus).toBe('verified');

    await expectBothCreated(userId);
  });

  it('refuses a user whose CCCD request was rejected', async () => {
    const userId = await createUser('unverified');
    const rejected = await review(await submitIdentity(userId), 'reject');
    expect(rejected.status, JSON.stringify(rejected.body)).toBe(200);
    await expectBothRefused(userId);
  });

  it('reads users.verificationStatus, like rent, buy and donation requests', async () => {
    // Verified on the user without an identity_verifications row (an account verified before
    // the collection existed, or seed data): rent and buy accept it, so listings do too.
    await expectBothCreated(await createUser('verified'));

    // A stale verified row does not count once the user is no longer verified.
    const userId = await createUser('rejected');
    await IdentityVerification.collection.insertOne({
      userId: new Types.ObjectId(userId),
      status: 'verified',
      submittedAt: new Date(),
    });
    await expectBothRefused(userId);
  });
});
