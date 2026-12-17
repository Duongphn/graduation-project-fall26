import { adminAuditEntry, writeAuditLog } from '../repositories/audit-log.repository.js';
import { domainEvents } from '../utils/domain-events.js';
import { notFound } from '../utils/http-errors.js';
import type { AdminContext } from '../utils/admin-context.js';
import { zeroFilledCounts } from '../utils/counts.js';
import { toSkipLimit } from '../utils/response.js';
import { assertTransition } from '../utils/transitions.js';
import {
  IdentityVerificationService,
  VERIFICATION_NOT_FOUND_MESSAGE,
} from './identity-verification.service.js';
import type { VerificationStatus } from '../interfaces/identity-verification.ports.js';
import { getReviewStorage, signDocuments, signedKeys } from './identity-review.documents.js';
import { toDetailUser, toQueueUser, toVerificationSummary } from './identity-review.mapper.js';
import * as repository from '../repositories/identity-review.repository.js';
import type { IdentityQueueQuery } from '../validations/identity-review.validation.js';
import { verificationStatuses, verificationTransitions } from '../constants/identity-review-transitions.js';

// Admin review screens of identity verifications. The decision itself is develop's
// IdentityVerificationService.review (status, reviewedBy/At, rejectionReason, the user's
// verificationStatus + idCardNumber, and the in-app notification of
// DefaultIdentityVerificationEvents); this module adds the queue search, counts, previous
// requests, document links and the audit log.

const verificationNotFound = () => notFound('NOT_FOUND', VERIFICATION_NOT_FOUND_MESSAGE);

const resolveSort = (query: IdentityQueueQuery): Record<string, 1 | -1> => {
  if (query.sortBy) {
    const direction = query.sortOrder === 'asc' ? 1 : -1;
    return { [query.sortBy]: direction, _id: direction };
  }
  // Pending requests are served first come, first served (index admin_queue).
  return query.status === 'pending' ? { submittedAt: 1, _id: 1 } : { reviewedAt: -1, _id: -1 };
};

export const listQueue = async (query: IdentityQueueQuery) => {
  let userIds: Awaited<ReturnType<typeof repository.findUserIdsMatching>> | undefined;
  if (query.q) {
    userIds = await repository.findUserIdsMatching(query.q);
    if (userIds.length === 0) return { items: [], total: 0 };
  }

  const { skip, limit } = toSkipLimit(query);
  const page = await repository.findQueuePage(
    { status: query.status, ...(userIds ? { userIds } : {}) },
    { skip, limit, sort: resolveSort(query) },
  );

  const pageUserIds = [
    ...new Map(page.items.map((item) => [String(item.userId), item.userId])).values(),
  ];
  const [users, submissions] = await Promise.all([
    repository.findUsersByIds(pageUserIds),
    repository.findSubmissionTimes(pageUserIds),
  ]);
  const usersById = new Map(users.map((user) => [String(user._id), user]));

  const items = page.items.map((item) => {
    const user = usersById.get(String(item.userId));
    const times = submissions.get(String(item.userId)) ?? [];
    return {
      ...toVerificationSummary(item),
      user: user ? toQueueUser(user) : null,
      previousAttempts: times.filter((time) => time < item.submittedAt).length,
    };
  });
  return { items, total: page.total };
};

/** Total of the queue list in one status, without a search (Admin Dashboard tile, UC27). */
export const countQueue = (status: VerificationStatus): Promise<number> =>
  repository.countQueue({ status });

export const countByStatus = async (): Promise<Record<VerificationStatus, number>> =>
  zeroFilledCounts(verificationStatuses, await repository.countByStatus());

/**
 * One request, with document links while it is pending. Every time links are handed out, an
 * `identity.view_documents` audit row records who received them.
 */
export const getDetail = async (id: string, context: AdminContext) => {
  const verification = await repository.findVerificationById(id);
  if (!verification) throw verificationNotFound();

  const [user, previous] = await Promise.all([
    repository.findUserById(verification.userId),
    repository.findPreviousVerifications(
      verification.userId,
      verification.submittedAt,
      verification._id,
    ),
  ]);
  const signed = await signDocuments(verification);

  if (signedKeys(signed.documents).length > 0) {
    // If the audit write fails, the links are not returned.
    await writeAuditLog(
      adminAuditEntry(context, 'identity.view_documents', { kind: 'IDENTITY_VERIFICATION', id }),
    );
  }

  return {
    ...toVerificationSummary(verification),
    reviewedBy: verification.reviewedBy ? String(verification.reviewedBy) : null,
    phone: verification.phone,
    idCardNumber: verification.idCardNumber,
    user: user ? toDetailUser(user, new Date()) : null,
    ...signed,
    previousRequests: previous.map(toVerificationSummary),
  };
};

// Develop's identity verification service, wired by container.ts with the Cloudinary storage and
// the in-app notification events. Without it (tests of this router alone) a bare one is used.
let reviewService: IdentityVerificationService | undefined;

export const setIdentityReviewService = (service: IdentityVerificationService | undefined): void => {
  reviewService = service;
};

const createReviewService = () =>
  reviewService ??
  new IdentityVerificationService(undefined, undefined, getReviewStorage() ?? undefined);

type Decision = 'verified' | 'rejected';

const decide = async (id: string, context: AdminContext, decision: Decision, reason?: string) => {
  assertTransition(verificationTransitions, 'pending', decision);
  const reviewedBy = context.actor.actorId;

  // Develop's review: 404 NOT_FOUND, 409 SUBMISSION_NOT_PENDING when already decided.
  // notify: false, the user is notified once through IDENTITY_REVIEWED below.
  const receipt = await createReviewService().review(
    reviewedBy,
    id,
    {
      action: decision === 'verified' ? 'approve' : 'reject',
      ...(reason ? { rejectionReason: reason } : {}),
    },
    { notify: false },
  );
  const verification = await repository.findVerificationById(id);
  const userId = verification ? String(verification.userId) : '';

  await writeAuditLog(
    adminAuditEntry(
      context,
      decision === 'verified' ? 'identity.verify' : 'identity.reject',
      { kind: 'IDENTITY_VERIFICATION', id },
      reason ? { reason } : undefined,
    ),
  );

  // The notification subscriber turns this into the in-app notification and the email.
  domainEvents.publish({
    type: 'IDENTITY_REVIEWED',
    verificationId: receipt.id,
    userId,
    decision,
    reviewedBy,
    ...(reason ? { reason } : {}),
  });

  return {
    id: receipt.id,
    status: receipt.status,
    reviewedAt: receipt.reviewedAt.toISOString(),
    rejectionReason: receipt.rejectionReason ?? null,
    user: { id: userId, verificationStatus: decision },
  };
};

export const approve = (id: string, context: AdminContext) => decide(id, context, 'verified');

export const reject = (id: string, context: AdminContext, reason: string) =>
  decide(id, context, 'rejected', reason);
