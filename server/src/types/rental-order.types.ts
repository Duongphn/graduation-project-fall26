import {
  rentalOrderStatuses,
  type RentalOrderStatus,
  type RentalTimerKind,
} from '../constants/rental-order-status.js';
import { type DisputeRuling } from '../constants/dispute-ruling.js';
import { type ToyImage } from '../interfaces/toy-listing.ports.js';
import { type RentalCancelActor } from './order-cancel.types.js';

/** Kiểm tra lúc bàn giao (GB-41, GB-42): đủ như mô tả, hoặc thiếu kèm ghi chú */
export interface HandoverCheckDto {
  complete: boolean;
  missingNote?: string | undefined;
  /** Tên các bộ phận thiếu; chỉ có ở lần chủ đồ nhận lại đồ (GB-42) */
  missingParts?: string[] | undefined;
}

export interface RentalSettings {
  ownerResponseHours: number;
  paymentHours: number;
  /** Chủ đồ gửi hàng trong số giờ này kể từ lúc người thuê thanh toán */
  shipHours: number;
  receiptAutoConfirmHours: number;
  settlementHours: number;
  returnReminderHours: number;
  platformFeeRate: number;
  cancelFeeRate: number;
  lateFeeMultiplier: number;
  /** GB-29: điểm tin cậy tối thiểu để thuê đồ có tiền cọc cao */
  minTrustScore: number;
  /** GB-29: tiền cọc (VND) trên mức này mới áp dụng ngưỡng điểm tin cậy */
  trustDepositLimit: number;
  maxDays: number;
  bookingWindowDays: number;
  /** Hạn bên bị khiếu nại phản hồi trước khi Admin quyết định (GB-24) */
  disputeReplyHours: number;
  /** Người thuê báo đồ có vấn đề trong số giờ này kể từ lúc nhận đồ (UC17) */
  renterComplaintHours: number;
  /** Quá hạn trả đủ số giờ này mà chưa trả thì chủ đồ được báo không trả đồ */
  notReturnedHours: number;
  /** Số ngày sau khi quyết toán mà hai bên còn được đánh giá nhau */
  reviewWindowDays: number;
}

export const DEFAULT_RENTAL_SETTINGS: RentalSettings = {
  ownerResponseHours: 24,
  paymentHours: 12,
  shipHours: 48,
  receiptAutoConfirmHours: 48,
  settlementHours: 48, // GB-22: the Owner inspects within 48 hours
  returnReminderHours: 24,
  platformFeeRate: 0.1,
  cancelFeeRate: 0.2,
  lateFeeMultiplier: 1.0,
  minTrustScore: 50,
  trustDepositLimit: 500_000,
  maxDays: 30,
  bookingWindowDays: 180,
  disputeReplyHours: 72,
  renterComplaintHours: 24,
  notReturnedHours: 72,
  reviewWindowDays: 14,
};

/**
 * Time limits and the late fee multiplier copied from System Settings onto a rental order when it
 * is created (R03 I.2.6.2, GB-38): later steps of the order use this copy, not the latest value.
 */
export const RENTAL_POLICY_FIELDS = [
  'ownerResponseHours',
  'paymentHours',
  'shipHours',
  'receiptAutoConfirmHours',
  'settlementHours',
  'returnReminderHours',
  'disputeReplyHours',
  'renterComplaintHours',
  'notReturnedHours',
  'lateFeeMultiplier',
] as const satisfies readonly (keyof RentalSettings)[];

export type RentalOrderPolicy = Pick<RentalSettings, (typeof RENTAL_POLICY_FIELDS)[number]>;

/** Phán quyết khiếu nại lưu trên đơn thuê (UC19). */
export interface RentalRulingSummary {
  ruling: DisputeRuling;
  compensationAmount: number;
  rentRefundAmount: number;
  ownerAmount: number;
  renterAmount: number;
  platformFee: number;
  adminDecision: string;
  resolvedAt: Date;
}

export interface RentalPeriod {
  startDate: Date;
  endDate: Date;
}

/**
 * Voucher đã áp khi thanh toán (UC09): chỉ giảm tiền thuê người thuê phải trả, tiền cọc giữ nguyên.
 * Nền tảng chịu phần giảm, nên pricing.rentalFee vẫn là giá thuê gốc.
 */
export interface RentalVoucherSnapshot {
  voucherId: string;
  code: string;
  discountAmount: number;
}

/** Kết quả xem trước voucher cho người thuê (không lộ phí nền tảng). */
/**
 * Một voucher người thuê chọn được cho đơn (GET /rentals/:id/vouchers). `discountAmount` tính
 * trên tiền thuê của chính đơn này; `usable: false` kèm lý do khi chưa đạt điều kiện.
 */
export interface RentalVoucherOptionDto {
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  maxDiscount?: number | undefined;
  minOrderValue: number;
  remaining: number;
  validTo: Date;
  usable: boolean;
  discountAmount: number;
  reason?: string | undefined;
}

export interface RentalVoucherPreviewDto {
  code: string;
  /** Giá thuê gốc, trước khi giảm */
  rentalFee: number;
  discountAmount: number;
  /** Tiền thuê người thuê trả sau giảm */
  rentalFeeAfterDiscount: number;
  depositAmount: number;
  totalPayable: number;
}

export interface RentalPricing {
  days: number;
  dailyRate: number;
  /** Giá thuê gốc (chủ đồ nhận theo số này kể cả khi có voucher) */
  rentalFee: number;
  depositAmount: number;
  platformFeeRate: number;
  platformFee: number;
  /** Số người thuê thực trả vào escrow: rentalFee − giảm voucher + depositAmount */
  totalPayable: number;
  voucher?: RentalVoucherSnapshot | undefined;
}

export interface DateRange {
  startDate: string;
  endDate: string;
}

export interface RentalOrderDto {
  id: string;
  code: string;
  toyId: string;
  renterId: string;
  ownerId: string;
  /** Chỉ có từ lúc nhận đồ (đơn cũ có từ lúc tạo) */
  period?: DateRange | undefined;
  shipDueAt?: Date | undefined;
  pricing: RentalPricing;
  status: RentalOrderStatus;
  timer?: { kind: RentalTimerKind; dueAt: Date } | undefined;
  rejectionReason?: string | undefined;
  cancellation?: {
    by: RentalCancelActor;
    userId: string;
    reason: string;
    fee: number;
    cancelledAt: Date;
  } | undefined;
  handover?: {
    ownerPhotos: ToyImage[];
    shippedAt?: Date | undefined;
    method?: 'DELIVERY' | 'LOCAL_PICKUP' | undefined;
    carrierName?: string | undefined;
    trackingCode?: string | undefined;
    ownerCheck?: HandoverCheckDto | undefined;
    renterPhotos: ToyImage[];
    receivedAt?: Date | undefined;
    renterCheck?: HandoverCheckDto | undefined;
    autoConfirmed?: boolean | undefined;
  } | undefined;
  rentalStartedAt?: Date | undefined;
  returnInfo?: {
    photos: ToyImage[];
    note?: string | undefined;
    requestedAt: Date;
    lateDays: number;
    lateFee: number;
    check?: HandoverCheckDto | undefined;
  } | undefined;
  /** Chủ đồ đã báo người thuê không trả đồ: phí trả trễ tính đến lúc báo */
  notReturned?: { lateDays: number; lateFee: number } | undefined;
  /** Có khi chủ đồ quyết toán, hoặc chỉ có `resolution` khi Admin phán quyết khiếu nại của người thuê */
  settlement?: {
    result?: 'GOOD' | 'DAMAGED' | undefined;
    evidencePhotos?: ToyImage[] | undefined;
    description?: string | undefined;
    settledAt?: Date | undefined;
    autoSettled?: boolean | undefined;
    /** Chủ đồ xác nhận lúc nhận lại đồ (GB-41) */
    check?: HandoverCheckDto | undefined;
    disputeId?: string | undefined;
    resolution?: RentalRulingSummary | undefined;
  } | undefined;
  createdAt: Date;
  updatedAt: Date;
}

export type RentalStatusGroup =
  | 'all'
  | 'pending'
  | 'active'
  | 'completed'
  | 'cancelled'
  | 'disputed';

export const STATUS_GROUP_MAP: Record<RentalStatusGroup, readonly RentalOrderStatus[]> = {
  all: [...rentalOrderStatuses],
  pending: ['PENDING'],
  active: ['ACCEPTED', 'PAID', 'SHIPPING', 'IN_USE', 'RETURNING'],
  completed: ['COMPLETED'],
  cancelled: ['CANCELLED', 'REJECTED', 'EXPIRED'],
  disputed: ['DISPUTING'],
} as const;

export interface RentalToySummaryDto {
  id: string;
  name: string;
  slug: string;
  primaryImage?: string | undefined;
  images?: ToyImage[] | undefined;
  dailyRate: number;
  depositAmount: number;
}

export interface RentalCounterpartDto {
  id: string;
  fullName: string;
  avatar?: string | undefined;
  trustScore?: number | undefined;
  verified: boolean;
  role: 'renter' | 'owner';
}

export interface RentalPartyProfileDto {
  id?: string | undefined;
  fullName: string;
  avatar?: string | undefined;
  trustScore?: number | undefined;
  verified: boolean;
  role?: 'renter' | 'owner' | undefined;
}

export interface RentalTimelineActorDto {
  id: string | null;
  name: string;
  role: string;
  isSystem: boolean;
}

export interface RentalTimelineEntryDto {
  oldStatus?: RentalOrderStatus | null | undefined;
  newStatus: RentalOrderStatus;
  changedBy: RentalTimelineActorDto;
  notes?: string | undefined;
  occurredAt: Date;
}

export type RentalSettlementStatus =
  | 'PENDING_PAYMENT'
  | 'HELD_IN_ESCROW'
  | 'SETTLED'
  | 'REFUNDED'
  | 'DISPUTED'
  | 'CANCELLED';

export type RentalPayoutStatus =
  | 'WAITING_PAYMENT'
  | 'ESCROW_HELD'
  | 'PAID_OUT'
  | 'CANCELLED'
  | 'DISPUTED';

export interface RenterFinancialItemsDto {
  rentalFee: number;
  depositPaid: number;
  lateFee: number;
  depositRefunded: number;
  totalActualCost: number;
  /** Rent given back: cancel refund of a paid order or the dispute ruling's rent refund */
  rentRefunded?: number | undefined;
  /** Cancel fee kept from a paid order (goes to the owner) */
  cancelFee?: number | undefined;
  /** Damage compensation taken from the deposit by a dispute ruling */
  compensation?: number | undefined;
  /** Everything credited back to the renter's wallet (cancel or ruling) */
  totalRefunded?: number | undefined;
  /** Voucher discount on the rent (paid by the platform) */
  voucherDiscount?: number | undefined;
}

export interface OwnerFinancialItemsDto {
  grossRentalFee: number;
  platformFeeRate: number;
  platformFee: number;
  lateCompensation: number;
  netEarnings: number;
  /** Cancel fee received when the renter cancelled a paid order; set on cancelled orders */
  cancelFee?: number | undefined;
  /** Damage compensation received by a dispute ruling */
  compensation?: number | undefined;
  /** Rent given back to the renter by a dispute ruling */
  rentRefund?: number | undefined;
}

export interface AdminFinancialItemsDto {
  rentalFee: number;
  depositPaid: number;
  lateFee: number;
  depositRefunded: number;
  totalActualCost: number;
  grossRentalFee: number;
  platformFeeRate: number;
  platformFee: number;
  lateCompensation: number;
  netEarnings: number;
  escrowBalance?: number | undefined;
  platformRevenue?: number | undefined;
  /** Voucher discount the platform pays for this order (deducted from platformRevenue) */
  voucherSubsidy?: number | undefined;
  renter?: RenterFinancialItemsDto | undefined;
  owner?: OwnerFinancialItemsDto | undefined;
}

export interface FinancialBreakdownSummaryDto {
  status: string;
  description: string;
}

export interface RenterFinancialBreakdownDto {
  role: 'renter';
  currency: string;
  isEstimated: boolean;
  settlementStatus: RentalSettlementStatus;
  items: RenterFinancialItemsDto;
  summary: FinancialBreakdownSummaryDto;
}

export interface OwnerFinancialBreakdownDto {
  role: 'owner';
  currency: string;
  isEstimated: boolean;
  payoutStatus: RentalPayoutStatus;
  items: OwnerFinancialItemsDto;
  summary: FinancialBreakdownSummaryDto;
}

export interface AdminFinancialBreakdownDto {
  role: 'admin';
  currency: string;
  isEstimated: boolean;
  settlementStatus?: RentalSettlementStatus | undefined;
  payoutStatus?: RentalPayoutStatus | undefined;
  items: AdminFinancialItemsDto;
  renter?: RenterFinancialBreakdownDto | undefined;
  owner?: OwnerFinancialBreakdownDto | undefined;
  platformRevenue?: number | undefined;
  summary: FinancialBreakdownSummaryDto;
}

export type RentalFinancialBreakdownDto =
  | RenterFinancialBreakdownDto
  | OwnerFinancialBreakdownDto
  | AdminFinancialBreakdownDto;

export interface RentalOrderItemPricingDto {
  days: number;
  dailyRate: number;
  rentalFee: number;
  depositAmount: number;
  totalPayable: number;
  platformFeeRate?: number | undefined;
  platformFee?: number | undefined;
  voucher?: RentalVoucherSnapshot | undefined;
}

export interface RentalOrderItemDto {
  id: string;
  code: string;
  role: 'renter' | 'owner' | 'admin';
  status: RentalOrderStatus;
  period?: DateRange | undefined;
  pricing: RentalOrderItemPricingDto;
  toy?: RentalToySummaryDto | undefined;
  counterpart?: RentalCounterpartDto | undefined;
  // Admin xem đơn mình không tham gia thì không có counterpart mà có cả hai bên
  renter?: RentalCounterpartDto | undefined;
  owner?: RentalCounterpartDto | undefined;
  timer?: { kind: RentalTimerKind; dueAt: Date } | undefined;
  createdAt: Date;
  updatedAt: Date;
}

export interface RentalOrderDetailDto extends Omit<RentalOrderDto, 'pricing'> {
  // Người thuê không nhận platformFee/platformFeeRate
  pricing: RentalOrderItemPricingDto;
  renter?: RentalPartyProfileDto | undefined;
  owner?: RentalPartyProfileDto | undefined;
  toy?: RentalToySummaryDto | undefined;
  timeline?: RentalTimelineEntryDto[] | undefined;
  financialBreakdown?: RentalFinancialBreakdownDto | undefined;
  /** Chỉ có khi người xem được phép thấy (canSeeRentalDelivery) */
  delivery?: RentalDeliveryDto | undefined;
  /** Hạn người thuê khiếu nại (UC17), có từ lúc nhận đồ */
  complaintDueAt?: Date | undefined;
  /** Từ lúc này, nếu đơn vẫn Đang thuê, chủ đồ được báo người thuê không trả đồ */
  notReturnedFrom?: Date | undefined;
}

export interface RentalDeliveryDto {
  recipientName: string;
  phone: string;
  province: string;
  ward: string;
  street: string;
}

export interface RentalHistoryEntryDto {
  oldStatus?: RentalOrderStatus | undefined;
  newStatus: RentalOrderStatus;
  changedBy: string;
  notes?: string | undefined;
  occurredAt: Date;
}

export interface RentalQuoteDto {
  available: boolean;
  pricing: RentalPricing;
}

export interface RentalListQuery {
  role?: 'renter' | 'owner' | 'all' | undefined;
  status?: RentalOrderStatus | RentalOrderStatus[] | undefined;
  group?: RentalStatusGroup | undefined;
  page?: number | undefined;
  limit?: number | undefined;
}
