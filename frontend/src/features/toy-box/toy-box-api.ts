import { apiDelete, apiGet, apiPost } from '../../services/http'

// UC38 Toy box: đồ chơi đã mua / được tặng, nhắc khi chật tuổi và đăng lại (server/docs/api/toy-box.md)

export type ToyBoxFilter = 'all' | 'outgrown'

export interface ToyBoxAgeRange {
  minAge: number
  maxAge: number
}

export interface ToyBoxItem {
  id: string
  source: 'purchase' | 'donation'
  sourceId: string
  originalToyId: string
  acquiredAt: string
  title: string
  description: string
  condition: string
  categoryId: string
  categoryName: string
  ageRange: ToyBoxAgeRange
  /** Giá đã trả, 0 nếu được tặng */
  price: number
  imageUrls: string[]
  status: 'in_box' | 'relisted'
  /** Mọi hồ sơ trẻ đều đã quá tuổi của món đồ */
  outgrown: boolean
  outgrownNotifiedAt?: string
  relistedToyId?: string
  relistedAs?: 'rent' | 'sell' | 'donate'
  relistedAt?: string
}

export interface ToyBoxRelistDraft {
  itemId: string
  title: string
  description: string
  condition: string
  /** null khi danh mục cũ đã bị ẩn/xoá: người dùng chọn lại */
  categoryId: string | null
  categoryName: string
  ageRange: ToyBoxAgeRange
  originalListingType: string
  referencePrice: number
  /** Ảnh tin cũ chỉ để tham khảo, tin mới phải tải ảnh chụp hiện tại */
  referenceImageUrls: string[]
}

export const fetchToyBox = (filter: ToyBoxFilter) => apiGet<ToyBoxItem[]>('/toy-box', { filter })

export const fetchRelistDraft = (itemId: string) =>
  apiGet<ToyBoxRelistDraft>(`/toy-box/${itemId}/relist-draft`)

export const markToyBoxItemRelisted = (itemId: string, toyId: string) =>
  apiPost<ToyBoxItem>(`/toy-box/${itemId}/relisted`, { toyId })

export const removeToyBoxItem = (itemId: string) => apiDelete<null>(`/toy-box/${itemId}`)
