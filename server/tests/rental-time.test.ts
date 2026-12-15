import { describe, expect, it } from 'vitest';
import {
  addHours,
  formatDateOnly,
  inclusiveDays,
  ownerResponseDue,
  parseDateOnly,
  paymentDue,
  rentalEnd,
  returnReminderDue,
  startOfRental,
  shipDue,
  vnToday,
} from '../src/services/rental-time.js';
import { DEFAULT_RENTAL_SETTINGS } from '../src/types/rental-order.types.js';

describe('rental-time', () => {
  const d = (s: string) => parseDateOnly(s)!;

  it('parses strict dates', () => {
    expect(parseDateOnly('2026-11-05')?.toISOString()).toBe('2026-11-05T00:00:00.000Z');
    expect(parseDateOnly('2026-02-30')).toBeNull();
    expect(parseDateOnly('2026-1-5')).toBeNull();
    expect(parseDateOnly(20261105)).toBeNull();
  });

  it('uses the VN calendar day', () => {
    expect(formatDateOnly(vnToday(new Date('2026-11-01T16:59:00Z')))).toBe('2026-11-01');
    expect(formatDateOnly(vnToday(new Date('2026-11-01T17:30:00Z')))).toBe('2026-11-02');
  });

  it('computes rental boundaries', () => {
    expect(startOfRental(d('2026-11-05')).toISOString()).toBe('2026-11-04T17:00:00.000Z');
    expect(rentalEnd(d('2026-11-07')).toISOString()).toBe('2026-11-07T17:00:00.000Z');
    expect(inclusiveDays({ startDate: d('2026-11-05'), endDate: d('2026-11-07') })).toBe(3);
    expect(addHours(new Date('2026-11-01T00:00:00.000Z'), 5).toISOString()).toBe('2026-11-01T05:00:00.000Z');
  });

  it('computes owner response, payment and ship deadlines by hours only', () => {
    const s = DEFAULT_RENTAL_SETTINGS;
    expect(ownerResponseDue(new Date('2026-11-01T03:00:00Z'), s).toISOString()).toBe('2026-11-02T03:00:00.000Z');
    expect(paymentDue(new Date('2026-11-01T03:00:00Z'), s).toISOString()).toBe('2026-11-01T15:00:00.000Z');
    // Đơn cũ có ngày bắt đầu: hạn thanh toán bị cắt ở hết ngày bắt đầu
    expect(paymentDue(new Date('2026-11-01T10:00:00Z'), s, d('2026-11-01')).toISOString()).toBe('2026-11-01T17:00:00.000Z');
    expect(shipDue(new Date('2026-11-01T00:00:00Z'), s).toISOString()).toBe('2026-11-03T00:00:00.000Z');
    expect(returnReminderDue(d('2026-11-07'), new Date('2026-11-01T00:00:00Z'), s).toISOString()).toBe('2026-11-06T17:00:00.000Z');
    const late = new Date('2026-11-07T10:00:00Z');
    expect(returnReminderDue(d('2026-11-07'), late, s)).toEqual(late);
  });
});
