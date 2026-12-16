import mongoose, { type Model, Schema } from 'mongoose';

import {
  TOY_BOX_ITEM_STATUSES,
  TOY_BOX_SOURCES,
  type ToyBoxItemStatus,
  type ToyBoxSource,
} from '../constants/toy-box.js';

/**
 * Bản chụp tin gốc lúc món đồ vào Toy box. Cần chụp vì người bán có thể xóa hẳn tin cũ (và ảnh
 * Cloudinary của nó) sau khi đơn hoàn tất; ảnh chỉ để tham khảo, đăng lại phải chụp ảnh mới.
 */
export interface ToyBoxSnapshot {
  title: string;
  description: string;
  condition: string;
  categoryId: mongoose.Types.ObjectId;
  ageRange: { minAge: number; maxAge: number };
  listingType: string;
  /** Giá đã trả (đơn mua) hoặc 0 (được tặng). */
  price: number;
  imageUrls: string[];
}

const snapshotSchema = new Schema(
  {
    title: { type: String, required: true },
    description: { type: String, required: true },
    condition: { type: String, required: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true },
    ageRange: {
      minAge: { type: Number, required: true },
      maxAge: { type: Number, required: true },
    },
    listingType: { type: String, required: true },
    price: { type: Number, required: true, default: 0 },
    imageUrls: { type: [String], default: [] },
  },
  { _id: false },
);

/** UC38 Toy box: đồ chơi người dùng đã mua hoặc được tặng, để nhắc khi chật tuổi và đăng lại. */
const toyBoxItemSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    source: {
      kind: { type: String, required: true, enum: TOY_BOX_SOURCES },
      // PurchaseOrder._id hoặc DonationRequest._id
      refId: { type: Schema.Types.ObjectId, required: true },
    },
    originalToyId: { type: Schema.Types.ObjectId, ref: 'Toy', required: true },
    acquiredAt: { type: Date, required: true },
    snapshot: { type: snapshotSchema, required: true },
    status: { type: String, required: true, default: 'in_box', enum: TOY_BOX_ITEM_STATUSES },
    // Mỗi món chỉ được nhắc chật tuổi một lần.
    outgrownNotifiedAt: { type: Date },
    relistedToyId: { type: Schema.Types.ObjectId, ref: 'Toy' },
    relistedAs: { type: String, enum: ['rent', 'sell', 'donate'] },
    relistedAt: { type: Date },
    removedAt: { type: Date },
  },
  {
    collection: 'toy_box_items',
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
  },
);

// Sync chạy lặp lại không tạo trùng: mỗi đơn nguồn chỉ cho ra một món.
toyBoxItemSchema.index({ 'source.kind': 1, 'source.refId': 1 }, { unique: true, name: 'source_unique' });
toyBoxItemSchema.index({ userId: 1, status: 1, acquiredAt: -1 }, { name: 'user_toy_box' });
toyBoxItemSchema.index(
  { status: 1, outgrownNotifiedAt: 1 },
  { name: 'reminder_candidates' },
);
// Một tin mới chỉ gắn được với một món trong Toy box.
toyBoxItemSchema.index(
  { relistedToyId: 1 },
  {
    unique: true,
    partialFilterExpression: { relistedToyId: { $type: 'objectId' } },
    name: 'relisted_toy_unique',
  },
);

export interface IToyBoxItem {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  source: { kind: ToyBoxSource; refId: mongoose.Types.ObjectId };
  originalToyId: mongoose.Types.ObjectId;
  acquiredAt: Date;
  snapshot: ToyBoxSnapshot;
  status: ToyBoxItemStatus;
  outgrownNotifiedAt?: Date | undefined;
  relistedToyId?: mongoose.Types.ObjectId | undefined;
  relistedAs?: 'rent' | 'sell' | 'donate' | undefined;
  relistedAt?: Date | undefined;
  removedAt?: Date | undefined;
  createdAt: Date;
  updatedAt: Date;
}

export const ToyBoxItem: Model<IToyBoxItem> =
  (mongoose.models.ToyBoxItem as Model<IToyBoxItem>) ||
  mongoose.model<IToyBoxItem>('ToyBoxItem', toyBoxItemSchema);

export default ToyBoxItem;
