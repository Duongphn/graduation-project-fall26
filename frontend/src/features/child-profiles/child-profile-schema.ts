import { z } from 'zod'
import type {
  ChildAvatarKey,
  ChildGender,
  ChildPreferredListingType,
  ChildRelationship,
} from './child-profile-api'

export const MAX_CHILD_PROFILES = 10
export const MAX_FAVORITE_CATEGORIES = 5
export const MAX_CHILD_AGE_YEARS = 18

export const RELATIONSHIP_LABELS: Record<ChildRelationship, string> = {
  child: 'Con',
  grandchild: 'Cháu',
  sibling: 'Em',
  other: 'Bé khác',
}

export const GENDER_LABELS: Record<ChildGender, string> = {
  unspecified: 'Không chọn',
  boy: 'Bé trai',
  girl: 'Bé gái',
}

export const LISTING_TYPE_LABELS: Record<ChildPreferredListingType, string> = {
  any: 'Tất cả (Thuê, mua & tặng)',
  rent: 'Ưu tiên thuê theo ngày',
  sell: 'Ưu tiên mua lại',
  donate: 'Ưu tiên đồ tặng',
}

export const LISTING_TYPE_SHORT_LABELS: Record<ChildPreferredListingType, string> = {
  any: 'Mọi hình thức',
  rent: 'Thuê theo ngày',
  sell: 'Mua lại',
  donate: 'Đồ tặng',
}

export const AVATAR_OPTIONS: Array<{ key: ChildAvatarKey; emoji: string; label: string }> = [
  { key: 'star', emoji: '⭐', label: 'Ngôi sao' },
  { key: 'bear', emoji: '🧸', label: 'Gấu bông' },
  { key: 'dino', emoji: '🦕', label: 'Khủng long' },
  { key: 'rocket', emoji: '🚀', label: 'Tên lửa' },
  { key: 'unicorn', emoji: '🦄', label: 'Kỳ lân' },
  { key: 'car', emoji: '🚗', label: 'Ô tô' },
  { key: 'cat', emoji: '🐱', label: 'Mèo con' },
  { key: 'flower', emoji: '🌸', label: 'Hoa nhỏ' },
]

export const getAvatarEmoji = (key: ChildAvatarKey): string =>
  AVATAR_OPTIONS.find((item) => item.key === key)?.emoji ?? '⭐'

export function getBirthYearOptions(now: Date = new Date()): number[] {
  const currentYear = now.getFullYear()
  const years: number[] = []
  for (let y = currentYear; y >= currentYear - MAX_CHILD_AGE_YEARS; y -= 1) {
    years.push(y)
  }
  return years
}

export const BIRTH_MONTH_OPTIONS = Array.from({ length: 12 }, (_, idx) => idx + 1)

export const childProfileFormSchema = z
  .object({
    nickname: z
      .string()
      .trim()
      .min(1, 'Nhập tên gọi thân mật của bé (tối đa 40 ký tự).')
      .max(40, 'Tên gọi thân mật tối đa 40 ký tự.'),
    relationship: z.enum(['child', 'grandchild', 'sibling', 'other']),
    birthYear: z.number().int().min(1990).max(2100),
    birthMonth: z.number().int().min(1).max(12),
    gender: z.enum(['boy', 'girl', 'unspecified']),
    avatarKey: z.enum(['star', 'bear', 'dino', 'rocket', 'unicorn', 'car', 'cat', 'flower']),
    favoriteCategoryIds: z
      .array(z.string())
      .max(MAX_FAVORITE_CATEGORIES, `Chọn tối đa ${MAX_FAVORITE_CATEGORIES} danh mục yêu thích.`),
    preferredListingType: z.enum(['any', 'rent', 'sell', 'donate']),
    maxBudgetText: z.string().trim(),
    notes: z.string().trim().max(200, 'Ghi chú tối đa 200 ký tự.'),
    isDefault: z.boolean(),
  })
  .superRefine((values, ctx) => {
    const now = new Date()
    const diffMonths = (now.getFullYear() - values.birthYear) * 12 + (now.getMonth() + 1 - values.birthMonth)
    if (diffMonths < 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['birthMonth'],
        message: 'Tháng/năm sinh không được ở tương lai.',
      })
    } else if (diffMonths > MAX_CHILD_AGE_YEARS * 12 + 11) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['birthYear'],
        message: `Hồ sơ trẻ em hỗ trợ từ 0 đến ${MAX_CHILD_AGE_YEARS} tuổi.`,
      })
    }

    if (values.preferredListingType !== 'donate' && values.maxBudgetText !== '') {
      const cleaned = Number(values.maxBudgetText.replace(/[.,\s]/g, ''))
      if (!Number.isInteger(cleaned) || cleaned < 1_000 || cleaned > 50_000_000) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['maxBudgetText'],
          message: 'Ngân sách tối đa cần từ 1.000 ₫ đến 50.000.000 ₫ (hoặc để trống).',
        })
      }
    }
  })

export type ChildProfileFormValues = z.infer<typeof childProfileFormSchema>

/** Định dạng chuỗi chữ số tiền VND với dấu chấm ngăn cách hàng nghìn: "100000" -> "100.000". */
export function formatBudgetInput(raw: string): string {
  const digits = raw.replace(/\D/g, '')
  if (!digits) return ''
  const normalized = digits.replace(/^0+(?=\d)/, '')
  return normalized.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}
