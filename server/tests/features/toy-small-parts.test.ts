import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import type { ToyImageStorage } from '../../src/interfaces/toy-listing.ports.js';
import { Category } from '../../src/models/category.model.js';
import { Toy } from '../../src/models/toy.model.js';
import { User } from '../../src/models/user.model.js';
import { newId, useTestDatabase } from '../support/test-database.js';

// GB-45 (STC_CSF_10): đồ chơi có chi tiết nhỏ, nam châm nhỏ hoặc pin cúc áo phải dành cho trẻ từ 3 tuổi
// (36 tháng) trở lên. Câu hỏi có/không ở mục An toàn của form đăng tin thuê, bán và tặng; kiểm tra khi
// tạo và khi sửa tin.

useTestDatabase();

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const MESSAGE =
  'Đồ chơi có chi tiết nhỏ, nam châm nhỏ hoặc pin cúc áo chỉ dành cho trẻ từ 3 tuổi trở lên. Vui lòng chọn độ tuổi từ 3 - 6 tuổi trở lên.';

const bearer = (userId: string) =>
  `Bearer ${jwt.sign({ userId, role: 'USER' }, env.jwtAccessSecret, { expiresIn: '1h' })}`;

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
let ownerId = '';

const age = (minAge: number, maxAge: number) => JSON.stringify({ minAge, maxAge });

const postToy = (fields: { ageRange: string; hasSmallParts?: string; listingType?: 'rent' | 'sell' }) => {
  const listingType = fields.listingType ?? 'rent';
  let req = request(app)
    .post('/api/v1/toys')
    .set('Authorization', bearer(ownerId))
    .field('title', 'Bộ xếp hình nam châm')
    .field('description', 'Bộ xếp hình 40 mảnh có nam châm nhỏ ở các cạnh, đủ hộp, đã lau sạch sẽ.')
    .field('condition', 'Tốt (70–89%)')
    .field('categoryId', categoryId)
    .field('listingType', listingType)
    .field('priceOrRate', listingType === 'rent' ? '20000' : '200000')
    .field('ageRange', fields.ageRange)
    .field('safetyDeclaration', 'true');
  if (listingType === 'rent') req = req.field('depositPrice', '300000');
  if (fields.hasSmallParts !== undefined) req = req.field('hasSmallParts', fields.hasSmallParts);
  const photos = listingType === 'rent' ? 3 : 4;
  for (let i = 0; i < photos; i += 1) {
    req = req.attach('images', JPEG, { filename: `toy-${i}.jpg`, contentType: 'image/jpeg' });
  }
  return req;
};

const postDonation = (fields: { ageRange: string; hasSmallParts?: string }) => {
  let req = request(app)
    .post('/api/v1/donation-posts')
    .set('Authorization', bearer(ownerId))
    .field('title', 'Bộ xếp hình gỗ')
    .field('description', 'Bộ xếp hình gỗ 30 mảnh nhỏ, đủ hộp, đã lau sạch, sơn không bong tróc.')
    .field('condition', 'Tốt (70–89%)')
    .field('categoryId', categoryId)
    .field('ageRange', fields.ageRange)
    .field('safetyDeclaration', 'true');
  if (fields.hasSmallParts !== undefined) req = req.field('hasSmallParts', fields.hasSmallParts);
  for (let i = 0; i < 3; i += 1) {
    req = req.attach('images', JPEG, { filename: `gift-${i}.jpg`, contentType: 'image/jpeg' });
  }
  return req;
};

const patchToy = (toyId: string, fields: Record<string, string>) => {
  let req = request(app).patch(`/api/v1/toys/${toyId}`).set('Authorization', bearer(ownerId));
  for (const [name, value] of Object.entries(fields)) req = req.field(name, value);
  return req;
};

const errorOf = (res: request.Response) => res.body.error ?? res.body;

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), Toy.deleteMany({}), Category.deleteMany({})]);
  categoryId = String(
    (await Category.create({ name: 'Xếp hình', slug: newId().toString(), status: 'active' }))._id,
  );
  ownerId = String(
    (
      await User.create({
        phone: '+84912000001',
        email: 'small-parts@example.com',
        passwordHash: 'hash',
        fullName: 'Nguyễn Văn An',
        verificationStatus: 'verified',
      })
    )._id,
  );
  uploads = 0;
});

describe('GB-45: chi tiết nhỏ cần độ tuổi từ 3 tuổi trở lên', () => {
  it('STC_CSF_10: tin có chi tiết nhỏ, độ tuổi 1–3 bị từ chối; đổi sang 3–6 thì lưu Chờ duyệt', async () => {
    const refused = await postToy({ ageRange: age(1, 3), hasSmallParts: 'true' });
    expect(refused.status).toBe(400);
    expect(errorOf(refused).code).toBe('SMALL_PARTS_AGE_TOO_LOW');
    expect(errorOf(refused).message).toBe(MESSAGE);
    expect(errorOf(refused).details).toEqual({ field: 'ageRange', minAge: 3 });
    // Từ chối trước khi tải ảnh
    expect(uploads).toBe(0);
    expect(await Toy.countDocuments({})).toBe(0);

    const saved = await postToy({ ageRange: age(3, 6), hasSmallParts: 'true' });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(saved.body.status).toBe('pending');
    expect(saved.body.hasSmallParts).toBe(true);
    expect((await Toy.findById(saved.body.id))?.hasSmallParts).toBe(true);
  });

  it('áp dụng cho tin bán và cả nhóm 0–12 tháng', async () => {
    const sale = await postToy({ listingType: 'sell', ageRange: age(0, 1), hasSmallParts: 'true' });
    expect(errorOf(sale).code).toBe('SMALL_PARTS_AGE_TOO_LOW');
  });

  it('không có chi tiết nhỏ thì độ tuổi nào cũng được, và lưu câu trả lời', async () => {
    const res = await postToy({ ageRange: age(1, 3), hasSmallParts: 'false' });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.hasSmallParts).toBe(false);
  });

  it('client cũ không gửi câu trả lời thì vẫn đăng được, tin không có hasSmallParts', async () => {
    const res = await postToy({ ageRange: age(1, 3) });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.hasSmallParts).toBeUndefined();
  });

  it('từ chối câu trả lời không phải có/không', async () => {
    const res = await postToy({ ageRange: age(3, 6), hasSmallParts: 'maybe' });
    expect(res.status).toBe(400);
    expect(errorOf(res).code).toBe('VALIDATION_ERROR');
    expect(errorOf(res).details).toEqual({ field: 'hasSmallParts' });
  });

  it('khi sửa tin: đổi câu trả lời hoặc độ tuổi đều được kiểm tra với giá trị đã lưu', async () => {
    const created = await postToy({ ageRange: age(3, 6), hasSmallParts: 'true' });
    const toyId = created.body.id as string;

    const lowerAge = await patchToy(toyId, { ageRange: age(1, 3), safetyDeclaration: 'true' });
    expect(lowerAge.status).toBe(400);
    expect(errorOf(lowerAge).code).toBe('SMALL_PARTS_AGE_TOO_LOW');

    const noLonger = await patchToy(toyId, {
      ageRange: age(1, 3),
      hasSmallParts: 'false',
      safetyDeclaration: 'true',
    });
    expect(noLonger.status, JSON.stringify(noLonger.body)).toBe(200);
    expect(noLonger.body.hasSmallParts).toBe(false);

    const yesAgain = await patchToy(toyId, { hasSmallParts: 'true', safetyDeclaration: 'true' });
    expect(errorOf(yesAgain).code).toBe('SMALL_PARTS_AGE_TOO_LOW');
    expect((await Toy.findById(toyId))?.ageRange.minAge).toBe(1);
  });

  it('tin tặng: kiểm tra khi tạo và khi sửa', async () => {
    const refused = await postDonation({ ageRange: age(1, 3), hasSmallParts: 'true' });
    expect(refused.status).toBe(400);
    expect(errorOf(refused).code).toBe('SMALL_PARTS_AGE_TOO_LOW');

    const created = await postDonation({ ageRange: age(3, 6), hasSmallParts: 'true' });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.data?.hasSmallParts ?? created.body.hasSmallParts).toBe(true);
    const toyId = (created.body.data?.id ?? created.body.id) as string;

    const edit = await patchToy(toyId, { ageRange: age(1, 3) });
    expect(edit.status).toBe(400);
    expect(errorOf(edit).code).toBe('SMALL_PARTS_AGE_TOO_LOW');
  });
});
