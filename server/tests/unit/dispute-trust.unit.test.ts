import { describe, expect, it } from 'vitest';
import { rulingUpholdsClaim } from '../../src/constants/dispute-ruling.js';
import { disputeEvidencePhotos } from '../../src/services/rental-dispute.service.js';
import {
  hasOpenReview,
  isBelowThreshold,
  isHeldBackByKeep,
  isLiftActive,
  isTrustBlocked,
  trustScoreOf,
  type TrustFields,
} from '../../src/services/trust-review.rules.js';
import {
  disputeListQuerySchema,
  resolveDisputeBodySchema,
} from '../../src/validations/rental-dispute.validation.js';

const decision = 'Người thuê làm gãy bánh xe, ảnh bằng chứng rõ ràng.'; // > 30 ký tự

describe('Khiếu nại đơn thuê – Admin giải quyết (UC19)', () => {
  it('UT-DP-01 resolveDisputeBodySchema nhận phán quyết hợp lệ và cắt khoảng trắng lý do', () => {
    const r = resolveDisputeBodySchema.parse({ ruling: 'RENTER_AT_FAULT', compensationRate: 50, adminDecision: `  ${decision}  ` });
    expect(r).toEqual({ ruling: 'RENTER_AT_FAULT', compensationRate: 50, adminDecision: decision });
  });

  it('UT-DP-02 tỷ lệ bồi thường chỉ được 0/25/50/75/100', () => {
    for (const rate of [0, 25, 50, 75, 100]) {
      expect(resolveDisputeBodySchema.safeParse({ ruling: 'UNDETERMINED', compensationRate: rate, adminDecision: decision }).success).toBe(true);
    }
    for (const rate of [10, 30, 101, '50']) {
      expect(resolveDisputeBodySchema.safeParse({ ruling: 'UNDETERMINED', compensationRate: rate, adminDecision: decision }).success).toBe(false);
    }
  });

  it('UT-DP-03 lý do phán quyết phải 30–500 ký tự', () => {
    const ok = (s: string) => resolveDisputeBodySchema.safeParse({ ruling: 'OWNER_AT_FAULT', compensationRate: 0, adminDecision: s }).success;
    expect(ok('x'.repeat(29))).toBe(false);
    expect(ok('x'.repeat(30))).toBe(true);
    expect(ok('x'.repeat(500))).toBe(true);
    expect(ok('x'.repeat(501))).toBe(false);
  });

  it('UT-DP-04 phán quyết lạ hoặc trường thừa bị từ chối (strict)', () => {
    expect(resolveDisputeBodySchema.safeParse({ ruling: 'BOTH', compensationRate: 0, adminDecision: decision }).success).toBe(false);
    expect(
      resolveDisputeBodySchema.safeParse({ ruling: 'UNDETERMINED', compensationRate: 0, adminDecision: decision, amount: 1 }).success,
    ).toBe(false);
  });

  it('UT-DP-05 disputeListQuerySchema mặc định status=open, page=1, limit=10', () => {
    expect(disputeListQuerySchema.parse({})).toEqual({ status: 'open', page: 1, limit: 10 });
    expect(disputeListQuerySchema.parse({ status: 'resolved', page: '2' })).toMatchObject({ status: 'resolved', page: 2 });
    expect(disputeListQuerySchema.safeParse({ status: 'closed' }).success).toBe(false);
  });

  it('UT-DP-06 rulingUpholdsClaim: chỉ khi bên bị khiếu nại có lỗi mới có bồi thường/hoàn tiền', () => {
    expect(rulingUpholdsClaim('RENTER_AT_FAULT', 'owner')).toBe(true);
    expect(rulingUpholdsClaim('OWNER_AT_FAULT', 'owner')).toBe(false);
    expect(rulingUpholdsClaim('OWNER_AT_FAULT', 'renter')).toBe(true);
    expect(rulingUpholdsClaim('FAIR_WEAR_AND_TEAR', 'renter')).toBe(false);
    expect(rulingUpholdsClaim('UNDETERMINED', 'owner')).toBe(false);
  });

  it('UT-DP-07 disputeEvidencePhotos ưu tiên ảnh trên khiếu nại, rồi ảnh quyết toán, rồi mảng rỗng', () => {
    const a = [{ url: 'https://x/a.jpg', publicId: 'a' }];
    const b = [{ url: 'https://x/b.jpg', publicId: 'b' }];
    expect(disputeEvidencePhotos({ evidencePhotos: a } as never, { settlement: { evidencePhotos: b } } as never)).toBe(a);
    expect(disputeEvidencePhotos({} as never, { settlement: { evidencePhotos: b } } as never)).toBe(b);
    expect(disputeEvidencePhotos({} as never, {} as never)).toEqual([]);
  });
});

describe('Điểm uy tín và chặn đặt thuê (GB-29, UC29 – trust-review.rules)', () => {
  const settings = { minTrustScore: 50, trustDepositLimit: 500_000 };
  const t = (x: object) => x as TrustFields;

  it('UT-TR-01 tài khoản chưa có điểm được tính 100', () => {
    expect(trustScoreOf(undefined)).toBe(100);
    expect(trustScoreOf(t({}))).toBe(100);
    expect(trustScoreOf(t({ score: 0 }))).toBe(0);
  });

  it('UT-TR-02 isBelowThreshold: dưới ngưỡng mới bị coi là thấp; bằng ngưỡng thì không', () => {
    expect(isBelowThreshold(t({ score: 49 }), settings)).toBe(true);
    expect(isBelowThreshold(t({ score: 50 }), settings)).toBe(false);
    expect(isBelowThreshold(undefined, settings)).toBe(false);
  });

  it('UT-TR-03 isTrustBlocked: điểm thấp + cọc trên hạn mức thì bị chặn', () => {
    expect(isTrustBlocked(t({ score: 40 }), 600_000, settings)).toBe(true);
  });

  it('UT-TR-04 isTrustBlocked: cọc đúng bằng hạn mức thì không chặn', () => {
    expect(isTrustBlocked(t({ score: 40 }), 500_000, settings)).toBe(false);
  });

  it('UT-TR-05 Admin gỡ chặn còn hiệu lực khi điểm không giảm dưới điểm lúc gỡ', () => {
    const liftedAt = new Date('2026-11-01');
    expect(isLiftActive(t({ score: 45, lift: { liftedAt, score: 40 } }))).toBe(true);
    expect(isTrustBlocked(t({ score: 45, lift: { liftedAt, score: 40 } }), 600_000, settings)).toBe(false);
  });

  it('UT-TR-06 điểm giảm thêm sau khi gỡ chặn thì bị chặn lại', () => {
    const liftedAt = new Date('2026-11-01');
    expect(isLiftActive(t({ score: 35, lift: { liftedAt, score: 40 } }))).toBe(false);
    expect(isTrustBlocked(t({ score: 35, lift: { liftedAt, score: 40 } }), 600_000, settings)).toBe(true);
  });

  it('UT-TR-07 hasOpenReview và isHeldBackByKeep (không mở lại xét duyệt khi điểm không đổi)', () => {
    expect(hasOpenReview(t({ review: { requestedAt: new Date() } }))).toBe(true);
    expect(hasOpenReview(t({}))).toBe(false);
    const kept = t({ score: 40, decision: { action: 'keep', score: 40 } });
    expect(isHeldBackByKeep(kept, 40)).toBe(true);
    expect(isHeldBackByKeep(kept, 38)).toBe(false);
    expect(isHeldBackByKeep(t({ decision: { action: 'lift', score: 40 } }), 40)).toBe(false);
  });
});
