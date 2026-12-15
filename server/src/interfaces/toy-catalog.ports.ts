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
  createdAt: string;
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
  };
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

export interface OccupiedRentalPeriod {
  startDate: string;
  endDate: string;
}

export interface ToyCatalogReadPort {
  search(query: ToySearchQuery): Promise<{ items: ToyCardDto[]; total: number }>;
  findActiveDetail(toyId: string): Promise<ToyDetailDto | null>;
  findAvailability(toyId: string, from: Date, toInclusive: Date): Promise<OccupiedRentalPeriod[]>;
}
