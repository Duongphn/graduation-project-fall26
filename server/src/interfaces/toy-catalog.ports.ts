import type { RatingSummary } from '../services/review.mapper.js';

export interface ToySearchQuery {
  q?: string;
  type?: 'rent' | 'sell' | 'donate';
  ageMin?: number;
  ageMax?: number;
  categoryId?: string;
  categoryIds?: string[];
  minPrice?: number;
  maxPrice?: number;
  province?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  page: number;
  limit: number;
  sort: 'relevance' | 'newest' | 'price_asc' | 'price_desc' | 'distance' | 'rating';
}

export interface ToyCardDto {
  id: string;
  title: string;
  primaryImage: { url: string; publicId: string } | null;
  listingType: 'rent' | 'sell' | 'donate';
  priceOrRate: number;
  depositPrice: number | null;
  category: {
    id: string;
    name: string;
    slug: string;
  };
  ageRange: {
    minAge: number;
    maxAge: number;
  };
  condition: string;
  location?: {
    type: string;
    coordinates: [number, number];
  } | null;
  rating: RatingSummary;
  /** Món cho thuê đang có đơn hoạt động; không có thì đang rảnh */
  rentalState?: ToyRentalState | undefined;
  createdAt: string;
}

/** pending: có yêu cầu thuê đang chờ chủ đồ duyệt; rented: chủ đồ đã nhận đơn và đơn chưa kết thúc */
export type ToyRentalState = 'pending' | 'rented';

/** Hồ sơ chủ đồ trên trang món đồ (R03 III.2.2.1 (4)), không có thông tin liên hệ */
export interface ToyOwnerStats {
  avatar?: string | undefined;
  /** Điểm người thuê và người mua chấm cho chủ đồ */
  rating: RatingSummary;
  /** Null khi chủ đồ chưa trả lời tin nhắn nào gần đây */
  responseMinutes: number | null;
}

export interface ToyAvailabilityDto {
  available: boolean;
  state?: ToyRentalState | undefined;
  /** Đơn đang giữ món đồ là của chính người xem */
  myOrderId?: string | undefined;
}

export interface ToyDetailDto {
  id: string;
  title: string;
  description: string;
  images: Array<{ url: string; publicId: string }>;
  listingType: 'rent' | 'sell' | 'donate';
  priceOrRate: number;
  depositPrice: number | null;
  category: {
    id: string;
    name: string;
    slug: string;
  };
  ageRange: {
    minAge: number;
    maxAge: number;
  };
  condition: string;
  location?: {
    type: string;
    coordinates: [number, number];
  } | null;
  owner: {
    id: string;
    displayName: string;
  } & Partial<ToyOwnerStats>;
  rating: RatingSummary;
  createdAt: string;
  updatedAt: string;
  /**
   * Món bán lại đã có đơn mua hoàn tất (DEF-ST-87): trang chi tiết vẫn mở được và hiện "Đã bán", không có nút mua.
   * Sold là trạng thái suy ra từ đơn, không lưu trên tin (R03 Toy entity).
   */
  sold: boolean;
}

export type SearchSuggestionFilter =
  'keyword' | 'category' | 'type' | 'ageRange' | 'priceRange' | 'area' | 'province';

export type SearchSuggestionAction = 'remove' | 'widen' | 'increaseRadius';

export interface SearchSuggestion {
  filter: SearchSuggestionFilter;
  action: SearchSuggestionAction;
  message: string;
}

export interface ToySearchResult {
  items: ToyCardDto[];
  total: number;
  page: number;
  limit: number;
  suggestions: SearchSuggestion[];
}

export interface ToyCatalogReadPort {
  search(query: ToySearchQuery): Promise<{ items: ToyCardDto[]; total: number }>;
  findActiveDetail(toyId: string): Promise<ToyDetailDto | null>;
  /** Món có đơn thuê chưa kết thúc (mỗi món chỉ có tối đa một đơn hoạt động). */
  hasActiveRental(toyId: string): Promise<boolean>;
  /** Đơn thuê đang giữ món đồ, để nói rõ chờ duyệt hay đang thuê và có phải của người xem không */
  findActiveRental?(
    toyId: string,
  ): Promise<{ id: string; renterId: string; state: ToyRentalState } | null>;
  getOwnerStats?(ownerId: string): Promise<ToyOwnerStats | null>;
}
