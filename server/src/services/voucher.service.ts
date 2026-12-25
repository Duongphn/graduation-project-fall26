import mongoose, { type ClientSession, Types } from 'mongoose';
import { type IVoucher, Voucher, type VoucherDoc } from '../models/voucher.model.js';
import type { RentalVoucherOptionDto } from '../types/rental-order.types.js';
import { adminAuditEntry, writeAuditLog } from '../repositories/audit-log.repository.js';
import type { AdminContext } from '../utils/admin-context.js';
import { AppError } from '../utils/app-error.js';
import { toSkipLimit } from '../utils/response.js';
import { escapeRegex } from '../utils/text.js';
import {
  type AdminVoucherListQuery,
  type CreateVoucherInput,
  type UpdateVoucherInput,
} from '../validations/voucher.validation.js';

/**
 * Thông tin đơn thuê cần để kiểm tra voucher; không có loại "đơn mua" vì voucher chỉ dành cho
 * đơn thuê. Voucher do Admin phát hành nên dùng được cho đơn thuê của mọi chủ đồ chơi.
 */
export interface RentalVoucherContext {
  /** Tiền thuê trước giảm, không gồm tiền cọc */
  rentalFee: number;
  now: Date;
}

export interface VoucherDto {
  id: string;
  code: string;
  discountType: IVoucher['discountType'];
  discountValue: number;
  minOrderValue: number;
  maxDiscount?: number | undefined;
  quantity: number;
  usedCount: number;
  remaining: number;
  validFrom: Date;
  validTo: Date;
  status: IVoucher['status'];
  createdAt: Date;
  updatedAt: Date;
}

/** MSG29 (R03 V.2): mã không tồn tại, đã tắt hoặc hết hạn */
const INVALID_VOUCHER_MESSAGE = 'Voucher không hợp lệ hoặc đã hết hạn.';

const usedUpError = () =>
  new AppError(409, 'VOUCHER_USED_UP', 'Used Up - Voucher đã hết lượt sử dụng.');

export const toVoucherDto = (v: IVoucher): VoucherDto => ({
  id: v._id.toString(),
  code: v.code,
  discountType: v.discountType,
  discountValue: v.discountValue,
  minOrderValue: v.minOrderValue ?? 0,
  maxDiscount: v.maxDiscount ?? undefined,
  quantity: v.quantity,
  usedCount: v.usedCount,
  remaining: Math.max(v.quantity - v.usedCount, 0),
  validFrom: v.validFrom,
  validTo: v.validTo,
  status: v.status,
  createdAt: v.createdAt,
  updatedAt: v.updatedAt,
});

/**
 * Số tiền giảm của voucher cho một đơn thuê (UC09). Chỉ tính trên tiền thuê và không vượt quá
 * tiền thuê, nên tiền cọc không bao giờ bị giảm. Ném AppError nếu voucher không dùng được.
 */
export function rentalVoucherDiscount(voucher: IVoucher, ctx: RentalVoucherContext): number {
  if (voucher.status === 'disabled') {
    throw new AppError(409, 'VOUCHER_DISABLED', INVALID_VOUCHER_MESSAGE);
  }
  if (voucher.status === 'used_up' || voucher.usedCount >= voucher.quantity) {
    throw usedUpError();
  }
  if (ctx.now < voucher.validFrom) {
    throw new AppError(409, 'VOUCHER_NOT_STARTED', 'Voucher chưa đến thời gian sử dụng.');
  }
  if (ctx.now > voucher.validTo) {
    throw new AppError(409, 'VOUCHER_EXPIRED', INVALID_VOUCHER_MESSAGE);
  }

  const minOrderValue = voucher.minOrderValue ?? 0;
  if (ctx.rentalFee < minOrderValue) {
    throw new AppError(
      409,
      'MIN_ORDER_VALUE_NOT_MET',
      `Tiền thuê cần đạt tối thiểu ${minOrderValue.toLocaleString('vi-VN')}đ để dùng voucher này.`,
      { minOrderValue },
    );
  }

  let raw =
    voucher.discountType === 'percentage'
      ? (ctx.rentalFee * voucher.discountValue) / 100
      : voucher.discountValue;
  if (voucher.maxDiscount !== undefined && voucher.maxDiscount !== null) {
    raw = Math.min(raw, voucher.maxDiscount);
  }
  return Math.min(Math.round(raw), ctx.rentalFee);
}

const MAX_VOUCHER_OPTIONS = 20;

/**
 * Voucher người thuê chọn được cho một đơn thuê: đang bật, trong thời hạn, còn lượt. Mỗi mục có
 * số tiền giảm cho đúng tiền thuê của đơn; voucher chưa đạt tiền thuê tối thiểu vẫn hiện (khoá)
 * kèm lý do. Giảm nhiều nhất lên trước.
 */
export async function rentalVoucherOptions(
  ctx: RentalVoucherContext,
): Promise<RentalVoucherOptionDto[]> {
  const rows = await Voucher.find({
    status: 'active',
    validFrom: { $lte: ctx.now },
    validTo: { $gte: ctx.now },
    $expr: { $lt: ['$usedCount', '$quantity'] },
  })
    .sort({ validTo: 1, _id: 1 })
    .limit(MAX_VOUCHER_OPTIONS * 2)
    .lean<IVoucher[]>();

  const options = rows.map((voucher): RentalVoucherOptionDto => {
    const base = {
      code: voucher.code,
      discountType: voucher.discountType,
      discountValue: voucher.discountValue,
      maxDiscount: voucher.maxDiscount ?? undefined,
      minOrderValue: voucher.minOrderValue ?? 0,
      remaining: Math.max(voucher.quantity - voucher.usedCount, 0),
      validTo: voucher.validTo,
    };
    try {
      return { ...base, usable: true, discountAmount: rentalVoucherDiscount(voucher, ctx) };
    } catch (err) {
      return { ...base, usable: false, discountAmount: 0, reason: (err as Error).message };
    }
  });

  return options
    .sort((a, b) => Number(b.usable) - Number(a.usable) || b.discountAmount - a.discountAmount)
    .slice(0, MAX_VOUCHER_OPTIONS);
}

/** Tìm voucher theo mã người dùng nhập (đã chuẩn hoá in hoa). */
export async function findVoucherByCode(
  code: string,
  session?: ClientSession,
): Promise<VoucherDoc> {
  const voucher = await Voucher.findOne({ code: code.trim().toUpperCase() }).session(
    session ?? null,
  );
  if (!voucher) {
    throw new AppError(404, 'VOUCHER_NOT_FOUND', INVALID_VOUCHER_MESSAGE);
  }
  return voucher;
}

/**
 * Trừ một lượt dùng trong transaction thanh toán. Điều kiện `usedCount < quantity` nằm ngay
 * trong câu update nên hai người dùng lượt cuối cùng lúc chỉ một người thành công; lượt cuối
 * chuyển voucher sang `used_up` trong cùng câu lệnh.
 */
export async function redeemVoucher(voucherId: string, session: ClientSession): Promise<void> {
  const updated = await Voucher.findOneAndUpdate(
    {
      _id: new Types.ObjectId(voucherId),
      status: 'active',
      $expr: { $lt: ['$usedCount', '$quantity'] },
    },
    [
      {
        $set: {
          usedCount: { $add: ['$usedCount', 1] },
          status: {
            $cond: [{ $gte: [{ $add: ['$usedCount', 1] }, '$quantity'] }, 'used_up', 'active'],
          },
          updatedAt: '$$NOW',
        },
      },
    ],
    { new: true, session },
  );
  if (!updated) {
    throw usedUpError();
  }
}

/**
 * Trả lại lượt dùng khi đơn đã thanh toán bị huỷ, trong cùng transaction hoàn tiền. Voucher đang
 * `used_up` mở lại `active`; voucher Admin đã tắt vẫn giữ `disabled`.
 */
export async function releaseVoucher(voucherId: string, session: ClientSession): Promise<void> {
  await Voucher.updateOne(
    { _id: new Types.ObjectId(voucherId), usedCount: { $gt: 0 } },
    [
      {
        $set: {
          usedCount: { $subtract: ['$usedCount', 1] },
          status: {
            $cond: [{ $eq: ['$status', 'used_up'] }, 'active', '$status'],
          },
          updatedAt: '$$NOW',
        },
      },
    ],
    { session },
  );
}

const notFound = () => new AppError(404, 'VOUCHER_NOT_FOUND', 'Không tìm thấy voucher.');

/**
 * Voucher có thời điểm kết thúc đã qua thì không ai dùng được (HETHAN10 từng tạo được, 201).
 * Muốn ngừng một voucher đang chạy thì tắt nó (POST /:id/disable), không lùi ngày kết thúc về quá khứ.
 */
const periodEnded = () =>
  new AppError(
    400,
    'VOUCHER_PERIOD_ENDED',
    'Thời điểm kết thúc đã qua nên voucher sẽ không dùng được. Hãy chọn ngày kết thúc từ hôm nay trở đi.',
    [{ field: 'validTo', message: 'Thời điểm kết thúc phải sau thời điểm hiện tại.' }],
  );

/** Admin phát hành và quản lý voucher cho đơn thuê (UC36); mọi thay đổi ghi nhật ký hệ thống. */
export class VoucherService {
  public constructor(private readonly now: () => Date = () => new Date()) {}

  public async list(query: AdminVoucherListQuery): Promise<{ items: VoucherDto[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (query.status) filter.status = query.status;
    if (query.q) filter.code = { $regex: escapeRegex(query.q.toUpperCase()) };
    const { skip, limit } = toSkipLimit(query);
    const [rows, total] = await Promise.all([
      Voucher.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean<IVoucher[]>(),
      Voucher.countDocuments(filter),
    ]);
    return { items: rows.map(toVoucherDto), total };
  }

  public async create(context: AdminContext, input: CreateVoucherInput): Promise<VoucherDto> {
    if (input.validTo <= this.now()) throw periodEnded();
    try {
      const voucher = await Voucher.create({
        code: input.code,
        createdBy: new Types.ObjectId(context.actor.actorId),
        discountType: input.discountType,
        discountValue: input.discountValue,
        minOrderValue: input.minOrderValue ?? 0,
        ...(input.maxDiscount !== undefined ? { maxDiscount: input.maxDiscount } : {}),
        quantity: input.quantity,
        validFrom: input.validFrom,
        validTo: input.validTo,
        status: 'active',
      });
      await this.audit(context, 'voucher.create', voucher);
      return toVoucherDto(voucher.toObject());
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        throw new AppError(409, 'VOUCHER_CODE_TAKEN', 'Mã voucher đã tồn tại, vui lòng chọn mã khác.');
      }
      throw err;
    }
  }

  public async update(
    context: AdminContext,
    voucherId: string,
    input: UpdateVoucherInput,
  ): Promise<VoucherDto> {
    const voucher = await this.load(voucherId);

    if (input.quantity !== undefined && input.quantity < voucher.usedCount) {
      throw new AppError(
        400,
        'INVALID_QUANTITY',
        `Số lượt phát hành không thể nhỏ hơn số lượt đã dùng (${voucher.usedCount}).`,
      );
    }

    const discountType = input.discountType ?? voucher.discountType;
    const discountValue = input.discountValue ?? voucher.discountValue;
    if (discountType === 'percentage' && (discountValue < 1 || discountValue > 100)) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Mức giảm theo phần trăm phải từ 1% đến 100%.');
    }
    const validFrom = input.validFrom ?? voucher.validFrom;
    const validTo = input.validTo ?? voucher.validTo;
    if (validTo <= validFrom) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Thời điểm kết thúc phải sau thời điểm bắt đầu.');
    }
    // Voucher đang còn hạn không được sửa ngày kết thúc về quá khứ. Voucher đã hết hạn thì vẫn sửa được
    // các ô khác (form gửi lại ngày kết thúc cũ); muốn dùng lại thì phải đặt ngày kết thúc mới trong tương lai.
    const now = this.now();
    if (input.validTo !== undefined && input.validTo <= now && voucher.validTo > now) {
      throw periodEnded();
    }

    voucher.discountType = discountType;
    voucher.discountValue = discountValue;
    voucher.validFrom = validFrom;
    voucher.validTo = validTo;
    if (input.minOrderValue !== undefined) voucher.minOrderValue = input.minOrderValue;
    if (input.maxDiscount === null) voucher.set('maxDiscount', undefined);
    else if (input.maxDiscount !== undefined) voucher.maxDiscount = input.maxDiscount;
    if (input.quantity !== undefined) voucher.quantity = input.quantity;

    // Admin chỉ bật/tắt; "used_up" luôn suy ra từ số lượt còn lại
    const wantsDisabled =
      input.status === 'disabled' || (input.status === undefined && voucher.status === 'disabled');
    voucher.status = wantsDisabled
      ? 'disabled'
      : voucher.usedCount >= voucher.quantity
        ? 'used_up'
        : 'active';

    await voucher.save();
    await this.audit(context, 'voucher.update', voucher);
    return toVoucherDto(voucher.toObject());
  }

  public async disable(context: AdminContext, voucherId: string): Promise<VoucherDto> {
    const voucher = await this.load(voucherId);
    voucher.status = 'disabled';
    await voucher.save();
    await this.audit(context, 'voucher.disable', voucher);
    return toVoucherDto(voucher.toObject());
  }

  private async load(voucherId: string): Promise<VoucherDoc> {
    const voucher = mongoose.Types.ObjectId.isValid(voucherId)
      ? await Voucher.findById(voucherId)
      : null;
    if (!voucher) throw notFound();
    return voucher;
  }

  private audit(context: AdminContext, action: `voucher.${string}`, voucher: VoucherDoc) {
    return writeAuditLog(
      adminAuditEntry(
        context,
        action,
        { kind: 'VOUCHER', id: voucher._id.toString() },
        { code: voucher.code, status: voucher.status },
      ),
    );
  }
}
