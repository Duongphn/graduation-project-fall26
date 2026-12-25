import mongoose, { type HydratedDocument, type Model, Schema, Types } from 'mongoose';
import {
  rentalOrderStatuses,
  type RentalOrderStatus,
  rentalTimerKinds,
  type RentalTimerKind,
} from '../constants/rental-order-status.js';
import {
  type RentalCancelActor,
  rentalCancelActors,
} from '../types/order-cancel.types.js';
import { disputeRulings } from '../constants/dispute-ruling.js';
import {
  RENTAL_POLICY_FIELDS,
  type RentalOrderPolicy,
  type RentalPricing,
  type RentalRulingSummary,
} from '../types/rental-order.types.js';

/** Kết quả kiểm tra một lần bàn giao: đủ như mô tả, hoặc thiếu kèm ghi chú thiếu gì (GB-41, GB-42) */
export interface HandoverCheck {
  complete: boolean;
  missingNote?: string;
  /** Tên các bộ phận thiếu; chủ đồ khai khi nhận lại đồ (GB-42) */
  missingParts?: string[];
}

/** Nơi và người nhận đồ của đơn thuê: bản chụp từ sổ địa chỉ của người thuê (R03 IV.2.3) */
export interface RentalDelivery {
  recipientName: string;
  phone: string;
  province: string;
  ward: string;
  street: string;
}

/** Cách giao đồ hai bên đã thống nhất trong chat (R03 III.4.1.2 (8)); ToyFlow không nối với hãng vận chuyển (LI-05) */
export const rentalHandoverMethods = ['DELIVERY', 'LOCAL_PICKUP'] as const;
export type RentalHandoverMethod = (typeof rentalHandoverMethods)[number];

export interface RentalPhoto {
  url: string;
  publicId: string;
}

export interface IRentalOrder {
  _id: Types.ObjectId;
  code: string;
  renterId: Types.ObjectId;
  ownerId: Types.ObjectId;
  toyId: Types.ObjectId;
  /** Chỉ có từ lúc người thuê nhận đồ; đơn cũ có sẵn từ lúc tạo */
  period?: {
    startDate: Date;
    endDate: Date;
  };
  /** Hạn chủ đồ giao hàng, ghi lúc người thuê thanh toán */
  shipDueAt?: Date;
  pricing: RentalPricing;
  /** Copy of the System Settings time limits taken at creation (GB-38); missing on older orders */
  policy?: Partial<RentalOrderPolicy>;
  /** Người thuê chưa có địa chỉ, hoặc đơn cũ, thì không có */
  delivery?: RentalDelivery;
  status: RentalOrderStatus;
  timer?: {
    kind: RentalTimerKind;
    dueAt: Date;
  };
  rejectionReason?: string;
  cancellation?: {
    by: RentalCancelActor;
    userId: Types.ObjectId;
    reason: string;
    fee: number;
    cancelledAt: Date;
  };
  handover?: {
    ownerPhotos: RentalPhoto[];
    shippedAt?: Date;
    /** Cách giao chủ đồ khai lúc xác nhận đã giao; đơn cũ không có */
    method?: RentalHandoverMethod;
    carrierName?: string;
    trackingCode?: string;
    /** Chủ đồ xác nhận lúc giao (GB-41) */
    ownerCheck?: HandoverCheck;
    renterPhotos: RentalPhoto[];
    receivedAt?: Date;
    /** Người thuê xác nhận lúc nhận (GB-41) */
    renterCheck?: HandoverCheck;
    autoConfirmed?: boolean;
  };
  rentalStartedAt?: Date;
  returnInfo?: {
    photos: RentalPhoto[];
    note?: string;
    requestedAt: Date;
    lateDays: number;
    lateFee: number;
    /** Người thuê xác nhận lúc trả (GB-41) */
    check?: HandoverCheck;
  };
  settlement?: {
    result: 'GOOD' | 'DAMAGED';
    evidencePhotos?: RentalPhoto[];
    description?: string;
    settledAt: Date;
    autoSettled?: boolean;
    /** Chủ đồ xác nhận lúc nhận lại đồ (GB-41); hệ thống tự quyết toán thì là "Đủ như mô tả" */
    check?: HandoverCheck;
    disputeId?: Types.ObjectId;
    /** Kết quả Admin giải quyết khiếu nại (UC19), để hai bên xem trên trang đơn */
    resolution?: RentalRulingSummary;
  };
  lastReminderAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export type RentalOrderDoc = HydratedDocument<IRentalOrder>;

const photoSchema = new Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String, required: true },
  },
  { _id: false },
);

const pricingSchema = new Schema(
  {
    days: { type: Number, required: true },
    dailyRate: { type: Number, required: true },
    rentalFee: { type: Number, required: true },
    depositAmount: { type: Number, required: true },
    platformFeeRate: { type: Number, required: true },
    platformFee: { type: Number, required: true },
    totalPayable: { type: Number, required: true },
    voucher: {
      type: new Schema(
        {
          voucherId: { type: String, required: true },
          code: { type: String, required: true },
          discountAmount: { type: Number, required: true },
        },
        { _id: false },
      ),
    },
  },
  { _id: false },
);

const policySchema = new Schema(
  Object.fromEntries(RENTAL_POLICY_FIELDS.map((field) => [field, { type: Number }])),
  { _id: false },
);

const deliverySchema = new Schema<RentalDelivery>(
  {
    recipientName: { type: String, required: true },
    phone: { type: String, required: true },
    province: { type: String, required: true },
    ward: { type: String, required: true },
    street: { type: String, required: true },
  },
  { _id: false },
);

const handoverCheckSchema = new Schema<HandoverCheck>(
  {
    complete: { type: Boolean, required: true },
    missingNote: { type: String },
    missingParts: { type: [String], default: undefined },
  },
  { _id: false },
);

const rentalOrderSchema = new Schema<IRentalOrder>(
  {
    code: { type: String, required: true },
    renterId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    toyId: { type: Schema.Types.ObjectId, ref: 'Toy', required: true },
    period: {
      startDate: { type: Date },
      endDate: { type: Date },
    },
    shipDueAt: { type: Date },
    pricing: { type: pricingSchema, required: true },
    policy: { type: policySchema },
    delivery: { type: deliverySchema },
    status: {
      type: String,
      required: true,
      enum: rentalOrderStatuses,
      default: 'PENDING',
    },
    timer: {
      kind: { type: String, enum: rentalTimerKinds },
      dueAt: { type: Date },
    },
    rejectionReason: { type: String },
    cancellation: {
      by: { type: String, enum: rentalCancelActors },
      userId: { type: Schema.Types.ObjectId, ref: 'User' },
      reason: { type: String },
      fee: { type: Number },
      cancelledAt: { type: Date },
    },
    handover: {
      ownerPhotos: { type: [photoSchema], default: [] },
      shippedAt: { type: Date },
      method: { type: String, enum: rentalHandoverMethods },
      carrierName: { type: String },
      trackingCode: { type: String },
      ownerCheck: { type: handoverCheckSchema },
      renterPhotos: { type: [photoSchema], default: [] },
      receivedAt: { type: Date },
      renterCheck: { type: handoverCheckSchema },
      autoConfirmed: { type: Boolean, default: false },
    },
    rentalStartedAt: { type: Date },
    returnInfo: {
      photos: { type: [photoSchema], default: [] },
      note: { type: String },
      requestedAt: { type: Date },
      lateDays: { type: Number, default: 0 },
      lateFee: { type: Number, default: 0 },
      check: { type: handoverCheckSchema },
    },
    settlement: {
      result: { type: String, enum: ['GOOD', 'DAMAGED'] },
      evidencePhotos: { type: [photoSchema], default: [] },
      description: { type: String },
      settledAt: { type: Date },
      autoSettled: { type: Boolean, default: false },
      check: { type: handoverCheckSchema },
      disputeId: { type: Schema.Types.ObjectId, ref: 'Dispute' },
      resolution: {
        type: new Schema(
          {
            ruling: { type: String, enum: disputeRulings, required: true },
            compensationAmount: { type: Number, required: true },
            rentRefundAmount: { type: Number, required: true },
            ownerAmount: { type: Number, required: true },
            renterAmount: { type: Number, required: true },
            platformFee: { type: Number, required: true },
            adminDecision: { type: String, required: true },
            resolvedAt: { type: Date, required: true },
          },
          { _id: false },
        ),
      },
    },
    lastReminderAt: { type: Date },
  },
  { timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' } },
);

rentalOrderSchema.index({ code: 1 }, { unique: true, name: 'code_unique' });
rentalOrderSchema.index({ renterId: 1, createdAt: -1 }, { name: 'renter_orders' });
rentalOrderSchema.index({ ownerId: 1, status: 1, createdAt: -1 }, { name: 'owner_orders' });
rentalOrderSchema.index({ toyId: 1, status: 1 }, { name: 'toy_active_orders' });
rentalOrderSchema.index(
  { 'timer.dueAt': 1 },
  { partialFilterExpression: { 'timer.dueAt': { $exists: true } }, name: 'timer_due' },
);

export const RentalOrder: Model<IRentalOrder> =
  (mongoose.models.RentalOrder as Model<IRentalOrder>) ||
  mongoose.model<IRentalOrder>('RentalOrder', rentalOrderSchema);

export default RentalOrder;
