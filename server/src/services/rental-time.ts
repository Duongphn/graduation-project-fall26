import { type RentalPeriod, type RentalSettings } from '../types/rental-order.types.js';
import { AppError } from '../utils/app-error.js';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const VN_OFFSET_HOURS = 7;

/**
 * Parse a strict YYYY-MM-DD string into a Date at UTC midnight.
 */
export function parseDateOnly(value: unknown): Date | null {
  if (typeof value !== 'string') {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * Format a Date as YYYY-MM-DD using UTC components.
 */
export function formatDateOnly(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Calculate the Vietnam calendar date of `now` at UTC midnight.
 */
export function vnToday(now: Date): Date {
  const vnTime = new Date(now.getTime() + VN_OFFSET_HOURS * HOUR_MS);
  return new Date(Date.UTC(vnTime.getUTCFullYear(), vnTime.getUTCMonth(), vnTime.getUTCDate()));
}

/**
 * 00:00 VN time on startDate (stored as UTC midnight).
 */
export function startOfRental(startDate: Date): Date {
  return new Date(startDate.getTime() - VN_OFFSET_HOURS * HOUR_MS);
}

/**
 * 00:00 VN time on the day after endDate.
 */
export function rentalEnd(endDate: Date): Date {
  return new Date(endDate.getTime() + (24 - VN_OFFSET_HOURS) * HOUR_MS);
}

/**
 * Inclusive number of rental days: endDate - startDate + 1.
 */
export function inclusiveDays(period: RentalPeriod): number {
  const diff = Math.round((period.endDate.getTime() - period.startDate.getTime()) / DAY_MS);
  return diff + 1;
}

export function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * HOUR_MS);
}

/** The shortest rental (R03 III.2.2.1 (8): minimum 2 days). */
export const MIN_RENTAL_DAYS = 2;

/**
 * Số ngày thuê do người thuê chọn: số nguyên từ MIN_RENTAL_DAYS đến maxDays.
 */
export function assertRentalDays(days: number, settings: Pick<RentalSettings, 'maxDays'>): void {
  if (!Number.isInteger(days) || days < MIN_RENTAL_DAYS || days > settings.maxDays) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Thời gian thuê từ ${MIN_RENTAL_DAYS} đến ${settings.maxDays} ngày`,
    );
  }
}

/**
 * Kỳ thuê tính từ lúc nhận đồ: ngày nhận (giờ VN) là ngày 1, nên endDate = startDate + days − 1.
 */
export function rentalPeriodFromReceipt(receivedAt: Date, days: number): RentalPeriod {
  const startDate = vnToday(receivedAt);
  return { startDate, endDate: new Date(startDate.getTime() + (days - 1) * DAY_MS) };
}

/**
 * Đơn cũ đã có kỳ thuê từ lúc tạo thì giữ nguyên; đơn mới tính từ lúc nhận đồ.
 */
export function resolveRentalPeriod(
  existing: RentalPeriod | undefined | null,
  receivedAt: Date,
  days: number,
): RentalPeriod {
  return existing?.startDate ? existing : rentalPeriodFromReceipt(receivedAt, days);
}

/**
 * Kỳ thuê của đơn đã qua bước nhận đồ; thiếu là lỗi dữ liệu.
 */
export function requireRentalPeriod(order: { period?: RentalPeriod | null }): RentalPeriod {
  if (!order.period?.startDate || !order.period?.endDate) {
    throw new Error('Rental period missing');
  }
  return order.period;
}

/**
 * 00:00 VN time on the day after startDate. Hạn thanh toán của đơn cũ không vượt quá mốc này.
 */
export function endOfStartDay(startDate: Date): Date {
  return addHours(startOfRental(startDate), 24);
}

export function ownerResponseDue(createdAt: Date, s: RentalSettings): Date {
  return addHours(createdAt, s.ownerResponseHours);
}

/**
 * Hạn thanh toán. Chỉ đơn cũ (đã có ngày bắt đầu từ lúc tạo) mới bị cắt ở hết ngày bắt đầu.
 */
export function paymentDue(acceptedAt: Date, s: RentalSettings, legacyStartDate?: Date): Date {
  const normalDue = addHours(acceptedAt, s.paymentHours);
  if (!legacyStartDate) {
    return normalDue;
  }
  return new Date(Math.min(normalDue.getTime(), endOfStartDay(legacyStartDate).getTime()));
}

/** dd/mm/yyyy từ ngày lịch (UTC 00:00) */
export function formatVnDate(d: Date): string {
  const [y, m, day] = formatDateOnly(d).split('-');
  return `${day}/${m}/${y}`;
}

/** Số giờ trong thông báo, dấu phẩy thập phân như trang cấu hình: 24 → "24 giờ", 0.1 → "0,1 giờ" */
export function formatHours(hours: number): string {
  return `${hours.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} giờ`;
}

/** HH:mm dd/mm/yyyy theo giờ Việt Nam từ một thời điểm */
export function formatVnDateTime(d: Date): string {
  const vn = new Date(d.getTime() + VN_OFFSET_HOURS * HOUR_MS);
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mm = String(vn.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} ${formatVnDate(vn)}`;
}

/** Hạn chủ đồ gửi hàng, tính từ lúc người thuê thanh toán. */
export function shipDue(paidAt: Date, s: RentalSettings): Date {
  return addHours(paidAt, s.shipHours);
}

/**
 * Mốc nhắc quá hạn kế tiếp: `from` cộng từng bước 24h cho đến khi sau `now`,
 * để server ngừng chạy hay nhận đồ trễ không tạo ra một loạt nhắc dồn.
 */
export function nextOverdueReminder(from: Date, now: Date): Date {
  if (from.getTime() > now.getTime()) {
    return from;
  }
  const steps = Math.floor((now.getTime() - from.getTime()) / DAY_MS) + 1;
  return new Date(from.getTime() + steps * DAY_MS);
}

export function receiptDue(shippedAt: Date, s: RentalSettings): Date {
  return addHours(shippedAt, s.receiptAutoConfirmHours);
}

export function returnReminderDue(endDate: Date, now: Date, s: RentalSettings): Date {
  const reminderTime = new Date(rentalEnd(endDate).getTime() - s.returnReminderHours * HOUR_MS);
  return reminderTime.getTime() > now.getTime() ? reminderTime : now;
}

/** Từ lúc này chủ đồ được báo người thuê không trả đồ: hạn trả cộng số giờ chờ. */
export function notReturnedFrom(endDate: Date, s: RentalSettings): Date {
  return addHours(rentalEnd(endDate), s.notReturnedHours);
}

export function settlementDue(requestedAt: Date, s: RentalSettings): Date {
  return addHours(requestedAt, s.settlementHours);
}
