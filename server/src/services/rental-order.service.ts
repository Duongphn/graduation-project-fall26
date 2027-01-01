import mongoose, { type ClientSession, type HydratedDocument, Types } from 'mongoose';
import {
  SYSTEM_ACTOR_ID,
  type RentalOrderStatus,
  type RentalTimerKind,
} from '../constants/rental-order-status.js';
import { NOT_RETURNED_REASON } from '../constants/rental-complaint.js';
import { type ToyImage } from '../interfaces/toy-listing.ports.js';
import { type LedgerEntry } from '../interfaces/wallet.ports.js';
import { type RentalDelivery, type RentalOrderDoc } from '../models/rental-order.model.js';
import { type IToy } from '../models/toy.model.js';
import { withTransaction } from '../repositories/transaction.js';
import {
  addHours,
  assertRentalDays,
  formatHours,
  notReturnedFrom,
  ownerResponseDue,
  paymentDue,
  receiptDue,
  requireRentalPeriod,
  resolveRentalPeriod,
  returnReminderDue,
  settlementDue,
  formatVnDate,
  formatVnDateTime,
  shipDue,
} from './rental-time.js';
import {
  toRentalOrderDetailDto,
  toRentalOrderItemDto,
  toRentalOrderDto,
} from './rental-order.mapper.js';
import { computeFinancialBreakdown } from './rental-financial-breakdown.js';
import { notificationLinks } from './notification.links.js';
import { computeLateFee, pricingWithVoucher, quotePricing } from './rental-pricing.js';
import {
  findVoucherByCode,
  redeemVoucher,
  releaseVoucher,
  rentalVoucherDiscount,
  rentalVoucherOptions,
} from './voucher.service.js';
import { rentalPolicyOf, withOrderPolicy } from './rental-policy.js';
import {
  type RentalHistoryEntryDto,
  type RentalOrderDetailDto,
  type RentalOrderDto,
  type RentalOrderItemDto,
  type RentalPartyProfileDto,
  type RentalPricing,
  type RentalQuoteDto,
  type RentalVoucherOptionDto,
  type RentalVoucherPreviewDto,
  type RentalSettings,
  type RentalTimelineActorDto,
  type RentalTimelineEntryDto,
  type RentalToySummaryDto,
} from '../types/rental-order.types.js';
import { type RequestActor } from '../types/request-actor.js';
import {
  type RentalListQuery,
  type RentalDaysInput,
  type SettleRentalInput,
  validateDisputeResponseInput,
  validateHandoverCheckInput,
  validateHandoverMethodInput,
  validateNotReturnedInput,
  validateRenterComplaintInput,
  type HandoverCheckInput,
} from '../validations/rental-order.validation.js';
import { AppError } from '../utils/app-error.js';
import {
  findPartAlreadyReportedMissing,
  partAlreadyReportedMessage,
  type EarlierHandover,
} from './handover-check.rules.js';
import { validateToyImage } from '../utils/image-validation.js';
import { slugify } from '../utils/slug.js';
import { type RentalCancelActor } from '../types/order-cancel.types.js';
import { decideRentalCancel } from './rental-cancel-policy.js';
import { RentalOrderCore } from './rental-order-core.js';
import { isTrustBlocked } from './trust-review.rules.js';
import { disputeEvidencePhotos } from './rental-dispute.service.js';
import { type IDispute } from '../models/dispute.model.js';
import { type PartyDisputeDto } from '../types/rental-dispute.types.js';
import { recordTrustBlock } from './trust-review.service.js';

export type { RentalOrderServiceDeps, TransitionParams } from './rental-order-core.js';

interface RentEligibility {
  toy: HydratedDocument<IToy>;
  settings: RentalSettings;
  days: number;
  now: Date;
}

const toRentalDelivery = (address: RentalDelivery): RentalDelivery => ({
  recipientName: address.recipientName,
  phone: address.phone,
  province: address.province,
  ward: address.ward,
  street: address.street,
});

/** Câu thêm vào thông báo khi lần bàn giao báo thiếu chi tiết (GB-42) */
const missingNotice = (check: HandoverCheckInput | undefined, who: string) =>
  check && !check.complete ? ` ${who} thiếu chi tiết: ${check.missingNote}.` : '';

/** GB-42: 400 PART_ALREADY_REPORTED_MISSING khi một bộ phận đã được ghi thiếu ở lần bàn giao trước */
const assertPartsNotReportedBefore = (parts: readonly string[], earlier: readonly EarlierHandover[]) => {
  const found = findPartAlreadyReportedMissing(parts, earlier);
  if (found) {
    throw new AppError(400, 'PART_ALREADY_REPORTED_MISSING', partAlreadyReportedMessage(found), {
      field: 'missingParts',
      part: found.part,
      step: found.step,
    });
  }
};

/** Hành động do Renter/Owner gọi qua API (UC06–UC11). */
export class RentalOrderService extends RentalOrderCore {
  /** Như notifyParty: lỗi thông báo không được làm hỏng hành động đã commit. */
  private async notifyAdmins(title: string, body: string, link?: string): Promise<void> {
    try {
      const admins = await this.userModel.find({ role: 'ADMIN' }).select('_id').lean();
      await Promise.all(
        admins.map((admin) =>
          this.notifier
            .notify({ userId: admin._id.toString(), title, body, ...(link ? { link } : {}) })
            .catch(() => {}),
        ),
      );
    } catch {
      // Swallows error
    }
  }

  public async loadForParty(
    actor: RequestActor,
    orderId: string,
    role: 'renter' | 'owner' | 'any',
  ): Promise<RentalOrderDoc> {
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      throw new AppError(404, 'RENTAL_NOT_FOUND', 'Không tìm thấy đơn thuê.');
    }

    const order = await this.rentalOrderModel.findById(orderId);
    if (!order) {
      throw new AppError(404, 'RENTAL_NOT_FOUND', 'Không tìm thấy đơn thuê.');
    }

    const isRenter = order.renterId.toString() === actor.userId;
    const isOwner = order.ownerId.toString() === actor.userId;
    const isAdmin = actor.actorType === 'ADMIN';

    if (role === 'any') {
      if (!isRenter && !isOwner && !isAdmin) {
        throw new AppError(404, 'RENTAL_NOT_FOUND', 'Không tìm thấy đơn thuê.');
      }
      return order;
    }

    if (!isRenter && !isOwner) {
      throw new AppError(404, 'RENTAL_NOT_FOUND', 'Không tìm thấy đơn thuê.');
    }

    if (role === 'renter' && !isRenter) {
      throw new AppError(
        403,
        'FORBIDDEN_RENTAL_ACTION',
        'Chỉ người thuê mới có quyền thực hiện hành động này.',
      );
    }

    if (role === 'owner' && !isOwner) {
      throw new AppError(
        403,
        'FORBIDDEN_RENTAL_ACTION',
        'Chỉ chủ đồ chơi mới có quyền thực hiện hành động này.',
      );
    }

    return order;
  }

  /**
   * Kiểm tra UC06 bước 1–5 theo đúng thứ tự của spec; user, toy và settings được đọc song song.
   */
  private async assertCanRent(
    actor: RequestActor,
    input: RentalDaysInput,
  ): Promise<RentEligibility> {
    const toyIdValid = mongoose.Types.ObjectId.isValid(input.toyId);
    const [user, toy, settings] = await Promise.all([
      this.userModel.findById(actor.userId).select('verificationStatus trust').lean(),
      toyIdValid ? this.toyModel.findById(input.toyId) : Promise.resolve(null),
      this.settings.getRentalSettings(),
    ]);

    if (!user || user.verificationStatus !== 'verified') {
      throw new AppError(403, 'USER_NOT_VERIFIED', 'Tài khoản chưa được xác thực danh tính.');
    }

    if (!toy || toy.status !== 'active' || toy.listingType !== 'rent') {
      throw new AppError(404, 'TOY_NOT_FOUND', 'Đồ chơi không tồn tại hoặc không khả dụng.');
    }

    if (toy.ownerId.toString() === actor.userId) {
      throw new AppError(403, 'CANNOT_RENT_OWN_LISTING', 'Không thể thuê đồ chơi của chính mình.');
    }

    // GB-29: chỉ chặn khi điểm dưới ngưỡng VÀ tiền cọc trên mức Admin đặt (MSG28), trừ khi Admin
    // đã gỡ chặn; lượt bị chặn được ghi lại cho Admin xem xét (UC29, FE-09)
    if (isTrustBlocked(user.trust, toy.depositPrice ?? 0, settings)) {
      await recordTrustBlock({
        userId: actor.userId,
        trust: user.trust,
        toy,
        settings,
        now: this.clock.now(),
      });
      throw new AppError(
        403,
        'RENTER_RESTRICTED',
        'Điểm tin cậy của bạn quá thấp để thuê đồ chơi này.',
      );
    }

    assertRentalDays(input.days, settings);

    return { toy, settings, days: input.days, now: this.clock.now() };
  }

  public async quote(actor: RequestActor, input: RentalDaysInput): Promise<RentalQuoteDto> {
    const { toy, settings, days } = await this.assertCanRent(actor, input);

    const occupied = await this.repository.hasActiveOrder(toy._id.toString());
    const pricing = quotePricing(toy, days, settings);

    return { available: !occupied, pricing };
  }

  public async create(actor: RequestActor, input: RentalDaysInput): Promise<RentalOrderDto> {
    const { toy, settings, days, now } = await this.assertCanRent(actor, input);
    const delivery = await this.defaultDelivery(actor.userId);

    const orderDoc = await withTransaction(async (session) => {
      // Ghi vào món để hai yêu cầu cùng lúc xung đột ghi và được tuần tự hoá
      await this.toyModel.updateOne({ _id: toy._id }, { $inc: { bookingVersion: 1 } }, { session });

      if (await this.repository.hasActiveOrder(toy._id.toString(), session)) {
        throw new AppError(
          409,
          'TOY_CURRENTLY_RENTED',
          'Đồ chơi đang được thuê, vui lòng quay lại sau.',
        );
      }

      const pricing = quotePricing(toy, days, settings);
      const dueAt = ownerResponseDue(now, settings);
      const code = this.repository.generateCode(now);

      const [order] = await this.rentalOrderModel.create(
        [
          {
            code,
            renterId: new Types.ObjectId(actor.userId),
            ownerId: toy.ownerId,
            toyId: toy._id,
            pricing,
            // GB-38: later steps use the time limits in force when the request was created
            policy: rentalPolicyOf(settings),
            ...(delivery ? { delivery } : {}),
            status: 'PENDING',
            timer: { kind: 'OWNER_RESPONSE', dueAt },
          },
        ],
        { session },
      );

      if (!order) {
        throw new Error('Failed to create rental order');
      }

      await this.orderStatusHistoryModel.create(
        [
          {
            orderType: 'RENTAL',
            orderId: order._id,
            newStatus: 'PENDING',
            changedBy: new Types.ObjectId(actor.userId),
            notes: 'Tạo yêu cầu thuê',
          },
        ],
        { session },
      );

      return order;
    });

    await this.notifyParty(
      orderDoc,
      'owner',
      'Yêu cầu thuê mới',
      `Bạn nhận được yêu cầu thuê mới cho đồ chơi ${toy.title}.`,
    );

    return toRentalOrderDto(orderDoc);
  }

  /** Bản chụp địa chỉ mặc định của người thuê; chưa có địa chỉ thì để trống, bổ sung sau trên trang đơn */
  private async defaultDelivery(userId: string): Promise<RentalDelivery | undefined> {
    const address = await this.addressModel
      .findOne({ userId: new Types.ObjectId(userId), status: 'active' })
      .sort({ isDefault: -1, createdAt: 1, _id: 1 })
      .lean();
    return address ? toRentalDelivery(address) : undefined;
  }

  /** Người thuê đổi địa chỉ nhận đồ của riêng đơn này, trước khi chủ đồ giao (địa chỉ mặc định giữ nguyên). */
  public async updateDelivery(
    actor: RequestActor,
    orderId: string,
    addressId: string,
  ): Promise<RentalOrderDto> {
    const order = await this.loadForParty(actor, orderId, 'renter');
    const address = await this.addressModel
      .findOne({ _id: addressId, userId: new Types.ObjectId(actor.userId), status: 'active' })
      .lean();
    if (!address) {
      throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Không tìm thấy địa chỉ trong sổ địa chỉ của bạn.');
    }

    // Điều kiện trạng thái nằm trong câu update: chủ đồ vừa xác nhận giao thì không đổi được nữa
    const updated = await this.rentalOrderModel.findOneAndUpdate(
      { _id: order._id, status: { $in: ['PENDING', 'ACCEPTED', 'PAID'] } },
      { $set: { delivery: toRentalDelivery(address) } },
      { new: true },
    );
    if (!updated) {
      throw new AppError(
        409,
        'INVALID_RENTAL_TRANSITION',
        'Chủ đồ đã giao hoặc đơn đã kết thúc nên không đổi được địa chỉ nhận đồ.',
      );
    }

    if (updated.status !== 'PENDING') {
      await this.notifyParty(
        updated,
        'owner',
        'Người thuê đổi địa chỉ nhận đồ',
        `Người thuê đã cập nhật địa chỉ nhận đồ của đơn ${updated.code}. Vui lòng xem lại trước khi giao.`,
      );
    }

    return toRentalOrderDto(updated);
  }

  public async accept(actor: RequestActor, orderId: string): Promise<RentalOrderDto> {
    const order = await this.loadForParty(actor, orderId, 'owner');
    this.assertStatus(order, 'PENDING');
    const now = this.clock.now();
    this.assertBeforeDeadline(order, 'OWNER_RESPONSE', now);

    const settings = withOrderPolicy(await this.settings.getRentalSettings(), order.policy);
    const dueAt = paymentDue(now, settings, order.period?.startDate);

    const updated = await this.transition({
      orderId,
      from: 'PENDING',
      to: 'ACCEPTED',
      changedBy: actor.userId,
      filter: this.beforeDeadline('OWNER_RESPONSE', now),
      set: {
        timer: {
          kind: 'PAYMENT',
          dueAt,
        },
      },
      note: 'Chủ đồ chơi chấp nhận yêu cầu thuê',
    });

    await this.notifyParty(
      updated,
      'renter',
      'Yêu cầu thuê đã được chấp nhận',
      `Đơn thuê ${updated.code} của bạn đã được chấp nhận. Vui lòng thanh toán trong thời hạn.`,
    );

    return toRentalOrderDto(updated);
  }

  public async reject(
    actor: RequestActor,
    orderId: string,
    reason: string,
  ): Promise<RentalOrderDto> {
    await this.loadForParty(actor, orderId, 'owner');

    const updated = await this.transition({
      orderId,
      from: 'PENDING',
      to: 'REJECTED',
      changedBy: actor.userId,
      set: {
        rejectionReason: reason,
      },
      note: reason,
    });

    await this.notifyParty(
      updated,
      'renter',
      'Yêu cầu thuê bị từ chối',
      // Test prod 11/12: yêu cầu chưa thanh toán nên không có tiền nào bị trừ
      `Chủ đồ chơi đã từ chối yêu cầu thuê: ${reason.replace(/[.!?…]+$/u, '')}. Bạn không bị trừ tiền trong ví.`,
    );

    return toRentalOrderDto(updated);
  }

  /** UC14: Renter/Owner hủy đơn theo chính sách trạng thái; đơn PAID được hoàn tiền từ escrow. */
  public async cancel(
    actor: RequestActor,
    orderId: string,
    reason: string,
  ): Promise<RentalOrderDto> {
    const order = await this.loadForParty(actor, orderId, 'any');
    const by: RentalCancelActor = order.renterId.toString() === actor.userId ? 'RENTER' : 'OWNER';
    const now = this.clock.now();
    const decision = decideRentalCancel(order, by, now, await this.settings.getRentalSettings());
    if (!decision.allowed) {
      throw new AppError(409, decision.code, decision.message);
    }

    const isPaid = order.status === 'PAID';
    const refundEntries = isPaid ? await this.cancelRefundEntries(order, decision) : [];

    const updated = await this.transition({
      orderId,
      from: order.status,
      to: 'CANCELLED',
      changedBy: actor.userId,
      note: `cancel:${by}: ${reason}`,
      set: {
        cancellation: {
          by,
          userId: new Types.ObjectId(actor.userId),
          reason,
          fee: decision.fee,
          cancelledAt: now,
        },
      },
      ...(isPaid
        ? {
            inTransaction: async (doc: RentalOrderDoc, session: ClientSession) => {
              await this.ledger.post(
                `rental:${orderId}:cancel`,
                { kind: 'rental_order', id: orderId },
                refundEntries,
                session,
                'Hoàn tiền hủy đơn thuê',
              );
              // Huỷ đơn đã thanh toán thì người thuê được trả lại lượt voucher (UC09)
              const voucherId = doc.pricing.voucher?.voucherId;
              if (voucherId) {
                await releaseVoucher(voucherId, session);
              }
            },
          }
        : {}),
    });

    const actorLabel = by === 'RENTER' ? 'Người thuê' : 'Chủ đồ chơi';
    const moneyNotice = isPaid
      ? `. Hoàn ${decision.refund.toLocaleString('vi-VN')}đ, phí hủy ${decision.fee.toLocaleString('vi-VN')}đ.`
      : '.';
    const title = 'Đơn thuê đã bị hủy';
    const body = `${actorLabel} đã hủy đơn thuê: ${reason}${moneyNotice}`;

    await Promise.all([
      this.notifyParty(updated, 'renter', title, body),
      this.notifyParty(updated, 'owner', title, body),
    ]);

    return toRentalOrderDto(updated);
  }

  /**
   * Bút toán hủy đơn PAID: escrow −(R+D); renter +refund; owner +fee (bỏ dòng 0 đồng).
   * Tạo ví trước khi mở transaction, giống pay.
   */
  private async cancelRefundEntries(
    order: RentalOrderDoc,
    split: { fee: number; refund: number },
  ): Promise<LedgerEntry[]> {
    const [escrowWallet, renterWallet, ownerWallet] = await Promise.all([
      this.ledger.getOrCreateSystemWallet('escrow'),
      this.ledger.getOrCreateUserWallet(order.renterId.toString()),
      split.fee > 0 ? this.ledger.getOrCreateUserWallet(order.ownerId.toString()) : undefined,
    ]);

    return [
      { walletId: escrowWallet.id, amount: -order.pricing.totalPayable },
      { walletId: renterWallet.id, amount: split.refund },
      ...(ownerWallet ? [{ walletId: ownerWallet.id, amount: split.fee, description: 'Phí hủy đơn thuê nhận được' }] : []),
    ].filter((entry) => entry.amount !== 0);
  }

  public async get(actor: RequestActor, orderId: string): Promise<RentalOrderDetailDto> {
    const order = await this.loadForParty(actor, orderId, 'any');

    const isAdmin = actor.actorType === 'ADMIN';
    const isRenter = order.renterId.toString() === actor.userId;

    let effectiveRole: 'renter' | 'owner' | 'admin';
    if (isAdmin) {
      effectiveRole = 'admin';
    } else if (isRenter) {
      effectiveRole = 'renter';
    } else {
      effectiveRole = 'owner';
    }

    const [toyDoc, renterUser, ownerUser, historyRows] = await Promise.all([
      this.toyModel.findById(order.toyId).lean(),
      this.userModel.findById(order.renterId).lean(),
      this.userModel.findById(order.ownerId).lean(),
      this.orderStatusHistoryModel
        .find({ orderType: 'RENTAL', orderId: order._id })
        .sort({ occurredAt: 1, _id: 1 })
        .lean(),
    ]);

    let toyDto: RentalToySummaryDto | undefined;
    if (toyDoc) {
      const images = (toyDoc.images ?? []) as ToyImage[];
      toyDto = {
        id: toyDoc._id.toString(),
        name: toyDoc.title,
        slug: (toyDoc as { slug?: string }).slug || slugify(toyDoc.title, { fallback: 'toy' }),
        primaryImage: images[0]?.url,
        images,
        dailyRate: toyDoc.priceOrRate,
        depositAmount: toyDoc.depositPrice ?? 0,
      };
    }

    let renterDto: RentalPartyProfileDto | undefined;
    if (renterUser) {
      renterDto = {
        id: renterUser._id.toString(),
        fullName: renterUser.fullName,
        avatar: renterUser.avatar ?? undefined,
        trustScore: renterUser.trust?.score ?? undefined,
        verified: renterUser.verificationStatus === 'verified',
        role: 'renter',
      };
    }

    let ownerDto: RentalPartyProfileDto | undefined;
    if (ownerUser) {
      ownerDto = {
        id: ownerUser._id.toString(),
        fullName: ownerUser.fullName,
        avatar: ownerUser.avatar ?? undefined,
        trustScore: ownerUser.trust?.score ?? undefined,
        verified: ownerUser.verificationStatus === 'verified',
        role: 'owner',
      };
    }

    const otherUserIds = new Set<string>();
    for (const row of historyRows) {
      const changedByStr = row.changedBy.toString();
      if (
        changedByStr !== SYSTEM_ACTOR_ID &&
        changedByStr !== order.renterId.toString() &&
        changedByStr !== order.ownerId.toString()
      ) {
        otherUserIds.add(changedByStr);
      }
    }

    const otherUserMap = new Map<string, { _id: Types.ObjectId; fullName: string; role?: string }>();
    if (otherUserIds.size > 0) {
      const users = await this.userModel
        .find({ _id: { $in: Array.from(otherUserIds).map((id) => new Types.ObjectId(id)) } })
        .select('fullName role')
        .lean();
      for (const u of users) {
        otherUserMap.set(u._id.toString(), { _id: u._id, fullName: u.fullName, role: u.role });
      }
    }

    const timeline: RentalTimelineEntryDto[] = historyRows.map((r) => {
      const changedByStr = r.changedBy.toString();
      let actorDto: RentalTimelineActorDto;

      if (changedByStr === SYSTEM_ACTOR_ID) {
        actorDto = {
          id: null,
          name: 'Hệ thống',
          role: 'system',
          isSystem: true,
        };
      } else if (changedByStr === order.renterId.toString()) {
        actorDto = {
          id: renterUser?._id.toString() ?? changedByStr,
          name: renterUser?.fullName ?? 'Người thuê',
          role: 'renter',
          isSystem: false,
        };
      } else if (changedByStr === order.ownerId.toString()) {
        actorDto = {
          id: ownerUser?._id.toString() ?? changedByStr,
          name: ownerUser?.fullName ?? 'Chủ đồ chơi',
          role: 'owner',
          isSystem: false,
        };
      } else {
        const u = otherUserMap.get(changedByStr);
        const uRole =
          u?.role?.toLowerCase() === 'admin' ? 'admin' : (u?.role?.toLowerCase() || 'user');
        actorDto = {
          id: u?._id.toString() ?? changedByStr,
          name: u?.fullName ?? 'Quản trị viên',
          role: uRole,
          isSystem: false,
        };
      }

      return {
        oldStatus: (r.oldStatus as RentalOrderStatus) ?? null,
        newStatus: r.newStatus as RentalOrderStatus,
        changedBy: actorDto,
        notes: r.notes ?? undefined,
        occurredAt: r.occurredAt,
      };
    });

    // A cancelled order that went through PAID was refunded: the breakdown shows the refund and fee
    const wasPaid = historyRows.some((row) => row.newStatus === 'PAID');
    const financialBreakdown = computeFinancialBreakdown(
      order,
      effectiveRole,
      wasPaid ? { wasPaid } : {},
    );

    // GB-38: hạn khiếu nại theo số giờ của chính đơn này, cùng cách tính với openComplaint
    const receivedAt = order.rentalStartedAt ?? order.handover?.receivedAt;
    const s = withOrderPolicy(await this.settings.getRentalSettings(), order.policy);
    const complaintDueAt = receivedAt ? addHours(receivedAt, s.renterComplaintHours) : undefined;

    return toRentalOrderDetailDto(order, {
      complaintDueAt,
      notReturnedFrom:
        order.status === 'IN_USE' && order.period?.endDate
          ? notReturnedFrom(order.period.endDate, s)
          : undefined,
      toy: toyDto,
      renter: renterDto,
      owner: ownerDto,
      timeline,
      financialBreakdown,
      viewerRole: effectiveRole,
    });
  }

  public async list(
    actor: RequestActor,
    query: RentalListQuery,
  ): Promise<{ items: RentalOrderItemDto[]; total: number; page: number; limit: number }> {
    const role = query.role ?? 'renter';
    const page = query.page ?? 1;
    const limit = query.limit ?? 10;

    const { items, total } = await this.repository.listForParty(
      actor.userId,
      role,
      query.status,
      page,
      limit,
    );

    return {
      items: items.map((doc) => toRentalOrderItemDto(doc, role)),
      total,
      page,
      limit,
    };
  }

  /**
   * Giá của đơn sau khi áp voucher, chưa trừ lượt. Voucher chỉ tồn tại ở luồng đơn thuê
   * (đơn mua không nhận voucher), chỉ giảm tiền thuê và không giảm tiền cọc.
   */
  private async voucherPricing(
    order: RentalOrderDoc,
    voucherCode: string,
    now: Date,
  ): Promise<RentalPricing> {
    const voucher = await findVoucherByCode(voucherCode);
    const pricing = order.toObject().pricing;
    const discountAmount = rentalVoucherDiscount(voucher, {
      rentalFee: pricing.rentalFee,
      now,
    });
    return pricingWithVoucher(pricing, {
      voucherId: voucher._id.toString(),
      code: voucher.code,
      discountAmount,
    });
  }

  /** Xem trước số tiền sau khi nhập voucher ở màn thanh toán; không trừ lượt dùng. */
  /** UC09: voucher người thuê chọn được khi thanh toán đơn đang chờ thanh toán. */
  public async voucherOptions(actor: RequestActor, orderId: string): Promise<RentalVoucherOptionDto[]> {
    const order = await this.loadForParty(actor, orderId, 'renter');
    this.assertStatus(order, 'ACCEPTED');
    return rentalVoucherOptions({ rentalFee: order.pricing.rentalFee, now: this.clock.now() });
  }

  public async previewVoucher(
    actor: RequestActor,
    orderId: string,
    voucherCode: string,
  ): Promise<RentalVoucherPreviewDto> {
    const order = await this.loadForParty(actor, orderId, 'renter');
    this.assertStatus(order, 'ACCEPTED');
    const pricing = await this.voucherPricing(order, voucherCode, this.clock.now());
    const voucher = pricing.voucher!;

    return {
      code: voucher.code,
      rentalFee: pricing.rentalFee,
      discountAmount: voucher.discountAmount,
      rentalFeeAfterDiscount: pricing.rentalFee - voucher.discountAmount,
      depositAmount: pricing.depositAmount,
      totalPayable: pricing.totalPayable,
    };
  }

  /**
   * UC08/UC09: trả tiền thuê + cọc từ ví vào escrow. Có voucher thì giá mới, lượt dùng voucher
   * và bút toán nằm chung một transaction: ví không đủ tiền hay voucher vừa hết lượt thì không
   * có gì thay đổi.
   */
  public async pay(
    actor: RequestActor,
    orderId: string,
    voucherCode?: string,
  ): Promise<RentalOrderDto> {
    const loaded = await this.loadForParty(actor, orderId, 'renter');

    // Tạo ví trước khi mở transaction: lỗi trùng khoá khi upsert trong transaction sẽ huỷ cả transaction
    const [renterWallet, escrowWallet] = await Promise.all([
      this.ledger.getOrCreateUserWallet(actor.userId),
      this.ledger.getOrCreateSystemWallet('escrow'),
    ]);

    const now = this.clock.now();
    const payPolicy = withOrderPolicy(await this.settings.getRentalSettings(), loaded.policy);
    const discounted = voucherCode ? await this.voucherPricing(loaded, voucherCode, now) : undefined;

    const updated = await this.transition({
      orderId,
      from: 'ACCEPTED',
      to: 'PAID',
      changedBy: actor.userId,
      filter: { 'timer.dueAt': { $gt: now } },
      // Chỉ đơn mới (chưa có period) có hạn gửi hàng; đơn cũ giữ quy tắc huỷ theo ngày nhận
      set: {
        ...(loaded.period?.startDate ? {} : { shipDueAt: shipDue(now, payPolicy) }),
        ...(discounted ? { pricing: discounted } : {}),
      },
      note: discounted?.voucher
        ? `Áp voucher ${discounted.voucher.code}: giảm ${discounted.voucher.discountAmount.toLocaleString('vi-VN')}đ tiền thuê`
        : undefined,
      inTransaction: async (order, session) => {
        if (discounted?.voucher) {
          await redeemVoucher(discounted.voucher.voucherId, session);
        }
        const totalPayable = order.pricing.totalPayable;
        const postingKey = `rental:${order._id.toString()}:pay`;

        await this.ledger.post(
          postingKey,
          { kind: 'rental_order', id: order._id.toString() },
          [
            { walletId: renterWallet.id, amount: -totalPayable },
            { walletId: escrowWallet.id, amount: totalPayable },
          ],
          session,
          'Thanh toán tiền thuê và tiền cọc',
        );
      },
    });

    await this.notifyParty(
      updated,
      'owner',
      'Đơn thuê đã được thanh toán',
      `Người thuê đã thanh toán tiền cọc và tiền thuê vào tài khoản ký quỹ.${
        updated.shipDueAt ? ` Vui lòng gửi hàng trước ${formatVnDateTime(updated.shipDueAt)} giờ VN.` : ''
      }`,
    );

    return toRentalOrderDto(updated);
  }

  public async history(actor: RequestActor, orderId: string): Promise<RentalHistoryEntryDto[]> {
    const order = await this.loadForParty(actor, orderId, 'any');
    const rows = await this.orderStatusHistoryModel
      .find({ orderType: 'RENTAL', orderId: order._id })
      .sort({ occurredAt: 1, _id: 1 })
      .exec();

    return rows.map((r) => ({
      oldStatus: (r.oldStatus as RentalOrderStatus) ?? undefined,
      newStatus: r.newStatus as RentalOrderStatus,
      changedBy: r.changedBy.toString(),
      notes: r.notes ?? undefined,
      occurredAt: r.occurredAt,
    }));
  }

  private async uploadPhotos(files: Express.Multer.File[]): Promise<ToyImage[]> {
    if (!files || files.length === 0) {
      throw new AppError(400, 'INVALID_IMAGE_UPLOAD', 'Vui lòng cung cấp ít nhất 1 ảnh chụp.');
    }
    if (files.length > 10) {
      throw new AppError(400, 'INVALID_IMAGE_UPLOAD', 'Chỉ được tải lên tối đa 10 ảnh chụp.');
    }

    for (const file of files) {
      validateToyImage(file.buffer, file.mimetype);
    }

    const uploaded: ToyImage[] = [];
    try {
      for (const file of files) {
        const item = await this.photos.upload(file.buffer, file.mimetype);
        uploaded.push(item);
      }
      return uploaded;
    } catch (err) {
      if (uploaded.length > 0) {
        await this.photos.delete(uploaded.map((p) => p.publicId)).catch(() => {});
      }
      throw err;
    }
  }

  /**
   * Upload ảnh rồi chạy `work` (chỉ gồm transaction). Ảnh chỉ bị xoá khi `work` lỗi;
   * thông báo phải gửi sau khi hàm này trả về để lỗi sau commit không xoá ảnh đơn đang dùng.
   */
  private async withUploadedPhotos<T>(
    files: Express.Multer.File[],
    work: (photos: ToyImage[]) => Promise<T>,
  ): Promise<T> {
    const photos = await this.uploadPhotos(files);
    try {
      return await work(photos);
    } catch (err) {
      if (photos.length > 0) {
        await this.photos.delete(photos.map((p) => p.publicId)).catch(() => {});
      }
      throw err;
    }
  }

  /**
   * Thao tác làm đổi kết cục (duyệt đơn, báo hư hỏng) phải xảy ra trước hạn của timer tương ứng,
   * kể cả khi scheduler chưa kịp chạy. Dùng làm `filter` cho transition và để chặn sớm.
   */
  private beforeDeadline(kind: RentalTimerKind, now: Date): Record<string, unknown> {
    return { 'timer.kind': kind, 'timer.dueAt': { $gt: now } };
  }

  private assertBeforeDeadline(order: RentalOrderDoc, kind: RentalTimerKind, now: Date): void {
    if (order.timer?.kind !== kind || order.timer.dueAt.getTime() <= now.getTime()) {
      throw new AppError(
        409,
        'INVALID_RENTAL_TRANSITION',
        'Đã quá thời hạn thực hiện thao tác này.',
      );
    }
  }

  /** Chặn sớm trước khi upload; transaction vẫn kiểm tra lại trạng thái. */
  private assertStatus(order: RentalOrderDoc, expected: RentalOrderStatus): void {
    if (order.status !== expected) {
      throw new AppError(
        409,
        'INVALID_RENTAL_TRANSITION',
        'Trạng thái đơn thuê không hợp lệ hoặc đã thay đổi.',
      );
    }
  }

  public async ship(
    actor: RequestActor,
    orderId: string,
    files: Express.Multer.File[],
    body: unknown = {},
  ): Promise<RentalOrderDto> {
    const existing = await this.loadForParty(actor, orderId, 'owner');
    this.assertStatus(existing, 'PAID');
    // Kiểm tra trước khi upload để dữ liệu sai không để lại ảnh rác
    const check = validateHandoverCheckInput(body);
    const how = validateHandoverMethodInput(body);

    const updated = await this.withUploadedPhotos(files, async (photos) => {
      const now = this.clock.now();
      const s = withOrderPolicy(await this.settings.getRentalSettings(), existing.policy);

      return this.transition({
        orderId,
        from: 'PAID',
        to: 'SHIPPING',
        changedBy: actor.userId,
        set: {
          'handover.ownerPhotos': photos,
          'handover.shippedAt': now,
          ...(how ? { 'handover.method': how.method } : {}),
          ...(how?.carrierName ? { 'handover.carrierName': how.carrierName } : {}),
          ...(how?.trackingCode ? { 'handover.trackingCode': how.trackingCode } : {}),
          ...(check ? { 'handover.ownerCheck': check } : {}),
          timer: {
            kind: 'RECEIPT_CONFIRM',
            dueAt: receiptDue(now, s),
          },
        },
      });
    });

    await this.notifyParty(
      updated,
      'renter',
      'Đơn thuê đang được giao',
      `Chủ đồ chơi đã gửi hàng kèm ${updated.handover?.ownerPhotos.length ?? 0} ảnh bàn giao.${missingNotice(check, 'Chủ đồ ghi')} Vui lòng kiểm tra và xác nhận khi nhận được đồ chơi.`,
    );

    return toRentalOrderDto(updated);
  }

  public async receive(
    actor: RequestActor,
    orderId: string,
    files: Express.Multer.File[],
    body: unknown = {},
  ): Promise<RentalOrderDto> {
    const existing = await this.loadForParty(actor, orderId, 'renter');
    this.assertStatus(existing, 'SHIPPING');
    const check = validateHandoverCheckInput(body);

    const updated = await this.withUploadedPhotos(files, async (photos) => {
      const now = this.clock.now();
      const s = withOrderPolicy(await this.settings.getRentalSettings(), existing.policy);
      // Đơn mới: kỳ thuê tính từ lúc nhận; đơn cũ đã có period thì giữ nguyên
      const period = resolveRentalPeriod(existing.period, now, existing.pricing.days);

      return this.transition({
        orderId,
        from: 'SHIPPING',
        to: 'IN_USE',
        changedBy: actor.userId,
        set: {
          'handover.renterPhotos': photos,
          'handover.receivedAt': now,
          ...(check ? { 'handover.renterCheck': check } : {}),
          'handover.autoConfirmed': false,
          rentalStartedAt: now,
          period,
          timer: {
            kind: 'RETURN_REMINDER',
            dueAt: returnReminderDue(period.endDate, now, s),
          },
        },
      });
    });

    await this.notifyParty(
      updated,
      'owner',
      'Người thuê đã nhận được đồ chơi',
      `Người thuê đã nhận được đồ chơi và tải lên ảnh xác nhận.${missingNotice(check, 'Người thuê báo')} Thời gian thuê bắt đầu. Hạn trả: hết ngày ${formatVnDate(requireRentalPeriod(updated).endDate)}.`,
    );

    return toRentalOrderDto(updated);
  }

  public async requestReturn(
    actor: RequestActor,
    orderId: string,
    files: Express.Multer.File[],
    note?: string | undefined,
    check?: HandoverCheckInput,
  ): Promise<RentalOrderDto> {
    const existing = await this.loadForParty(actor, orderId, 'renter');
    this.assertStatus(existing, 'IN_USE');

    const updated = await this.withUploadedPhotos(files, async (photos) => {
      const now = this.clock.now();
      const s = withOrderPolicy(await this.settings.getRentalSettings(), existing.policy);
      const { lateDays, lateFee } = computeLateFee(
        {
          endDate: requireRentalPeriod(existing).endDate,
          dailyRate: existing.pricing.dailyRate,
          depositAmount: existing.pricing.depositAmount,
        },
        now,
        s,
      );

      return this.transition({
        orderId,
        from: 'IN_USE',
        to: 'RETURNING',
        changedBy: actor.userId,
        set: {
          returnInfo: {
            photos,
            note: note || undefined,
            requestedAt: now,
            lateDays,
            lateFee,
            ...(check ? { check } : {}),
          },
          timer: {
            kind: 'SETTLEMENT',
            dueAt: settlementDue(now, s),
          },
        },
      });
    });

    const lateFee = updated.returnInfo?.lateFee ?? 0;
    const feeNotice =
      lateFee > 0
        ? ` Phí trả trễ phát sinh: ${lateFee.toLocaleString('vi-VN')} VND (${updated.returnInfo?.lateDays ?? 0} ngày).`
        : '';
    await this.notifyParty(
      updated,
      'owner',
      'Người thuê đã yêu cầu trả đồ chơi',
      `Người thuê đã gửi yêu cầu hoàn trả đồ chơi kèm ảnh xác nhận.${missingNotice(check, 'Người thuê ghi')}${feeNotice}`,
    );

    return toRentalOrderDto(updated);
  }

  public async settle(
    actor: RequestActor,
    orderId: string,
    input: SettleRentalInput,
    files: Express.Multer.File[] = [],
  ): Promise<RentalOrderDto> {
    const existing = await this.loadForParty(actor, orderId, 'owner');
    this.assertStatus(existing, 'RETURNING');

    if (input.result === 'GOOD') {
      const wallets = await this.prepareSettleWallets(existing);
      const now = this.clock.now();
      const updated = await this.transition({
        orderId,
        from: 'RETURNING',
        to: 'COMPLETED',
        changedBy: actor.userId,
        inTransaction: async (order, session) => {
          await this.postSettleLedger(order, wallets, session);
        },
        set: {
          settlement: {
            result: 'GOOD',
            settledAt: now,
            autoSettled: false,
            ...(input.check ? { check: input.check } : {}),
          },
        },
      });

      await this.notifyParty(
        updated,
        'renter',
        'Đơn thuê đã quyết toán thành công',
        'Chủ đồ chơi đã xác nhận đồ chơi trong tình trạng tốt. Tiền cọc đã được hoàn lại vào ví của bạn.',
      );
      await this.notifyParty(
        updated,
        'owner',
        'Đơn thuê đã quyết toán thành công',
        'Đơn thuê đã hoàn thành. Tiền thuê đồ chơi đã được chuyển vào ví của bạn.',
      );

      return toRentalOrderDto(updated);
    }

    if (input.result === 'DAMAGED') {
      if (!files || files.length === 0) {
        throw new AppError(
          400,
          'INVALID_IMAGE_UPLOAD',
          'Vui lòng tải lên từ 1 đến 10 ảnh bằng chứng hư hại.',
        );
      }

      const description = input.description;
      if (!description) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Mô tả hư hại phải có độ dài từ 10 đến 1000 ký tự.',
        );
      }

      // Quá hạn kiểm tra (48 h, GB-22) thì đơn được coi là "Tốt" (UC12), nên không còn báo hư hỏng được
      this.assertBeforeDeadline(existing, 'SETTLEMENT', this.clock.now());

      // GB-42: không báo thiếu bộ phận đã được ghi thiếu ở lần bàn giao trước của đơn
      const missingParts = input.check?.missingParts;
      if (missingParts?.length) {
        assertPartsNotReportedBefore(missingParts, [
          { step: 'lúc chủ đồ giao', check: existing.handover?.ownerCheck },
          { step: 'lúc người thuê nhận', check: existing.handover?.renterCheck },
          { step: 'lúc người thuê trả', check: existing.returnInfo?.check },
        ]);
      }

      const updated = await this.withUploadedPhotos(files, async (photos) => {
        const now = this.clock.now();
        const s = withOrderPolicy(await this.settings.getRentalSettings(), existing.policy);
        const disputeId = new Types.ObjectId();

        return this.transition({
          orderId,
          from: 'RETURNING',
          to: 'DISPUTING',
          changedBy: actor.userId,
          filter: this.beforeDeadline('SETTLEMENT', now),
          inTransaction: async (order, session) => {
            const disputeCode = 'DP' + this.repository.generateCode(now).slice(2);
            await this.disputeModel.create(
              [
                {
                  _id: disputeId,
                  code: disputeCode,
                  orderType: 'rental_order',
                  orderId: order._id,
                  claimantId: order.ownerId,
                  respondentId: order.renterId,
                  reason: 'DAMAGED_ON_RETURN',
                  description,
                  ...(missingParts?.length ? { missingParts } : {}),
                  status: 'open',
                  openedAt: now,
                  // Người thuê có 72 giờ phản hồi, sau đó Admin quyết định (GB-24, UC19)
                  timer: { dueAt: new Date(now.getTime() + s.disputeReplyHours * 3_600_000) },
                },
              ],
              { session },
            );
          },
          set: {
            settlement: {
              result: 'DAMAGED',
              evidencePhotos: photos,
              description,
              settledAt: now,
              disputeId,
              ...(input.check ? { check: input.check } : {}),
            },
          },
        });
      });

      await this.notifyParty(
        updated,
        'renter',
        'Đơn thuê có khiếu nại đồ chơi bị hỏng',
        `Chủ đồ chơi đã báo cáo đồ chơi bị hư hỏng khi nhận lại${
          missingParts?.length ? ` (thiếu: ${missingParts.join(', ')})` : ''
        }. Một khiếu nại đã được mở để giải quyết.`,
      );
      await this.notifyAdmins(
        'Khiếu nại hư hỏng đồ chơi mới',
        `Đơn thuê ${updated.code} có báo cáo hư hỏng đồ chơi từ chủ đồ chơi.`,
        updated.settlement?.disputeId
          ? notificationLinks.adminDispute(updated.settlement.disputeId.toString())
          : undefined,
      );

      return toRentalOrderDto(updated);
    }

    throw new AppError(400, 'VALIDATION_ERROR', 'Kết quả quyết toán phải là GOOD hoặc DAMAGED.');
  }

  /**
   * UC17: người thuê báo đồ có vấn đề (hỏng khi nhận, thiếu bộ phận, không đúng mô tả) trong
   * renterComplaintHours kể từ lúc nhận đồ. Đơn IN_USE → DISPUTING, R + D vẫn giữ ở escrow, chủ đồ có
   * disputeReplyHours để phản hồi (UC18) rồi Admin phán quyết (UC19). Chủ đồ khiếu nại qua quyết toán Hư hỏng.
   */
  public async openComplaint(
    actor: RequestActor,
    orderId: string,
    body: unknown,
    files: Express.Multer.File[],
  ): Promise<RentalOrderDto> {
    const existing = await this.loadForParty(actor, orderId, 'renter');
    this.assertStatus(existing, 'IN_USE');
    // Kiểm tra trước khi upload để dữ liệu sai không để lại ảnh rác
    const input = validateRenterComplaintInput(body);
    if (!files || files.length === 0) {
      throw new AppError(400, 'INVALID_IMAGE_UPLOAD', 'Vui lòng tải lên từ 1 đến 10 ảnh bằng chứng.');
    }

    // GB-42: bộ phận chủ đồ đã ghi thiếu lúc giao thì không khiếu nại thiếu được nữa
    if (input.missingParts) {
      assertPartsNotReportedBefore(input.missingParts, [
        { step: 'lúc chủ đồ giao', check: existing.handover?.ownerCheck },
      ]);
    }

    const s = withOrderPolicy(await this.settings.getRentalSettings(), existing.policy);
    const startedAt = existing.rentalStartedAt ?? existing.handover?.receivedAt;
    const windowEnd = startedAt ? startedAt.getTime() + s.renterComplaintHours * 3_600_000 : 0;
    if (this.clock.now().getTime() > windowEnd) {
      throw new AppError(
        409,
        'COMPLAINT_WINDOW_CLOSED',
        `Chỉ có thể khiếu nại trong ${formatHours(s.renterComplaintHours)} kể từ lúc nhận đồ chơi.`,
      );
    }

    const updated = await this.withUploadedPhotos(files, async (photos) => {
      const now = this.clock.now();
      return this.transition({
        orderId,
        from: 'IN_USE',
        to: 'DISPUTING',
        changedBy: actor.userId,
        note: 'Người thuê khiếu nại tình trạng đồ chơi',
        inTransaction: async (order, session) => {
          await this.disputeModel.create(
            [
              {
                code: 'DP' + this.repository.generateCode(now).slice(2),
                orderType: 'rental_order',
                orderId: order._id,
                claimantId: order.renterId,
                respondentId: order.ownerId,
                reason: input.reason,
                description: input.description,
                ...(input.missingParts ? { missingParts: input.missingParts } : {}),
                evidencePhotos: photos,
                status: 'open',
                openedAt: now,
                // Chủ đồ có 72 giờ phản hồi, sau đó Admin quyết định (GB-24, UC19)
                timer: { dueAt: new Date(now.getTime() + s.disputeReplyHours * 3_600_000) },
              },
            ],
            { session },
          );
        },
      });
    });

    const dispute = await this.disputeModel
      .findOne({ orderType: 'rental_order', orderId: updated._id })
      .select('_id')
      .lean();
    await this.notifyParty(
      updated,
      'owner',
      'Người thuê khiếu nại tình trạng đồ chơi',
      `Người thuê đơn ${updated.code} báo đồ chơi có vấn đề${
        input.missingParts ? ` (thiếu: ${input.missingParts.join(', ')})` : ''
      }. Bạn có ${formatHours(s.disputeReplyHours)} để phản hồi kèm bằng chứng.`,
      'DISPUTE',
    );
    await this.notifyAdmins(
      'Khiếu nại đơn thuê mới',
      `Đơn thuê ${updated.code} có khiếu nại từ người thuê.`,
      dispute ? notificationLinks.adminDispute(dispute._id.toString()) : undefined,
    );

    return toRentalOrderDto(updated);
  }

  /**
   * Chủ đồ báo người thuê không trả đồ: đơn IN_USE đã quá hạn trả ít nhất notReturnedHours. Phí trả
   * trễ chốt tại lúc báo, đơn sang DISPUTING; người thuê có disputeReplyHours để phản hồi rồi Admin
   * phán quyết (tối đa toàn bộ tiền cọc), như khiếu nại hư hỏng.
   */
  public async reportNotReturned(
    actor: RequestActor,
    orderId: string,
    body: unknown,
  ): Promise<RentalOrderDto> {
    const existing = await this.loadForParty(actor, orderId, 'owner');
    this.assertStatus(existing, 'IN_USE');
    const { description } = validateNotReturnedInput(body);

    const now = this.clock.now();
    const s = withOrderPolicy(await this.settings.getRentalSettings(), existing.policy);
    const { endDate } = requireRentalPeriod(existing);
    const availableFrom = notReturnedFrom(endDate, s);
    if (now.getTime() < availableFrom.getTime()) {
      throw new AppError(
        409,
        'NOT_RETURNED_TOO_EARLY',
        `Chỉ báo không trả đồ được từ ${formatVnDateTime(availableFrom)}, khi đã quá hạn trả ${formatHours(s.notReturnedHours)}.`,
        { availableFrom },
      );
    }
    const { lateDays, lateFee } = computeLateFee(
      {
        endDate,
        dailyRate: existing.pricing.dailyRate,
        depositAmount: existing.pricing.depositAmount,
      },
      now,
      s,
    );

    const disputeId = new Types.ObjectId();
    const updated = await this.transition({
      orderId,
      from: 'IN_USE',
      to: 'DISPUTING',
      changedBy: actor.userId,
      note: 'Chủ đồ báo người thuê không trả đồ',
      set: {
        'returnInfo.lateDays': lateDays,
        'returnInfo.lateFee': lateFee,
        'settlement.disputeId': disputeId,
      },
      inTransaction: async (order, session) => {
        await this.disputeModel.create(
          [
            {
              _id: disputeId,
              code: 'DP' + this.repository.generateCode(now).slice(2),
              orderType: 'rental_order',
              orderId: order._id,
              claimantId: order.ownerId,
              respondentId: order.renterId,
              reason: NOT_RETURNED_REASON,
              description,
              status: 'open',
              openedAt: now,
              timer: { dueAt: addHours(now, s.disputeReplyHours) },
            },
          ],
          { session },
        );
      },
    });

    await this.notifyParty(
      updated,
      'renter',
      'Chủ đồ báo bạn không trả đồ chơi',
      `Đơn ${updated.code} đã quá hạn trả ${lateDays} ngày. Bạn có ${formatHours(s.disputeReplyHours)} để phản hồi kèm bằng chứng. Sau đó quản trị viên quyết định, bạn có thể mất toàn bộ tiền cọc.`,
      'DISPUTE',
    );
    await this.notifyAdmins(
      'Khiếu nại không trả đồ chơi mới',
      `Đơn thuê ${updated.code} bị chủ đồ báo người thuê không trả đồ.`,
      notificationLinks.adminDispute(disputeId.toString()),
    );

    return toRentalOrderDto(updated);
  }

  /** Khiếu nại mới nhất của đơn, cho người thuê / chủ đồ của đơn đó xem (UC17–UC19). */
  public async getDispute(actor: RequestActor, orderId: string): Promise<PartyDisputeDto> {
    const order = await this.loadForParty(actor, orderId, 'any');
    const dispute = await this.findOrderDispute(order._id);
    return this.toPartyDispute(dispute, order, actor);
  }

  /**
   * UC18: bên bị khiếu nại phản hồi một lần, trong hạn, kèm 0–10 ảnh. Khiếu nại chuyển sang
   * under_review và Admin được phán quyết ngay, không phải chờ hết hạn.
   */
  public async respondToDispute(
    actor: RequestActor,
    orderId: string,
    body: unknown,
    files: Express.Multer.File[],
  ): Promise<PartyDisputeDto> {
    const order = await this.loadForParty(actor, orderId, 'any');
    const dispute = await this.findOrderDispute(order._id);
    if (!dispute.respondentId.equals(actor.userId)) {
      throw new AppError(403, 'FORBIDDEN_RENTAL_ACTION', 'Chỉ bên bị khiếu nại mới được phản hồi.');
    }
    if (dispute.response) {
      throw new AppError(409, 'DISPUTE_ALREADY_ANSWERED', 'Bạn đã phản hồi khiếu nại này.');
    }
    if (dispute.status !== 'open') {
      throw new AppError(409, 'DISPUTE_ALREADY_RESOLVED', 'Khiếu nại này đã có phán quyết.');
    }
    const { message } = validateDisputeResponseInput(body);
    const dueAt = await this.replyDueAtOf(dispute, order);
    if (this.clock.now().getTime() >= dueAt.getTime()) {
      throw new AppError(409, 'DISPUTE_REPLY_CLOSED', 'Đã hết hạn phản hồi khiếu nại.');
    }

    const save = async (photos: ToyImage[]) => {
      const now = this.clock.now();
      // Điều kiện nằm trong câu update: hai lần gửi cùng lúc hoặc Admin vừa phán quyết thì không ghi đè
      const res = await this.disputeModel.updateOne(
        { _id: dispute._id, status: 'open', response: { $exists: false } },
        {
          $set: {
            status: 'under_review',
            response: { message, photos, respondedAt: now },
          },
        },
      );
      if (res.modifiedCount === 0) {
        throw new AppError(409, 'DISPUTE_ALREADY_ANSWERED', 'Khiếu nại đã được phản hồi hoặc đã có phán quyết.');
      }
    };
    if (files && files.length > 0) {
      await this.withUploadedPhotos(files, save);
    } else {
      await save([]);
    }

    const claimantRole = dispute.claimantId.equals(order.renterId) ? 'renter' : 'owner';
    await this.notifyParty(
      order,
      claimantRole,
      'Khiếu nại đơn thuê đã có phản hồi',
      `Bên còn lại đã phản hồi khiếu nại đơn ${order.code}. Quản trị viên sẽ xem xét và ra phán quyết.`,
      'DISPUTE',
    );
    await this.notifyAdmins(
      'Khiếu nại đã có phản hồi',
      `Khiếu nại đơn thuê ${order.code} đã có phản hồi, có thể phán quyết.`,
      notificationLinks.adminDispute(dispute._id.toString()),
    );

    return this.toPartyDispute(await this.findOrderDispute(order._id), order, actor);
  }

  private async findOrderDispute(orderId: Types.ObjectId): Promise<IDispute> {
    const dispute = await this.disputeModel
      .findOne({ orderType: 'rental_order', orderId })
      .sort({ openedAt: -1 })
      .lean();
    if (!dispute) {
      throw new AppError(404, 'DISPUTE_NOT_FOUND', 'Đơn thuê này chưa có khiếu nại.');
    }
    return dispute;
  }

  /** Khiếu nại cũ chưa có timer thì tính hạn từ lúc mở theo chính sách của đơn */
  private async replyDueAtOf(dispute: IDispute, order: RentalOrderDoc): Promise<Date> {
    if (dispute.timer?.dueAt) return dispute.timer.dueAt;
    const s = withOrderPolicy(await this.settings.getRentalSettings(), order.policy);
    return new Date(dispute.openedAt.getTime() + s.disputeReplyHours * 3_600_000);
  }

  private async toPartyDispute(
    dispute: IDispute,
    order: RentalOrderDoc,
    actor: RequestActor,
  ): Promise<PartyDisputeDto> {
    const replyDueAt = await this.replyDueAtOf(dispute, order);
    const isRespondent = dispute.respondentId.equals(actor.userId);
    return {
      id: dispute._id.toString(),
      code: dispute.code,
      status: dispute.status,
      reason: dispute.reason,
      description: dispute.description,
      claimant: dispute.claimantId.equals(order.renterId) ? 'renter' : 'owner',
      viewerRole: isRespondent ? 'respondent' : 'claimant',
      evidencePhotos: disputeEvidencePhotos(dispute, order),
      missingParts: dispute.missingParts?.length ? dispute.missingParts : undefined,
      openedAt: dispute.openedAt,
      replyDueAt,
      canRespond:
        isRespondent &&
        dispute.status === 'open' &&
        !dispute.response &&
        this.clock.now().getTime() < replyDueAt.getTime(),
      response: dispute.response ?? undefined,
      resolvedAt: dispute.resolvedAt ?? undefined,
    };
  }
}
