import { describe, expect, it } from 'vitest';
import {
  assertBookablePeriod,
  endOfStartDay,
  formatDateOnly,
  inclusiveDays,
  nextOverdueReminder,
  ownerResponseDue,
  parseDateOnly,
  paymentDue,
  receiptDue,
  rentalEnd,
  returnReminderDue,
  settlementDue,
  startOfRental,
  suggestFreeRange,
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

  describe('assertBookablePeriod (UC06/UC07: 2–30 ngày, trong 180 ngày tới)', () => {
    const now = new Date('2026-12-02T03:00:00Z'); // 10:00 giờ VN ngày 02/12

    it('UT-RT-08 chấp nhận kỳ thuê 2 ngày bắt đầu từ hôm nay', () => {
      expect(() => assertBookablePeriod(period('2026-12-02', '2026-12-03'), now, S)).not.toThrow();
    });

    it('UT-RT-09 từ chối ngày bắt đầu trong quá khứ', () => {
      expect(() => assertBookablePeriod(period('2026-12-01', '2026-12-03'), now, S)).toThrow(AppError);
    });

    it('UT-RT-10 sau 17:00 UTC đã sang ngày mới ở VN nên "hôm nay UTC" bị coi là quá khứ', () => {
      const lateNight = new Date('2026-12-02T18:00:00Z');
      expect(() => assertBookablePeriod(period('2026-12-02', '2026-12-04'), lateNight, S)).toThrow(
        /hôm nay/,
      );
    });

    it('UT-RT-11 từ chối ngày kết thúc trước ngày bắt đầu', () => {
      expect(() => assertBookablePeriod(period('2026-12-05', '2026-12-04'), now, S)).toThrow(
        /không được trước/,
      );
    });

    it('UT-RT-12 từ chối kỳ thuê 1 ngày (dưới tối thiểu 2 ngày)', () => {
      expect(() => assertBookablePeriod(period('2026-12-05', '2026-12-05'), now, S)).toThrow(
        /từ 2 đến 30/,
      );
    });

    it('UT-RT-13 biên tối đa: 30 ngày hợp lệ, 31 ngày bị từ chối', () => {
      expect(() => assertBookablePeriod(period('2026-12-05', '2027-01-03'), now, S)).not.toThrow();
      expect(() => assertBookablePeriod(period('2026-12-05', '2027-01-04'), now, S)).toThrow(
        /tối đa là 30/,
      );
    });

    it('UT-RT-14 từ chối ngày kết thúc vượt cửa sổ đặt trước 180 ngày', () => {
      // hôm nay 02/12/2026 -> ngày cuối được đặt là 30/05/2027 (hôm nay + 179 = ngày thứ 180)
      expect(() => assertBookablePeriod(period('2027-05-29', '2027-05-30'), now, S)).not.toThrow();
      expect(() => assertBookablePeriod(period('2027-05-30', '2027-05-31'), now, S)).toThrow(
        /giới hạn đặt trước/,
      );
    });

    it('UT-RT-15 lỗi trả về là AppError 400 VALIDATION_ERROR', () => {
      try {
        assertBookablePeriod(period('2026-12-05', '2026-12-05'), now, S);
        expect.unreachable();
      } catch (e) {
        expect(e).toBeInstanceOf(AppError);
        expect((e as AppError).statusCode).toBe(400);
        expect((e as AppError).code).toBe('VALIDATION_ERROR');
      }
    });
  });

  describe('suggestFreeRange (gợi ý khoảng trống khi trùng lịch)', () => {
    const win = [d('2026-12-01'), d('2026-12-31')] as const;

    it('UT-RT-16 không có preferredStart: trả khoảng trống sớm nhất', () => {
      const r = suggestFreeRange([period('2026-12-02', '2026-12-04')], 3, ...win);
      expect(r && formatDateOnly(r.startDate)).toBe('2026-12-05');
      expect(r && formatDateOnly(r.endDate)).toBe('2026-12-07');
    });

    it('UT-RT-17 có preferredStart: chọn khoảng có ngày bắt đầu gần ngày người thuê chọn nhất', () => {
      const r = suggestFreeRange([period('2026-12-05', '2026-12-07')], 3, ...win, d('2026-12-03'));
      expect(r && formatDateOnly(r.startDate)).toBe('2026-12-02');
    });

    it('UT-RT-18 trả null khi cửa sổ không đủ chỗ trống', () => {
      expect(
        suggestFreeRange([period('2026-12-01', '2026-12-31')], 2, ...win),
      ).toBeNull();
    });

    it('UT-RT-19 khoảng gợi ý không bao giờ chồng lên lịch đã đặt', () => {
      const occupied = [period('2026-12-03', '2026-12-06'), period('2026-12-09', '2026-12-10')];
      const r = suggestFreeRange(occupied, 3, ...win, d('2026-12-05'))!;
      for (const o of occupied) {
        const overlap = r.startDate <= o.endDate && r.endDate >= o.startDate;
        expect(overlap).toBe(false);
      }
    });
  });

  describe('Các mốc hạn (timer)', () => {
    it('UT-RT-20 ownerResponseDue = min(tạo đơn + 24h, hết ngày bắt đầu)', () => {
      const created = new Date('2026-12-02T03:00:00Z');
      expect(ownerResponseDue(created, d('2026-12-02'), S).toISOString()).toBe('2026-12-02T17:00:00.000Z');
      expect(ownerResponseDue(created, d('2026-12-20'), S).toISOString()).toBe('2026-12-03T03:00:00.000Z');
    });

    it('UT-RT-21 paymentDue = min(chấp nhận + 12h, hết ngày bắt đầu)', () => {
      const accepted = new Date('2026-12-02T10:00:00Z');
      expect(paymentDue(accepted, d('2026-12-02'), S).toISOString()).toBe('2026-12-02T17:00:00.000Z');
      expect(paymentDue(accepted, d('2026-12-10'), S).toISOString()).toBe('2026-12-02T22:00:00.000Z');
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
});
