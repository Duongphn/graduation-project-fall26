import {
  TERMINAL_RENTAL_STATUSES,
  type RentalOrderStatus,
} from '../constants/rental-order-status.js';
import { type IRentalOrder, type RentalOrderDoc } from '../models/rental-order.model.js';
import { type EnrichedRentalOrderDoc } from '../repositories/rental-order.repository.js';
import {
  type RentalDeliveryDto,
  type RentalFinancialBreakdownDto,
  type RentalOrderDetailDto,
  type RentalOrderDto,
  type RentalOrderItemDto,
  type RentalOrderItemPricingDto,
  type RentalPartyProfileDto,
  type RentalTimelineEntryDto,
  type RentalToySummaryDto,
} from '../types/rental-order.types.js';
import { formatDateOnly } from './rental-time.js';

type StoredCheck = { complete: boolean; missingNote?: string | undefined; missingParts?: string[] | undefined };

const toCheckDto = (check: StoredCheck | null | undefined) =>
  check
    ? {
        complete: check.complete,
        missingNote: check.missingNote ?? undefined,
        missingParts: check.missingParts?.length ? [...check.missingParts] : undefined,
      }
    : undefined;

/** Hết hạn mà hệ thống tự xác nhận thì tính là "Đủ như mô tả" (GB-41), cả với đơn cũ chưa lưu câu trả lời */
const autoCompleteCheck = (check: StoredCheck | null | undefined, auto: boolean | null | undefined) =>
  toCheckDto(check) ?? (auto ? { complete: true } : undefined);

/** Chuyển document đơn thuê sang DTO trả về API; nhóm con rỗng (chưa giao, chưa trả…) bị bỏ. */

export function toRentalOrderDto(doc: RentalOrderDoc | IRentalOrder): RentalOrderDto {
  return {
    id: doc._id.toString(),
    code: doc.code,
    toyId: doc.toyId.toString(),
    renterId: doc.renterId.toString(),
    ownerId: doc.ownerId.toString(),
    ...(doc.period?.startDate && doc.period.endDate
      ? {
          period: {
            startDate: formatDateOnly(doc.period.startDate),
            endDate: formatDateOnly(doc.period.endDate),
          },
        }
      : {}),
    ...(doc.shipDueAt ? { shipDueAt: doc.shipDueAt } : {}),
    pricing: doc.pricing,
    status: doc.status,
    timer: doc.timer?.kind && doc.timer.dueAt ? { kind: doc.timer.kind, dueAt: doc.timer.dueAt } : undefined,
    rejectionReason: doc.rejectionReason ?? undefined,
    cancellation:
      doc.cancellation && doc.cancellation.cancelledAt
        ? {
            by: doc.cancellation.by,
            userId: doc.cancellation.userId.toString(),
            reason: doc.cancellation.reason,
            fee: doc.cancellation.fee,
            cancelledAt: doc.cancellation.cancelledAt,
          }
        : undefined,
    handover:
      doc.handover &&
      (doc.handover.shippedAt ||
        doc.handover.receivedAt ||
        doc.handover.autoConfirmed ||
        (doc.handover.ownerPhotos && doc.handover.ownerPhotos.length > 0))
        ? {
            ownerPhotos: doc.handover.ownerPhotos ?? [],
            shippedAt: doc.handover.shippedAt ?? undefined,
            method: doc.handover.method ?? undefined,
            carrierName: doc.handover.carrierName ?? undefined,
            trackingCode: doc.handover.trackingCode ?? undefined,
            ownerCheck: toCheckDto(doc.handover.ownerCheck),
            renterPhotos: doc.handover.renterPhotos ?? [],
            receivedAt: doc.handover.receivedAt ?? undefined,
            renterCheck: autoCompleteCheck(doc.handover.renterCheck, doc.handover.autoConfirmed),
            autoConfirmed: doc.handover.autoConfirmed ?? undefined,
          }
        : undefined,
    rentalStartedAt: doc.rentalStartedAt ?? undefined,
    returnInfo:
      doc.returnInfo && doc.returnInfo.requestedAt
        ? {
            photos: doc.returnInfo.photos ?? [],
            note: doc.returnInfo.note ?? undefined,
            requestedAt: doc.returnInfo.requestedAt,
            lateDays: doc.returnInfo.lateDays ?? 0,
            lateFee: doc.returnInfo.lateFee ?? 0,
            check: toCheckDto(doc.returnInfo.check),
          }
        : undefined,
    // Báo không trả đồ: có phí trễ nhưng người thuê chưa từng gửi yêu cầu trả
    notReturned:
      doc.returnInfo && !doc.returnInfo.requestedAt && (doc.returnInfo.lateDays ?? 0) > 0
        ? { lateDays: doc.returnInfo.lateDays, lateFee: doc.returnInfo.lateFee ?? 0 }
        : undefined,
    // Khiếu nại của người thuê không qua quyết toán: settlement chỉ có resolution sau phán quyết
    settlement:
      doc.settlement && (doc.settlement.settledAt || doc.settlement.resolution)
        ? {
            result: doc.settlement.result ?? undefined,
            evidencePhotos: doc.settlement.evidencePhotos ?? undefined,
            description: doc.settlement.description ?? undefined,
            settledAt: doc.settlement.settledAt ?? undefined,
            autoSettled: doc.settlement.autoSettled ?? undefined,
            check: autoCompleteCheck(doc.settlement.check, doc.settlement.autoSettled),
            disputeId: doc.settlement.disputeId?.toString() ?? undefined,
            resolution: doc.settlement.resolution ?? undefined,
          }
        : undefined,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/** Chuyển document đơn thuê sang Item DTO cho danh sách đơn thuê (bỏ platformFee nếu là renter). */
export function toRentalOrderItemDto(
  doc: EnrichedRentalOrderDoc | IRentalOrder | RentalOrderDoc,
  actorRole?: string,
): RentalOrderItemDto {
  const enriched = doc as Partial<EnrichedRentalOrderDoc>;
  const isOwner =
    actorRole === 'owner' ||
    (actorRole !== 'renter' && enriched.role === 'owner');
  const role: RentalOrderItemDto['role'] =
    enriched.role === 'admin' ? 'admin' : isOwner ? 'owner' : 'renter';

  // Renter does not receive platformFee or platformFeeRate in item pricing
  const isRenter =
    actorRole === 'renter' ||
    (!actorRole && enriched.role === 'renter') ||
    (!actorRole && !enriched.role);

  const pricing: RentalOrderItemPricingDto = {
    days: doc.pricing.days,
    dailyRate: doc.pricing.dailyRate,
    rentalFee: doc.pricing.rentalFee,
    depositAmount: doc.pricing.depositAmount,
    totalPayable: doc.pricing.totalPayable,
    ...(doc.pricing.voucher ? { voucher: doc.pricing.voucher } : {}),
  };

  if (!isRenter) {
    pricing.platformFeeRate = doc.pricing.platformFeeRate;
    pricing.platformFee = doc.pricing.platformFee;
  }

  return {
    id: doc._id.toString(),
    code: doc.code,
    role,
    status: doc.status,
    ...(doc.period?.startDate && doc.period.endDate
      ? {
          period: {
            startDate: formatDateOnly(doc.period.startDate),
            endDate: formatDateOnly(doc.period.endDate),
          },
        }
      : {}),
    pricing,
    toy: enriched.toy ?? undefined,
    counterpart: enriched.counterpart ?? undefined,
    ...(enriched.renter !== undefined ? { renter: enriched.renter } : {}),
    ...(enriched.owner !== undefined ? { owner: enriched.owner } : {}),
    timer:
      doc.timer?.kind && doc.timer.dueAt
        ? { kind: doc.timer.kind, dueAt: doc.timer.dueAt }
        : undefined,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

/**
 * R03 IV.2.3, I.4.4 [11] [12]: địa chỉ và số điện thoại của người thuê chỉ hiện khi đơn đang diễn ra.
 * Người thuê thấy của chính mình từ lúc gửi yêu cầu; chủ đồ thấy từ lúc chấp nhận; Admin chỉ khi xử lý
 * khiếu nại. Đơn đã kết thúc thì không ai thấy nữa.
 */
export function canSeeRentalDelivery(
  status: RentalOrderStatus,
  viewerRole: 'renter' | 'owner' | 'admin',
): boolean {
  if (viewerRole === 'admin') return status === 'DISPUTING';
  if (TERMINAL_RENTAL_STATUSES.includes(status)) return false;
  return viewerRole === 'renter' || status !== 'PENDING';
}

const toDeliveryDto = (
  order: RentalOrderDoc | IRentalOrder,
  viewerRole: 'renter' | 'owner' | 'admin' | undefined,
): RentalDeliveryDto | undefined => {
  const { delivery } = order;
  if (!delivery || !viewerRole || !canSeeRentalDelivery(order.status, viewerRole)) return undefined;
  return {
    recipientName: delivery.recipientName,
    phone: delivery.phone,
    province: delivery.province,
    ward: delivery.ward,
    street: delivery.street,
  };
};

/** Chuyển document đơn thuê sang Detail DTO hoàn chỉnh kèm metadata mở rộng. */
export function toRentalOrderDetailDto(
  order: RentalOrderDoc | IRentalOrder,
  extras: {
    toy?: RentalToySummaryDto | undefined;
    renter?: RentalPartyProfileDto | undefined;
    owner?: RentalPartyProfileDto | undefined;
    timeline?: RentalTimelineEntryDto[] | undefined;
    financialBreakdown?: RentalFinancialBreakdownDto | undefined;
    viewerRole?: 'renter' | 'owner' | 'admin' | undefined;
    complaintDueAt?: Date | undefined;
    notReturnedFrom?: Date | undefined;
  } = {},
): RentalOrderDetailDto {
  const baseDto = toRentalOrderDto(order);
  const pricing: RentalOrderItemPricingDto = {
    days: order.pricing.days,
    dailyRate: order.pricing.dailyRate,
    rentalFee: order.pricing.rentalFee,
    depositAmount: order.pricing.depositAmount,
    totalPayable: order.pricing.totalPayable,
    ...(order.pricing.voucher ? { voucher: order.pricing.voucher } : {}),
  };
  if (extras.viewerRole !== 'renter') {
    pricing.platformFeeRate = order.pricing.platformFeeRate;
    pricing.platformFee = order.pricing.platformFee;
  }
  const delivery = toDeliveryDto(order, extras.viewerRole);
  return {
    ...baseDto,
    pricing,
    ...(delivery ? { delivery } : {}),
    ...(extras.complaintDueAt ? { complaintDueAt: extras.complaintDueAt } : {}),
    ...(extras.notReturnedFrom ? { notReturnedFrom: extras.notReturnedFrom } : {}),
    ...(extras.toy !== undefined ? { toy: extras.toy } : {}),
    ...(extras.renter !== undefined ? { renter: extras.renter } : {}),
    ...(extras.owner !== undefined ? { owner: extras.owner } : {}),
    ...(extras.timeline !== undefined ? { timeline: extras.timeline } : {}),
    ...(extras.financialBreakdown !== undefined
      ? { financialBreakdown: extras.financialBreakdown }
      : {}),
  };
}
