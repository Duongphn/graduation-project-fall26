import mongoose from 'mongoose';
import {
  rentalOrderStatuses,
  type RentalOrderStatus,
} from '../constants/rental-order-status.js';
import {
  COMPLAINT_DESCRIPTION_MAX,
  COMPLAINT_DESCRIPTION_MIN,
  MISSING_PART_MAX_LENGTH,
  MISSING_PARTS_MAX_ITEMS,
  MISSING_PARTS_REASON,
  DISPUTE_RESPONSE_MAX,
  DISPUTE_RESPONSE_MIN,
  renterComplaintReasons,
  type RenterComplaintReason,
} from '../constants/rental-complaint.js';
import { HANDOVER_MISSING_NOTE_MAX, HANDOVER_MISSING_NOTE_MIN } from '../constants/handover-check.js';
import { parseDateOnly } from '../services/rental-time.js';
import {
  STATUS_GROUP_MAP,
  type RentalStatusGroup,
  type RentalListQuery,
} from '../types/rental-order.types.js';
import { AppError } from '../utils/app-error.js';

export type { RentalListQuery } from '../types/rental-order.types.js';

export interface RentalPeriodInput {
  toyId: string;
  startDate: string;
  endDate: string;
}

export function validateRentalPeriodInput(body: unknown): RentalPeriodInput {
  if (typeof body !== 'object' || body === null) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ.');
  }

  const { toyId, startDate, endDate } = body as Record<string, unknown>;

  if (typeof toyId !== 'string' || !mongoose.Types.ObjectId.isValid(toyId)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'toyId không hợp lệ.');
  }

  if (typeof startDate !== 'string' || !parseDateOnly(startDate)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'startDate không đúng định dạng YYYY-MM-DD.');
  }

  if (typeof endDate !== 'string' || !parseDateOnly(endDate)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'endDate không đúng định dạng YYYY-MM-DD.');
  }

  return {
    toyId,
    startDate,
    endDate,
  };
}

export function validateRejectRentalInput(body: unknown): { reason: string } {
  if (typeof body !== 'object' || body === null) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ.');
  }

  const { reason } = body as Record<string, unknown>;
  if (typeof reason !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Lý do từ chối phải là chuỗi ký tự.');
  }

  const trimmed = reason.trim();
  if (trimmed.length < 5 || trimmed.length > 500) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Lý do từ chối phải từ 5 đến 500 ký tự.');
  }

  return { reason: trimmed };
}

export function validateCancelRentalInput(body: unknown): { reason: string } {
  if (typeof body !== 'object' || body === null) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ.');
  }

  const { reason } = body as Record<string, unknown>;
  if (typeof reason !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Lý do hủy phải là chuỗi ký tự.');
  }

  const trimmed = reason.trim();
  if (trimmed.length < 5 || trimmed.length > 500) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Lý do hủy phải từ 5 đến 500 ký tự.');
  }

  return { reason: trimmed };
}

export function validateRentalListQuery(
  query: unknown,
  actorRole?: string,
): RentalListQuery {
  if (typeof query !== 'object' || query === null) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Query không hợp lệ.');
  }

  const q = query as Record<string, unknown>;

  let role: 'renter' | 'owner' | 'all' = 'renter';
  if (q.role !== undefined && q.role !== '') {
    if (q.role === 'all') {
      if (actorRole?.toUpperCase() !== 'ADMIN') {
        throw new AppError(
          403,
          'FORBIDDEN_RENTAL_ACTION',
          'Chỉ quản trị viên mới có quyền xem tất cả đơn.',
        );
      }
      role = 'all';
    } else if (q.role === 'renter' || q.role === 'owner') {
      role = q.role;
    } else {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'role phải là "renter", "owner" hoặc "all".',
      );
    }
  }

  let group: RentalStatusGroup | undefined;
  if (q.group !== undefined && q.group !== '') {
    if (typeof q.group !== 'string' || !Object.hasOwn(STATUS_GROUP_MAP, q.group)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Nhóm trạng thái không hợp lệ.');
    }
    group = q.group as RentalStatusGroup;
  }

  let statusList: RentalOrderStatus[] | undefined;
  if (q.status !== undefined && q.status !== '') {
    let rawStatuses: string[] = [];
    if (typeof q.status === 'string') {
      rawStatuses = q.status
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    } else if (Array.isArray(q.status)) {
      rawStatuses = q.status
        .flatMap((s) => (typeof s === 'string' ? s.split(',') : []))
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    } else {
      throw new AppError(400, 'VALIDATION_ERROR', 'Trạng thái đơn thuê không hợp lệ.');
    }

    if (rawStatuses.length === 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Trạng thái đơn thuê không hợp lệ.');
    }

    for (const s of rawStatuses) {
      if (!rentalOrderStatuses.includes(s as RentalOrderStatus)) {
        throw new AppError(400, 'VALIDATION_ERROR', 'Trạng thái đơn thuê không hợp lệ.');
      }
    }

    statusList = Array.from(new Set(rawStatuses as RentalOrderStatus[]));
  }

  let finalStatus: RentalOrderStatus[] | undefined;
  if (statusList && group) {
    const allowed = STATUS_GROUP_MAP[group];
    const filtered = statusList.filter((s) => allowed.includes(s));
    if (filtered.length === 0) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Trạng thái và nhóm trạng thái mâu thuẫn.',
      );
    }
    finalStatus = filtered;
  } else if (statusList) {
    finalStatus = statusList;
  } else if (group) {
    finalStatus = [...STATUS_GROUP_MAP[group]];
  }

  let page = 1;
  let limit = 10;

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

  return {
    role,
    ...(finalStatus !== undefined ? { status: finalStatus } : {}),
    ...(group !== undefined ? { group } : {}),
    page,
    limit,
  };
}

export interface SettleRentalInput {
  result: 'GOOD' | 'DAMAGED';
  description?: string | undefined;
}

export function validateSettleRentalInput(body: unknown): SettleRentalInput {
  if (typeof body !== 'object' || body === null) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ.');
  }

  const { result, description } = body as Record<string, unknown>;

  if (result !== 'GOOD' && result !== 'DAMAGED') {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Kết quả quyết toán phải là "GOOD" hoặc "DAMAGED".',
    );
  }

  if (result === 'GOOD') {
    return { result };
  }

  // Kiểm tra ở đây (trước khi service upload ảnh bằng chứng) để dữ liệu sai không để lại ảnh rác
  const trimmed = typeof description === 'string' ? description.trim() : '';
  if (trimmed.length < 10 || trimmed.length > 1000) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mô tả hư hại phải có độ dài từ 10 đến 1000 ký tự.');
  }

  return { result, description: trimmed };
}

export interface HandoverCheckInput {
  complete: boolean;
  missingNote?: string;
}

/**
 * GB-41, GB-42: kết quả kiểm tra lúc bàn giao, gửi qua multipart `complete` ("true" | "false") và
 * `missingNote`. Bỏ trống `complete` thì không ghi kết quả (client cũ); "false" bắt buộc ghi thiếu gì.
 */
export function validateHandoverCheckInput(body: unknown): HandoverCheckInput | undefined {
  const { complete, missingNote } =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (complete === undefined || complete === '') return undefined;
  if (complete === true || complete === 'true') return { complete: true };
  if (complete !== false && complete !== 'false') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Vui lòng chọn đồ chơi đủ như mô tả hay có thiếu chi tiết.');
  }
  return {
    complete: false,
    missingNote: readText(
      missingNote,
      HANDOVER_MISSING_NOTE_MIN,
      HANDOVER_MISSING_NOTE_MAX,
      `Ghi rõ thiếu chi tiết gì, từ ${HANDOVER_MISSING_NOTE_MIN} đến ${HANDOVER_MISSING_NOTE_MAX} ký tự.`,
    ),
  };
}

export function validateReturnRentalInput(body: unknown): { note?: string | undefined } {
  const note = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).note : undefined;
  if (note === undefined || note === null || note === '') {
    return {};
  }
  if (typeof note !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Ghi chú phải là chuỗi ký tự.');
  }

  const trimmed = note.trim();
  if (trimmed.length > 500) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Ghi chú không được vượt quá 500 ký tự.');
  }

  return trimmed ? { note: trimmed } : {};
}

/** Chuỗi đã trim trong khoảng [min, max] ký tự, không thì báo `message` */
function readText(value: unknown, min: number, max: number, message: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length < min || trimmed.length > max) {
    throw new AppError(400, 'VALIDATION_ERROR', message);
  }
  return trimmed;
}

export interface RenterComplaintInput {
  reason: RenterComplaintReason;
  description: string;
  /** Chỉ có khi lý do là MISSING_PARTS */
  missingParts?: string[];
}

/**
 * Bộ phận bị thiếu gửi qua multipart: một chuỗi, hoặc nhiều trường `missingParts` cùng tên.
 * Bỏ dòng trống và dòng trùng (không phân biệt hoa thường); bắt buộc ít nhất một dòng.
 */
function readMissingParts(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : value === undefined ? [] : [value];
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const item of raw) {
    const part = typeof item === 'string' ? item.trim() : '';
    if (!part || seen.has(part.toLowerCase())) continue;
    if (part.length > MISSING_PART_MAX_LENGTH) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Mỗi bộ phận bị thiếu tối đa ${MISSING_PART_MAX_LENGTH} ký tự.`,
      );
    }
    seen.add(part.toLowerCase());
    parts.push(part);
  }
  if (parts.length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Vui lòng liệt kê ít nhất một bộ phận bị thiếu.');
  }
  if (parts.length > MISSING_PARTS_MAX_ITEMS) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      `Chỉ liệt kê tối đa ${MISSING_PARTS_MAX_ITEMS} bộ phận bị thiếu.`,
    );
  }
  return parts;
}

/** UC17: kiểm tra trước khi service upload ảnh bằng chứng, để dữ liệu sai không để lại ảnh rác */
export function validateRenterComplaintInput(body: unknown): RenterComplaintInput {
  const { reason, description, missingParts } =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (!(renterComplaintReasons as readonly unknown[]).includes(reason)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Vui lòng chọn lý do khiếu nại.');
  }
  return {
    reason: reason as RenterComplaintReason,
    // Lý do khác không lưu danh sách bộ phận, kể cả khi client lỡ gửi kèm
    ...(reason === MISSING_PARTS_REASON ? { missingParts: readMissingParts(missingParts) } : {}),
    description: readText(
      description,
      COMPLAINT_DESCRIPTION_MIN,
      COMPLAINT_DESCRIPTION_MAX,
      `Mô tả vấn đề phải có độ dài từ ${COMPLAINT_DESCRIPTION_MIN} đến ${COMPLAINT_DESCRIPTION_MAX} ký tự.`,
    ),
  };
}

/** UC18: lời phản hồi của bên bị khiếu nại */
export function validateDisputeResponseInput(body: unknown): { message: string } {
  const { message } =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  return {
    message: readText(
      message,
      DISPUTE_RESPONSE_MIN,
      DISPUTE_RESPONSE_MAX,
      `Phản hồi phải có độ dài từ ${DISPUTE_RESPONSE_MIN} đến ${DISPUTE_RESPONSE_MAX} ký tự.`,
    ),
  };
}
