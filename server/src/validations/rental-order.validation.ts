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
  NOT_RETURNED_DESCRIPTION_MAX,
  NOT_RETURNED_DESCRIPTION_MIN,
  DISPUTE_RESPONSE_MAX,
  DISPUTE_RESPONSE_MIN,
  renterComplaintReasons,
  type RenterComplaintReason,
} from '../constants/rental-complaint.js';
import { HANDOVER_MISSING_NOTE_MAX, HANDOVER_MISSING_NOTE_MIN } from '../constants/handover-check.js';
import {
  STATUS_GROUP_MAP,
  type RentalStatusGroup,
  type RentalListQuery,
} from '../types/rental-order.types.js';
import { rentalHandoverMethods, type RentalHandoverMethod } from '../models/rental-order.model.js';
import { AppError } from '../utils/app-error.js';

export type { RentalListQuery } from '../types/rental-order.types.js';

export interface RentalDaysInput {
  toyId: string;
  days: number;
}

export function validateRentalDaysInput(body: unknown): RentalDaysInput {
  if (typeof body !== 'object' || body === null) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ.');
  }

  const { toyId, days } = body as Record<string, unknown>;

  if (typeof toyId !== 'string' || !mongoose.Types.ObjectId.isValid(toyId)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'toyId không hợp lệ.');
  }

  if (typeof days !== 'number' || !Number.isInteger(days)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'days phải là số nguyên.');
  }

  return { toyId, days };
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
  /** GB-41: chủ đồ trả lời "Đủ như mô tả" hay "Có thiếu chi tiết" khi nhận lại đồ; thiếu thì kèm tên bộ phận */
  check?: HandoverCheckInput | undefined;
}

/** Thiếu chi tiết là khiếu nại (GB-42), nên không quyết toán "Còn tốt" được */
export const SETTLE_MISSING_NEEDS_DISPUTE_MESSAGE =
  'Đồ chơi thiếu chi tiết thì chọn "Có hư hỏng hoặc thiếu" để giữ cọc và mở khiếu nại.';

export function validateSettleRentalInput(body: unknown): SettleRentalInput {
  if (typeof body !== 'object' || body === null) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ.');
  }

  const { result, description, missingParts } = body as Record<string, unknown>;

  if (result !== 'GOOD' && result !== 'DAMAGED') {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Kết quả quyết toán phải là "GOOD" hoặc "DAMAGED".',
    );
  }

  // Bỏ trống `complete` thì không ghi câu trả lời (client cũ), như các lần bàn giao khác
  const answer = validateHandoverCheckInput(body);
  if (result === 'GOOD' && answer && !answer.complete) {
    throw new AppError(400, 'VALIDATION_ERROR', SETTLE_MISSING_NEEDS_DISPUTE_MESSAGE, {
      field: 'complete',
    });
  }
  const check: HandoverCheckInput | undefined =
    answer && !answer.complete
      ? { ...answer, missingParts: readMissingParts(missingParts) }
      : answer;

  if (result === 'GOOD') {
    return { result, ...(check ? { check } : {}) };
  }

  // Kiểm tra ở đây (trước khi service upload ảnh bằng chứng) để dữ liệu sai không để lại ảnh rác
  const trimmed = typeof description === 'string' ? description.trim() : '';
  if (trimmed.length < 10 || trimmed.length > 1000) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Mô tả hư hại phải có độ dài từ 10 đến 1000 ký tự.');
  }

  return { result, description: trimmed, ...(check ? { check } : {}) };
}

export interface HandoverCheckInput {
  complete: boolean;
  missingNote?: string;
  /** Chỉ ở lần chủ đồ nhận lại đồ (settle) khi báo thiếu: tên từng bộ phận thiếu (GB-42) */
  missingParts?: string[];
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

export interface HandoverMethodInput {
  method: RentalHandoverMethod;
  carrierName?: string;
  trackingCode?: string;
}

export const CARRIER_NAME_MAX = 100;
export const TRACKING_CODE_MAX = 50;

/**
 * R03 III.4.1.2 (8): cách giao hai bên đã thống nhất. Bỏ trống `method` thì không ghi (client cũ).
 * Đơn vị vận chuyển và mã vận đơn không bắt buộc, vì ToyFlow không nối với hãng vận chuyển (LI-05).
 */
export function validateHandoverMethodInput(body: unknown): HandoverMethodInput | undefined {
  const { method, carrierName, trackingCode } =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (method === undefined || method === '') return undefined;
  if (!(rentalHandoverMethods as readonly unknown[]).includes(method)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Vui lòng chọn cách giao đồ chơi.', { field: 'method' });
  }
  if (method === 'LOCAL_PICKUP') return { method };
  const carrier = readOptionalText(
    carrierName,
    CARRIER_NAME_MAX,
    `Đơn vị vận chuyển tối đa ${CARRIER_NAME_MAX} ký tự.`,
  );
  const tracking = readOptionalText(
    trackingCode,
    TRACKING_CODE_MAX,
    `Mã vận đơn tối đa ${TRACKING_CODE_MAX} ký tự.`,
  );
  return {
    method: 'DELIVERY',
    ...(carrier ? { carrierName: carrier } : {}),
    ...(tracking ? { trackingCode: tracking } : {}),
  };
}

function readOptionalText(value: unknown, max: number, message: string): string {
  if (value === undefined || value === null) return '';
  const trimmed = typeof value === 'string' ? value.trim() : undefined;
  if (trimmed === undefined || trimmed.length > max) {
    throw new AppError(400, 'VALIDATION_ERROR', message);
  }
  return trimmed;
}

/** Người thuê chọn địa chỉ nhận đồ trong sổ địa chỉ của mình */
export function validateRentalDeliveryInput(body: unknown): { addressId: string } {
  const { addressId } =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  if (typeof addressId !== 'string' || !/^[a-f\d]{24}$/i.test(addressId)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Vui lòng chọn địa chỉ nhận đồ.', { field: 'addressId' });
  }
  return { addressId };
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

/** Chủ đồ báo không trả đồ: mô tả việc đã liên hệ người thuê ra sao */
export function validateNotReturnedInput(body: unknown): { description: string } {
  const { description } =
    typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  return {
    description: readText(
      description,
      NOT_RETURNED_DESCRIPTION_MIN,
      NOT_RETURNED_DESCRIPTION_MAX,
      `Mô tả phải có độ dài từ ${NOT_RETURNED_DESCRIPTION_MIN} đến ${NOT_RETURNED_DESCRIPTION_MAX} ký tự.`,
    ),
  };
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
