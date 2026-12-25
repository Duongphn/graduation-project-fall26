import type { Types } from 'mongoose';

import { adminAuditEntry, writeAuditLog } from '../repositories/audit-log.repository.js';
import { AppError } from '../utils/app-error.js';
import { conflict, notFound, unprocessable } from '../utils/http-errors.js';
import { domainEvents } from '../utils/domain-events.js';
import type { AdminContext } from '../utils/admin-context.js';
import { toIsoString } from '../utils/dates.js';
import { zeroFilledCounts } from '../utils/counts.js';
import { toMongoPaging } from '../utils/response.js';
import { assertTransition, type TransitionMap } from '../utils/transitions.js';
import {
  isLocked,
  toDetailOwner,
  toListItem,
  type CategoryRow,
  type OwnerRow,
} from './toy-moderation.mapper.js';
import * as repository from '../repositories/toy-moderation.repository.js';
import {
  moderationQueueStatuses,
  toyModerationSortFields,
  type ModerationToyStatus,
  type ApproveToyBody,
  type BulkRejectToysBody,
  type BulkRejectToysResult,
  type RejectToyBody,
  type SafetyChecklist,
  type ToyModerationCountsQuery,
  type ToyModerationDecision,
  type ToyModerationDetail,
  type ToyModerationListItem,
  type ToyModerationQueueQuery,
  type ToyStatusCounts,
} from '../validations/toy-moderation.validation.js';
import { LISTING_PHOTO_LIMITS } from '../validations/toy-listing.validation.js';
import { buildModerationWarnings } from './toy-moderation.warnings.js';

// Admin moderation of toy posts (UC27): every new or edited post stays pending until an
// Admin approves or rejects it (FE-03, GB-08). Nothing is approved automatically (LI-03).

/** Moderation decisions on develop's toy statuses; a rejected post is hidden with a reason. */
const toyTransitions: TransitionMap<ModerationToyStatus> = {
  pending: ['active', 'hidden'],
  active: [],
  hidden: [],
};

const toyNotFound = () => notFound('TOY_NOT_FOUND', 'Không tìm thấy tin đăng.');

const uniqueIds = (ids: Types.ObjectId[]): Types.ObjectId[] => [
  ...new Map(ids.map((id) => [String(id), id])).values(),
];

const byId = <T extends { _id: Types.ObjectId }>(rows: T[]): Map<string, T> =>
  new Map(rows.map((row) => [String(row._id), row]));

// ---- Queue ----

// Oldest submission first for the pending queue (R03 III.7.1.1 (4)), newest first otherwise. The
// repository reads moderation.submittedAt with createdAt as fallback. No other ordering (such as
// posts with warnings first) is applied.
const resolvePaging = (query: ToyModerationQueueQuery) => {
  const paging = toMongoPaging(query, toyModerationSortFields);
  const sortable = (toyModerationSortFields as readonly string[]).includes(query.sortBy ?? '');
  if (sortable) return paging;
  const sort: repository.ToySort =
    query.status === 'pending'
      ? { 'moderation.submittedAt': 1, _id: 1 }
      : { createdAt: -1, _id: -1 };
  return { ...paging, sort };
};

/** Filters of the queue list. countQueue uses the same ones, so a count always matches its list. */
type ToyQueueFilterQuery = Pick<ToyModerationQueueQuery, 'status' | 'listingType' | 'categoryId' | 'q'>;

const toQueueFilter = (
  query: Omit<ToyQueueFilterQuery, 'status'> & { status?: ToyQueueFilterQuery['status'] },
): repository.ToyQueueFilter => ({
  status: query.status,
  listingType: query.listingType,
  categoryId: query.categoryId,
  q: query.q || undefined,
});

export const listQueue = async (
  query: ToyModerationQueueQuery,
): Promise<{ items: ToyModerationListItem[]; totalItems: number }> => {
  const filter = toQueueFilter(query);
  const [toys, totalItems] = await Promise.all([
    repository.findQueueToys(filter, resolvePaging(query)),
    repository.countToys(filter),
  ]);
  const [categories, owners] = await Promise.all([
    repository.findCategoriesByIds(uniqueIds(toys.map((toy) => toy.categoryId))),
    repository.findOwnersByIds(uniqueIds(toys.map((toy) => toy.ownerId))),
  ]);
  const categoryById = byId<CategoryRow>(categories);
  const ownerById = byId<OwnerRow>(owners);

  return {
    items: toys.map((toy) =>
      toListItem(toy, categoryById.get(String(toy.categoryId)), ownerById.get(String(toy.ownerId))),
    ),
    totalItems,
  };
};

/** Total of the queue list for these filters (Admin Dashboard tile, UC27). */
export const countQueue = (query: ToyQueueFilterQuery): Promise<number> =>
  repository.countToys(toQueueFilter(query));

/**
 * Number of posts in every status, for the queue tabs. Filters other than status apply. The
 * rejected posts are also part of `hidden`.
 */
export const countByStatus = async (query: ToyModerationCountsQuery): Promise<ToyStatusCounts> => {
  const filter = toQueueFilter(query);
  const [rows, rejected] = await Promise.all([
    repository.countToysByStatus(filter),
    repository.countToys({ ...filter, status: 'rejected' }),
  ]);
  return { ...zeroFilledCounts(moderationQueueStatuses, rows), rejected };
};

// ---- Detail ----

export const getDetail = async (id: string): Promise<ToyModerationDetail> => {
  const toy = await repository.findToyById(id);
  if (!toy) throw toyNotFound();

  const reviewerId = toy.moderation?.reviewedBy;
  const [category, owners, reviewer] = await Promise.all([
    repository.findCategoryById(toy.categoryId),
    repository.findOwnersByIds([toy.ownerId]),
    reviewerId ? repository.findUserNameById(reviewerId) : null,
  ]);
  const owner = owners[0];
  const now = new Date();
  // GB-10: the same minimum the listing forms enforce (3 for rent and donation, 4 for sale).
  const minPhotos = LISTING_PHOTO_LIMITS[toy.listingType].min;

  const item = toListItem(toy, category, owner);
  const warnings = buildModerationWarnings({
    listingType: toy.listingType,
    imageCount: toy.images.length,
    minPhotos,
    text: `${toy.title}\n${toy.description ?? ''}`,
    category: item.category,
    owner: owner
      ? { verificationStatus: owner.verificationStatus, locked: isLocked(owner, now) }
      : null,
  });

  return {
    ...item,
    description: toy.description ?? '',
    images: toy.images.map((image) => ({ url: image.url, publicId: image.publicId })),
    minPhotos,
    owner: owner ? toDetailOwner(owner, now) : null,
    moderation: {
      ...item.moderation,
      reviewedBy: reviewerId
        ? { id: String(reviewerId), fullName: reviewer?.fullName ?? null }
        : null,
      reviewedAt: toIsoString(toy.moderation?.reviewedAt),
      safetyChecklist: toy.moderation?.safetyChecklist ?? null,
    },
    warnings,
  };
};

// ---- Decisions ----

type Decision =
  { to: 'active'; safetyChecklist: SafetyChecklist } | { to: 'hidden'; reason: string };

const decide = async (
  toyId: string,
  expectedUpdatedAt: string,
  decision: Decision,
  context: AdminContext,
): Promise<ToyModerationDecision> => {
  const reviewerId = context.actor.actorId;
  const expected = new Date(expectedUpdatedAt);

  const { before, after } = await repository.withTransaction(async (session) => {
    const current = await repository.findToyById(toyId, session);
    if (!current) throw toyNotFound();
    if (current.status !== 'pending') {
      throw conflict('TOY_ALREADY_DECIDED', 'Tin đăng không còn ở trạng thái chờ duyệt.', {
        status: current.status,
      });
    }
    if (current.updatedAt.getTime() !== expected.getTime()) {
      throw conflict(
        'TOY_CHANGED',
        'Người đăng vừa sửa tin này. Vui lòng tải lại để xem bản mới trước khi quyết định.',
        { updatedAt: current.updatedAt.toISOString() },
      );
    }
    assertTransition(toyTransitions, current.status, decision.to);

    if (decision.to === 'active') {
      // BF-01: only a verified, unlocked owner may have an active post. The other checks of
      // the detail page (photos, contact details, age) stay advisory warnings (LI-03).
      const owner = await repository.findOwnerForDecision(current.ownerId, session);
      if (!owner || owner.verificationStatus !== 'verified' || isLocked(owner, new Date())) {
        throw unprocessable(
          'OWNER_NOT_ELIGIBLE',
          !owner
            ? 'Không tìm thấy tài khoản người đăng, không thể duyệt tin này.'
            : owner.verificationStatus !== 'verified'
              ? 'Người đăng chưa xác minh danh tính, không thể duyệt tin này.'
              : 'Tài khoản người đăng đang bị khoá, không thể duyệt tin này.',
          {
            verificationStatus: owner?.verificationStatus ?? null,
            locked: owner ? isLocked(owner, new Date()) : null,
          },
        );
      }

      // "Reject unsafe or banned categories": a hidden category gets no new approved posts.
      // A conditional write (not a read), so a concurrent hide or delete write-conflicts.
      if (!(await repository.lockActiveCategory(current.categoryId, session))) {
        const category = await repository.findCategoryById(current.categoryId, session);
        throw conflict(
          'CATEGORY_NOT_AVAILABLE',
          category
            ? `Danh mục "${category.name}" đang bị ẩn (bị cấm hoặc không phù hợp), không thể duyệt tin này.`
            : 'Danh mục của tin đăng không còn tồn tại, không thể duyệt tin này.',
        );
      }
    }

    const write = {
      toyId: current._id,
      expectedUpdatedAt: expected,
      reviewerId,
      reviewedAt: new Date(),
      session,
    };
    const updated =
      decision.to === 'active'
        ? await repository.approvePending({ ...write, safetyChecklist: decision.safetyChecklist })
        : await repository.rejectPending({ ...write, reason: decision.reason });
    // Another Admin or an Owner edit won the race between the read and the write.
    if (!updated) {
      throw conflict(
        'TOY_CHANGED',
        'Tin đăng vừa thay đổi. Vui lòng tải lại trước khi quyết định.',
      );
    }

    await writeAuditLog(
      adminAuditEntry(
        context,
        decision.to === 'active' ? 'toy.approve' : 'toy.reject',
        { kind: 'TOY', id: String(current._id) },
        decision.to === 'hidden' ? { reason: decision.reason } : undefined,
      ),
      session,
    );
    return { before: current, after: updated };
  });

  // After commit: the notifications feature tells the Owner (UC27 step 5).
  domainEvents.publish({
    type: 'TOY_REVIEWED',
    toyId: String(before._id),
    ownerId: String(before.ownerId),
    toyTitle: before.title,
    decision: decision.to === 'active' ? 'approved' : 'rejected',
    reviewedBy: reviewerId,
    ...(decision.to === 'hidden' ? { reason: decision.reason } : {}),
  });

  return {
    id: String(after._id),
    status: decision.to,
    updatedAt: after.updatedAt.toISOString(),
    moderation: {
      reviewedBy: reviewerId,
      reviewedAt: toIsoString(after.moderation?.reviewedAt) ?? '',
      rejectReason: after.moderation?.rejectReason ?? null,
    },
  };
};

export const approveToy = (
  toyId: string,
  body: ApproveToyBody,
  context: AdminContext,
): Promise<ToyModerationDecision> =>
  decide(
    toyId,
    body.expectedUpdatedAt,
    { to: 'active', safetyChecklist: body.safetyChecklist },
    context,
  );

export const rejectToy = (
  toyId: string,
  body: RejectToyBody,
  context: AdminContext,
): Promise<ToyModerationDecision> =>
  decide(toyId, body.expectedUpdatedAt, { to: 'hidden', reason: body.reason }, context);

/**
 * Rejects several posts with one reason (R03 II.7.2 step 3.2). Each post is decided on its own, with
 * its own audit entry and notice to the Owner, so a post that was edited or decided meanwhile is
 * reported in `failed` and does not stop the others.
 */
export const rejectToys = async (
  body: BulkRejectToysBody,
  context: AdminContext,
): Promise<BulkRejectToysResult> => {
  const result: BulkRejectToysResult = { rejected: [], failed: [] };
  for (const { id, expectedUpdatedAt } of body.items) {
    try {
      await rejectToy(id, { expectedUpdatedAt, reason: body.reason }, context);
      result.rejected.push(id);
    } catch (error) {
      // The posts before this one are already rejected: the Admin still gets the full result.
      if (!(error instanceof AppError)) console.error('[toy-moderation] bulk reject', id, error);
      result.failed.push(
        error instanceof AppError
          ? { id, code: error.code, message: error.message }
          : { id, code: 'INTERNAL_ERROR', message: 'Không từ chối được tin này. Vui lòng thử lại.' },
      );
    }
  }
  return result;
};
