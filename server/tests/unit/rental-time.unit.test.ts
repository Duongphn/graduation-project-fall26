import { describe, expect, it } from 'vitest';
import {
  assertRentalDays,
  endOfStartDay,
  formatDateOnly,
  inclusiveDays,
  nextOverdueReminder,
  ownerResponseDue,
  parseDateOnly,
  paymentDue,
  receiptDue,
  rentalEnd,
  rentalPeriodFromReceipt,
  requireRentalPeriod,
  resolveRentalPeriod,
  returnReminderDue,
  settlementDue,
  startOfRental,
  shipDue,
  vnToday,
} from '../../src/services/rental-time.js';
import { DEFAULT_RENTAL_SETTINGS } from '../../src/types/rental-order.types.js';
import { AppError } from '../../src/utils/app-error.js';

const S = DEFAULT_RENTAL_SETTINGS;
const d = (s: string) => new Date(`${s}T00:00:00.000Z`);
const period = (a: string, b: string) => ({ startDate: d(a), endDate: d(b) });

describe('Thời gian thuê (rental-time)', () => {
  it('UT-RT-01 parseDateOnly nhận ngày hợp lệ YYYY-MM-DD thành 00:00 UTC', () => {
    expect(parseDateOnly('2026-12-25')?.toISOString()).toBe('2026-12-25T00:00:00.000Z');
  });

  it('UT-RT-02 parseDateOnly từ chối ngày không tồn tại (29/02 năm không nhuận, 31/04)', () => {
    expect(parseDateOnly('2026-02-29')).toBeNull();
    expect(parseDateOnly('2026-04-31')).toBeNull();
    expect(parseDateOnly('2028-02-29')).not.toBeNull();
  });

  it('UT-RT-03 parseDateOnly từ chối sai định dạng hoặc không phải chuỗi', () => {
    for (const v of ['2026-1-5', '05/01/2026', '2026-12-25T00:00', '', 20261225, null, undefined]) {
      expect(parseDateOnly(v)).toBeNull();
    }
  });

  it('UT-RT-04 formatDateOnly là phép ngược của parseDateOnly', () => {
    expect(formatDateOnly(parseDateOnly('2027-01-09')!)).toBe('2027-01-09');
  });

  it('UT-RT-05 vnToday đổi sang ngày theo giờ Việt Nam (UTC+7)', () => {
    expect(vnToday(new Date('2026-12-02T16:59:59Z')).toISOString()).toBe('2026-12-02T00:00:00.000Z');
    expect(vnToday(new Date('2026-12-02T17:00:00Z')).toISOString()).toBe('2026-12-03T00:00:00.000Z');
  });

  it('UT-RT-06 startOfRental = 00:00 giờ VN ngày bắt đầu; rentalEnd = 00:00 giờ VN ngày sau ngày kết thúc', () => {
    expect(startOfRental(d('2026-12-10')).toISOString()).toBe('2026-12-09T17:00:00.000Z');
    expect(rentalEnd(d('2026-12-12')).toISOString()).toBe('2026-12-12T17:00:00.000Z');
    expect(endOfStartDay(d('2026-12-10')).toISOString()).toBe('2026-12-10T17:00:00.000Z');
  });

  it('UT-RT-07 inclusiveDays đếm cả ngày đầu và ngày cuối', () => {
    expect(inclusiveDays(period('2026-12-10', '2026-12-10'))).toBe(1);
    expect(inclusiveDays(period('2026-12-10', '2026-12-12'))).toBe(3);
    expect(inclusiveDays(period('2026-12-30', '2027-01-02'))).toBe(4);
  });

  describe('Các mốc hạn (timer)', () => {
    it('UT-RT-20 ownerResponseDue = tạo đơn + 24h (không còn bị cắt theo ngày bắt đầu)', () => {
      const created = new Date('2026-12-02T03:00:00Z');
      expect(ownerResponseDue(created, S).toISOString()).toBe('2026-12-03T03:00:00.000Z');
    });

    it('UT-RT-21 paymentDue = chấp nhận + 12h; đơn cũ có startDate thì bị cắt ở hết ngày bắt đầu', () => {
      const accepted = new Date('2026-12-02T10:00:00Z');
      expect(paymentDue(accepted, S, d('2026-12-02')).toISOString()).toBe('2026-12-02T17:00:00.000Z');
      expect(paymentDue(accepted, S, d('2026-12-10')).toISOString()).toBe('2026-12-02T22:00:00.000Z');
      expect(paymentDue(accepted, S).toISOString()).toBe('2026-12-02T22:00:00.000Z');
    });

    it('UT-RT-22 receiptDue = gửi hàng + 48h; settlementDue = yêu cầu trả + 48h', () => {
      const t = new Date('2026-12-02T00:00:00Z');
      expect(receiptDue(t, S).toISOString()).toBe('2026-12-04T00:00:00.000Z');
      expect(settlementDue(t, S).toISOString()).toBe('2026-12-04T00:00:00.000Z');
    });

    it('UT-RT-23 returnReminderDue = 24h trước hạn trả, nhưng không sớm hơn hiện tại', () => {
      const end = d('2026-12-10');
      expect(returnReminderDue(end, new Date('2026-12-01T00:00:00Z'), S).toISOString()).toBe(
        '2026-12-09T17:00:00.000Z',
      );
      const late = new Date('2026-12-10T05:00:00Z');
      expect(returnReminderDue(end, late, S)).toEqual(late);
    });

    it('UT-RT-24 nextOverdueReminder nhảy từng bước 24h tới mốc sau hiện tại (không dồn nhắc)', () => {
      const now = new Date('2026-12-10T12:00:00Z');
      const future = new Date('2026-12-11T00:00:00Z');
      expect(nextOverdueReminder(future, now)).toEqual(future);
      expect(nextOverdueReminder(new Date('2026-12-10T11:00:00Z'), now).toISOString()).toBe(
        '2026-12-11T11:00:00.000Z',
      );
      expect(nextOverdueReminder(new Date('2026-12-07T11:00:00Z'), now).toISOString()).toBe(
        '2026-12-11T11:00:00.000Z',
      );
    });
  });

  describe('Kỳ thuê tính từ lúc nhận đồ', () => {
    it('UT-RT-25: ngày nhận là ngày 1, thuê 3 ngày thì kết thúc ngày thứ 3 (giờ VN)', () => {
      const p = rentalPeriodFromReceipt(new Date('2026-12-10T16:30:00Z'), 3); // 23:30 VN ngày 10
      expect(formatDateOnly(p.startDate)).toBe('2026-12-10');
      expect(formatDateOnly(p.endDate)).toBe('2026-12-12');
    });

    it('UT-RT-26: nhận lúc 00:30 VN tính ngày VN, không phải ngày UTC', () => {
      const p = rentalPeriodFromReceipt(new Date('2026-12-10T17:30:00Z'), 2);
      expect(formatDateOnly(p.startDate)).toBe('2026-12-11');
    });

    it('UT-RT-27: đơn cũ đã có period thì giữ nguyên', () => {
      const old = { startDate: new Date('2026-12-01T00:00:00Z'), endDate: new Date('2026-12-05T00:00:00Z') };
      expect(resolveRentalPeriod(old, new Date('2026-12-03T03:00:00Z'), 5)).toBe(old);
      const created = resolveRentalPeriod(undefined, new Date('2026-12-03T03:00:00Z'), 5);
      expect(formatDateOnly(created.startDate)).toBe('2026-12-03');
      expect(formatDateOnly(created.endDate)).toBe('2026-12-07');
    });

    it.each([1, 31, 2.5, Number.NaN])('UT-RT-28: số ngày %s không hợp lệ', (days) => {
      expect(() => assertRentalDays(days, { maxDays: 30 })).toThrow(AppError);
    });

    it('UT-RT-28b: số ngày 2 và 30 hợp lệ; lỗi là 400 VALIDATION_ERROR', () => {
      expect(() => assertRentalDays(2, { maxDays: 30 })).not.toThrow();
      expect(() => assertRentalDays(30, { maxDays: 30 })).not.toThrow();
      try {
        assertRentalDays(31, { maxDays: 30 });
        expect.unreachable();
      } catch (e) {
        expect((e as AppError).statusCode).toBe(400);
        expect((e as AppError).code).toBe('VALIDATION_ERROR');
        expect((e as AppError).message).toBe('Thời gian thuê từ 2 đến 30 ngày');
      }
    });

    it('UT-RT-29: hạn thanh toán đơn mới chỉ theo số giờ, đơn cũ vẫn cắt ở hết ngày bắt đầu', () => {
      const at = new Date('2026-12-10T10:00:00Z');
      expect(paymentDue(at, { ...S, paymentHours: 12 })).toEqual(new Date('2026-12-10T22:00:00Z'));
      expect(paymentDue(at, { ...S, paymentHours: 12 }, new Date('2026-12-10T00:00:00Z'))).toEqual(
        new Date('2026-12-10T17:00:00Z'),
      );
    });

    it('UT-RT-30: hạn gửi hàng = lúc thanh toán + shipHours', () => {
      expect(shipDue(new Date('2026-12-10T00:00:00Z'), { ...S, shipHours: 48 })).toEqual(
        new Date('2026-12-12T00:00:00Z'),
      );
    });

    it('UT-RT-31: requireRentalPeriod trả period nếu có, ném lỗi nếu thiếu', () => {
      const p = period('2026-12-01', '2026-12-03');
      expect(requireRentalPeriod({ period: p })).toBe(p);
      expect(() => requireRentalPeriod({})).toThrow('Rental period missing');
      expect(() => requireRentalPeriod({ period: null })).toThrow('Rental period missing');
      expect(() => requireRentalPeriod({ period: {} as any })).toThrow('Rental period missing');
    });
  });
});
