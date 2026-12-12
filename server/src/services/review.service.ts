import mongoose, { type Model } from 'mongoose';
import type {
  Clock,
  RentalNotifier,
  RentalSettingsProvider,
} from '../interfaces/rental-order.ports.js';
import { PurchaseOrder, type IPurchaseOrder } from '../models/purchase-order.model.js';
import { RentalOrder, type IRentalOrder } from '../models/rental-order.model.js';
import {
  Review,
  type IReview,
  type ReviewDirection,
  type ReviewOrderType,
} from '../models/review.model.js';
import { Toy, type IToy } from '../models/toy.model.js';
import { User, type IUser } from '../models/user.model.js';
import { withTransaction } from '../repositories/transaction.js';
import type { RequestActor } from '../types/request-actor.js';
import { AppError } from '../utils/app-error.js';
import { hasBlockedContactDetails } from '../utils/contact-details.js';
import { isDuplicateKeyError } from '../utils/mongo-errors.js';
import {
  validateSubmitReviewInput,
  type ReviewListQuery,
  type SubmitReviewInput,
} from '../validations/review.validation.js';
import { notificationLinks } from './notification.links.js';
import {
  type OrderReviewsDto,
  type Paginated,
  type ReviewDto,
  type ReviewerDto,
  toReviewDto,
} from './review.mapper.js';
import { computeTrustScore } from './trust-review.rules.js';

export interface ReviewServiceDeps {
  clock: Clock;
  settings: RentalSettingsProvider;
  notifier: RentalNotifier;
  reviewModel?: Model<IReview>;
  rentalOrderModel?: Model<IRentalOrder>;
  purchaseOrderModel?: Model<IPurchaseOrder>;
  toyModel?: Model<IToy>;
  userModel?: Model<IUser>;
}

const DAY_MS = 86_400_000;

/** `role` of GET /users/:id/reviews: the side the user was on when they received the review. */
const ROLE_DIRECTION: Record<NonNullable<ReviewListQuery['role']>, ReviewDirection> = {
  owner: 'RENTER_TO_OWNER',
  renter: 'OWNER_TO_RENTER',
  seller: 'BUYER_TO_SELLER',
};

export class ReviewService {
  private readonly clock: Clock;
  private readonly settings: RentalSettingsProvider;
  private readonly notifier: RentalNotifier;
  private readonly reviewModel: Model<IReview>;
  private readonly rentalOrderModel: Model<IRentalOrder>;
  private readonly purchaseOrderModel: Model<IPurchaseOrder>;
  private readonly toyModel: Model<IToy>;
  private readonly userModel: Model<IUser>;

  public constructor(deps: ReviewServiceDeps) {
    this.clock = deps.clock;
    this.settings = deps.settings;
    this.notifier = deps.notifier;
    this.reviewModel = deps.reviewModel ?? Review;
    this.rentalOrderModel = deps.rentalOrderModel ?? RentalOrder;
    this.purchaseOrderModel = deps.purchaseOrderModel ?? PurchaseOrder;
    this.toyModel = deps.toyModel ?? Toy;
    this.userModel = deps.userModel ?? User;
  }

  /** The body is validated here, after the caller is known to be a party of the order. */
  public async submitRentalReview(
    actor: RequestActor,
    orderId: string,
    body: unknown,
  ): Promise<ReviewDto> {
    const order = await this.loadForParty(actor, orderId);
    const isRenter = order.renterId.toString() === actor.userId;

    if (order.status !== 'COMPLETED') {
      throw new AppError(409, 'ORDER_NOT_COMPLETED', 'Chỉ có thể đánh giá đơn đã hoàn tất.');
    }
    const deadline = await this.deadlineOf(order);
    if (!deadline || this.clock.now().getTime() > deadline.getTime()) {
      throw new AppError(409, 'REVIEW_WINDOW_CLOSED', 'Đã quá thời hạn đánh giá đơn thuê này.');
    }

    const input = validateSubmitReviewInput(body);
    if (isRenter && input.toyRating === undefined) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Vui lòng đánh giá đồ chơi.');
    }
    if (!isRenter && input.toyRating !== undefined) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Chủ đồ chơi không đánh giá đồ chơi.');
    }

    this.assertNoContactDetails(input);

    const direction: ReviewDirection = isRenter ? 'RENTER_TO_OWNER' : 'OWNER_TO_RENTER';
    const revieweeId = isRenter ? order.ownerId : order.renterId;
    const created = await this.saveReview({
      orderType: 'rental_order',
      orderId: order._id,
      toyId: order.toyId,
      actor,
      direction,
      revieweeId,
      input,
      alreadyReviewed: 'Bạn đã đánh giá đơn thuê này rồi.',
    });

    try {
      await this.notifier.notify({
        userId: revieweeId.toString(),
        title: 'Bạn có đánh giá mới',
        body: `Đơn thuê ${order.code} vừa được đánh giá ${input.userRating}★.`,
      });
    } catch {
      // A failed notification never undoes a saved review.
    }

    return toReviewDto(created, await this.reviewerOf(actor.userId));
  }

  /**
   * UC24 for a purchase: only the Buyer rates, the Seller (userRating) and the toy (toyRating,
   * required), once, within reviewWindowDays after the order is COMPLETED. Sellers do not rate
   * Buyers, and the rating never touches a Trust Score (that comes only from Owners rating Renters).
   */
  public async submitPurchaseReview(
    actor: RequestActor,
    orderId: string,
    body: unknown,
  ): Promise<ReviewDto> {
    const order = await this.loadPurchaseForParty(actor, orderId);
    if (order.buyerId.toString() !== actor.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Chỉ người mua mới đánh giá được đơn mua này.');
    }

    if (order.status !== 'COMPLETED') {
      throw new AppError(409, 'ORDER_NOT_COMPLETED', 'Chỉ có thể đánh giá đơn đã hoàn tất.');
    }
    const deadline = await this.purchaseDeadlineOf(order);
    if (!deadline || this.clock.now().getTime() > deadline.getTime()) {
      throw new AppError(409, 'REVIEW_WINDOW_CLOSED', 'Đã quá thời hạn đánh giá đơn mua này.');
    }

    const input = validateSubmitReviewInput(body);
    if (input.toyRating === undefined) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Vui lòng đánh giá đồ chơi.');
    }
    this.assertNoContactDetails(input);

    const created = await this.saveReview({
      orderType: 'purchase_order',
      orderId: order._id,
      toyId: order.toyId,
      actor,
      direction: 'BUYER_TO_SELLER',
      revieweeId: order.sellerId,
      input,
      alreadyReviewed: 'Bạn đã đánh giá đơn mua này rồi.',
    });

    try {
      await this.notifier.notify({
        userId: order.sellerId.toString(),
        title: 'Bạn có đánh giá mới',
        body: `Đơn bán ${order.code} vừa được người mua đánh giá ${input.userRating}★.`,
        type: 'PURCHASE_ORDER',
        link: notificationLinks.purchaseOrder(order._id.toString()),
      });
    } catch {
      // A failed notification never undoes a saved review.
    }

    return toReviewDto(created, await this.reviewerOf(actor.userId));
  }

  public async getRentalReviews(actor: RequestActor, orderId: string): Promise<OrderReviewsDto> {
    const order = await this.loadForParty(actor, orderId);
    const reviews = await this.reviewModel.find({ orderType: 'rental_order', orderId: order._id });
    const mine = reviews.find((r) => r.reviewerId.toString() === actor.userId) ?? null;
    const theirs = reviews.find((r) => r.reviewerId.toString() !== actor.userId) ?? null;

    const completed = order.status === 'COMPLETED';
    const deadline = completed ? await this.deadlineOf(order) : null;
    const canReview =
      completed && deadline !== null && this.clock.now().getTime() <= deadline.getTime() && !mine;

    const toDto = async (r: IReview | null): Promise<ReviewDto | null> =>
      r ? toReviewDto(r, await this.reviewerOf(r.reviewerId.toString())) : null;

    return {
      myReview: await toDto(mine),
      theirReview: await toDto(theirs),
      canReview,
      reviewDeadline: deadline ? deadline.toISOString() : null,
    };
  }

  /** The Buyer sees their own review; the Seller sees the review they received and never a form. */
  public async getPurchaseReviews(actor: RequestActor, orderId: string): Promise<OrderReviewsDto> {
    const order = await this.loadPurchaseForParty(actor, orderId);
    const isBuyer = order.buyerId.toString() === actor.userId;
    const review = await this.reviewModel.findOne({
      orderType: 'purchase_order',
      orderId: order._id,
      direction: 'BUYER_TO_SELLER',
    });

    const completed = order.status === 'COMPLETED';
    const deadline = completed ? await this.purchaseDeadlineOf(order) : null;
    const canReview =
      isBuyer &&
      completed &&
      deadline !== null &&
      this.clock.now().getTime() <= deadline.getTime() &&
      !review;

    const dto = review ? toReviewDto(review, await this.reviewerOf(review.reviewerId.toString())) : null;
    return {
      myReview: isBuyer ? dto : null,
      theirReview: isBuyer ? null : dto,
      canReview,
      reviewDeadline: deadline ? deadline.toISOString() : null,
    };
  }

  /** Reviews of a toy written by its renters and buyers, newest first. Only an active toy has public reviews. */
  public async listToyReviews(toyId: string, query: ReviewListQuery): Promise<Paginated<ReviewDto>> {
    const toy = mongoose.Types.ObjectId.isValid(toyId)
      ? await this.toyModel.findOne({ _id: toyId, status: 'active' }).select('_id')
      : null;
    if (!toy) throw new AppError(404, 'TOY_NOT_FOUND', 'Không tìm thấy đồ chơi.');
    return this.listPage(
      { toyId: toy._id, direction: { $in: ['RENTER_TO_OWNER', 'BUYER_TO_SELLER'] } },
      query,
    );
  }

  /** Reviews received by a user; `role` picks those received as owner, as renter or as seller. */
  public async listUserReviews(userId: string, query: ReviewListQuery): Promise<Paginated<ReviewDto>> {
    const user = mongoose.Types.ObjectId.isValid(userId)
      ? await this.userModel.findById(userId).select('_id')
      : null;
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'Không tìm thấy người dùng.');
    const direction: ReviewDirection | undefined = query.role
      ? ROLE_DIRECTION[query.role]
      : undefined;
    return this.listPage({ revieweeId: user._id, ...(direction ? { direction } : {}) }, query);
  }

  private async listPage(
    filter: Record<string, unknown>,
    query: ReviewListQuery,
  ): Promise<Paginated<ReviewDto>> {
    const [reviews, total] = await Promise.all([
      this.reviewModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit),
      this.reviewModel.countDocuments(filter),
    ]);
    const reviewerIds = [...new Set(reviews.map((r) => r.reviewerId.toString()))];
    const users = await this.userModel.find({ _id: { $in: reviewerIds } }).select('fullName avatar');
    const byId = new Map(users.map((u) => [u._id.toString(), u]));
    const items = reviews.map((r) => {
      const id = r.reviewerId.toString();
      const u = byId.get(id);
      return toReviewDto(r, {
        id,
        fullName: u?.fullName ?? '',
        ...(u?.avatar ? { avatar: u.avatar } : {}),
      });
    });
    return { items, total, page: query.page, limit: query.limit };
  }

  /**
   * The window opens when the order is completed: at the Admin's ruling for an order that went
   * through a dispute, otherwise at the Owner's settlement.
   */
  private async deadlineOf(order: IRentalOrder): Promise<Date | null> {
    const completedAt = order.settlement?.resolution?.resolvedAt ?? order.settlement?.settledAt;
    if (!completedAt) return null;
    const { reviewWindowDays } = await this.settings.getRentalSettings();
    return new Date(completedAt.getTime() + reviewWindowDays * DAY_MS);
  }

  /** The window opens when the purchase is completed (Buyer confirmed receipt or auto-complete). */
  private async purchaseDeadlineOf(order: IPurchaseOrder): Promise<Date | null> {
    const completedAt = order.completedAt ?? order.settlement?.settledAt;
    if (!completedAt) return null;
    const { reviewWindowDays } = await this.settings.getRentalSettings();
    return new Date(completedAt.getTime() + reviewWindowDays * DAY_MS);
  }

  private assertNoContactDetails(input: SubmitReviewInput): void {
    if (input.comment && hasBlockedContactDetails(input.comment)) {
      throw new AppError(
        400,
        'CONTACT_DETAILS_NOT_ALLOWED',
        'Nhận xét không được chứa số điện thoại, email hoặc liên kết.',
      );
    }
  }

  /**
   * Saves the review once per order and reviewer, adds the toy rating to the toy's average and,
   * for an Owner rating a Renter only, recomputes the Renter's Trust Score.
   */
  private async saveReview(params: {
    orderType: ReviewOrderType;
    orderId: mongoose.Types.ObjectId;
    toyId: mongoose.Types.ObjectId;
    actor: RequestActor;
    direction: ReviewDirection;
    revieweeId: mongoose.Types.ObjectId;
    input: SubmitReviewInput;
    alreadyReviewed: string;
  }): Promise<IReview> {
    const { orderType, orderId, toyId, actor, direction, revieweeId, input } = params;
    const alreadyReviewed = () => new AppError(409, 'ALREADY_REVIEWED', params.alreadyReviewed);

    const existing = await this.reviewModel.exists({ orderType, orderId, reviewerId: actor.userId });
    if (existing) throw alreadyReviewed();

    try {
      return await withTransaction(async (session) => {
        const [review] = await this.reviewModel.create(
          [
            {
              orderType,
              orderId,
              direction,
              reviewerId: new mongoose.Types.ObjectId(actor.userId),
              revieweeId,
              toyId,
              userRating: input.userRating,
              ...(input.toyRating !== undefined ? { toyRating: input.toyRating } : {}),
              ...(input.comment ? { comment: input.comment } : {}),
            },
          ],
          { session },
        );
        if (input.toyRating !== undefined) {
          await this.toyModel.updateOne(
            { _id: toyId },
            { $inc: { 'rating.sum': input.toyRating, 'rating.count': 1 } },
            { session },
          );
        }
        if (direction === 'OWNER_TO_RENTER') {
          await this.recomputeTrustScore(revieweeId, session);
        }
        return review as IReview;
      });
    } catch (err) {
      if (isDuplicateKeyError(err)) throw alreadyReviewed();
      throw err;
    }
  }

  /** GB-29, UC24: the Renter's Trust Score follows every rating they receive as a Renter. */
  private async recomputeTrustScore(
    renterId: mongoose.Types.ObjectId,
    session: mongoose.ClientSession,
  ): Promise<void> {
    const ratings = await this.reviewModel
      .find({ revieweeId: renterId, direction: 'OWNER_TO_RENTER' })
      .select('userRating')
      .session(session);
    const score = computeTrustScore(ratings.map((r) => r.userRating));
    if (score === null) return;
    await this.userModel.updateOne({ _id: renterId }, { $set: { 'trust.score': score } }, { session });
  }

  private async reviewerOf(userId: string): Promise<ReviewerDto> {
    const user = await this.userModel.findById(userId).select('fullName avatar');
    return {
      id: userId,
      fullName: user?.fullName ?? '',
      ...(user?.avatar ? { avatar: user.avatar } : {}),
    };
  }

  private async loadPurchaseForParty(actor: RequestActor, orderId: string): Promise<IPurchaseOrder> {
    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      throw new AppError(400, 'INVALID_ORDER_ID', 'Mã đơn hàng không hợp lệ.');
    }
    const order = await this.purchaseOrderModel.findById(orderId);
    if (!order) throw new AppError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
    if (order.buyerId.toString() !== actor.userId && order.sellerId.toString() !== actor.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Bạn không có quyền truy cập đơn hàng này.');
    }
    return order;
  }

  private async loadForParty(actor: RequestActor, orderId: string): Promise<IRentalOrder> {
    const notFound = () => new AppError(404, 'RENTAL_NOT_FOUND', 'Không tìm thấy đơn thuê.');
    if (!mongoose.Types.ObjectId.isValid(orderId)) throw notFound();
    const order = await this.rentalOrderModel.findById(orderId);
    if (!order) throw notFound();
    if (order.renterId.toString() !== actor.userId && order.ownerId.toString() !== actor.userId) {
      throw notFound();
    }
    return order;
  }
}
