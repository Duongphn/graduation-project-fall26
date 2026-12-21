import { walletTransactionListTypes } from '../constants/wallet-transaction.js';
import { parseDateOnly } from '../services/rental-time.js';
import { AppError } from '../utils/app-error.js';
import { MAX_PAGE_LIMIT } from './common.validation.js';
import { z } from './zod.js';

export interface AdminCreditInput {
  amount: number;
  note?: string;
}

export interface WalletPaginationQuery {
  page: number;
  limit: number;
}

export function validateAdminCreditInput(body: unknown): AdminCreditInput {
  if (typeof body !== 'object' || body === null) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ.');
  }

  const { amount, note } = body as Record<string, unknown>;

  if (
    typeof amount !== 'number' ||
    !Number.isFinite(amount) ||
    !Number.isInteger(amount) ||
    amount < 1 ||
    amount > 100_000_000
  ) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Số tiền không hợp lệ. Phải là số nguyên từ 1 đến 100,000,000 VND.',
    );
  }

  let sanitizedNote: string | undefined;
  if (note !== undefined && note !== null) {
    if (typeof note !== 'string') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Ghi chú phải là chuỗi ký tự.');
    }
    const trimmed = note.trim();
    if (trimmed.length > 200) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Ghi chú không được vượt quá 200 ký tự.');
    }
    sanitizedNote = trimmed.length > 0 ? trimmed : undefined;
  }

  return {
    amount,
    ...(sanitizedNote !== undefined ? { note: sanitizedNote } : {}),
  };
}

export function validateWalletPaginationQuery(query: unknown): WalletPaginationQuery {
  let page = 1;
  let limit = 20;

  if (typeof query === 'object' && query !== null) {
    const q = query as Record<string, unknown>;
    if (q.page !== undefined && q.page !== '') {
      const p = Number(q.page);
      if (!Number.isInteger(p) || p < 1) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Trang phải là số nguyên >= 1.');
      }
      page = p;
    }

    if (q.limit !== undefined && q.limit !== '') {
      const l = Number(q.limit);
      if (!Number.isInteger(l) || l < 1 || l > 100) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Số lượng mỗi trang phải từ 1 đến 100.');
      }
      limit = l;
    }
  }

  return { page, limit };
}

/** Date.parse rolls impossible days over (2027-02-30 -> 02/03), so the YYYY-MM-DD part must be a real calendar date. */
const DATE_PREFIX_REGEX = /^\d{4}-\d{2}-\d{2}/;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_WITHOUT_TZ_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const HAS_TIMEZONE_REGEX = /(?:Z|[+-]\d{2}:?\d{2})$/i;
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Normalizes a calendar date or ISO datetime (with or without timezone) into the start or end
 * instant of that calendar day in Viet Nam (UTC+7), so mixed formats compare consistently.
 */
function parseVietnamDateBound(value: string, end: boolean): Date | null {
  const trimmed = value.trim();
  const datePart = DATE_PREFIX_REGEX.exec(trimmed)?.[0];
  if (datePart !== undefined && parseDateOnly(datePart) === null) return null;

  if (DATE_ONLY_REGEX.test(trimmed)) {
    const utcMidnight = parseDateOnly(trimmed);
    if (!utcMidnight) return null;
    return new Date(utcMidnight.getTime() - VIETNAM_OFFSET_MS + (end ? DAY_MS - 1 : 0));
  }

  const normalized =
    DATETIME_WITHOUT_TZ_REGEX.test(trimmed) && !HAS_TIMEZONE_REGEX.test(trimmed)
      ? `${trimmed}+07:00`
      : trimmed;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return null;

  const vn = new Date(parsed.getTime() + VIETNAM_OFFSET_MS);
  const day = Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate());
  return new Date(day - VIETNAM_OFFSET_MS + (end ? DAY_MS - 1 : 0));
}

const vietnamBoundDate = (end: boolean) =>
  z
    .string()
    .trim()
    .refine((value) => parseVietnamDateBound(value, end) !== null, 'Ngày không hợp lệ.')
    .transform((value) => parseVietnamDateBound(value, end)!);

const isoStartDate = vietnamBoundDate(false);
const isoEndDate = vietnamBoundDate(true);

/**
 * GET /wallets/me/transactions, same query as the lead's API: `type` all | credit | debit,
 * `kind` = reference.kind (rental_order, payment, withdrawal…, `all` = no filter), optional date range.
 */
export const walletTransactionListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(20),
    type: z.enum(walletTransactionListTypes).optional(),
    kind: z.string().trim().min(1).max(50).optional(),
    startDate: isoStartDate.optional(),
    endDate: isoEndDate.optional(),
  })
  .refine((query) => !query.startDate || !query.endDate || query.startDate <= query.endDate, {
    message: 'Ngày bắt đầu không được sau ngày kết thúc.',
    path: ['startDate'],
  });
export type WalletTransactionListQuery = z.infer<typeof walletTransactionListQuerySchema>;

/**
 * POST /wallets/withdrawals (same body and rules as the lead's withdrawalRequestSchema). The
 * minimum and maximum amount are System Settings (UC30), checked by WithdrawalService.
 */
export const withdrawalBodySchema = z
  .object({
    amount: z
      .number({ error: 'Số tiền rút phải là số nguyên.' })
      .int('Số tiền rút phải là số nguyên.')
      .positive('Số tiền rút phải lớn hơn 0.'),
    bankInfo: z
      .object({
        bankName: z.string().trim().min(2, 'Tên ngân hàng phải có ít nhất 2 ký tự.').max(100, 'Tên ngân hàng quá dài.'),
        accountNumber: z
          .string()
          .trim()
          .regex(/^[0-9]{6,25}$/, 'Số tài khoản chỉ bao gồm số (từ 6 đến 25 chữ số).'),
        accountHolderName: z
          .string()
          .trim()
          .min(2, 'Tên chủ tài khoản phải có ít nhất 2 ký tự.')
          .max(100, 'Tên chủ tài khoản quá dài.')
          .transform((value) => value.toUpperCase()),
      })
      .strict(),
  })
  .strict();
export type WithdrawalBody = z.infer<typeof withdrawalBodySchema>;

/** GET /wallets/withdrawals: newest first, 20 per page by default (like the lead's API) */
export const withdrawalListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(20),
});
export type WithdrawalListQuery = z.infer<typeof withdrawalListQuerySchema>;

/** Statuses an Admin can filter the queue by ("all" = no filter), same as the lead's adminWithdrawalListQuerySchema */
export const adminWithdrawalStatuses = ['all', 'pending', 'approved', 'completed', 'rejected'] as const;

/** GET /wallets/admin/withdrawals */
export const adminWithdrawalListQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(MAX_PAGE_LIMIT).default(20),
    status: z.enum(adminWithdrawalStatuses).optional(),
    startDate: isoStartDate.optional(),
    endDate: isoEndDate.optional(),
  })
  .refine((query) => !query.startDate || !query.endDate || query.startDate <= query.endDate, {
    message: 'Ngày bắt đầu không được sau ngày kết thúc.',
    path: ['startDate'],
  });
export type AdminWithdrawalListQuery = z.infer<typeof adminWithdrawalListQuerySchema>;

export const withdrawalIdParamsSchema = z.object({
  id: z.string().regex(/^[a-f\d]{24}$/i, 'Mã yêu cầu rút tiền không hợp lệ.'),
});
export type WithdrawalIdParams = z.infer<typeof withdrawalIdParamsSchema>;

/**
 * PATCH /wallets/admin/withdrawals/:id/process (same body as the lead's adminProcessWithdrawalSchema):
 * completed = money transferred to the user's bank; approved means the same; rejected = refund
 * to the wallet, with a reason of 5–500 characters (the shared ReasonModal rule).
 * UC23, DEF-ST-99: completed/approved needs the bank reference of the transfer (1–50 characters).
 */
export const adminProcessWithdrawalSchema = z
  .object({
    status: z.enum(['completed', 'rejected', 'approved']),
    notes: z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự.').optional(),
    bankReference: z.string().trim().max(50, 'Mã giao dịch tối đa 50 ký tự.').optional(),
  })
  .strict()
  .refine((body) => body.status === 'rejected' || (body.bankReference?.length ?? 0) >= 1, {
    message: 'Vui lòng nhập mã giao dịch ngân hàng sau khi chuyển khoản.',
    path: ['bankReference'],
  })
  .refine((body) => body.status !== 'rejected' || (body.notes?.length ?? 0) >= 5, {
    message: 'Vui lòng nhập lý do từ chối (tối thiểu 5 ký tự).',
    path: ['notes'],
  });
export type AdminProcessWithdrawalBody = z.infer<typeof adminProcessWithdrawalSchema>;
