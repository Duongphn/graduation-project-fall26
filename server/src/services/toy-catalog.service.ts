import { AppError } from '../utils/app-error.js';
import type {
  SearchSuggestion,
  ToyAvailabilityDto,
  ToyCatalogReadPort,
  ToyDetailDto,
  ToySearchQuery,
  ToySearchResult,
} from '../interfaces/toy-catalog.ports.js';
import type {
  CatalogToyRecord,
  PublicToyDto,
  ToyCatalogFilter,
  ToyCatalogPage,
  ToyCatalogPorts,
  ToyCatalogQuery,
  ToyCatalogRepository,
} from '../types/toy-catalog.types.js';

/** "Phổ biến" = nhiều đơn thuê nhất trong khoảng thời gian này */
export const POPULAR_WINDOW_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

function toPublicDto(record: CatalogToyRecord): PublicToyDto {
  return {
    id: record.id,
    categoryId: record.categoryId,
    title: record.title,
    condition: record.condition,
    listingType: record.listingType,
    priceOrRate: record.priceOrRate,
    // Tiền cọc chỉ có nghĩa với tin cho thuê (cùng quy tắc với ToyListingService)
    ...(record.listingType === 'rent' && record.depositPrice !== undefined
      ? { depositPrice: record.depositPrice }
      : {}),
    ageRange: record.ageRange,
    images: record.images,
    createdAt: record.createdAt,
    rating: record.rating,
  };
}

/**
 * Đọc tin công khai: tìm kiếm/chi tiết/lịch thuê (Atlas Search qua readPort)
 * và danh sách trang chủ /toys/showcase (Mongo thường qua repository + ports).
 */
export class ToyCatalogService {
  public constructor(
    private readonly readPort: ToyCatalogReadPort,
    private readonly repository: ToyCatalogRepository,
    private readonly ports: ToyCatalogPorts,
    private readonly now: () => Date = () => new Date(),
  ) {}

  public async search(query: ToySearchQuery): Promise<ToySearchResult> {
    const { items, total } = await this.readPort.search(query);

    const suggestions: SearchSuggestion[] = [];
    if (items.length === 0) {
      if (query.q) {
        suggestions.push({
          filter: 'keyword',
          action: 'remove',
          message: 'Thử xóa từ khóa tìm kiếm để xem nhiều kết quả hơn.',
        });
      }

      if (query.categoryId || (query.categoryIds && query.categoryIds.length > 0)) {
        suggestions.push({
          filter: 'category',
          action: 'remove',
          message: 'Thử tìm kiếm trong tất cả danh mục.',
        });
      }

      if (query.type) {
        suggestions.push({
          filter: 'type',
          action: 'remove',
          message: 'Thử tìm cả đồ chơi cho thuê, bán và quyên góp.',
        });
      }

      if (query.ageMin !== undefined || query.ageMax !== undefined) {
        suggestions.push({
          filter: 'ageRange',
          action: 'widen',
          message: 'Thử mở rộng độ tuổi phù hợp.',
        });
      }

      if (query.minPrice !== undefined || query.maxPrice !== undefined) {
        suggestions.push({
          filter: 'priceRange',
          action: 'widen',
          message: 'Thử mở rộng khoảng giá tìm kiếm.',
        });
      }

      if (query.province) {
        suggestions.push({
          filter: 'province',
          action: 'remove',
          message: 'Thử bỏ lọc tỉnh/thành phố để xem thêm kết quả.',
        });
      }

      if (query.radiusKm !== undefined) {
        suggestions.push({
          filter: 'area',
          action: 'increaseRadius',
          message: 'Thử tăng bán kính tìm kiếm khu vực.',
        });
      }
    }

    return {
      items,
      total,
      page: query.page,
      limit: query.limit,
      suggestions,
    };
  }

  public async getDetail(toyId: string): Promise<ToyDetailDto> {
    const detail = await this.readPort.findActiveDetail(toyId);
    if (!detail) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tin đồ chơi hoặc tin không còn hoạt động.');
    }
    const stats = await this.readPort.getOwnerStats?.(detail.owner.id);
    return stats ? { ...detail, owner: { ...detail.owner, ...stats } } : detail;
  }

  public async getAvailability(toyId: string, viewerId?: string): Promise<ToyAvailabilityDto> {
    // Tin phải còn hoạt động và chưa bán
    const detail = await this.readPort.findActiveDetail(toyId);
    if (!detail || detail.sold) {
      throw new AppError(404, 'NOT_FOUND', 'Không tìm thấy tin đồ chơi hoặc tin không còn hoạt động.');
    }

    if (!(await this.readPort.hasActiveRental(toyId))) return { available: true };
    const rental = await this.readPort.findActiveRental?.(toyId);
    return {
      available: false,
      ...(rental ? { state: rental.state } : {}),
      // Chỉ người thuê của đơn mới biết đơn nào đang giữ món đồ
      ...(rental && rental.renterId === viewerId ? { myOrderId: rental.id } : {}),
    };
  }

  public async list(query: ToyCatalogQuery): Promise<ToyCatalogPage> {
    const soldToyIds = await this.ports.getSoldToyIds();
    const filter: ToyCatalogFilter = {
      ...(query.listingType ? { listingType: query.listingType } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.minAge !== undefined ? { minAge: query.minAge } : {}),
      ...(query.maxAge !== undefined ? { maxAge: query.maxAge } : {}),
      excludeIds: soldToyIds,
    };

    const skip = (query.page - 1) * query.limit;
    const [total, records] = await Promise.all([
      this.repository.count(filter),
      query.sort === 'popular'
        ? this.findPopular(filter, skip, query.limit)
        : this.repository.findNewest(filter, skip, query.limit),
    ]);

    return { items: await this.withRentalStates(records), page: query.page, limit: query.limit, total };
  }

  /**
   * Tin công khai theo danh sách id, giữ đúng thứ tự truyền vào (danh sách yêu thích).
   * Tin đã ẩn, bị gỡ hoặc đã bán bị bỏ qua.
   */
  public async listByIds(ids: string[]): Promise<PublicToyDto[]> {
    if (ids.length === 0) return [];
    const soldToyIds = await this.ports.getSoldToyIds();
    const records = await this.repository.findByIds({ excludeIds: soldToyIds }, ids);
    const byId = new Map(records.map((record) => [record.id, record]));
    const ordered = ids.flatMap((id) => {
      const record = byId.get(id);
      return record ? [record] : [];
    });
    return this.withRentalStates(ordered);
  }

  /** Thẻ đồ chơi nói rõ món cho thuê đang có người đặt hay đang được thuê (UC06) */
  private async withRentalStates(records: CatalogToyRecord[]): Promise<PublicToyDto[]> {
    const rentIds = records.filter((record) => record.listingType === 'rent').map((record) => record.id);
    const states = rentIds.length > 0 ? await this.ports.getRentalStates?.(rentIds) : undefined;
    return records.map((record) => {
      const rentalState = states?.get(record.id);
      return { ...toPublicDto(record), ...(rentalState ? { rentalState } : {}) };
    });
  }

  /**
   * Tin có đơn thuê gần đây đứng trước (nhiều đơn hơn đứng trước), phần còn lại xếp theo tin mới nhất.
   * Khi chưa có đơn thuê nào, kết quả giống hệt sort=newest.
   */
  private async findPopular(filter: ToyCatalogFilter, skip: number, limit: number): Promise<CatalogToyRecord[]> {
    const since = new Date(this.now().getTime() - POPULAR_WINDOW_DAYS * DAY_MS);
    const rentalCounts = await this.ports.getRentalCountsSince(since);

    const popularToys =
      rentalCounts.size === 0 ? [] : await this.repository.findByIds(filter, [...rentalCounts.keys()]);
    popularToys.sort(
      (a, b) =>
        (rentalCounts.get(b.id) ?? 0) - (rentalCounts.get(a.id) ?? 0) ||
        b.createdAt.getTime() - a.createdAt.getTime(),
    );

    const fromPopular = popularToys.slice(skip, skip + limit);
    const remaining = limit - fromPopular.length;
    if (remaining <= 0) return fromPopular;

    const rest = await this.repository.findNewest(
      { ...filter, excludeIds: [...filter.excludeIds, ...popularToys.map((toy) => toy.id)] },
      Math.max(0, skip - popularToys.length),
      remaining,
    );

    return [...fromPopular, ...rest];
  }
}
