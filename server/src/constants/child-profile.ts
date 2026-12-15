export const CHILD_RELATIONSHIPS = ['child', 'grandchild', 'sibling', 'other'] as const;
export type ChildRelationship = (typeof CHILD_RELATIONSHIPS)[number];

export const CHILD_GENDERS = ['boy', 'girl', 'unspecified'] as const;
export type ChildGender = (typeof CHILD_GENDERS)[number];

export const CHILD_AVATAR_KEYS = [
  'star',
  'bear',
  'dino',
  'rocket',
  'unicorn',
  'car',
  'cat',
  'flower',
] as const;
export type ChildAvatarKey = (typeof CHILD_AVATAR_KEYS)[number];

export const CHILD_PREFERRED_LISTING_TYPES = ['any', 'rent', 'sell', 'donate'] as const;
export type ChildPreferredListingType = (typeof CHILD_PREFERRED_LISTING_TYPES)[number];

export const MAX_CHILD_PROFILES = 10;
export const MAX_FAVORITE_CATEGORIES = 5;
export const MAX_CHILD_AGE_YEARS = 18;
export const SMALL_PARTS_CAUTION_MAX_AGE = 3;
export const MAX_CHILD_BUDGET_VND = 50_000_000;

export interface ChildAgeGroup {
  minAge: number;
  maxAge: number;
  label: string;
}

/** Khớp đúng 5 nhóm độ tuổi của hệ thống đồ chơi ToyFlow (UC05 / UC06) */
export const CHILD_AGE_GROUPS: readonly ChildAgeGroup[] = [
  { minAge: 0, maxAge: 1, label: '0 - 12 tháng tuổi' },
  { minAge: 1, maxAge: 3, label: '1 - 3 tuổi (Mầm non)' },
  { minAge: 3, maxAge: 6, label: '3 - 6 tuổi (Mẫu giáo)' },
  { minAge: 6, maxAge: 12, label: '6 - 12 tuổi (Tiểu học)' },
  { minAge: 12, maxAge: 99, label: '12+ tuổi' },
] as const;

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Trả về (year, month 1..12) hiện tại theo giờ Việt Nam (UTC+7). */
export function getVietnamYearMonth(now: Date = new Date()): { year: number; month: number } {
  const vn = new Date(now.getTime() + VIETNAM_OFFSET_MS);
  return {
    year: vn.getUTCFullYear(),
    month: vn.getUTCMonth() + 1,
  };
}

export interface ComputedChildAge {
  ageMonths: number;
  ageYears: number;
  ageLabel: string;
  ageGroup: ChildAgeGroup;
  needsSmallPartsCaution: boolean;
}

/**
 * Tính tuổi hiện tại của bé theo tháng/năm sinh (giờ Việt Nam).
 * Nếu birthYear/birthMonth lỡ lệch tương lai nhẹ do thay đổi múi giờ, clamp tối thiểu 0 tháng.
 */
export function computeChildAge(
  birthYear: number,
  birthMonth: number,
  now: Date = new Date(),
): ComputedChildAge {
  const current = getVietnamYearMonth(now);
  const rawMonths = (current.year - birthYear) * 12 + (current.month - birthMonth);
  const ageMonths = Math.max(0, rawMonths);
  const ageYears = Math.floor(ageMonths / 12);
  const ageLabel =
    ageYears === 0
      ? ageMonths === 0
        ? 'Dưới 1 tháng'
        : `${ageMonths} tháng`
      : `${ageYears} tuổi`;

  const ageGroup =
    CHILD_AGE_GROUPS.find((group) => ageYears >= group.minAge && ageYears < group.maxAge) ??
    CHILD_AGE_GROUPS[CHILD_AGE_GROUPS.length - 1]!;

  return {
    ageMonths,
    ageYears,
    ageLabel,
    ageGroup,
    needsSmallPartsCaution: ageYears < SMALL_PARTS_CAUTION_MAX_AGE,
  };
}
