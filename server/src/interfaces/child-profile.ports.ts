import type {
  ChildAgeGroup,
  ChildAvatarKey,
  ChildGender,
  ChildPreferredListingType,
  ChildRelationship,
} from '../constants/child-profile.js';

export interface ChildFavoriteCategoryDto {
  id: string;
  name: string;
  slug: string;
}

export interface ChildProfileDto {
  id: string;
  nickname: string;
  relationship: ChildRelationship;
  birthYear: number;
  birthMonth: number;
  ageYears: number;
  ageMonths: number;
  ageLabel: string;
  ageGroup: ChildAgeGroup;
  needsSmallPartsCaution: boolean;
  gender: ChildGender;
  avatarKey: ChildAvatarKey;
  favoriteCategories: ChildFavoriteCategoryDto[];
  preferredListingType: ChildPreferredListingType;
  maxBudget?: number;
  notes?: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}
