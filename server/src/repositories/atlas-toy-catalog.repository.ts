import mongoose, { type Model } from 'mongoose';
import { TERMINAL_RENTAL_STATUSES } from '../constants/rental-order-status.js';
import { Address, type IAddress } from '../models/address.model.js';
import { Category, type ICategory } from '../models/category.model.js';
import { Conversation } from '../models/conversation.model.js';
import { Message } from '../models/message.model.js';
import { Review } from '../models/review.model.js';
import {
  PurchaseOrder,
  type IPurchaseOrder,
} from '../models/purchase-order.model.js';
import {
  RentalOrder,
  type IRentalOrder,
} from '../models/rental-order.model.js';
import { Toy, type IToy } from '../models/toy.model.js';
import { User, type IUser } from '../models/user.model.js';
import { averageResponseMinutes } from '../services/owner-response-time.js';
import { toRatingSummary } from '../services/review.mapper.js';
import { findRentalStates, rentalStateOf } from './toy-catalog.repository.js';
import { AppError } from '../utils/app-error.js';
import { provinceNamePattern } from '../utils/text.js';
import type {
  ToyCardDto,
  ToyCatalogReadPort,
  ToyDetailDto,
  ToyOwnerStats,
  ToyRentalState,
  ToySearchQuery,
} from '../interfaces/toy-catalog.ports.js';

/** Thời gian phản hồi của chủ đồ tính trên các cuộc trò chuyện gần nhất trong 90 ngày */
const RESPONSE_WINDOW_MS = 90 * 86_400_000;
const RESPONSE_CONVERSATIONS = 30;

export const SEARCH_FAILED_MESSAGE = 'Chưa tìm được đồ chơi lúc này. Vui lòng thử lại sau.';

export interface AtlasToyCatalogRepositoryDependencies {
  toyModel?: Model<IToy>;
  categoryModel?: Model<ICategory>;
  userModel?: Model<IUser>;
  addressModel?: Model<IAddress>;
  purchaseOrderModel?: Model<IPurchaseOrder>;
  rentalOrderModel?: Model<IRentalOrder>;
}

interface AggregationToyDoc {
  _id: mongoose.Types.ObjectId;
  title: string;
  images?: Array<{ url: string; publicId: string }>;
  listingType: 'rent' | 'sell' | 'donate';
  priceOrRate: number;
  depositPrice?: number;
  categoryId: mongoose.Types.ObjectId;
  categoryDoc?: {
    _id: mongoose.Types.ObjectId;
    name: string;
    slug: string;
  };
  ageRange?: {
    minAge: number;
    maxAge: number;
  };
  condition: string;
  location?: {
    type?: string;
    coordinates?: [number, number];
  };
  rating?: { sum: number; count: number };
  createdAt: Date | string;
}

export class AtlasToyCatalogRepository implements ToyCatalogReadPort {
  private readonly toyModel: Model<IToy>;
  private readonly categoryModel: Model<ICategory>;
  private readonly userModel: Model<IUser>;
  private readonly addressModel: Model<IAddress>;
  private readonly purchaseOrderModel: Model<IPurchaseOrder>;
  private readonly rentalOrderModel: Model<IRentalOrder>;

  public constructor(deps: AtlasToyCatalogRepositoryDependencies = {}) {
    this.toyModel = deps.toyModel ?? Toy;
    this.categoryModel = deps.categoryModel ?? Category;
    this.userModel = deps.userModel ?? User;
    this.addressModel = deps.addressModel ?? Address;
    this.purchaseOrderModel = deps.purchaseOrderModel ?? PurchaseOrder;
    this.rentalOrderModel = deps.rentalOrderModel ?? RentalOrder;
  }

  public async search(query: ToySearchQuery): Promise<{ items: ToyCardDto[]; total: number }> {
    const filterClauses: Record<string, unknown>[] = [
      {
        equals: {
          path: 'status',
          value: 'active',
        },
      },
    ];

    if (query.type) {
      filterClauses.push({
        equals: {
          path: 'listingType',
          value: query.type,
        },
      });
    }

    if (query.categoryIds && query.categoryIds.length > 0) {
      filterClauses.push({
        compound: {
          should: query.categoryIds.map((id) => ({
            equals: {
              path: 'categoryId',
              value: new mongoose.Types.ObjectId(id),
            },
          })),
          minimumShouldMatch: 1,
        },
      });
    } else if (query.categoryId) {
      filterClauses.push({
        equals: {
          path: 'categoryId',
          value: new mongoose.Types.ObjectId(query.categoryId),
        },
      });
    }

    // Price range
    if (query.minPrice !== undefined || query.maxPrice !== undefined) {
      const priceRange: { path: string; gte?: number; lte?: number } = { path: 'priceOrRate' };
      if (query.minPrice !== undefined) priceRange.gte = query.minPrice;
      if (query.maxPrice !== undefined) priceRange.lte = query.maxPrice;
      filterClauses.push({ range: priceRange });
    }

    // Age overlap of half-open ranges [minAge, maxAge) (R03 S3 age groups 0-1, 1-3, 3-6, 6-12,
    // 12+): a 3-6 toy is not in the 6-12 group. A toy or a query for one age only
    // (minAge === maxAge) counts as [minAge, minAge + 1), as in MongoToyCatalogRepository.
    if (query.ageMax !== undefined) {
      filterClauses.push({
        range: {
          path: 'ageRange.minAge',
          lt:
            query.ageMin !== undefined
              ? Math.max(query.ageMax, query.ageMin + 1)
              : query.ageMax,
        },
      });
    }
    if (query.ageMin !== undefined) {
      filterClauses.push({
        compound: {
          should: [
            { range: { path: 'ageRange.maxAge', gt: query.ageMin } },
            { range: { path: 'ageRange.minAge', gte: query.ageMin } },
          ],
          minimumShouldMatch: 1,
        },
      });
    }

    // Geospatial filter: geoWithin
    if (query.lat !== undefined && query.lng !== undefined && query.radiusKm !== undefined) {
      filterClauses.push({
        geoWithin: {
          path: 'location',
          circle: {
            center: {
              type: 'Point',
              coordinates: [query.lng, query.lat],
            },
            radius: query.radiusKm * 1000,
          },
        },
      });
    }

    const mustClauses: Record<string, unknown>[] = [];
    if (query.q) {
      mustClauses.push({
        text: {
          query: query.q,
          path: ['title', 'description'],
        },
      });
    }

    const compoundClause: Record<string, unknown> = {
      filter: filterClauses,
    };
    if (mustClauses.length > 0) {
      compoundClause.must = mustClauses;
    }

    // Distance near scoring when distance sort is specified
    if (query.sort === 'distance' && query.lat !== undefined && query.lng !== undefined) {
      compoundClause.should = [
        {
          near: {
            path: 'location',
            origin: {
              type: 'Point',
              coordinates: [query.lng, query.lat],
            },
            pivot: 1000,
          },
        },
      ];
    }

    const searchStage = {
      $search: {
        index: 'toys_search',
        compound: compoundClause,
      },
    };

    // Sort stage
    let sortStage: Record<string, unknown>;
    switch (query.sort) {
      case 'newest':
        sortStage = { $sort: { createdAt: -1, _id: -1 } };
        break;
      case 'price_asc':
        sortStage = { $sort: { priceOrRate: 1, _id: -1 } };
        break;
      case 'price_desc':
        sortStage = { $sort: { priceOrRate: -1, _id: -1 } };
        break;
      case 'rating':
        sortStage = { $sort: { ratingAverage: -1, 'rating.count': -1, _id: -1 } };
        break;
      case 'distance':
      case 'relevance':
      default:
        sortStage = { $sort: { score: { $meta: 'searchScore' }, _id: -1 } };
        break;
    }

    const purchaseCollectionName = this.purchaseOrderModel.collection.name;
    const categoryCollectionName = this.categoryModel.collection.name;
    const addressCollectionName = this.addressModel.collection.name;
    const userCollectionName = this.userModel.collection.name;

    const provinceFilterStages: mongoose.PipelineStage[] = [];
    if (query.province) {
      const provinceRegex = new RegExp(provinceNamePattern(query.province), 'i');
      provinceFilterStages.push(
        {
          $lookup: {
            from: addressCollectionName,
            let: { ownerId: '$ownerId' },
            pipeline: [
              { $match: { $expr: { $eq: ['$userId', '$$ownerId'] } } },
              { $sort: { isDefault: -1, createdAt: 1 } },
              { $limit: 1 },
            ],
            as: 'ownerAddresses',
          },
        },
        {
          $lookup: {
            from: userCollectionName,
            localField: 'ownerId',
            foreignField: '_id',
            as: 'ownerDoc',
          },
        },
        {
          $match: {
            $or: [
              { 'ownerAddresses.0.province': provinceRegex },
              {
                $and: [
                  { ownerAddresses: { $size: 0 } },
                  { 'ownerDoc.0.address.province': provinceRegex },
                ],
              },
            ],
          },
        },
      );
    }

    const pipeline: mongoose.PipelineStage[] = [
      searchStage as unknown as mongoose.PipelineStage,
      {
        $lookup: {
          from: purchaseCollectionName,
          let: { toyId: '$_id' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    { $eq: ['$toyId', '$$toyId'] },
                    {
                      $regexMatch: {
                        input: '$status',
                        regex: /^completed$/i,
                      },
                    },
                  ],
                },
              },
            },
            { $limit: 1 },
          ],
          as: 'completedPurchases',
        },
      },
      {
        $match: {
          completedPurchases: { $size: 0 },
        },
      },
      ...provinceFilterStages,
      ...(query.sort === 'rating'
        ? [
            {
              $addFields: {
                ratingAverage: {
                  $cond: [
                    { $gt: ['$rating.count', 0] },
                    { $divide: ['$rating.sum', '$rating.count'] },
                    0,
                  ],
                },
              },
            } as mongoose.PipelineStage,
          ]
        : []),
      sortStage as unknown as mongoose.PipelineStage,
      {
        $lookup: {
          from: categoryCollectionName,
          localField: 'categoryId',
          foreignField: '_id',
          as: 'categoryDoc',
        },
      },
      {
        $unwind: {
          path: '$categoryDoc',
          preserveNullAndEmptyArrays: true,
        },
      },
      {
        $facet: {
          metadata: [{ $count: 'total' }],
          data: [{ $skip: (query.page - 1) * query.limit }, { $limit: query.limit }],
        },
      },
    ];

    try {
      const [result] = (await this.toyModel.aggregate(pipeline).exec()) as [
        { metadata: Array<{ total: number }>; data: AggregationToyDoc[] },
      ];

      const total = result?.metadata[0]?.total ?? 0;
      const data = result?.data ?? [];

      const rentalStates = await findRentalStates(
        data.filter((doc) => doc.listingType === 'rent').map((doc) => doc._id.toString()),
      );

      const items: ToyCardDto[] = data.map((doc) => {
        const firstImage = doc.images?.[0];
        const rentalState = rentalStates.get(doc._id.toString());
        return {
          ...(rentalState ? { rentalState } : {}),
          id: doc._id.toString(),
          title: doc.title,
          primaryImage: firstImage ? { url: firstImage.url, publicId: firstImage.publicId } : null,
          listingType: doc.listingType,
          priceOrRate: doc.priceOrRate,
          depositPrice: doc.listingType === 'rent' ? (doc.depositPrice ?? 0) : null,
          category: {
            id: doc.categoryDoc?._id?.toString() || doc.categoryId.toString(),
            name: doc.categoryDoc?.name || '',
            slug: doc.categoryDoc?.slug || '',
          },
          ageRange: {
            minAge: doc.ageRange?.minAge ?? 0,
            maxAge: doc.ageRange?.maxAge ?? 0,
          },
          rating: toRatingSummary(doc.rating),
          condition: doc.condition,
          location: doc.location?.coordinates
            ? {
                type: doc.location.type || 'Point',
                coordinates: doc.location.coordinates as [number, number],
              }
            : null,
          createdAt:
            doc.createdAt instanceof Date
              ? doc.createdAt.toISOString()
              : new Date(doc.createdAt).toISOString(),
        };
      });

      return { items, total };
    } catch (err: unknown) {
      // The driver message (index name, Atlas hints) is for the server log only.
      console.error('Toy search failed.', err);
      throw new AppError(500, 'SEARCH_EXECUTION_ERROR', SEARCH_FAILED_MESSAGE);
    }
  }

  public async findActiveDetail(toyId: string): Promise<ToyDetailDto | null> {
    if (!mongoose.Types.ObjectId.isValid(toyId)) {
      return null;
    }

    // Khi đơn mua hoàn tất, tin bán lại chuyển sang hidden (quantity 0) nên phải đọc cả tin đã ẩn
    const toy = await this.toyModel.findOne({ _id: toyId, status: { $in: ['active', 'hidden'] } }).lean();
    if (!toy) {
      return null;
    }

    // DEF-ST-87: món đã bán (có đơn mua hoàn tất) vẫn xem được, đánh dấu sold; tin ẩn vì lý do khác thì không
    const isSold =
      toy.listingType === 'sell' &&
      (await this.purchaseOrderModel.exists({
        toyId: toy._id,
        status: { $regex: /^completed$/i },
      })) !== null;
    if (toy.status !== 'active' && !isSold) {
      return null;
    }

    const [category, owner] = await Promise.all([
      this.categoryModel.findById(toy.categoryId).lean(),
      this.userModel.findById(toy.ownerId).select('_id fullName').lean(),
    ]);

    return {
      id: toy._id.toString(),
      title: toy.title,
      description: toy.description,
      images: Array.isArray(toy.images)
        ? toy.images.map((img) => ({ url: img.url, publicId: img.publicId }))
        : [],
      listingType: toy.listingType as 'rent' | 'sell',
      priceOrRate: toy.priceOrRate,
      depositPrice: toy.listingType === 'rent' ? (toy.depositPrice ?? 0) : null,
      category: {
        id: category?._id.toString() || toy.categoryId.toString(),
        name: category?.name || '',
        slug: category?.slug || '',
      },
      ageRange: {
        minAge: toy.ageRange?.minAge ?? 0,
        maxAge: toy.ageRange?.maxAge ?? 0,
      },
      rating: toRatingSummary(toy.rating),
      condition: toy.condition,
      location: toy.location?.coordinates
        ? {
            type: toy.location.type || 'Point',
            coordinates: toy.location.coordinates as [number, number],
          }
        : null,
      owner: {
        id: owner?._id.toString() || toy.ownerId.toString(),
        displayName: owner?.fullName || 'Anonymous',
      },
      createdAt:
        toy.createdAt instanceof Date
          ? toy.createdAt.toISOString()
          : new Date(toy.createdAt).toISOString(),
      updatedAt:
        toy.updatedAt instanceof Date
          ? toy.updatedAt.toISOString()
          : new Date(toy.updatedAt).toISOString(),
      sold: isSold,
    };
  }

  public async hasActiveRental(toyId: string): Promise<boolean> {
    if (!mongoose.Types.ObjectId.isValid(toyId)) {
      return false;
    }
    const active = await this.rentalOrderModel.exists({
      toyId: new mongoose.Types.ObjectId(toyId),
      status: { $nin: TERMINAL_RENTAL_STATUSES },
    });
    return active !== null;
  }

  public async findActiveRental(
    toyId: string,
  ): Promise<{ id: string; renterId: string; state: ToyRentalState } | null> {
    if (!mongoose.Types.ObjectId.isValid(toyId)) {
      return null;
    }
    const order = await this.rentalOrderModel
      .findOne({
        toyId: new mongoose.Types.ObjectId(toyId),
        status: { $nin: TERMINAL_RENTAL_STATUSES },
      })
      .select('renterId status')
      .lean();
    return order
      ? {
          id: order._id.toString(),
          renterId: order.renterId.toString(),
          state: rentalStateOf(order.status),
        }
      : null;
  }

  public async getOwnerStats(ownerId: string): Promise<ToyOwnerStats | null> {
    if (!mongoose.Types.ObjectId.isValid(ownerId)) {
      return null;
    }
    const id = new mongoose.Types.ObjectId(ownerId);
    const since = new Date(Date.now() - RESPONSE_WINDOW_MS);
    const [owner, ratings, conversations] = await Promise.all([
      this.userModel.findById(id).select('avatar').lean(),
      Review.aggregate<{ sum: number; count: number }>([
        { $match: { revieweeId: id, direction: { $in: ['RENTER_TO_OWNER', 'BUYER_TO_SELLER'] } } },
        { $group: { _id: null, sum: { $sum: '$userRating' }, count: { $sum: 1 } } },
      ]),
      Conversation.find({ 'participants.userId': id, lastMessageAt: { $gte: since } })
        .sort({ lastMessageAt: -1 })
        .limit(RESPONSE_CONVERSATIONS)
        .select('_id')
        .lean(),
    ]);
    if (!owner) {
      return null;
    }
    const messages =
      conversations.length === 0
        ? []
        : await Message.find({
            conversationId: { $in: conversations.map((conversation) => conversation._id) },
            createdAt: { $gte: since },
          })
            .sort({ conversationId: 1, createdAt: 1 })
            .select('conversationId senderId createdAt')
            .lean();
    return {
      ...(owner.avatar ? { avatar: owner.avatar } : {}),
      rating: toRatingSummary(ratings[0]),
      responseMinutes: averageResponseMinutes(messages, ownerId),
    };
  }
}
