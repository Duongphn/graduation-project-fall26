import { httpClient } from '../../services/http-client'
import type { RatingSummary } from '../reviews/reviews-api'
import type { ListingType, ToyImage } from '../toy-listings/toy-listing-api'

/** GET /toys, /toys/:id, /toys/:id/availability: JSON thô, không bọc envelope (xem server toy-catalog.controller) */

export type CatalogSort = 'relevance' | 'newest' | 'price_asc' | 'price_desc' | 'distance' | 'rating'

/** Bộ lọc tìm kiếm, khớp tham số query của GET /toys */
export interface CatalogFilters {
  q?: string
  type?: ListingType | 'donate'
  categoryId?: string
  /** Nhiều danh mục cách nhau bởi dấu phẩy (tối đa 5, dùng khi tra cứu từ Hồ sơ trẻ em) */
  categoryIds?: string
  ageMin?: number
  ageMax?: number
  minPrice?: number
  maxPrice?: number
  province?: string
  lat?: number
  lng?: number
  radiusKm?: number
  sort?: CatalogSort
  page: number
  /** Số món mỗi trang; bỏ trống thì dùng CATALOG_PAGE_SIZE */
  limit?: number
}

interface CategoryRef {
  id: string
  name: string
  slug: string
}

export type ToyRentalState = 'pending' | 'rented'

export const RENTAL_STATE_LABELS: Record<ToyRentalState, string> = {
  pending: 'Đang có yêu cầu thuê',
  rented: 'Đang được thuê',
}

export interface ToyCard {
  id: string
  title: string
  primaryImage: ToyImage | null
  /** Tab "Tất cả" và "Đồ chơi cùng danh mục" có cả tin quyên góp ('donate', priceOrRate 0) */
  listingType: ListingType | 'donate'
  priceOrRate: number
  depositPrice: number | null
  category: CategoryRef
  ageRange: { minAge: number; maxAge: number }
  condition: string
  /** GeoJSON Point: coordinates là [kinh độ, vĩ độ] */
  location?: { type: string; coordinates: [number, number] } | null
  /** Điểm trung bình người thuê chấm; server cũ có thể chưa gửi */
  rating?: RatingSummary
  /** Món cho thuê đang có đơn: chờ chủ đồ duyệt hay đã được thuê; không có là đang rảnh */
  rentalState?: ToyRentalState
  createdAt: string
}

export interface ToyDetail extends Omit<ToyCard, 'primaryImage'> {
  /** 'donate': tin quyên góp (priceOrRate 0), người khác gửi yêu cầu nhận đồ */
  description: string
  images: ToyImage[]
  owner: {
    id: string
    displayName: string
    avatar?: string
    /** Điểm người thuê và người mua chấm cho chủ đồ */
    rating?: RatingSummary
    /** Thời gian trả lời tin nhắn trung bình (phút); null khi chưa trả lời ai gần đây */
    responseMinutes?: number | null
  }
  updatedAt: string
  /** Món bán lại đã có đơn mua hoàn tất (DEF-ST-87): trang vẫn mở, hiện "Đã bán", không có nút mua */
  sold?: boolean
}

export type SuggestionFilter = 'keyword' | 'category' | 'type' | 'ageRange' | 'priceRange' | 'area'

/** Gợi ý nới bộ lọc, backend chỉ trả về khi không có kết quả */
export interface SearchSuggestion {
  filter: SuggestionFilter
  action: 'remove' | 'widen' | 'increaseRadius'
  message: string
}

export interface ToySearchResult {
  items: ToyCard[]
  total: number
  page: number
  limit: number
  suggestions: SearchSuggestion[]
}

export async function searchToys(filters: CatalogFilters): Promise<ToySearchResult> {
  const { data } = await httpClient.get<ToySearchResult>('/toys', { params: filters })
  return data
}

export async function fetchToyDetail(toyId: string): Promise<ToyDetail> {
  const { data } = await httpClient.get<ToyDetail>(`/toys/${toyId}`)
  return data
}

export interface ToyAvailability {
  available: boolean
  state?: ToyRentalState
  /** Đơn đang giữ món đồ là của chính người xem */
  myOrderId?: string
}

/** Món đồ có đang rảnh để gửi yêu cầu thuê không (mỗi món chỉ có một đơn hoạt động) */
export async function fetchToyAvailability(toyId: string): Promise<ToyAvailability> {
  const { data } = await httpClient.get<ToyAvailability>(`/toys/${toyId}/availability`)
  return data
}
