import type { Request } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../utils/app-error.js';
import { parseDateOnly } from '../services/rental-time.js';
import type { ToySearchQuery } from '../interfaces/toy-catalog.ports.js';
import type {
  CatalogListingType,
  ToyCatalogQuery,
  ToyCatalogSort,
} from '../types/toy-catalog.types.js';

const ALLOWED_SORTS = ['relevance', 'newest', 'price_asc', 'price_desc', 'distance', 'rating'] as const;
type AllowedSort = (typeof ALLOWED_SORTS)[number];

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function validateToyId(raw: unknown): string {
  if (typeof raw !== 'string' || !mongoose.Types.ObjectId.isValid(raw)) {
    throw new AppError(
      400,
      'INVALID_TOY_ID',
      'Mã đồ chơi phải là ObjectId hợp lệ gồm 24 ký tự hex.',
    );
  }
  return raw;
}

export function validateToySearchQuery(raw: unknown): ToySearchQuery {
  if (!raw || typeof raw !== 'object') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Tham số truy vấn không hợp lệ.');
  }

  const query = raw as Record<string, unknown>;

  // Keyword
  let q: string | undefined;
  if (query.q !== undefined && query.q !== null && query.q !== '') {
    if (typeof query.q !== 'string') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Từ khóa tìm kiếm "q" phải là chuỗi ký tự.');
    }
    const trimmed = query.q.trim();
    if (trimmed.length > 0) {
      q = trimmed;
    }
  }

  // Type
  let type: 'rent' | 'sell' | 'donate' | undefined;
  if (query.type !== undefined && query.type !== null && query.type !== '') {
    if (query.type !== 'rent' && query.type !== 'sell' && query.type !== 'donate') {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Loại tin phải là "rent", "sell" hoặc "donate".',
      );
    }
    type = query.type;
  }

  // Category (single or multi-category OR for child profile lookup)
  let categoryId: string | undefined;
  if (query.categoryId !== undefined && query.categoryId !== null && query.categoryId !== '') {
    if (
      typeof query.categoryId !== 'string' ||
      !mongoose.Types.ObjectId.isValid(query.categoryId)
    ) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Mã danh mục phải là ObjectId hợp lệ gồm 24 ký tự hex.',
      );
    }
    categoryId = query.categoryId;
  }

  let categoryIds: string[] | undefined;
  if (query.categoryIds !== undefined && query.categoryIds !== null && query.categoryIds !== '') {
    if (typeof query.categoryIds !== 'string') {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Danh sách danh mục (categoryIds) phải là chuỗi các ObjectId cách nhau bởi dấu phẩy.',
      );
    }
    const parsed = Array.from(
      new Set(
        query.categoryIds
          .split(',')
          .map((item) => item.trim())
          .filter((item) => item.length > 0),
      ),
    );
    if (parsed.length > 5) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Chỉ hỗ trợ lọc tối đa 5 danh mục cùng lúc.');
    }
    for (const id of parsed) {
      if (!mongoose.Types.ObjectId.isValid(id)) {
        throw new AppError(
          400,
          'VALIDATION_ERROR',
          'Mỗi mã danh mục trong categoryIds phải là ObjectId hợp lệ gồm 24 ký tự hex.',
        );
      }
    }
    if (parsed.length > 0) {
      categoryIds = parsed;
    }
  }

  // Age range
  let ageMin: number | undefined;
  if (query.ageMin !== undefined && query.ageMin !== null && query.ageMin !== '') {
    const parsed = Number(query.ageMin);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Độ tuổi tối thiểu (ageMin) phải là số nguyên không âm.');
    }
    ageMin = parsed;
  }

  let ageMax: number | undefined;
  if (query.ageMax !== undefined && query.ageMax !== null && query.ageMax !== '') {
    const parsed = Number(query.ageMax);
    if (!Number.isInteger(parsed) || parsed < 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Độ tuổi tối đa (ageMax) phải là số nguyên không âm.');
    }
    ageMax = parsed;
  }

  if (ageMin !== undefined && ageMax !== undefined && ageMin > ageMax) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Độ tuổi tối thiểu không được lớn hơn độ tuổi tối đa.');
  }

  // Price range
  let minPrice: number | undefined;
  if (query.minPrice !== undefined && query.minPrice !== null && query.minPrice !== '') {
    const parsed = Number(query.minPrice);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Giá tối thiểu (minPrice) phải là số không âm.');
    }
    minPrice = parsed;
  }

  let maxPrice: number | undefined;
  if (query.maxPrice !== undefined && query.maxPrice !== null && query.maxPrice !== '') {
    const parsed = Number(query.maxPrice);
    if (!Number.isFinite(parsed) || parsed < 0) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Giá tối đa (maxPrice) phải là số không âm.');
    }
    maxPrice = parsed;
  }

  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Giá tối thiểu không được lớn hơn giá tối đa.');
  }

  // Province
  let province: string | undefined;
  if (query.province !== undefined && query.province !== null && query.province !== '') {
    if (typeof query.province !== 'string') {
      throw new AppError(400, 'VALIDATION_ERROR', 'Tỉnh/Thành phố (province) phải là chuỗi ký tự.');
    }
    const trimmed = query.province.trim();
    if (trimmed.length > 0) {
      province = trimmed;
    }
  }

  // Geospatial coordinates & radius
  const hasLat = query.lat !== undefined && query.lat !== null && query.lat !== '';
  const hasLng = query.lng !== undefined && query.lng !== null && query.lng !== '';
  const hasRadius =
    query.radiusKm !== undefined && query.radiusKm !== null && query.radiusKm !== '';

  let lat: number | undefined;
  let lng: number | undefined;
  let radiusKm: number | undefined;

  if (hasLat || hasLng || hasRadius) {
    if (!hasLat || !hasLng || !hasRadius) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Tìm theo khu vực cần cung cấp đủ vĩ độ (lat), kinh độ (lng) và bán kính (radiusKm).',
      );
    }

    const parsedLat = Number(query.lat);
    if (!Number.isFinite(parsedLat) || parsedLat < -90 || parsedLat > 90) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Vĩ độ (lat) phải nằm trong khoảng từ -90 đến 90.',
      );
    }
    lat = parsedLat;

    const parsedLng = Number(query.lng);
    if (!Number.isFinite(parsedLng) || parsedLng < -180 || parsedLng > 180) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Kinh độ (lng) phải nằm trong khoảng từ -180 đến 180.',
      );
    }
    lng = parsedLng;

    const parsedRadius = Number(query.radiusKm);
    if (!Number.isFinite(parsedRadius) || parsedRadius <= 0 || parsedRadius > 100) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Bán kính (radiusKm) phải lớn hơn 0 và tối đa 100 km.',
      );
    }
    radiusKm = parsedRadius;
  }

  // Sort
  let sort: AllowedSort;
  if (query.sort !== undefined && query.sort !== null && query.sort !== '') {
    if (typeof query.sort !== 'string' || !ALLOWED_SORTS.includes(query.sort as AllowedSort)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        `Kiểu sắp xếp không hợp lệ. Giá trị cho phép: ${ALLOWED_SORTS.join(', ')}.`,
      );
    }
    sort = query.sort as AllowedSort;

    if (sort === 'distance' && (lat === undefined || lng === undefined)) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Sắp xếp theo khoảng cách ("distance") cần có vĩ độ và kinh độ hợp lệ.',
      );
    }
  } else {
    sort = q ? 'relevance' : 'newest';
  }

  // Pagination
  let page = 1;
  if (query.page !== undefined && query.page !== null && query.page !== '') {
    const parsedPage = Number(query.page);
    if (!Number.isInteger(parsedPage) || parsedPage < 1) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Số trang (page) phải là số nguyên >= 1.');
    }
    page = parsedPage;
  }

  let limit = 20;
  if (query.limit !== undefined && query.limit !== null && query.limit !== '') {
    const parsedLimit = Number(query.limit);
    if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Số lượng mỗi trang (limit) phải từ 1 đến 100.');
    }
    limit = parsedLimit;
  }

  return {
    ...(q !== undefined && { q }),
    ...(type !== undefined && { type }),
    ...(categoryId !== undefined && { categoryId }),
    ...(categoryIds !== undefined && { categoryIds }),
    ...(ageMin !== undefined && { ageMin }),
    ...(ageMax !== undefined && { ageMax }),
    ...(minPrice !== undefined && { minPrice }),
    ...(maxPrice !== undefined && { maxPrice }),
    ...(province !== undefined && { province }),
    ...(lat !== undefined && { lat }),
    ...(lng !== undefined && { lng }),
    ...(radiusKm !== undefined && { radiusKm }),
    page,
    limit,
    sort,
  };
}

export function validateAvailabilityQuery(raw: unknown): { from: Date; toInclusive: Date } {
  if (!raw || typeof raw !== 'object') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Tham số truy vấn không hợp lệ.');
  }

  const query = raw as Record<string, unknown>;

  if (typeof query.from !== 'string' || !DATE_ONLY_REGEX.test(query.from)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Tham số "from" là bắt buộc và phải có định dạng YYYY-MM-DD.',
    );
  }

  if (typeof query.to !== 'string' || !DATE_ONLY_REGEX.test(query.to)) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Tham số "to" là bắt buộc và phải có định dạng YYYY-MM-DD.',
    );
  }

  // parseDateOnly rejects impossible calendar dates (e.g. 2027-02-30) instead of letting
  // Date.UTC roll them over into the next month.
  const fromDate = parseDateOnly(query.from);
  const toDate = parseDateOnly(query.to);
  if (!fromDate || !toDate) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Ngày không hợp lệ.');
  }
  const toInclusive = new Date(toDate.getTime() + 86_400_000 - 1);

  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0),
  );

  if (fromDate < todayUtc) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Ngày bắt đầu ("from") phải từ hôm nay trở đi.');
  }

  if (toInclusive < fromDate) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Ngày kết thúc ("to") không được trước ngày bắt đầu ("from").');
  }

  const diffMs = toInclusive.getTime() - fromDate.getTime();
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays > 180) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Khoảng thời gian kiểm tra lịch trống tối đa 180 ngày.');
  }

  return { from: fromDate, toInclusive };
}

// ---- GET /toys/showcase (danh sách trang chủ) ----

export const DEFAULT_CATALOG_LIMIT = 20;
export const MAX_CATALOG_LIMIT = 100;

const LISTING_TYPES: readonly CatalogListingType[] = ['rent', 'sell', 'donate'];
const SORTS: readonly ToyCatalogSort[] = ['newest', 'popular'];

const invalid = (message: string) => new AppError(400, 'VALIDATION_ERROR', message);

/** Tham số query chỉ được xuất hiện một lần, dạng chuỗi (?a=1&a=2 hoặc ?a[x]=1 bị từ chối) */
function readString(value: unknown, name: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw invalid(`${name} must be a single value.`);
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

function readEnum<T extends string>(value: unknown, name: string, allowed: readonly T[]): T | undefined {
  const raw = readString(value, name);
  if (raw === undefined) return undefined;
  if (!(allowed as readonly string[]).includes(raw)) {
    throw invalid(`${name} must be one of: ${allowed.join(', ')}.`);
  }
  return raw as T;
}

function readInteger(value: unknown, name: string, min: number): number | undefined {
  const raw = readString(value, name);
  if (raw === undefined) return undefined;
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw) < min) {
    throw invalid(`${name} must be an integer greater than or equal to ${min}.`);
  }
  return Number(raw);
}

export function parseToyCatalogQuery(query: Request['query']): ToyCatalogQuery {
  const listingType = readEnum(query.listingType, 'listingType', LISTING_TYPES);
  const sort = readEnum(query.sort, 'sort', SORTS) ?? 'newest';

  const categoryId = readString(query.categoryId, 'categoryId');
  if (categoryId !== undefined && !mongoose.Types.ObjectId.isValid(categoryId)) {
    throw invalid('categoryId must be a valid id.');
  }

  const minAge = readInteger(query.minAge, 'minAge', 0);
  const maxAge = readInteger(query.maxAge, 'maxAge', 0);
  if (minAge !== undefined && maxAge !== undefined && minAge > maxAge) {
    throw invalid('minAge must not be greater than maxAge.');
  }

  const page = readInteger(query.page, 'page', 1) ?? 1;
  const limit = Math.min(MAX_CATALOG_LIMIT, readInteger(query.limit, 'limit', 1) ?? DEFAULT_CATALOG_LIMIT);

  return {
    ...(listingType ? { listingType } : {}),
    ...(categoryId ? { categoryId } : {}),
    ...(minAge !== undefined ? { minAge } : {}),
    ...(maxAge !== undefined ? { maxAge } : {}),
    sort,
    page,
    limit,
  };
}
