import mongoose, { type FilterQuery, type Types } from 'mongoose';

import { ADVISOR_LISTING_TYPES } from '../constants/ai-advisor.js';
import { TERMINAL_RENTAL_STATUSES } from '../constants/rental-order-status.js';
import type { AdvisorCatalogPort, AdvisorUsageLogPort } from '../interfaces/ai-advisor.ports.js';
import { AiRequest } from '../models/ai-request.model.js';
import { Category } from '../models/category.model.js';
import { RentalOrder } from '../models/rental-order.model.js';
import { type IToy, Toy } from '../models/toy.model.js';
import { User } from '../models/user.model.js';
import { normalizeVietnamese } from '../services/ai-advisor.faq.js';
import type {
  AdvisorCategory,
  AdvisorLogEntry,
  AdvisorToyListingType,
  AdvisorToyQuery,
  AdvisorToyRecord,
} from '../types/ai-advisor.types.js';
import type { ToyCatalogPorts } from '../types/toy-catalog.types.js';

interface AdvisorLeanToy {
  _id: Types.ObjectId;
  title: string;
  description: string;
  listingType: AdvisorToyListingType;
  priceOrRate: number;
  condition: string;
  ageRange: { minAge: number; maxAge: number };
  images?: { url: string }[];
}

// Chỉ lấy các trường cần cho prompt và thẻ đồ chơi; ảnh đầu tiên làm ảnh bìa.
const ADVISOR_PROJECTION = {
  title: 1,
  description: 1,
  listingType: 1,
  priceOrRate: 1,
  condition: 1,
  ageRange: 1,
  images: { $slice: 1 },
};

const toObjectId = (id: string) => new mongoose.Types.ObjectId(id);

/** Tìm đồ chơi cho trợ lý AI và ghi log AiRequest (giới hạn lượt hỏi, chi phí token). */
export class MongoAiAdvisorRepository implements AdvisorCatalogPort, AdvisorUsageLogPort {
  public constructor(private readonly catalogPorts: Pick<ToyCatalogPorts, 'getSoldToyIds'>) {}

  public async listActiveCategories(): Promise<AdvisorCategory[]> {
    // Dữ liệu develop có thể lưu trạng thái chữ hoa ('ACTIVE').
    const docs = await Category.find({ status: { $regex: '^active$', $options: 'i' } })
      .sort({ displayOrder: 1, name: 1 })
      .select({ slug: 1, name: 1 })
      .lean();
    return docs.map((doc) => ({ id: doc._id.toString(), slug: doc.slug, name: doc.name }));
  }

  public async findActive(query: AdvisorToyQuery): Promise<AdvisorToyRecord[]> {
    // BR-01: tin đã được Admin duyệt (active), chưa bán, chưa có đơn thuê đang chiếm lịch hiện tại,
    // chủ đồ không bị khoá, không phải tin của người hỏi; chỉ tin cho thuê hoặc đang bán, không gợi ý đồ tặng.
    const now = new Date();
    const [soldIds, rentedIds, lockedOwnerIds] = await Promise.all([
      this.catalogPorts.getSoldToyIds(),
      RentalOrder.distinct('toyId', {
        status: { $nin: TERMINAL_RENTAL_STATUSES },
        'period.startDate': { $lte: now },
        'period.endDate': { $gte: now },
      }),
      User.find({ status: { $ne: 'ACTIVE' } }).distinct('_id'),
    ]);
    const excludedToyIds = [
      ...new Set([...soldIds, ...rentedIds.map((id) => id.toString())]),
    ].map(toObjectId);
    const filter: FilterQuery<IToy> = {
      status: 'active',
      quantity: { $gte: 1 },
      ownerId: { $nin: [toObjectId(query.excludeOwnerId), ...lockedOwnerIds] },
    };
    if (excludedToyIds.length > 0) filter._id = { $nin: excludedToyIds };
    filter.listingType = query.listingType ?? { $in: [...ADVISOR_LISTING_TYPES] };
    if (query.categoryId) filter.categoryId = toObjectId(query.categoryId);
    if (query.ageYears !== null) {
      filter['ageRange.minAge'] = { $lte: query.ageYears };
      filter['ageRange.maxAge'] = { $gte: query.ageYears };
    }
    // BR-04: với tin thuê, priceOrRate là giá mỗi ngày.
    if (query.maxPrice !== null) filter.priceOrRate = { $lte: query.maxPrice };

    const docs = await Toy.find(filter, ADVISOR_PROJECTION)
      .sort({ createdAt: -1, _id: -1 })
      .limit(query.limit)
      .lean<AdvisorLeanToy[]>();

    return docs.map((doc) => ({
      id: doc._id.toString(),
      title: doc.title,
      description: doc.description,
      listingType: doc.listingType,
      priceOrRate: doc.priceOrRate,
      condition: doc.condition,
      ageRange: { minAge: doc.ageRange.minAge, maxAge: doc.ageRange.maxAge },
      image: doc.images?.[0]?.url ?? '',
    }));
  }

  public async hasUnavailableNamedToy(message: string): Promise<boolean> {
    const normalizedMessage = normalizeVietnamese(message);
    if (normalizedMessage.length < 4) return false;

    const now = new Date();
    const [soldIds, rentedIds, lockedOwnerIds] = await Promise.all([
      this.catalogPorts.getSoldToyIds(),
      RentalOrder.distinct('toyId', {
        status: { $nin: TERMINAL_RENTAL_STATUSES },
        'period.startDate': { $lte: now },
        'period.endDate': { $gte: now },
      }),
      User.find({ status: { $ne: 'ACTIVE' } }).distinct('_id'),
    ]);
    const excludedToyIds = [
      ...new Set([...soldIds, ...rentedIds.map((id) => id.toString())]),
    ].map(toObjectId);

    const unavailableOrClauses: FilterQuery<IToy>[] = [
      { status: { $ne: 'active' } },
      { quantity: { $lt: 1 } },
    ];
    if (excludedToyIds.length > 0) unavailableOrClauses.push({ _id: { $in: excludedToyIds } });
    if (lockedOwnerIds.length > 0) unavailableOrClauses.push({ ownerId: { $in: lockedOwnerIds } });

    const unavailableDocs = await Toy.find(
      {
        listingType: { $in: [...ADVISOR_LISTING_TYPES] },
        $or: unavailableOrClauses,
      },
      { title: 1 },
    ).lean<Array<{ title: string }>>();

    const matchedUnavailable = new Set<string>();
    for (const doc of unavailableDocs) {
      const normalizedTitle = normalizeVietnamese(doc.title);
      if (normalizedTitle.length >= 4 && normalizedMessage.includes(normalizedTitle)) {
        matchedUnavailable.add(normalizedTitle);
      }
    }
    if (matchedUnavailable.size === 0) return false;

    const availableFilter: FilterQuery<IToy> = {
      status: 'active',
      quantity: { $gte: 1 },
      listingType: { $in: [...ADVISOR_LISTING_TYPES] },
    };
    if (excludedToyIds.length > 0) availableFilter._id = { $nin: excludedToyIds };
    if (lockedOwnerIds.length > 0) availableFilter.ownerId = { $nin: lockedOwnerIds };

    const availableDocs = await Toy.find(availableFilter, { title: 1 }).lean<
      Array<{ title: string }>
    >();
    const availableTitles = new Set(availableDocs.map((doc) => normalizeVietnamese(doc.title)));
    return [...matchedUnavailable].some((title) => !availableTitles.has(title));
  }

  public async countSince(userId: string, since: Date): Promise<number> {
    return AiRequest.countDocuments({
      user_id: toObjectId(userId),
      request_type: 'advisor',
      status: { $ne: 'faq' },
      createdAt: { $gte: since },
    });
  }

  public async record(entry: AdvisorLogEntry): Promise<void> {
    await AiRequest.create({
      user_id: toObjectId(entry.userId),
      request_type: 'advisor',
      status: entry.status,
      prompt: entry.prompt,
      response: entry.response,
      token_usage: entry.tokenUsage,
      latency_ms: entry.latencyMs,
      ...(entry.modelName ? { model_name: entry.modelName } : {}),
    });
  }
}
