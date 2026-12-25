import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { SignInAttempt, User } from '../src/models/index.js';
import { AuthService } from '../src/services/auth.service.js';
import { useTestDatabase } from './support/test-database.js';

// R05 TC-SEC-006/007: GB-03 lockout after 5 failed sign-ins, GB-04 same message, GB-05 timed lock.
useTestDatabase();

const mailer = { sendOtpEmail: vi.fn(async () => undefined), sendResetPasswordEmail: vi.fn(async () => undefined) };
const app = createApp({ authMailer: mailer });
const PASSWORD = 'Test@1234';
let passwordHash: string;

beforeAll(async () => {
  passwordHash = await bcrypt.hash(PASSWORD, 4);
});

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), SignInAttempt.deleteMany({})]);
  await User.create({ email: 'an@example.com', phone: '0912345678', passwordHash, fullName: 'Nguyen Van An', role: 'USER', status: 'ACTIVE' });
});

const signIn = (identifier: string, password: string) => request(app).post('/api/v1/auth/login').send({ identifier, password });

describe('sign-in lockout (TC-SEC-006)', () => {
  it('shows the attempts left, locks on the 5th failure and refuses the right password while locked', async () => {
    for (let i = 1; i <= 4; i++) {
      const res = await signIn('an@example.com', 'Wrong#123');
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(res.body.error.message).toContain(`còn ${5 - i} lần thử`);
    }
    const fifth = await signIn('an@example.com', 'Wrong#123');
    expect(fifth.status).toBe(403);
    expect(fifth.body.error.code).toBe('USER_LOCKED');
    expect(fifth.body.error.message).toContain('15 phút');

    const right = await signIn('an@example.com', PASSWORD);
    expect(right.status).toBe(403);
    expect(right.body.data).toBeUndefined();
  });

  it('signs in again after the 15 minutes and resets the counter', async () => {
    for (let i = 0; i < 5; i++) await signIn('an@example.com', 'Wrong#123');
    await User.updateOne({ email: 'an@example.com' }, { $set: { 'lock.until': new Date(Date.now() - 1000) } });
    const res = await signIn('an@example.com', PASSWORD);
    expect(res.status).toBe(200);
    const user = await User.findOne({ email: 'an@example.com' }).lean();
    expect(user?.failedLogins?.count).toBe(0);
    expect(user?.lock?.until).toBeUndefined();
    expect((await signIn('an@example.com', 'Wrong#123')).body.error.message).toContain('còn 4 lần thử');
  });

  it('a successful sign-in resets the count of failures', async () => {
    await signIn('an@example.com', 'Wrong#123');
    await signIn('an@example.com', 'Wrong#123');
    expect((await signIn('an@example.com', PASSWORD)).status).toBe(200);
    expect((await signIn('an@example.com', 'Wrong#123')).body.error.message).toContain('còn 4 lần thử');
  });

  it('answers an unknown account the same way as a wrong password (GB-04)', async () => {
    const unknown = await signIn('nobody@example.com', 'Wrong#123');
    const wrong = await signIn('an@example.com', 'Wrong#123');
    expect(unknown.status).toBe(wrong.status);
    expect(unknown.body.error).toEqual(wrong.body.error);
  });
});

describe('failed sign-ins of an unknown identifier (DEF-UT-11)', () => {
  it('answers the same five failures and the same lock as a real account', async () => {
    for (let i = 1; i <= 5; i++) {
      const unknown = await signIn('nobody@example.com', 'Wrong#123');
      const real = await signIn('an@example.com', 'Wrong#123');
      expect(unknown.status, `attempt ${i}`).toBe(real.status);
      expect(unknown.body.error, `attempt ${i}`).toEqual(real.body.error);
    }
    const unknown = await signIn('nobody@example.com', PASSWORD);
    const real = await signIn('an@example.com', PASSWORD);
    expect(unknown.status).toBe(403);
    expect(unknown.body.error).toEqual(real.body.error);
  });

  it('keeps the count and the lock when the server restarts', async () => {
    const login = (password: string) =>
      // A new service each time: nothing is kept in memory.
      new AuthService(mailer).login({ identifier: 'nobody@example.com', password });
    vi.resetModules();
    const restarted = await import('../src/services/auth.service.js');
    for (let i = 1; i <= 3; i++) await expect(login('Wrong#123')).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    const after = new restarted.AuthService(mailer);
    const again = () => after.login({ identifier: 'nobody@example.com', password: 'Wrong#123' });
    await expect(again()).rejects.toMatchObject({ details: { attemptsLeft: 1 } });
    await expect(again()).rejects.toMatchObject({ code: 'USER_LOCKED' });
    await expect(login('Wrong#123')).rejects.toMatchObject({ code: 'USER_LOCKED' });
  });

  it('counts every written form of the identifier together', async () => {
    const left = async (identifier: string) => (await signIn(identifier, 'Wrong#123')).body.error.details?.attemptsLeft;
    expect(await left('0987654321')).toBe(4);
    expect(await left('0987 654 321')).toBe(3);
    expect(await left('+84987654321')).toBe(2);
    expect(await left('84 987 654 321')).toBe(1);
    expect(await left('Nobody@Example.com')).toBe(4);
    expect(await left('  nobody@example.com  ')).toBe(3);
  });

  it('counts failures sent at the same time', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => signIn('nobody@example.com', 'Wrong#123')),
    );
    expect(results.map((res) => res.status).sort()).toEqual([401, 401, 401, 401, 403]);
    expect(await SignInAttempt.countDocuments({})).toBe(1);
  });

  it('starts again after the 15 minutes', async () => {
    for (let i = 0; i < 5; i++) await signIn('nobody@example.com', 'Wrong#123');
    await SignInAttempt.updateMany({}, { $set: { lockedUntil: new Date(Date.now() - 1000) } });
    expect((await signIn('nobody@example.com', 'Wrong#123')).body.error.message).toContain('còn 4 lần thử');
  });

  it('stores no identifier in clear, has a TTL index and nothing for a real account', async () => {
    await signIn('an@example.com', 'Wrong#123');
    expect(await SignInAttempt.countDocuments({})).toBe(0);
    await signIn('nobody@example.com', 'Wrong#123');
    const [record] = await SignInAttempt.find({}).lean();
    expect(JSON.stringify(record)).not.toContain('nobody');
    expect(record!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 23 * 60 * 60_000);
    const indexes = await SignInAttempt.collection.indexes();
    expect(indexes).toContainEqual(expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }));
  });
});

describe('Google sign-in checks the lock before it links the account (DEF-UT-11)', () => {
  const google = async () => {
    const service = new AuthService(mailer);
    vi.spyOn(
      service as unknown as { verifyGoogleIdToken: () => Promise<unknown> },
      'verifyGoogleIdToken',
    ).mockResolvedValue({ email: 'an@example.com', name: 'An', picture: 'https://example.com/g.jpg', googleId: 'g-1' });
    return service.loginWithGoogle('token');
  };
  const stored = () => User.findOne({ email: 'an@example.com' }).lean();

  it.each([
    ['the 15-minute lock', { 'lock.until': new Date(Date.now() + 15 * 60_000) }, 'USER_LOCKED'],
    ['an Admin lock', { status: 'LOCKED', 'lock.reason': 'Vi phạm' }, 'USER_INACTIVE'],
  ])('changes nothing under %s', async (_name, lock, code) => {
    await User.updateOne({ email: 'an@example.com' }, { $set: lock });
    await expect(google()).rejects.toMatchObject({ statusCode: 403, code });
    expect((await stored())?.googleId).toBeUndefined();
    expect((await stored())?.avatar).toBeUndefined();
  });

  it('links and signs in an account that is not locked', async () => {
    expect(await google()).toMatchObject({ step: 'AUTHENTICATED' });
    expect(await stored()).toMatchObject({ googleId: 'g-1', avatar: 'https://example.com/g.jpg' });
  });
});

describe('timed lock (TC-SEC-007)', () => {
  it('refuses password sign-in by email and by phone while lock.until is in the future', async () => {
    await User.updateOne({ email: 'an@example.com' }, { $set: { 'lock.until': new Date(Date.now() + 15 * 60_000) } });
    for (const identifier of ['an@example.com', '0912345678']) {
      const res = await signIn(identifier, PASSWORD);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('USER_LOCKED');
      expect(res.body.data).toBeUndefined();
    }
  });
});

describe('sign-in by phone in any written form', () => {
  it('finds the account whether the phone is typed with spaces, with +84 or 84', async () => {
    for (const identifier of ['0912345678', '0912 345 678', '+84912345678', '84912345678', '+84 912 345 678']) {
      const res = await signIn(identifier, PASSWORD);
      expect(res.status, identifier).toBe(200);
      expect(res.body.data.user.email).toBe('an@example.com');
    }
  });

  it('finds an account saved as +84 when the user types 0912...', async () => {
    await User.updateOne({ email: 'an@example.com' }, { $set: { phone: '+84912345678' } });
    expect((await signIn('0912345678', PASSWORD)).status).toBe(200);
  });

  it('counts wrong passwords typed in different forms against the same account', async () => {
    await signIn('0912345678', 'Wrong#123');
    const res = await signIn('+84912345678', 'Wrong#123');
    expect(res.body.error.message).toContain('còn 3 lần thử');
  });
});

describe('registration refuses a phone already used in another form', () => {
  it('answers PHONE_EXISTS for +84912345678 when 0912345678 is taken', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ email: 'binh@example.com', password: 'Test@1234', fullName: 'Tran Binh', phone: '+84912345678' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PHONE_EXISTS');
  });
});

describe('Admin lock (UC29) next to the failed sign-in lock (GB-03)', () => {
  const REASON = 'Đăng tin giả mạo nhiều lần, đã nhắc nhở nhưng không sửa.';
  const adminLock = (until?: Date) =>
    User.updateOne(
      { email: 'an@example.com' },
      { $set: { status: 'LOCKED', 'lock.reason': REASON, ...(until ? { 'lock.until': until } : {}) } },
    );

  it('answers a timed Admin lock with MSG12 and its reason, by email and by phone, not with the failed sign-in message', async () => {
    await adminLock(new Date(Date.now() + 7 * 24 * 60 * 60_000));
    for (const identifier of ['an@example.com', '0912 345 678']) {
      const res = await signIn(identifier, PASSWORD);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('USER_INACTIVE');
      expect(res.body.error.message).toContain(`Lý do: ${REASON}`);
      expect(res.body.error.message).not.toContain('15 phút');
      expect(res.body.data).toBeUndefined();
    }
  });

  it('never shortens an Admin lock: five wrong passwords keep the Admin lock end', async () => {
    const until = new Date(Date.now() + 30 * 24 * 60 * 60_000);
    await adminLock(until);
    for (let i = 0; i < 5; i++) await signIn('an@example.com', 'Wrong#123');
    const user = await User.findOne({ email: 'an@example.com' }).lean();
    expect(user?.status).toBe('LOCKED');
    expect(user?.lock?.until?.getTime()).toBe(until.getTime());
    expect((await signIn('an@example.com', PASSWORD)).body.error.message).toContain(`Lý do: ${REASON}`);
  });

  it('lets a user in when the Admin lock has run out and leaves its end for the unlock job', async () => {
    const until = new Date(Date.now() - 60_000);
    await adminLock(until);
    await User.updateOne({ email: 'an@example.com' }, { $set: { 'failedLogins.count': 2 } });
    const res = await signIn('an@example.com', PASSWORD);
    expect(res.status).toBe(200);
    const user = await User.findOne({ email: 'an@example.com' }).lean();
    // lock.until is kept: removing it would turn the ended timed lock into a permanent one.
    expect(user?.lock?.until?.getTime()).toBe(until.getTime());
    expect(user?.failedLogins?.count).toBe(0);
  });

  it('a permanent Admin lock refuses the right password', async () => {
    await adminLock();
    const res = await signIn('an@example.com', PASSWORD);
    expect(res.status).toBe(403);
    expect(res.body.error.message).toBe(`Tài khoản của bạn đã bị khóa. Lý do: ${REASON}`);
  });
});
