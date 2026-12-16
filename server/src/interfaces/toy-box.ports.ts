import type { ToyBoxItemStatus, ToyBoxSource } from '../constants/toy-box.js';

export interface ToyBoxAgeRange {
  minAge: number;
  maxAge: number;
}

export interface ToyBoxItemDto {
  id: string;
  source: ToyBoxSource;
  sourceId: string;
  originalToyId: string;
  acquiredAt: string;
  title: string;
  description: string;
  condition: string;
  categoryId: string;
  /** Tên danh mục (chuỗi rỗng nếu danh mục không còn). */
  categoryName: string;
  ageRange: ToyBoxAgeRange;
  /** Giá đã trả, 0 nếu được tặng. */
  price: number;
  imageUrls: string[];
  status: Exclude<ToyBoxItemStatus, 'removed'>;
  /** Mọi hồ sơ trẻ đang dùng đều đã quá maxAge của món đồ (tính tại thời điểm gọi). */
  outgrown: boolean;
  outgrownNotifiedAt?: string;
  relistedToyId?: string;
  relistedAs?: 'rent' | 'sell' | 'donate';
  relistedAt?: string;
}

/** Dữ liệu điền sẵn form đăng lại (POST /toys hoặc POST /donation-posts). */
export interface ToyBoxRelistDraftDto {
  itemId: string;
  title: string;
  description: string;
  condition: string;
  /** null khi danh mục cũ đã bị ẩn/xóa: người dùng phải chọn lại. */
  categoryId: string | null;
  categoryName: string;
  ageRange: ToyBoxAgeRange;
  originalListingType: string;
  /** Giá đã trả, chỉ để tham khảo khi đặt giá thuê/bán. */
  referencePrice: number;
  /** Ảnh tin cũ chỉ để tham khảo: tin mới phải upload ảnh chụp hiện tại. */
  referenceImageUrls: string[];
}

export interface ToyBoxReminderResult {
  synced: number;
  usersNotified: number;
  itemsNotified: number;
}
