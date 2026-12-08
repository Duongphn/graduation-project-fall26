import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { describe, expect, it, vi } from 'vitest';
import { authenticate } from '../../src/middlewares/authenticate.js';
import { requireActor } from '../../src/middlewares/require-actor.js';
import { requireAdmin } from '../../src/middlewares/require-admin.js';
import { AppError } from '../../src/utils/app-error.js';
import { validateIdentityImageBuffer, validateToyImage } from '../../src/utils/image-validation.js';
import { validateSubmissionInput } from '../../src/validations/identity-verification.validation.js';

const UID = '64b7f0c2a1b2c3d4e5f60718';
const SECRET = 'test_access_secret_not_for_production';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const WEBP = Buffer.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

/** Runs a middleware and returns the error passed to next (undefined = allowed). */
const run = (mw: (req: Request, res: Response, next: NextFunction) => void, req: Partial<Request>) => {
  const next = vi.fn();
  mw(req as Request, {} as Response, next);
  expect(next).toHaveBeenCalledTimes(1);
  return next.mock.calls[0]![0] as AppError | undefined;
};

describe('Xác minh danh tính (UC03 – identity verification)', () => {
  it('UT-IV-01 SĐT Việt Nam (0/84/+84) và CCCD 12 số / CMND 9 số hợp lệ', () => {
    expect(validateSubmissionInput({ phone: '0912345678', idCardNumber: '001203004567' })).toEqual({
      phone: '0912345678',
      idCardNumber: '001203004567',
    });
    expect(() => validateSubmissionInput({ phone: '+84912345678', idCardNumber: '123456789' })).not.toThrow();
  });

  it('UT-IV-02 từ chối SĐT sai đầu số và số giấy tờ không phải 9/12 chữ số', () => {
    expect(() => validateSubmissionInput({ phone: '0212345678', idCardNumber: '001203004567' })).toThrow(/điện thoại/);
    expect(() => validateSubmissionInput({ phone: '0912345678', idCardNumber: '0012030045' })).toThrow(/9 hoặc 12/);
    try {
      validateSubmissionInput({});
    } catch (e) {
      expect((e as AppError).code).toBe('VALIDATION_ERROR');
      expect((e as AppError).details).toHaveProperty('phone');
    }
  });

  it('UT-IV-03 ảnh giấy tờ: nhận diện JPEG/PNG/WebP theo chữ ký file', () => {
    expect(validateIdentityImageBuffer(JPEG, 'image/jpeg')).toBe('image/jpeg');
    expect(validateIdentityImageBuffer(PNG)).toBe('image/png');
    expect(validateIdentityImageBuffer(WEBP, 'image/webp')).toBe('image/webp');
  });

  it('UT-IV-04 ảnh giấy tờ: chặn SVG và file giả mạo đuôi (MIME không khớp nội dung)', () => {
    expect(() => validateIdentityImageBuffer(SVG, 'image/png')).toThrow(/SVG/);
    expect(() => validateIdentityImageBuffer(PNG, 'image/jpeg')).toThrow(/does not match/);
    expect(() => validateIdentityImageBuffer(Buffer.from('hello world'), 'image/jpeg')).toThrow(/allowed signatures/);
    expect(() => validateIdentityImageBuffer(Buffer.alloc(2))).toThrow(AppError);
  });

  it('UT-IV-05 ảnh đồ chơi: MIME phải khớp chữ ký, chấp nhận image/jpg và tham số charset', () => {
    expect(validateToyImage(JPEG, 'image/jpg')).toBe('image/jpeg');
    expect(validateToyImage(PNG, 'image/png; charset=binary')).toBe('image/png');
    expect(() => validateToyImage(JPEG, 'image/png')).toThrow(/PNG/);
    expect(() => validateToyImage(JPEG, 'image/gif')).toThrow(/Unsupported/);
  });
});

describe('Xác thực và phân quyền (middlewares)', () => {
  const token = (payload: object, opts: jwt.SignOptions = {}, secret = SECRET) => jwt.sign(payload, secret, opts);

  it('UT-AU-01 authenticate: token USER hợp lệ gắn req.auth', () => {
    const req: Partial<Request> = { headers: { authorization: `Bearer ${token({ userId: UID, role: 'USER' })}` } };
    expect(run(authenticate, req)).toBeUndefined();
    expect(req.auth).toEqual({ userId: UID, actorType: 'USER' });
  });

  it('UT-AU-02 authenticate: thiếu header hoặc không phải Bearer → 401', () => {
    expect(run(authenticate, { headers: {} })?.statusCode).toBe(401);
    expect(run(authenticate, { headers: { authorization: 'Basic abc' } })?.statusCode).toBe(401);
    expect(run(authenticate, { headers: { authorization: 'Bearer    ' } })?.statusCode).toBe(401);
  });

  it('UT-AU-03 authenticate: token hết hạn báo "Token has expired."', () => {
    const t = token({ userId: UID, role: 'USER', exp: Math.floor(Date.now() / 1000) - 60 });
    expect(run(authenticate, { headers: { authorization: `Bearer ${t}` } })?.message).toBe('Token has expired.');
  });

  it('UT-AU-04 authenticate: sai chữ ký, userId sai hoặc role lạ → 401', () => {
    const forged = token({ userId: UID, role: 'ADMIN' }, {}, 'another-secret');
    expect(run(authenticate, { headers: { authorization: `Bearer ${forged}` } })?.message).toBe('Invalid token.');
    const badUser = token({ userId: 'not-an-id', role: 'USER' });
    expect(run(authenticate, { headers: { authorization: `Bearer ${badUser}` } })?.message).toBe('Invalid user in token.');
    const badRole = token({ userId: UID, role: 'GUEST' });
    expect(run(authenticate, { headers: { authorization: `Bearer ${badRole}` } })?.message).toBe('Invalid role in token.');
  });

  it('UT-AU-05 requireActor: USER đi tiếp, ADMIN bị 403, chưa đăng nhập 401', () => {
    expect(run(requireActor, { auth: { userId: UID, actorType: 'USER' } })).toBeUndefined();
    expect(run(requireActor, { auth: { userId: UID, actorType: 'ADMIN' } })?.statusCode).toBe(403);
    expect(run(requireActor, {})?.statusCode).toBe(401);
    expect(run(requireActor, { auth: { userId: 'bad', actorType: 'USER' } })?.statusCode).toBe(401);
  });

  it('UT-AU-06 requireAdmin: ADMIN đi tiếp, USER bị 403, chưa đăng nhập 401', () => {
    expect(run(requireAdmin, { auth: { userId: UID, actorType: 'ADMIN' } })).toBeUndefined();
    expect(run(requireAdmin, { auth: { userId: UID, actorType: 'USER' } })?.statusCode).toBe(403);
    expect(run(requireAdmin, {})?.statusCode).toBe(401);
  });
});
