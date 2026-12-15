import { z } from 'zod';
import {
  CHILD_AVATAR_KEYS,
  CHILD_GENDERS,
  CHILD_PREFERRED_LISTING_TYPES,
  CHILD_RELATIONSHIPS,
  MAX_CHILD_AGE_YEARS,
  MAX_CHILD_BUDGET_VND,
  MAX_FAVORITE_CATEGORIES,
  getVietnamYearMonth,
} from '../constants/child-profile.js';

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;

const nicknameSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/\s+/g, ' '))
  .refine((value) => value.length >= 1 && value.length <= 40, {
    message: 'Tên gọi thân mật của bé cần từ 1 đến 40 ký tự.',
  });

const favoriteCategoryIdsSchema = z
  .array(z.string().regex(OBJECT_ID_REGEX, 'Mã danh mục yêu thích không hợp lệ.'))
  .max(MAX_FAVORITE_CATEGORIES, `Chọn tối đa ${MAX_FAVORITE_CATEGORIES} danh mục yêu thích.`)
  .transform((ids) => Array.from(new Set(ids)));

const maxBudgetSchema = z
  .number()
  .int('Ngân sách tối đa phải là số nguyên (VND).')
  .min(1_000, 'Ngân sách tối đa cần từ 1.000 đ trở lên (hoặc để trống nếu không giới hạn).')
  .max(MAX_CHILD_BUDGET_VND, 'Ngân sách tối đa không vượt quá 50.000.000 đ.');

const notesSchema = z
  .string()
  .trim()
  .max(200, 'Ghi chú tối đa 200 ký tự.');

export function validateBirthYearMonth(
  birthYear: number,
  birthMonth: number,
  now: Date = new Date(),
): string | null {
  const current = getVietnamYearMonth(now);
  const diffMonths = (current.year - birthYear) * 12 + (current.month - birthMonth);
  if (diffMonths < 0) {
    return 'Tháng/năm sinh không được ở tương lai.';
  }
  if (diffMonths > MAX_CHILD_AGE_YEARS * 12 + 11) {
    return `Hồ sơ trẻ em hỗ trợ độ tuổi từ 0 đến ${MAX_CHILD_AGE_YEARS} tuổi.`;
  }
  return null;
}

const baseFields = {
  nickname: nicknameSchema,
  relationship: z.enum(CHILD_RELATIONSHIPS),
  birthYear: z.number().int('Năm sinh phải là số nguyên.'),
  birthMonth: z
    .number()
    .int('Tháng sinh phải là số nguyên.')
    .min(1, 'Tháng sinh phải từ 1 đến 12.')
    .max(12, 'Tháng sinh phải từ 1 đến 12.'),
  gender: z.enum(CHILD_GENDERS),
  avatarKey: z.enum(CHILD_AVATAR_KEYS),
  favoriteCategoryIds: favoriteCategoryIdsSchema,
  preferredListingType: z.enum(CHILD_PREFERRED_LISTING_TYPES),
  maxBudget: maxBudgetSchema.nullable(),
  notes: notesSchema.nullable(),
  isDefault: z.boolean(),
};

export const createChildProfileSchema = z
  .object({
    nickname: baseFields.nickname,
    relationship: baseFields.relationship.optional().default('child'),
    birthYear: baseFields.birthYear.min(1990, 'Năm sinh không hợp lệ.').max(2100, 'Năm sinh không hợp lệ.'),
    birthMonth: baseFields.birthMonth,
    gender: baseFields.gender.optional().default('unspecified'),
    avatarKey: baseFields.avatarKey.optional().default('star'),
    favoriteCategoryIds: baseFields.favoriteCategoryIds.optional().default([]),
    preferredListingType: baseFields.preferredListingType.optional().default('any'),
    maxBudget: baseFields.maxBudget.optional(),
    notes: baseFields.notes.optional(),
    isDefault: baseFields.isDefault.optional(),
  })
  .strict();

export const updateChildProfileSchema = z
  .object(baseFields)
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Không có thông tin nào để cập nhật.',
  });

export const childProfileIdParamsSchema = z.object({
  childId: z.string().regex(OBJECT_ID_REGEX, 'Mã hồ sơ trẻ em không hợp lệ.'),
});

export type CreateChildProfileInput = z.infer<typeof createChildProfileSchema>;
export type UpdateChildProfileInput = z.infer<typeof updateChildProfileSchema>;
