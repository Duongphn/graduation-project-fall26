import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { RefreshToken, User } from '../src/models/index.js';
import { useTestDatabase } from './support/test-database.js';

// Đổi mật khẩu khi đang đăng nhập: đúng mật khẩu hiện tại, mật khẩu mới hợp lệ và khác cũ,
// các phiên cũ bị thu hồi còn thiết bị đang đổi nhận phiên mới.
useTestDatabase();

const mailer = { sendOtpEmail: vi.fn(async () => undefined), sendResetPasswordEmail: vi.fn(async () => undefined) };
const app = createApp({ authMailer: mailer });
const EMAIL = 'an@example.com';
const PASSWORD = 'secret123';
const NEW_PASSWORD = 'newpass456';

let passwordHash: string;

beforeAll(async () => {
  passwordHash = await bcrypt.hash(PASSWORD, 4);
});

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), RefreshToken.deleteMany({})]);
  await User.create({
    email: EMAIL,
    phone: '0912345678',
    passwordHash,
    fullName: 'Nguyen Van An',
    role: 'USER',
    status: 'ACTIVE',
  });
});

const signIn = async (password = PASSWORD) =>
  request(app).post('/api/v1/auth/login').send({ identifier: EMAIL, password });

const changePassword = (accessToken: string | null, body: Record<string, unknown>) => {
  const call = request(app).post('/api/v1/auth/change-password');
  return (accessToken ? call.set('Authorization', `Bearer ${accessToken}`) : call).send(body);
};

describe('POST /api/v1/auth/change-password', () => {
  it('changes the password, signs out other sessions and returns a new session for this device', async () => {
    const thisDevice = (await signIn()).body.data.tokens;
    const otherDevice = (await signIn()).body.data.tokens;

    const response = await changePassword(thisDevice.accessToken, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body.data.tokens.accessToken).toEqual(expect.any(String));
    expect(response.body.data.tokens.refreshToken).toEqual(expect.any(String));

    expect((await signIn(PASSWORD)).status).toBe(401);
    expect((await signIn(NEW_PASSWORD)).status).toBe(200);

    // Phiên của thiết bị khác không làm mới được nữa; phiên mới vừa cấp thì được
    const oldRefresh = await request(app).post('/api/v1/auth/refresh-token').send({ refreshToken: otherDevice.refreshToken });
    expect(oldRefresh.status).toBe(401);
    const newRefresh = await request(app)
      .post('/api/v1/auth/refresh-token')
      .send({ refreshToken: response.body.data.tokens.refreshToken });
    expect(newRefresh.status).toBe(200);
  });

  it('rejects a wrong current password and keeps the old one', async () => {
    const { accessToken } = (await signIn()).body.data.tokens;

    const response = await changePassword(accessToken, { currentPassword: 'wrongpass1', newPassword: NEW_PASSWORD });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_CURRENT_PASSWORD');
    expect((await signIn(PASSWORD)).status).toBe(200);
  });

  it('rejects a new password equal to the current one', async () => {
    const { accessToken } = (await signIn()).body.data.tokens;

    const response = await changePassword(accessToken, { currentPassword: PASSWORD, newPassword: PASSWORD });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('PASSWORD_UNCHANGED');
  });

  it('rejects a weak new password', async () => {
    const { accessToken } = (await signIn()).body.data.tokens;

    const response = await changePassword(accessToken, { currentPassword: PASSWORD, newPassword: 'short' });

    expect(response.status).toBe(400);
    expect((await signIn(PASSWORD)).status).toBe(200);
  });

  it('requires sign-in', async () => {
    const response = await changePassword(null, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });

    expect(response.status).toBe(401);
  });
});
