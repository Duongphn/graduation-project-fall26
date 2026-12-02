import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { Favorite, Toy, User } from '../src/models/index.js';
import { authHeader, createRentToy, createUser } from './helpers/rental-fixtures.js';
import { useTestDatabase } from './support/test-database.js';

// Danh sách yêu thích: lưu/bỏ lưu idempotent, chỉ hiện tin còn công khai, mỗi người chỉ thấy của mình.
useTestDatabase();

const app = createApp();

let userId: string;
let ownerId: string;

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), Toy.deleteMany({}), Favorite.deleteMany({})]);
  userId = (await createUser())._id.toString();
  ownerId = (await createUser())._id.toString();
});

const save = (toyId: string, as = userId) => request(app).put(`/api/v1/favorites/${toyId}`).set(authHeader(as));
const unsave = (toyId: string, as = userId) =>
  request(app).delete(`/api/v1/favorites/${toyId}`).set(authHeader(as));
const list = (as = userId) => request(app).get('/api/v1/favorites').set(authHeader(as));
const listIds = (as = userId) => request(app).get('/api/v1/favorites/ids').set(authHeader(as));

describe('/api/v1/favorites', () => {
  it('saves a toy once even when saved twice, newest saved first', async () => {
    const first = await createRentToy(ownerId, { title: 'Xe cứu hỏa' });
    const second = await createRentToy(ownerId, { title: 'Bộ xếp hình' });

    expect((await save(first.id)).status).toBe(204);
    expect((await save(first.id)).status).toBe(204);
    expect((await save(second.id)).status).toBe(204);

    expect((await listIds()).body.data).toEqual([second.id, first.id]);
    const response = await list();
    expect(response.status).toBe(200);
    expect(response.body.data.items.map((toy: { title: string }) => toy.title)).toEqual(['Bộ xếp hình', 'Xe cứu hỏa']);
    expect(response.body.data.hiddenCount).toBe(0);
  });

  it('removes a toy and treats removing an unsaved toy as done', async () => {
    const toy = await createRentToy(ownerId);
    await save(toy.id);

    expect((await unsave(toy.id)).status).toBe(204);
    expect((await unsave(toy.id)).status).toBe(204);
    expect((await listIds()).body.data).toEqual([]);
  });

  it('hides saved toys that are no longer public and counts them', async () => {
    const visible = await createRentToy(ownerId, { title: 'Còn hiện' });
    const hidden = await createRentToy(ownerId, { title: 'Đã ẩn' });
    await save(visible.id);
    await save(hidden.id);
    await Toy.updateOne({ _id: hidden._id }, { status: 'hidden' });

    const response = await list();

    expect(response.body.data.items.map((toy: { id: string }) => toy.id)).toEqual([visible.id]);
    expect(response.body.data.hiddenCount).toBe(1);
  });

  it('refuses a toy that does not exist or is not public', async () => {
    const hidden = await createRentToy(ownerId, { status: 'hidden' });

    expect((await save(hidden.id)).status).toBe(404);
    expect((await save('not-an-id')).status).toBe(400);
  });

  it('keeps each user’s list separate', async () => {
    const toy = await createRentToy(ownerId);
    await save(toy.id);

    expect((await listIds(ownerId)).body.data).toEqual([]);
  });

  it('requires a signed-in user account', async () => {
    expect((await request(app).get('/api/v1/favorites')).status).toBe(401);
    expect((await request(app).get('/api/v1/favorites').set(authHeader(userId, 'ADMIN'))).status).toBe(403);
  });
});
