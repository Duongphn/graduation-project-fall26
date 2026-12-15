import { httpClient, type ApiResponse } from '../../services/http-client'
import type { AdvisorFilters } from '../ai-chat/ai-chat-api'
import type { CatalogFilters } from '../toy-catalog/toy-catalog-api'

export type ChildRelationship = 'child' | 'grandchild' | 'sibling' | 'other'
export type ChildGender = 'boy' | 'girl' | 'unspecified'
export type ChildAvatarKey = 'star' | 'bear' | 'dino' | 'rocket' | 'unicorn' | 'car' | 'cat' | 'flower'
export type ChildPreferredListingType = 'any' | 'rent' | 'sell' | 'donate'

export interface ChildFavoriteCategory {
  id: string
  name: string
  slug: string
}

export interface ChildAgeGroup {
  minAge: number
  maxAge: number
  label: string
}

export interface ChildProfile {
  id: string
  nickname: string
  relationship: ChildRelationship
  birthYear: number
  birthMonth: number
  ageYears: number
  ageMonths: number
  ageLabel: string
  ageGroup: ChildAgeGroup
  needsSmallPartsCaution: boolean
  gender: ChildGender
  avatarKey: ChildAvatarKey
  favoriteCategories: ChildFavoriteCategory[]
  preferredListingType: ChildPreferredListingType
  maxBudget?: number
  notes?: string
  isDefault: boolean
  createdAt: string
  updatedAt: string
}

export interface ChildProfilePayload {
  nickname: string
  relationship: ChildRelationship
  birthYear: number
  birthMonth: number
  gender: ChildGender
  avatarKey: ChildAvatarKey
  favoriteCategoryIds: string[]
  preferredListingType: ChildPreferredListingType
  maxBudget?: number | null
  notes?: string | null
  isDefault?: boolean
}

export async function fetchChildProfiles(): Promise<ChildProfile[]> {
  const { data } = await httpClient.get<ApiResponse<ChildProfile[]>>('/users/child-profiles')
  return data.data
}

export async function createChildProfile(payload: ChildProfilePayload): Promise<ChildProfile> {
  const { data } = await httpClient.post<ApiResponse<ChildProfile>>('/users/child-profiles', payload)
  return data.data
}

export async function updateChildProfile(
  childId: string,
  payload: Partial<ChildProfilePayload>,
): Promise<ChildProfile> {
  const { data } = await httpClient.patch<ApiResponse<ChildProfile>>(`/users/child-profiles/${childId}`, payload)
  return data.data
}

export async function deleteChildProfile(childId: string): Promise<void> {
  await httpClient.delete(`/users/child-profiles/${childId}`)
}

/** Chuyển hồ sơ bé thành bộ lọc tra cứu trên /toys (hỗ trợ 1 hoặc nhiều danh mục yêu thích) */
export function buildChildCatalogFilterPatch(profile: ChildProfile): Partial<CatalogFilters> {
  const categoryIds = profile.favoriteCategories.map((category) => category.id)
  const listingType = profile.preferredListingType === 'any' ? undefined : profile.preferredListingType
  const maxPrice =
    profile.maxBudget !== undefined && profile.preferredListingType !== 'donate'
      ? profile.maxBudget
      : undefined

  return {
    ageMin: profile.ageYears,
    ageMax: profile.ageYears,
    categoryId: categoryIds.length === 1 ? categoryIds[0] : undefined,
    categoryIds: categoryIds.length > 1 ? categoryIds.join(',') : undefined,
    type: listingType,
    minPrice: undefined,
    maxPrice,
  }
}

/** Kiểm tra xem bộ lọc hiện tại trên /toys có đang khớp đúng với hồ sơ bé này không */
export function isChildProfileActiveOnCatalog(profile: ChildProfile, filters: CatalogFilters): boolean {
  const expected = buildChildCatalogFilterPatch(profile)
  return (
    filters.ageMin === expected.ageMin &&
    filters.ageMax === expected.ageMax &&
    filters.categoryId === expected.categoryId &&
    filters.categoryIds === expected.categoryIds &&
    filters.type === expected.type &&
    filters.maxPrice === expected.maxPrice
  )
}

/**
 * Tạo bộ lọc ẩn danh cho Trợ lý AI Robo (tuyệt đối KHÔNG truyền tên gọi hay ghi chú cá nhân của bé).
 */
export function buildChildAdvisorRequest(profile: ChildProfile): { filters: AdvisorFilters; label: string } {
  const firstCategory = profile.favoriteCategories[0]
  const listingType: AdvisorFilters['listingType'] =
    profile.preferredListingType === 'rent' || profile.preferredListingType === 'sell'
      ? profile.preferredListingType
      : 'any'
  const maxPrice =
    listingType !== 'any' || profile.preferredListingType === 'any'
      ? (profile.maxBudget ?? null)
      : null

  const filters: AdvisorFilters = {
    ageYears: profile.ageYears,
    category: firstCategory ? firstCategory.slug : 'any',
    listingType,
    maxPrice,
    area: '',
  }

  const parts = [`Bé ${profile.ageLabel}`]
  if (firstCategory) parts.push(firstCategory.name)
  if (listingType === 'rent') parts.push('Thuê')
  if (listingType === 'sell') parts.push('Mua lại')
  if (maxPrice !== null && maxPrice > 0) parts.push(`≤ ${maxPrice.toLocaleString('vi-VN')} ₫`)

  return { filters, label: `Gợi ý theo hồ sơ: ${parts.join(' · ')}` }
}
