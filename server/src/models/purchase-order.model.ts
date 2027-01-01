import mongoose, { type Model, Schema, type Types } from 'mongoose';
import { resaleOrderStatuses, type ResaleOrderStatus } from '../constants/resale-order-status.js';

export interface PurchaseDeliveryInfo {
  recipientName: string;
  recipientPhone: string;
  province?: string;
  district?: string;
  ward?: string;
  street?: string;
  notes?: string;
}

export interface PurchasePhoto {
  url: string;
  publicId?: string | undefined;
}

export interface PurchaseShippingInfo {
  carrierName: string;
  trackingCode?: string | undefined;
  photos?: PurchasePhoto[] | undefined;
  shippedAt?: Date | undefined;
  note?: string | undefined;
}

export interface PurchaseSettlement {
  settledAt: Date;
  sellerReceived: number;
  platformFee: number;
  autoSettled?: boolean | undefined;
}

/** Ai hủy đơn: người mua, người bán, job tự hủy khi quá hạn gửi hàng, hay Admin hoàn tiền đơn đã gửi (UC29) */
export const purchaseCancelSources = ['BUYER', 'SELLER', 'SYSTEM', 'ADMIN'] as const;
export type PurchaseCancelSource = (typeof purchaseCancelSources)[number];

export interface PurchaseCancellation {
  by: PurchaseCancelSource;
  /** Người bấm hủy; không có khi job tự hủy */
  userId?: Types.ObjectId | undefined;
  reason: string;
}

/**
 * Admin giữ tiền của đơn khi người mua đã báo cáo người bán (UC28, UC29): JOB-08 không tự trả
 * tiền cho người bán cho đến khi Admin bỏ giữ. Người mua vẫn tự xác nhận đã nhận được.
 */
export interface PurchasePayoutHold {
  heldAt: Date;
  heldBy: Types.ObjectId;
  reportId: Types.ObjectId;
  note: string;
}

export interface PurchasePricing {
  itemPrice: number;
  shippingFee: number;
  platformFee: number;
  /** Commission rate (fraction) from System Settings when the order was created (GB-38) */
  platformFeeRate?: number | undefined;
  totalPayable: number;
  sellerNet: number;
}

const deliveryInfoSchema = new Schema(
  {
    recipientName: { type: String, default: '' },
    recipientPhone: { type: String, default: '' },
    province: { type: String },
    district: { type: String },
    ward: { type: String },
    street: { type: String },
    notes: { type: String },
  },
  { _id: false },
);

const photoSchema = new Schema(
  {
    url: { type: String, required: true },
    publicId: { type: String },
  },
  { _id: false },
);

const shippingInfoSchema = new Schema(
  {
    carrierName: { type: String, default: '' },
    trackingCode: { type: String, default: '' },
    photos: { type: [photoSchema], default: [] },
    shippedAt: { type: Date },
    note: { type: String },
  },
  { _id: false },
);

const settlementSchema = new Schema(
  {
    settledAt: { type: Date, required: true },
    sellerReceived: { type: Number, required: true },
    platformFee: { type: Number, required: true },
    autoSettled: { type: Boolean, default: false },
  },
  { _id: false },
);

const pricingSchema = new Schema(
  {
    itemPrice: { type: Number, required: true },
    shippingFee: { type: Number, required: true, default: 0 },
    platformFee: { type: Number, required: true, default: 0 },
    platformFeeRate: { type: Number },
    totalPayable: { type: Number, required: true },
    sellerNet: { type: Number, required: true },
  },
  { _id: false },
);

/** Time limits from System Settings kept on the order at creation (UC30, GB-38) */
export interface PurchasePolicy {
  shipDeadlineHours: number;
  autoCompleteDays: number;
}

const policySchema = new Schema(
  {
    shipDeadlineHours: { type: Number, required: true },
    autoCompleteDays: { type: Number, required: true },
  },
  { _id: false },
);

const cancellationSchema = new Schema(
  {
    by: { type: String, required: true, enum: purchaseCancelSources },
    userId: { type: Schema.Types.ObjectId, ref: 'User' },
    reason: { type: String, required: true },
  },
  { _id: false },
);

const payoutHoldSchema = new Schema(
  {
    heldAt: { type: Date, required: true },
    heldBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    reportId: { type: Schema.Types.ObjectId, ref: 'ViolationReport', required: true },
    note: { type: String, required: true },
  },
  { _id: false },
);

const purchaseOrderSchema = new Schema(
  {
    code: { type: String, required: true },
    buyerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    sellerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    toyId: { type: Schema.Types.ObjectId, ref: 'Toy', required: true },
    itemDetails: { type: String, required: true },
    price: { type: Number, required: true },
    deliveryMethod: { type: String, required: true, enum: ['DELIVERY', 'LOCAL_PICKUP'] },
    deliveryInfo: { type: deliveryInfoSchema },
    shippingInfo: { type: shippingInfoSchema },
    pricing: { type: pricingSchema },
    policy: { type: policySchema },
    status: {
      type: String,
      required: true,
      enum: resaleOrderStatuses,
      default: 'PENDING',
    },
    paidAt: { type: Date },
    shippedAt: { type: Date },
    deliveredAt: { type: Date },
    receiptPhotos: { type: [photoSchema], default: [] },
    receiptNote: { type: String },
    completedAt: { type: Date },
    cancelledAt: { type: Date },
    cancellation: { type: cancellationSchema },
    settlement: { type: settlementSchema },
    payoutHold: { type: payoutHoldSchema },
    timer: {
      dueAt: { type: Date },
    },
  },
  { timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' } },
);

// Tạo các Index đồng bộ tuyệt đối với Atlas
purchaseOrderSchema.index({ code: 1 }, { unique: true, name: 'code_unique' });
purchaseOrderSchema.index({ buyerId: 1, status: 1, createdAt: -1 }, { name: 'buyer_orders' });
purchaseOrderSchema.index({ sellerId: 1, status: 1, createdAt: -1 }, { name: 'seller_orders' });
purchaseOrderSchema.index({ toyId: 1, status: 1 }, { name: 'toy_orders' });
purchaseOrderSchema.index(
  { 'timer.dueAt': 1 },
  { partialFilterExpression: { 'timer.dueAt': { $exists: true } }, name: 'timer_due' },
);

export interface IPurchaseOrder {
  _id: Types.ObjectId;
  code: string;
  buyerId: Types.ObjectId;
  sellerId: Types.ObjectId;
  toyId: Types.ObjectId;
  itemDetails: string;
  price: number;
  deliveryMethod: string;
  deliveryInfo?: PurchaseDeliveryInfo;
  shippingInfo?: PurchaseShippingInfo;
  pricing?: PurchasePricing;
  policy?: PurchasePolicy | undefined;
  status: ResaleOrderStatus;
  paidAt?: Date;
  shippedAt?: Date;
  deliveredAt?: Date;
  receiptPhotos?: PurchasePhoto[];
  receiptNote?: string;
  completedAt?: Date;
  cancelledAt?: Date;
  cancellation?: PurchaseCancellation | undefined;
  settlement?: PurchaseSettlement | undefined;
  payoutHold?: PurchasePayoutHold | undefined;
  timer?: {
    dueAt?: Date | undefined;
  } | undefined;
  createdAt: Date;
  updatedAt: Date;
}

export const PurchaseOrder: Model<IPurchaseOrder> =
  (mongoose.models.PurchaseOrder as Model<IPurchaseOrder>) ||
  mongoose.model<IPurchaseOrder>('PurchaseOrder', purchaseOrderSchema);

export default PurchaseOrder;
