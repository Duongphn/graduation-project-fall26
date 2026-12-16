import type { DonationPostValues } from '../donations/donation-post-schema'
import { AGE_OPTIONS, CONDITION_OPTIONS, type ListingFormValues } from '../toy-listings/toy-listing-schema'
import { PATHS } from '../../routes/paths'
import type { ToyBoxRelistDraft } from './toy-box-api'

/** Tham số URL của form đăng tin / quyên góp: mở form điền sẵn từ một món trong Toy box */
export const TOY_BOX_PARAM = 'fromToyBox'

export type RelistListingType = 'rent' | 'sell'

export const relistListingPath = (itemId: string, listingType: RelistListingType) =>
  `${PATHS.newListing}?${new URLSearchParams({ [TOY_BOX_PARAM]: itemId, type: listingType }).toString()}`

export const relistDonationPath = (itemId: string) =>
  `${PATHS.newDonation}?${new URLSearchParams({ [TOY_BOX_PARAM]: itemId }).toString()}`

/** `?type=` của form đăng tin; không hợp lệ thì theo loại tin cũ (tin tặng → bán lại) */
export const parseRelistListingType = (raw: string | null, draft?: ToyBoxRelistDraft): RelistListingType =>
  raw === 'rent' || raw === 'sell' ? raw : draft?.originalListingType === 'rent' ? 'rent' : 'sell'

/**
 * Trường chung của hai form. Tình trạng và độ tuổi chỉ điền khi khớp lựa chọn có sẵn của form
 * (tin cũ có thể lưu giá trị tự do). Giá để trống: người dùng đặt giá mới, giá cũ chỉ để tham khảo.
 */
function sharedValues(draft: ToyBoxRelistDraft) {
  const age = AGE_OPTIONS.find(
    (option) => option.minAge === draft.ageRange.minAge && option.maxAge === draft.ageRange.maxAge,
  )
  const condition = CONDITION_OPTIONS.some((option) => option.value === draft.condition) ? draft.condition : ''
  return {
    title: draft.title,
    description: draft.description,
    categoryId: draft.categoryId ?? '',
    condition,
    ...(age ? { minAge: age.minAge, maxAge: age.maxAge } : {}),
  }
}

export const draftToListingValues = (
  draft: ToyBoxRelistDraft,
  listingType: RelistListingType,
): Partial<ListingFormValues> => ({ ...sharedValues(draft), listingType })

export const draftToDonationValues = (draft: ToyBoxRelistDraft): Partial<DonationPostValues> => sharedValues(draft)
