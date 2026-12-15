import { describe, expect, it } from 'vitest';
import {
  computeLateFee,
  quotePricing,
  rulingEntries,
  rulingSplit,
  settlementEntries,
} from '../../src/services/rental-pricing.js';
import { DEFAULT_RENTAL_SETTINGS } from '../../src/types/rental-order.types.js';

const S = DEFAULT_RENTAL_SETTINGS;
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const W = { escrow: 'E', owner: 'O', platform: 'P', renter: 'R' };
const sum = (xs: { amount: number }[]) => xs.reduce((a, x) => a + x.amount, 0);

describe('Tính tiền thuê, phí trễ hạn và quyết toán (rental-pricing)', () => {
  it('UT-RP-01 quotePricing: 3 ngày × 50.000, cọc 200.000, phí sàn 10%', () => {
    const q = quotePricing(
      { priceOrRate: 50_000, depositPrice: 200_000 },
      3,
      S,
    );
    expect(q).toEqual({
      days: 3,
      dailyRate: 50_000,
      rentalFee: 150_000,
      depositAmount: 200_000,
      platformFeeRate: 0.1,
      platformFee: 15_000,
      totalPayable: 350_000,
    });
  });

  it('UT-RP-02 quotePricing: đồ không có tiền cọc thì cọc = 0', () => {
    const q = quotePricing({ priceOrRate: 10_000 }, 2, S);
    expect(q.depositAmount).toBe(0);
    expect(q.totalPayable).toBe(20_000);
  });

  it('UT-RP-01b quotePricing: 3 ngày × 45.000, cọc 200.000', () => {
    const q = quotePricing({ priceOrRate: 45_000, depositPrice: 200_000 }, 3, S);
    expect(q.days).toBe(3);
    expect(q.rentalFee).toBe(135_000);
    expect(q.totalPayable).toBe(335_000);
  });

  it('UT-RP-03 quotePricing: phí sàn được làm tròn tới đồng', () => {
    const q = quotePricing(
      { priceOrRate: 33_333 },
      2,
      { ...S, platformFeeRate: 0.075 },
    );
    expect(q.platformFee).toBe(Math.round(66_666 * 0.075));
    expect(Number.isInteger(q.platformFee)).toBe(true);
  });

  describe('computeLateFee', () => {
    const order = { endDate: d('2026-12-10'), dailyRate: 50_000, depositAmount: 120_000 };
    // hạn trả: 00:00 giờ VN ngày 11/12 = 2026-12-10T17:00Z

    it('UT-RP-04 trả đúng hạn (đúng mốc rentalEnd) không bị phí', () => {
      expect(computeLateFee(order, new Date('2026-12-10T17:00:00Z'), S)).toEqual({ lateDays: 0, lateFee: 0 });
    });

    it('UT-RP-05 trễ 1 mili-giây tính tròn lên 1 ngày', () => {
      expect(computeLateFee(order, new Date('2026-12-10T17:00:00.001Z'), S)).toEqual({
        lateDays: 1,
        lateFee: 50_000,
      });
    });

    it('UT-RP-06 phí trễ hạn không vượt quá tiền cọc', () => {
      const r = computeLateFee(order, new Date('2026-12-15T17:00:00Z'), S);
      expect(r.lateDays).toBe(5);
      expect(r.lateFee).toBe(120_000);
    });

    it('UT-RP-07 hệ số phí trễ hạn được áp dụng', () => {
      const r = computeLateFee(order, new Date('2026-12-11T17:00:00Z'), { ...S, lateFeeMultiplier: 1.5 });
      expect(r).toEqual({ lateDays: 1, lateFee: 75_000 });
    });
  });

  describe('settlementEntries (quyết toán GOOD)', () => {
    it('UT-RP-08 chia tiền đúng công thức và tổng bút toán bằng 0', () => {
      const e = settlementEntries({ rentalFee: 150_000, depositAmount: 200_000, platformFee: 15_000, lateFee: 50_000 }, W);
      expect(e).toEqual([
        { walletId: 'E', amount: -350_000 },
        { walletId: 'O', amount: 185_000 },
        { walletId: 'P', amount: 15_000 },
        { walletId: 'R', amount: 150_000 },
      ]);
      expect(sum(e)).toBe(0);
    });

    it('UT-RP-09 bỏ các dòng 0 đồng (không cọc, không trễ)', () => {
      const e = settlementEntries({ rentalFee: 100_000, depositAmount: 0, platformFee: 10_000, lateFee: 0 }, W);
      expect(e.map((x) => x.walletId)).toEqual(['E', 'O', 'P']);
      expect(sum(e)).toBe(0);
    });
  });

  describe('rulingSplit / rulingEntries (phán quyết khiếu nại UC19)', () => {
    const base = { rentalFee: 200_000, depositAmount: 300_000, platformFeeRate: 0.1, lateFee: 0, compensation: 0, rentRefund: 0 };

    it('UT-RP-10 bồi thường K lấy từ cọc chuyển cho chủ đồ', () => {
      const s = rulingSplit({ ...base, compensation: 150_000 });
      expect(s).toEqual({ frozen: 500_000, owner: 330_000, platform: 20_000, renter: 150_000 });
    });

    it('UT-RP-11 hoàn tiền thuê G cho người thuê, phí sàn tính trên (R − G)', () => {
      const s = rulingSplit({ ...base, rentRefund: 100_000 });
      expect(s).toEqual({ frozen: 500_000, owner: 90_000, platform: 10_000, renter: 400_000 });
    });

    it('UT-RP-12 tổng chia luôn bằng số tiền đang giữ ở escrow', () => {
      for (const [K, G, L] of [[0, 0, 0], [300_000, 0, 0], [0, 200_000, 0], [100_000, 50_000, 100_000]]) {
        const s = rulingSplit({ ...base, compensation: K!, rentRefund: G!, lateFee: L! });
        expect(s.owner + s.platform + s.renter).toBe(s.frozen);
        expect(sum(rulingEntries(s, W))).toBe(0);
      }
    });

    it('UT-RP-13 từ chối khi L + K vượt tiền cọc hoặc G vượt tiền thuê', () => {
      expect(() => rulingSplit({ ...base, compensation: 250_000, lateFee: 100_000 })).toThrow('RULING_EXCEEDS_LIMIT');
      expect(() => rulingSplit({ ...base, rentRefund: 200_001 })).toThrow('RULING_EXCEEDS_LIMIT');
    });

    it('UT-RP-14 từ chối số tiền âm hoặc không nguyên', () => {
      expect(() => rulingSplit({ ...base, compensation: -1 })).toThrow('INVALID_RULING_AMOUNT');
      expect(() => rulingSplit({ ...base, rentRefund: 10.5 })).toThrow('INVALID_RULING_AMOUNT');
    });

    it('UT-RP-15 rulingEntries bỏ dòng 0 đồng (người thuê nhận 0)', () => {
      const s = rulingSplit({ ...base, compensation: 300_000 });
      const e = rulingEntries(s, W);
      expect(e.find((x) => x.walletId === 'R')).toBeUndefined();
      expect(e[0]).toEqual({ walletId: 'E', amount: -500_000 });
    });
  });
});
