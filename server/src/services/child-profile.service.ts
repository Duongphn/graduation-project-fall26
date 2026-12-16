import mongoose, { type Model } from 'mongoose';

import {
  MAX_CHILD_PROFILES,
  computeChildAge,
} from '../constants/child-profile.js';
import type {
  ChildFavoriteCategoryDto,
  ChildProfileDto,
} from '../interfaces/child-profile.ports.js';
import { Category, type ICategory } from '../models/category.model.js';
import { ChildProfile, type IChildProfile } from '../models/child-profile.model.js';
import { AppError } from '../utils/app-error.js';
import {
  type CreateChildProfileInput,
  type UpdateChildProfileInput,
  validateBirthYearMonth,
} from '../validations/child-profile.validation.js';

interface CategoryLean {
  _id: mongoose.Types.ObjectId;
  name: string;
  slug: string;
  status: string;
}

/**
 * Quản lý Hồ sơ trẻ em của người dùng (con/cháu/em nhỏ) để phục vụ tra cứu đồ chơi 1 chạm
 * và gợi ý trợ lý AI (chỉ truyền độ tuổi + danh mục, không truyền PII).
 */
export class ChildProfileService {
  public constructor(
    private readonly childProfileModel: Model<IChildProfile> = ChildProfile,
    private readonly categoryModel: Model<ICategory> = Category,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Danh sách hồ sơ đang dùng: mặc định lên đầu, sau đó theo thứ tự tạo */
  public async list(userId: string): Promise<ChildProfileDto[]> {
    const profiles = await this.childProfileModel
      .find({ userId, status: 'active' })
      .sort({ isDefault: -1, createdAt: 1, _id: 1 })
      .lean();

    const categoryMap = await this.loadActiveCategoryMap(
      profiles.flatMap((profile) => profile.favoriteCategoryIds ?? []),
    );
    return profiles.map((profile) => this.toDto(profile, categoryMap));
  }

  public async create(userId: string, input: CreateChildProfileInput): Promise<ChildProfileDto> {
    const birthError = validateBirthYearMonth(input.birthYear, input.birthMonth, this.now());
    if (birthError) {
      throw new AppError(400, 'VALIDATION_ERROR', birthError);
    }

    const activeCount = await this.childProfileModel.countDocuments({ userId, status: 'active' });
    if (activeCount >= MAX_CHILD_PROFILES) {
      throw new AppError(
        400,
        'CHILD_PROFILE_LIMIT_REACHED',
        `Mỗi tài khoản chỉ lưu tối đa ${MAX_CHILD_PROFILES} hồ sơ trẻ em.`,
      );
    }

    const categoryIds = input.favoriteCategoryIds ?? [];
    const categoryMap = await this.validateAndLoadCategories(categoryIds);

    const isDefault = activeCount === 0 || input.isDefault === true;
    if (isDefault && activeCount > 0) {
      await this.clearDefault(userId);
    }

    const normalizedBudget =
      input.preferredListingType === 'donate' || input.maxBudget === null
        ? undefined
        : input.maxBudget;
    const normalizedNotes = input.notes ? input.notes : undefined;

    const created = await this.childProfileModel.create({
      userId,
      nickname: input.nickname,
      relationship: input.relationship,
      birthYear: input.birthYear,
      birthMonth: input.birthMonth,
      gender: input.gender,
      avatarKey: input.avatarKey,
      favoriteCategoryIds: categoryIds.map((id) => new mongoose.Types.ObjectId(id)),
      preferredListingType: input.preferredListingType,
      ...(normalizedBudget !== undefined ? { maxBudget: normalizedBudget } : {}),
      ...(normalizedNotes !== undefined ? { notes: normalizedNotes } : {}),
      isDefault,
      status: 'active',
    });

    return this.toDto(created.toObject(), categoryMap);
  }

  public async update(
    userId: string,
    childId: string,
    input: UpdateChildProfileInput,
  ): Promise<ChildProfileDto> {
    const profile = await this.findOwned(userId, childId);

    const nextBirthYear = input.birthYear ?? profile.birthYear;
    const nextBirthMonth = input.birthMonth ?? profile.birthMonth;
    if (input.birthYear !== undefined || input.birthMonth !== undefined) {
      const birthError = validateBirthYearMonth(nextBirthYear, nextBirthMonth, this.now());
      if (birthError) {
        throw new AppError(400, 'VALIDATION_ERROR', birthError);
      }
      profile.birthYear = nextBirthYear;
      profile.birthMonth = nextBirthMonth;
    }

    let categoryMap: Map<string, ChildFavoriteCategoryDto>;
    if (input.favoriteCategoryIds !== undefined) {
      categoryMap = await this.validateAndLoadCategories(input.favoriteCategoryIds);
      profile.favoriteCategoryIds = input.favoriteCategoryIds.map(
        (id) => new mongoose.Types.ObjectId(id),
      );
    } else {
      categoryMap = await this.loadActiveCategoryMap(profile.favoriteCategoryIds ?? []);
    }

    if (input.nickname !== undefined) profile.nickname = input.nickname;
    if (input.relationship !== undefined) profile.relationship = input.relationship;
    if (input.gender !== undefined) profile.gender = input.gender;
    if (input.avatarKey !== undefined) profile.avatarKey = input.avatarKey;
    if (input.preferredListingType !== undefined) {
      profile.preferredListingType = input.preferredListingType;
    }

    if (profile.preferredListingType === 'donate') {
      profile.maxBudget = undefined;
    } else if (input.maxBudget !== undefined) {
      profile.maxBudget = input.maxBudget === null ? undefined : input.maxBudget;
    }

    if (input.notes !== undefined) {
      profile.notes = input.notes === null || input.notes === '' ? undefined : input.notes;
    }

    // Luôn giữ đúng 1 hồ sơ mặc định khi còn hồ sơ active (bỏ tick mặc định không làm mất mặc định)
    if (input.isDefault === true && !profile.isDefault) {
      await this.clearDefault(userId);
      profile.isDefault = true;
    }

    await profile.save();
    return this.toDto(profile.toObject(), categoryMap);
  }

  /** Xóa hẳn hồ sơ (dữ liệu trẻ em, UC37); nếu là mặc định thì tự chuyển mặc định sang hồ sơ active cũ nhất còn lại */
  public async remove(userId: string, childId: string): Promise<void> {
    const profile = await this.findOwned(userId, childId);
    await this.childProfileModel.deleteOne({ _id: profile._id, userId });

    if (profile.isDefault) {
      await this.childProfileModel.findOneAndUpdate(
        { userId, status: 'active' },
        { $set: { isDefault: true } },
        { sort: { createdAt: 1, _id: 1 } },
      );
    }
  }

  /** Xóa hẳn các hồ sơ từng bị xóa mềm (status hidden) trước khi remove() xóa thật */
  public async purgeHidden(): Promise<number> {
    const result = await this.childProfileModel.deleteMany({ status: 'hidden' });
    return result.deletedCount;
  }

  private async findOwned(userId: string, childId: string) {
    const profile = mongoose.Types.ObjectId.isValid(childId)
      ? await this.childProfileModel.findOne({ _id: childId, userId, status: 'active' })
      : null;
    if (!profile) {
      throw new AppError(404, 'CHILD_PROFILE_NOT_FOUND', 'Không tìm thấy hồ sơ trẻ em.');
    }
    return profile;
  }

  private async clearDefault(userId: string): Promise<void> {
    await this.childProfileModel.updateMany(
      { userId, isDefault: true, status: 'active' },
      { $set: { isDefault: false } },
    );
  }

  private async validateAndLoadCategories(
    categoryIds: string[],
  ): Promise<Map<string, ChildFavoriteCategoryDto>> {
    if (categoryIds.length === 0) return new Map();
    const docs = (await this.categoryModel
      .find({ _id: { $in: categoryIds }, status: { $regex: /^active$/i } })
      .select('_id name slug status')
      .lean()) as unknown as CategoryLean[];

    if (docs.length !== categoryIds.length) {
      throw new AppError(
        400,
        'INVALID_CATEGORY',
        'Một hoặc nhiều danh mục yêu thích không tồn tại hoặc đã ngừng hoạt động.',
      );
    }

    return new Map(
      docs.map((doc) => [
        doc._id.toString(),
        { id: doc._id.toString(), name: doc.name, slug: doc.slug },
      ]),
    );
  }

  private async loadActiveCategoryMap(
    categoryIds: mongoose.Types.ObjectId[],
  ): Promise<Map<string, ChildFavoriteCategoryDto>> {
    const uniqueIds = Array.from(new Set(categoryIds.map((id) => id.toString())));
    if (uniqueIds.length === 0) return new Map();
    const docs = (await this.categoryModel
      .find({ _id: { $in: uniqueIds }, status: { $regex: /^active$/i } })
      .select('_id name slug status')
      .lean()) as unknown as CategoryLean[];

    return new Map(
      docs.map((doc) => [
        doc._id.toString(),
        { id: doc._id.toString(), name: doc.name, slug: doc.slug },
      ]),
    );
  }

  private toDto(
    profile: IChildProfile,
    categoryMap: Map<string, ChildFavoriteCategoryDto>,
  ): ChildProfileDto {
    const age = computeChildAge(profile.birthYear, profile.birthMonth, this.now());
    const favoriteCategories: ChildFavoriteCategoryDto[] = [];
    for (const id of profile.favoriteCategoryIds ?? []) {
      const cat = categoryMap.get(id.toString());
      if (cat) favoriteCategories.push(cat);
    }

    return {
      id: profile._id.toString(),
      nickname: profile.nickname,
      relationship: profile.relationship,
      birthYear: profile.birthYear,
      birthMonth: profile.birthMonth,
      ageYears: age.ageYears,
      ageMonths: age.ageMonths,
      ageLabel: age.ageLabel,
      ageGroup: age.ageGroup,
      needsSmallPartsCaution: age.needsSmallPartsCaution,
      gender: profile.gender,
      avatarKey: profile.avatarKey,
      favoriteCategories,
      preferredListingType: profile.preferredListingType,
      ...(profile.maxBudget !== undefined ? { maxBudget: profile.maxBudget } : {}),
      ...(profile.notes ? { notes: profile.notes } : {}),
      isDefault: profile.isDefault,
      createdAt:
        profile.createdAt instanceof Date
          ? profile.createdAt.toISOString()
          : new Date(profile.createdAt).toISOString(),
      updatedAt:
        profile.updatedAt instanceof Date
          ? profile.updatedAt.toISOString()
          : new Date(profile.updatedAt).toISOString(),
    };
  }
}
