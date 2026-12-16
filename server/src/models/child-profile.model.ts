import mongoose, { type Model, Schema } from 'mongoose';

import {
  CHILD_AVATAR_KEYS,
  CHILD_GENDERS,
  CHILD_PREFERRED_LISTING_TYPES,
  CHILD_RELATIONSHIPS,
  type ChildAvatarKey,
  type ChildGender,
  type ChildPreferredListingType,
  type ChildRelationship,
} from '../constants/child-profile.js';

/** Hồ sơ trẻ em của người dùng để cá nhân hóa tra cứu đồ chơi & trợ lý AI */
const childProfileSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    nickname: { type: String, required: true, trim: true, maxlength: 40 },
    relationship: {
      type: String,
      required: true,
      default: 'child',
      enum: CHILD_RELATIONSHIPS,
    },
    birthYear: { type: Number, required: true },
    birthMonth: { type: Number, required: true, min: 1, max: 12 },
    gender: {
      type: String,
      required: true,
      default: 'unspecified',
      enum: CHILD_GENDERS,
    },
    avatarKey: {
      type: String,
      required: true,
      default: 'star',
      enum: CHILD_AVATAR_KEYS,
    },
    favoriteCategoryIds: {
      type: [{ type: Schema.Types.ObjectId, ref: 'Category' }],
      default: [],
    },
    preferredListingType: {
      type: String,
      required: true,
      default: 'any',
      enum: CHILD_PREFERRED_LISTING_TYPES,
    },
    maxBudget: { type: Number, min: 0 },
    notes: { type: String, trim: true, maxlength: 200 },
    isDefault: { type: Boolean, required: true, default: false },
    // Xóa hồ sơ là xóa hẳn. 'hidden' chỉ còn ở dữ liệu cũ, dọn bằng db:purge-hidden-child-profiles
    status: { type: String, required: true, default: 'active', enum: ['active', 'hidden'] },
  },
  {
    collection: 'child_profiles',
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
  },
);

childProfileSchema.index(
  { userId: 1, status: 1, isDefault: -1, createdAt: 1 },
  { name: 'user_child_profiles' },
);
childProfileSchema.index(
  { userId: 1 },
  {
    unique: true,
    partialFilterExpression: { isDefault: true, status: 'active' },
    name: 'user_default_child_profile_unique',
  },
);

export interface IChildProfile {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  nickname: string;
  relationship: ChildRelationship;
  birthYear: number;
  birthMonth: number;
  gender: ChildGender;
  avatarKey: ChildAvatarKey;
  favoriteCategoryIds: mongoose.Types.ObjectId[];
  preferredListingType: ChildPreferredListingType;
  maxBudget?: number | undefined;
  notes?: string | undefined;
  isDefault: boolean;
  status: 'active' | 'hidden';
  createdAt: Date;
  updatedAt: Date;
}

export const ChildProfile: Model<IChildProfile> =
  (mongoose.models.ChildProfile as Model<IChildProfile>) ||
  mongoose.model<IChildProfile>('ChildProfile', childProfileSchema);

export default ChildProfile;
