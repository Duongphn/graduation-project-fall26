import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { OtpRequest, User } from '../src/models/index.js';
import { AuthService } from '../src/services/auth.service.js';
import { useTestDatabase } from './support/test-database.js';

// R05 TC-SEC-015/016: GB-02 (5-minute codes, 5 codes per hour) and 5 wrong codes cancel the code.
useTestDatabase();

const sendOtpEmail = vi.fn(async () => undefined);
const sendResetPasswordEmail = vi.fn(async () => undefined);
const app = createApp({ authMailer: { sendOtpEmail, sendResetPasswordEmail } });
const api = request(app);
const email = 'moi@example.com';
const registration = { email, fullName: 'Nguyen Van Moi', phone: '0912345670', password: 'Test@1234' };
let passwordHash: string;

// Skips the 60-second resend wait (it is not under test here).
const skipResendWait = (identifier: string, purpose: string) =>
  OtpRequest.collection.updateMany({ identifier, purpose }, { $set: { createdAt: new Date(Date.now() - 61_000) } });

beforeAll(async () => {
  passwordHash = await bcrypt.hash('Test@1234', 4);
});

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), OtpRequest.deleteMany({})]);
  await User.create({ email: 'an@example.com', phone: '0912345678', passwordHash, fullName: 'Nguyen Van An', role: 'USER', status: 'ACTIVE' });
  sendOtpEmail.mockClear();
  sendResetPasswordEmail.mockClear();
});

describe('OTP lifetime and hourly cap (TC-SEC-015)', () => {
  it('registration codes expire after 5 minutes', async () => {
    expect((await api.post('/api/v1/auth/register').send(registration)).status).toBe(200);
    const otp = await OtpRequest.findOne({ identifier: email, purpose: 'register' }).lean();
    expect(otp!.expires_at.getTime() - otp!.createdAt.getTime()).toBeLessThanOrEqual(5 * 60_000 + 1000);
  });

  it('refuses the 6th registration code within one hour and sends no email', async () => {
    expect((await api.post('/api/v1/auth/register').send(registration)).status).toBe(200);
    for (let i = 0; i < 4; i++) {
      await skipResendWait(email, 'register');
      expect((await api.post('/api/v1/auth/register/resend-otp').send({ email })).status).toBe(200);
    }
    await skipResendWait(email, 'register');
    const sixth = await api.post('/api/v1/auth/register/resend-otp').send({ email });
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe('OTP_HOURLY_LIMIT');
    expect(sendOtpEmail).toHaveBeenCalledTimes(5);
  });

  it('refuses the 6th password-reset code within one hour, with reset codes of 5 minutes', async () => {
    for (let i = 0; i < 5; i++) {
      await skipResendWait('an@example.com', 'reset_password');
      expect((await api.post('/api/v1/auth/forgot-password').send({ email: 'an@example.com' })).status).toBe(200);
    }
    await skipResendWait('an@example.com', 'reset_password');
    const sixth = await api.post('/api/v1/auth/forgot-password').send({ email: 'an@example.com' });
    expect(sixth.status).toBe(429);
    expect(sendResetPasswordEmail).toHaveBeenCalledTimes(5);
    const latest = await OtpRequest.findOne({ identifier: 'an@example.com', purpose: 'reset_password' }).sort({ expires_at: -1 }).lean();
    expect(latest!.expires_at.getTime() - Date.now()).toBeLessThanOrEqual(5 * 60_000);
  });
});

describe('five wrong codes cancel the code (TC-SEC-016)', () => {
  it('registration: the right code no longer works after 5 wrong codes', async () => {
    await api.post('/api/v1/auth/register').send(registration);
    const otp = await OtpRequest.findOne({ identifier: email, purpose: 'register' }).lean();
    const wrong = otp!.otp_code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) {
      expect((await api.post('/api/v1/auth/register/verify-otp').send({ email, otpCode: wrong })).status).toBe(400);
    }
    const right = await api.post('/api/v1/auth/register/verify-otp').send({ email, otpCode: otp!.otp_code });
    expect(right.status).toBe(400);
    expect(await User.exists({ email })).toBeNull();
  });

  it('registration: after 5 wrong codes a new code can be requested and creates the account', async () => {
    await api.post('/api/v1/auth/register').send(registration);
    const first = await OtpRequest.findOne({ identifier: email, purpose: 'register' }).lean();
    const wrong = first!.otp_code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await api.post('/api/v1/auth/register/verify-otp').send({ email, otpCode: wrong });

    // The 60-second wait still applies to the cancelled code
    const tooSoon = await api.post('/api/v1/auth/register/resend-otp').send({ email });
    expect(tooSoon.status).toBe(429);
    expect(tooSoon.body.error.code).toBe('OTP_RESEND_TOO_SOON');

    await skipResendWait(email, 'register');
    const resent = await api.post('/api/v1/auth/register/resend-otp').send({ email });
    expect(resent.status).toBe(200);
    expect(sendOtpEmail).toHaveBeenCalledTimes(2);

    const latest = await OtpRequest.findOne({ identifier: email, purpose: 'register', is_used: false }).lean();
    expect(latest!.attempts).toBe(0);
    const created = await api.post('/api/v1/auth/register/verify-otp').send({ email, otpCode: latest!.otp_code });
    expect(created.status).toBe(201);
    expect(await User.exists({ email, phone: registration.phone })).not.toBeNull();
  });

  it('registration: no new code once the account is created or the pending sign-up is over an hour old', async () => {
    await api.post('/api/v1/auth/register').send(registration);
    const otp = await OtpRequest.findOne({ identifier: email, purpose: 'register' }).lean();
    expect((await api.post('/api/v1/auth/register/verify-otp').send({ email, otpCode: otp!.otp_code })).status).toBe(201);
    await skipResendWait(email, 'register');
    expect((await api.post('/api/v1/auth/register/resend-otp').send({ email })).status).toBe(409);

    await Promise.all([User.deleteMany({ email }), OtpRequest.deleteMany({})]);
    await api.post('/api/v1/auth/register').send(registration);
    await OtpRequest.collection.updateMany({ identifier: email }, { $set: { createdAt: new Date(Date.now() - 61 * 60_000) } });
    const stale = await api.post('/api/v1/auth/register/resend-otp').send({ email });
    expect(stale.status).toBe(400);
    expect(stale.body.error.code).toBe('REGISTRATION_EXPIRED');
  });

  it('four wrong codes still leave the right code usable', async () => {
    await api.post('/api/v1/auth/register').send(registration);
    const otp = await OtpRequest.findOne({ identifier: email, purpose: 'register' }).lean();
    const wrong = otp!.otp_code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 4; i++) await api.post('/api/v1/auth/register/verify-otp').send({ email, otpCode: wrong });
    expect((await api.post('/api/v1/auth/register/verify-otp').send({ email, otpCode: otp!.otp_code })).status).toBe(201);
  });

  it('password reset: the right code is refused after 5 wrong codes', async () => {
    await api.post('/api/v1/auth/forgot-password').send({ email: 'an@example.com' });
    const otp = await OtpRequest.findOne({ identifier: 'an@example.com', purpose: 'reset_password' }).lean();
    const wrong = otp!.otp_code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await api.post('/api/v1/auth/verify-reset-code').send({ email: 'an@example.com', otpCode: wrong });
    const right = await api.post('/api/v1/auth/verify-reset-code').send({ email: 'an@example.com', otpCode: otp!.otp_code });
    expect(right.status).toBe(400);
  });
});

describe('Google sign-up code resend wait', () => {
  const googleEmail = 'google.moi@gmail.com';
  const tempToken = () => jwt.sign({ email: googleEmail, type: 'google_2fa_pending' }, env.jwtAccessSecret, { expiresIn: '10m' });

  it('refuses a resend within 60 seconds of the last code, then allows it', async () => {
    const first = await api.post('/api/v1/auth/google/resend-otp').send({ tempToken: tempToken() });
    expect(first.status).toBe(200);

    const tooSoon = await api.post('/api/v1/auth/google/resend-otp').send({ tempToken: tempToken() });
    expect(tooSoon.status).toBe(429);
    expect(tooSoon.body.error.code).toBe('OTP_RESEND_TOO_SOON');
    expect(sendOtpEmail).toHaveBeenCalledTimes(1);

    await skipResendWait(googleEmail, 'google_login_2fa');
    expect((await api.post('/api/v1/auth/google/resend-otp').send({ tempToken: tempToken() })).status).toBe(200);
    expect(sendOtpEmail).toHaveBeenCalledTimes(2);
  });
});

describe('Google sign-up (UC01 step 1.1, ITC_AUTH_20 to 22, DEF-IT-09)', () => {
  const signUp = async (googleEmail: string) => {
    const service = new AuthService({ sendOtpEmail, sendResetPasswordEmail });
    vi.spyOn(service as unknown as { verifyGoogleIdToken: () => Promise<unknown> }, 'verifyGoogleIdToken').mockResolvedValue({
      email: googleEmail, name: 'Người Mới', googleId: `g-${googleEmail}`,
    });
    const started = await service.handleGoogleRedirectLogin('token');
    // The code goes to the Gmail address first; the account does not exist yet.
    expect(started).toMatchObject({ step: '2FA_OTP_REQUIRED', email: googleEmail });
    expect(await User.exists({ email: googleEmail })).toBeNull();
    const otp = await OtpRequest.findOne({ identifier: googleEmail, purpose: 'google_login_2fa' }).lean();
    return api
      .post('/api/v1/auth/google/verify-otp')
      .send({ tempToken: (started as { tempToken: string }).tempToken, otpCode: otp!.otp_code });
  };

  it('creates the account after the code, without a made-up phone number', async () => {
    const done = await signUp('google.a@gmail.com');
    expect(done.status).toBe(200);
    expect(done.body.data.user.phone).toBe('');
    const saved = await User.findOne({ email: 'google.a@gmail.com' }).lean();
    expect(saved).toMatchObject({ googleId: 'g-google.a@gmail.com', status: 'ACTIVE', verificationStatus: 'unverified' });
    // Not a number anybody can own, and no digits for the Admin's search by phone.
    expect(saved!.phone).toMatch(/^no-phone:[a-p]{32}$/);

    const profile = await api.get('/api/v1/users/profile').set('Authorization', `Bearer ${done.body.data.tokens.accessToken}`);
    expect(profile.status).toBe(200);
    expect(profile.body.data.phone).toBe('');
    // users.phone is unique: a second Google account must work too.
    expect((await signUp('google.b@gmail.com')).status).toBe(200);
    // The internal value is not a sign-in name.
    const login = await api.post('/api/v1/auth/login').send({ identifier: saved!.phone, password: 'Test@1234' });
    expect(login.status).toBeGreaterThanOrEqual(400);
  });
});
