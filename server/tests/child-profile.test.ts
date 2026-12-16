import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { errorHandler } from '../src/middlewares/error-handler.js';
import { Category, ChildProfile, User } from '../src/models/index.js';
import { createUsersRouter } from '../src/routes/user.routes.js';
import { AddressService } from '../src/services/address.service.js';
import { ChildProfileService } from '../src/services/child-profile.service.js';
import { UsersService } from '../src/services/user.service.js';
import { testAuth } from './support/test-auth.js';
import { useTestDatabase } from './support/test-database.js';

useTestDatabase();

const FIXED_NOW = new Date('2026-12-15T10:00:00Z');
const app = express();
app.use(express.json());
app.use(testAuth);
app.use(
  '/api/v1/users',
  createUsersRouter(
    new UsersService(User),
    new AddressService(),
    undefined,
    undefined,
    new ChildProfileService(ChildProfile, Category, () => FIXED_NOW),
  ),
);
app.use(errorHandler);

let userId: string;
let otherId: string;
let adminId: string;
let stemCatId: string;
let legoCatId: string;
let hiddenCatId: string;

const asUser = (id = userId) => ({ 'x-test-user': id, 'x-test-role': 'USER' });
const asAdmin = () => ({ 'x-test-user': adminId, 'x-test-role': 'ADMIN' });

const listProfiles = async (id = userId) =>
  (await request(app).get('/api/v1/users/child-profiles').set(asUser(id))).body.data as Array<{
    id: string;
    nickname: string;
    ageYears: number;
    ageLabel: string;
    needsSmallPartsCaution: boolean;
    favoriteCategories: Array<{ id: string; name: string; slug: string }>;
    preferredListingType: string;
    maxBudget?: number;
    isDefault: boolean;
  }>;

const createProfile = (body: object, id = userId) =>
  request(app).post('/api/v1/users/child-profiles').set(asUser(id)).send(body);

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), ChildProfile.deleteMany({}), Category.deleteMany({})]);
  const [user, other, admin] = await User.create([
    { email: 'parent1@example.com', phone: '0911111111', passwordHash: 'x', fullName: 'Phụ huynh 1' },
    { email: 'parent2@example.com', phone: '0922222222', passwordHash: 'x', fullName: 'Phụ huynh 2' },
    { email: 'admin@example.com', phone: '0933333333', passwordHash: 'x', fullName: 'Admin', role: 'ADMIN' },
  ]);
  userId = user!._id.toString();
  otherId = other!._id.toString();
  adminId = admin!._id.toString();

  const [stem, lego, hidden] = await Category.create([
    { name: 'Đồ chơi STEM', slug: 'do-choi-stem', status: 'active', displayOrder: 1 },
    { name: 'Lắp ráp xếp hình', slug: 'lap-rap-xep-hinh', status: 'active', displayOrder: 2 },
    { name: 'Danh mục ẩn', slug: 'danh-muc-an', status: 'hidden', displayOrder: 3 },
  ]);
  stemCatId = stem!._id.toString();
  legoCatId = lego!._id.toString();
  hiddenCatId = hidden!._id.toString();
});

describe('Hồ sơ trẻ em /api/v1/users/child-profiles', () => {
  it('tạo nhiều hồ sơ, tự gán mặc định cho bé đầu tiên, tính tuổi và populate danh mục chuẩn', async () => {
    const first = await createProfile({
      nickname: '  Bé   Bo  ',
      relationship: 'child',
      birthYear: 2022,
      birthMonth: 6,
      gender: 'boy',
      avatarKey: 'dino',
      favoriteCategoryIds: [stemCatId, legoCatId],
      preferredListingType: 'rent',
      maxBudget: 120_000,
      notes: 'Thích khủng long và lắp ráp',
    });
    expect(first.status).toBe(201);
    expect(first.body.data).toMatchObject({
      nickname: 'Bé Bo',
      relationship: 'child',
      ageYears: 4,
      ageLabel: '4 tuổi',
      needsSmallPartsCaution: false,
      isDefault: true,
      preferredListingType: 'rent',
      maxBudget: 120_000,
    });
    expect(first.body.data.favoriteCategories).toHaveLength(2);

    const second = await createProfile({
      nickname: 'Cháu Na',
      relationship: 'grandchild',
      birthYear: 2025,
      birthMonth: 4,
      avatarKey: 'unicorn',
      preferredListingType: 'donate',
      maxBudget: 50_000, // donate phải tự bỏ maxBudget
    });
    expect(second.status).toBe(201);
    expect(second.body.data.isDefault).toBe(false);
    expect(second.body.data.ageYears).toBe(1);
    expect(second.body.data.needsSmallPartsCaution).toBe(true);
    expect(second.body.data.maxBudget).toBeUndefined();

    const third = await createProfile({
      nickname: 'Em Sóc',
      relationship: 'sibling',
      birthYear: 2026,
      birthMonth: 4,
      isDefault: true,
    });
    expect(third.status).toBe(201);
    expect(third.body.data.isDefault).toBe(true);
    expect(third.body.data.ageLabel).toBe('8 tháng');

    const profiles = await listProfiles();
    expect(profiles.map((p) => p.nickname)).toEqual(['Em Sóc', 'Bé Bo', 'Cháu Na']);
    expect(profiles.filter((p) => p.isDefault)).toHaveLength(1);
  });

  it('cập nhật hồ sơ, đổi bé mặc định và tự xóa maxBudget khi chuyển sang donate', async () => {
    const first = (await createProfile({ nickname: 'Bé Bo', birthYear: 2022, birthMonth: 5, maxBudget: 100_000 })).body.data;
    const second = (await createProfile({ nickname: 'Cháu Na', birthYear: 2024, birthMonth: 5, preferredListingType: 'rent', maxBudget: 80_000 })).body.data;

    const updated = await request(app)
      .patch(`/api/v1/users/child-profiles/${second.id}`)
      .set(asUser())
      .send({
        nickname: 'Cháu Na lớn',
        preferredListingType: 'donate',
        favoriteCategoryIds: [legoCatId],
        isDefault: true,
      });

    expect(updated.status).toBe(200);
    expect(updated.body.data).toMatchObject({
      nickname: 'Cháu Na lớn',
      preferredListingType: 'donate',
      isDefault: true,
    });
    expect(updated.body.data.maxBudget).toBeUndefined();
    expect(updated.body.data.favoriteCategories).toHaveLength(1);

    const profiles = await listProfiles();
    expect(profiles[0]!.id).toBe(second.id);
    expect(profiles[1]!.id).toBe(first.id);
    expect(profiles[1]!.isDefault).toBe(false);
  });

  it('xóa hẳn hồ sơ mặc định sẽ tự chuyển mặc định sang hồ sơ active cũ nhất còn lại', async () => {
    const p1 = (await createProfile({ nickname: 'Bé 1', birthYear: 2022, birthMonth: 1 })).body.data;
    const p2 = (await createProfile({ nickname: 'Bé 2', birthYear: 2023, birthMonth: 1 })).body.data;
    await createProfile({ nickname: 'Bé 3', birthYear: 2024, birthMonth: 1 });

    const delRes = await request(app).delete(`/api/v1/users/child-profiles/${p1.id}`).set(asUser());
    expect(delRes.status).toBe(204);

    const profiles = await listProfiles();
    expect(profiles.map((p) => p.nickname)).toEqual(['Bé 2', 'Bé 3']);
    expect(profiles[0]).toMatchObject({ id: p2.id, isDefault: true });

    // Dữ liệu trẻ em không được giữ lại trong DB sau khi xóa
    expect(await ChildProfile.findById(p1.id).lean()).toBeNull();
    expect((await request(app).delete(`/api/v1/users/child-profiles/${p1.id}`).set(asUser())).status).toBe(404);
  });

  it('xóa hồ sơ không mặc định hoặc hồ sơ cuối cùng không làm sai hồ sơ mặc định', async () => {
    const p1 = (await createProfile({ nickname: 'Bé 1', birthYear: 2022, birthMonth: 1 })).body.data;
    const p2 = (await createProfile({ nickname: 'Bé 2', birthYear: 2023, birthMonth: 1 })).body.data;

    await request(app).delete(`/api/v1/users/child-profiles/${p2.id}`).set(asUser());
    expect(await listProfiles()).toMatchObject([{ id: p1.id, isDefault: true }]);

    await request(app).delete(`/api/v1/users/child-profiles/${p1.id}`).set(asUser());
    expect(await listProfiles()).toEqual([]);
    expect(await ChildProfile.countDocuments({})).toBe(0);
  });

  it('purgeHidden chỉ xóa hẳn các hồ sơ đã bị xóa mềm trước đây', async () => {
    const kept = (await createProfile({ nickname: 'Bé giữ', birthYear: 2022, birthMonth: 1 })).body.data;
    const old = (await createProfile({ nickname: 'Bé cũ', birthYear: 2023, birthMonth: 1 })).body.data;
    await ChildProfile.updateOne({ _id: old.id }, { $set: { status: 'hidden' } });

    expect(await new ChildProfileService().purgeHidden()).toBe(1);
    expect((await ChildProfile.find({}).lean()).map((p) => p._id.toString())).toEqual([kept.id]);
  });

  it('chặn tạo quá 10 hồ sơ active và cho phép tạo lại sau khi xóa bớt', async () => {
    let firstId = '';
    for (let i = 1; i <= 10; i += 1) {
      const res = await createProfile({ nickname: `Bé ${i}`, birthYear: 2022, birthMonth: 1 });
      expect(res.status).toBe(201);
      if (i === 1) firstId = res.body.data.id;
    }

    const blocked = await createProfile({ nickname: 'Bé 11', birthYear: 2022, birthMonth: 1 });
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.code).toBe('CHILD_PROFILE_LIMIT_REACHED');

    await request(app).delete(`/api/v1/users/child-profiles/${firstId}`).set(asUser());
    const afterDelete = await createProfile({ nickname: 'Bé 11', birthYear: 2022, birthMonth: 1 });
    expect(afterDelete.status).toBe(201);
  });

  it('chống IDOR và phân quyền: chặn người khác, Admin (403) và chưa đăng nhập (401)', async () => {
    const owned = (await createProfile({ nickname: 'Bé riêng', birthYear: 2023, birthMonth: 3 })).body.data;

    expect((await request(app).get('/api/v1/users/child-profiles')).status).toBe(401);
    expect((await request(app).get('/api/v1/users/child-profiles').set(asAdmin())).status).toBe(403);
    expect((await request(app).post('/api/v1/users/child-profiles').set(asAdmin()).send({ nickname: 'Admin', birthYear: 2022, birthMonth: 1 })).status).toBe(403);

    expect(await listProfiles(otherId)).toEqual([]);
    const patchOther = await request(app)
      .patch(`/api/v1/users/child-profiles/${owned.id}`)
      .set(asUser(otherId))
      .send({ nickname: 'Hack' });
    expect(patchOther.status).toBe(404);

    const delOther = await request(app)
      .delete(`/api/v1/users/child-profiles/${owned.id}`)
      .set(asUser(otherId));
    expect(delOther.status).toBe(404);
  });

  it('từ chối danh mục không hợp lệ khi tạo và tự lọc bỏ danh mục bị ẩn khi đọc', async () => {
    const badCat = await createProfile({
      nickname: 'Bé Test',
      birthYear: 2022,
      birthMonth: 5,
      favoriteCategoryIds: [hiddenCatId],
    });
    expect(badCat.status).toBe(400);
    expect(badCat.body.error.code).toBe('INVALID_CATEGORY');

    const ok = await createProfile({
      nickname: 'Bé Test',
      birthYear: 2022,
      birthMonth: 5,
      favoriteCategoryIds: [stemCatId, legoCatId],
    });
    expect(ok.status).toBe(201);

    // Admin ẩn 1 danh mục sau đó -> GET vẫn hoạt động bình thường và tự bỏ danh mục ẩn
    await Category.updateOne({ _id: stemCatId }, { $set: { status: 'hidden' } });
    const profiles = await listProfiles();
    expect(profiles[0]!.favoriteCategories).toHaveLength(1);
    expect(profiles[0]!.favoriteCategories[0]!.id).toBe(legoCatId);
  });

  it('từ chối năm/tháng sinh ở tương lai hoặc quá 18 tuổi', async () => {
    const future = await createProfile({ nickname: 'Bé tương lai', birthYear: 2027, birthMonth: 2 });
    expect(future.status).toBe(400);

    const tooOld = await createProfile({ nickname: 'Quá 18', birthYear: 2005, birthMonth: 1 });
    expect(tooOld.status).toBe(400);
  });

  it('chấp nhận danh mục có status viết hoa ACTIVE như dữ liệu Atlas thật (regression BUG-CP-00)', async () => {
    const upperCat = await Category.create({
      name: 'Búp bê & Gia đình',
      slug: 'bup-be-gia-dinh',
      status: 'ACTIVE',
      displayOrder: 10,
    });
    const res = await createProfile({
      nickname: 'Bé Bông',
      birthYear: 2023,
      birthMonth: 6,
      favoriteCategoryIds: [upperCat._id.toString()],
    });
    expect(res.status).toBe(201);
    expect(res.body.data.favoriteCategories).toHaveLength(1);
    expect(res.body.data.favoriteCategories[0]!.name).toBe('Búp bê & Gia đình');
  });

  it('từ chối maxBudget = 0 hoặc dưới 1.000 ₫ để tránh tạo bộ lọc 0 kết quả (regression BUG-CP-03)', async () => {
    const zeroBudget = await createProfile({
      nickname: 'Bé 0 đồng',
      birthYear: 2022,
      birthMonth: 5,
      preferredListingType: 'rent',
      maxBudget: 0,
    });
    expect(zeroBudget.status).toBe(400);

    const tinyBudget = await createProfile({
      nickname: 'Bé 500 đồng',
      birthYear: 2022,
      birthMonth: 5,
      preferredListingType: 'buy',
      maxBudget: 500,
    });
    expect(tinyBudget.status).toBe(400);
  });
});
