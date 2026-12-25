import { buildPrivateImageUrl } from '../utils/cloudinary-signing.js';
import { toIsoString } from '../utils/dates.js';
import { maskPhone, visiblePhone } from '../utils/phone.js';
import { maskEmail } from '../utils/privacy.js';
import { counterpartOf, deciderOf, receiverTypeOf } from './donation-request.policy.js';
import type { DonationRecord, Relations } from '../repositories/donation-request.repository.js';
import { EXPIRED_HANDOVER_REASON, EXPIRED_PENDING_REASON } from './donation-request.lifecycle.js';
import { DEFAULT_DONATION_SETTINGS } from '../constants/donation-request-transitions.js';

/**
 * Why the expiry job set the request to expired (GB-57): an accepted request (decided) missed
 * the handover deadline, a pending one the decision deadline. null while not expired.
 */
const expiryReasonOf = (record: DonationRecord): string | null => {
  if (record.status !== 'expired') return null;
  return record.decidedAt ? EXPIRED_HANDOVER_REASON : EXPIRED_PENDING_REASON;
};

/** Who reads the DTO: Admin views get masked contacts, user views the D-03 counterpart. */
export interface DonationView {
  admin: boolean;
  viewerId?: string;
}

// Database documents -> API DTOs. Handover photos are private: stored as "<publicId>.<format>"
// (handovers.photos is a string array) and returned only as 5-minute signed links.

/** "toyflow/handovers/abc" + "jpg" -> "toyflow/handovers/abc.jpg" */
export const encodePhoto = (photo: { publicId: string; format: string }): string =>
  `${photo.publicId}.${photo.format.toLowerCase()}`;

const signedPhotoUrl = (stored: string): string | null => {
  const dot = stored.lastIndexOf('.');
  if (dot <= 0) return null;
  return (
    buildPrivateImageUrl({ publicId: stored.slice(0, dot), format: stored.slice(dot + 1) })?.url ??
    null
  );
};

const iso = (date: Date | null | undefined): string | null => toIsoString(date);

const person = (relations: Relations, id: unknown, withContacts: boolean) => {
  const user = id ? relations.users.get(String(id)) : undefined;
  if (!user) return null;
  const base = { id: String(user._id), fullName: user.fullName, avatarUrl: user.avatar ?? null };
  return withContacts
    ? { ...base, phone: maskPhone(user.phone), email: maskEmail(user.email) }
    : base;
};

type RelatedOrganization = Relations['organizations'] extends Map<string, infer T> ? T : never;

/** GB-62: the address, opening hours and methods are public; the contact is not. */
const publicPoint = (org: RelatedOrganization) => {
  const point = org.receivingPoint;
  if (!point) return null;
  return {
    province: point.province,
    ward: point.ward,
    street: point.street,
    openingHours: point.openingHours,
    acceptsDropOff: point.acceptsDropOff,
    acceptsParcel: point.acceptsParcel,
  };
};

const organization = (relations: Relations, id: unknown, withContacts: boolean) => {
  const org = id ? relations.organizations.get(String(id)) : undefined;
  if (!org) return null;
  const base = {
    id: String(org._id),
    name: org.name,
    status: org.status,
    isAccepting: org.isAccepting ?? true,
    receivingPoint: publicPoint(org),
  };
  if (!withContacts) return base;
  const point = base.receivingPoint;
  return {
    ...base,
    address: org.address,
    contactInfo: org.contact_info,
    supportCriteria: org.support_criteria ?? null,
    receivingPoint:
      point && org.receivingPoint
        ? {
            ...point,
            contactName: org.receivingPoint.contactName,
            contactPhone: org.receivingPoint.contactPhone,
          }
        : null,
  };
};

/** D-03: full name and full phone (no email) of the other party while ACCEPTED or SHIPPING. */
const counterpartContact = (record: DonationRecord, relations: Relations, view: DonationView) => {
  if (view.admin) return null;
  const side = counterpartOf(record, view.viewerId);
  if (side === 'ORGANIZATION') {
    const org = relations.organizations.get(String(record.receiver?.organizationId));
    if (!org) return null;
    // GB-62: the receiving point's contact; an organization saved before receiving points
    // existed only has its general contact.
    return org.receivingPoint
      ? { name: org.receivingPoint.contactName, phone: org.receivingPoint.contactPhone }
      : { name: org.name, phone: org.contact_info ?? null };
  }
  if (side === null) return null;
  const user = relations.users.get(String(side === 'DONOR' ? record.donorId : record.requestedBy));
  return user ? { name: user.fullName, phone: visiblePhone(user.phone) || null } : null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * GB-57: a shipping request waits DONATION_CONFIRM_DAYS for the receipt, counted from the
 * handover; past it, it is flagged as overdue for the Admin (never confirmed automatically).
 */
const confirmDueOf = (record: DonationRecord, confirmDays: number): Date | null => {
  if (record.status !== 'shipping') return null;
  const sent = record.handovers?.find((handover) => handover.step === 'DONOR_SENT');
  return sent ? new Date(sent.at.getTime() + confirmDays * DAY_MS) : null;
};

export const toDonationRequestDto = (
  record: DonationRecord,
  relations: Relations,
  view: DonationView = { admin: false },
  confirmDays: number = DEFAULT_DONATION_SETTINGS.confirmDays,
) => {
  const withContacts = view.admin;
  const toy = relations.toys.get(String(record.toyId));
  const confirmDueAt = confirmDueOf(record, confirmDays);
  return {
    id: String(record._id),
    code: record.code,
    status: record.status,
    receiverType: receiverTypeOf(record),
    message: record.itemDetails ?? null,
    deliveryMethod: record.deliveryMethod,
    decider: deciderOf(record),
    handoverMethod: record.handoverMethod ?? null,
    carrierName: record.carrierName ?? null,
    trackingCode: record.trackingCode ?? null,
    receipt:
      record.confirmedBy || record.channel || record.receivedAt
        ? {
            confirmedBy: record.confirmedBy ?? null,
            channel: record.channel ?? null,
            receivedAt: iso(record.receivedAt),
          }
        : null,
    dueAt: iso(record.timer?.dueAt),
    confirmDueAt: iso(confirmDueAt),
    overdue: confirmDueAt !== null && confirmDueAt.getTime() < Date.now(),
    toy: toy
      ? {
          id: String(toy._id),
          title: toy.title,
          imageUrl: toy.images[0]?.url ?? null,
          condition: toy.condition,
          ageRange: toy.ageRange ?? null,
          // GB-60: 'donated' once a request for it is confirmed (derived, R04 3.3).
          status: relations.donatedToyIds.has(String(toy._id)) ? 'donated' : toy.status,
        }
      : null,
    donor: person(relations, record.donorId, withContacts),
    requester: person(relations, record.requestedBy, withContacts),
    organization: organization(relations, record.receiver?.organizationId, withContacts),
    counterpartContact: counterpartContact(record, relations, view),
    decidedAt: iso(record.decidedAt),
    rejectReason: record.rejectReason ?? null,
    completedAt: iso(record.completedAt),
    expiredAt: iso(record.expiredAt),
    expiryReason: expiryReasonOf(record),
    createdAt: iso(record.createdAt)!,
    updatedAt: iso(record.updatedAt)!,
  };
};

/**
 * The status timeline, rebuilt from the request's own fields (develop's donation_requests keeps
 * no separate history): created, decided, handed over, completed, cancelled or expired.
 */
const historyOf = (record: DonationRecord, relations: Relations) => {
  // An Admin decides or confirms for organizations, or creates a request for one (GB-56).
  const actorTypeOf = (actorId: unknown) =>
    relations.users.get(String(actorId))?.role === 'ADMIN' ? 'ADMIN' : 'USER';
  type Row = {
    fromStatus: string | null;
    toStatus: string;
    actorType: string;
    actorId: string | null;
    reason: string | null;
    at: string;
  };
  const rows: Row[] = [
    {
      fromStatus: null,
      toStatus: 'pending',
      actorType: actorTypeOf(record.requestedBy),
      actorId: String(record.requestedBy),
      reason: null,
      at: iso(record.createdAt)!,
    },
  ];
  let last = 'pending';
  const push = (
    toStatus: string,
    at: Date | undefined,
    actorId: unknown,
    reason?: string,
    unknownActorType = 'SYSTEM',
  ) => {
    if (!at) return;
    rows.push({
      fromStatus: last,
      toStatus,
      actorType: actorId ? actorTypeOf(actorId) : unknownActorType,
      actorId: actorId ? String(actorId) : null,
      reason: reason ?? null,
      at: iso(at)!,
    });
    last = toStatus;
  };
  if (record.decidedAt) {
    const accepted = record.status !== 'rejected';
    push(
      accepted ? 'accepted' : 'rejected',
      record.decidedAt,
      record.decidedBy,
      record.rejectReason,
    );
  }
  const sent = record.handovers?.find((handover) => handover.step === 'DONOR_SENT');
  if (sent) push('shipping', sent.at, sent.by, sent.note);
  const received = record.handovers?.find((handover) => handover.step === 'RECEIVER_RECEIVED');
  // No receipt handover: only an Admin confirms without photos (GB-20 makes the receiving user
  // send them), e.g. for an organization. The audit log keeps which Admin; it is not "Hệ thống".
  if (record.completedAt) push('completed', record.completedAt, received?.by, undefined, 'ADMIN');
  if (record.cancellation) {
    rows.push({
      fromStatus: last,
      toStatus: 'cancelled',
      actorType: record.cancellation.actorType,
      actorId: record.cancellation.by ? String(record.cancellation.by) : null,
      reason: record.cancellation.note ?? record.cancellation.reason,
      at: iso(record.cancellation.at)!,
    });
  }
  // Set by the expiry job (JOB-10): no actor.
  if (record.status === 'expired') {
    push('expired', record.expiredAt, undefined, expiryReasonOf(record) ?? undefined);
  }
  return rows;
};

export const toDonationRequestDetailDto = (
  record: DonationRecord,
  relations: Relations,
  view: DonationView = { admin: false },
  confirmDays?: number,
) => ({
  ...toDonationRequestDto(record, relations, view, confirmDays),
  decidedBy: record.decidedBy ? String(record.decidedBy) : null,
  handovers: record.handovers.map((handover) => ({
    step: handover.step as 'DONOR_SENT' | 'RECEIVER_RECEIVED',
    by: String(handover.by),
    photos: handover.photos.map(signedPhotoUrl),
    note: handover.note ?? null,
    at: iso(handover.at)!,
  })),
  cancellation: record.cancellation
    ? {
        reason: record.cancellation.reason,
        actorType: record.cancellation.actorType,
        by: record.cancellation.by ? String(record.cancellation.by) : null,
        note: record.cancellation.note ?? null,
        at: iso(record.cancellation.at)!,
      }
    : null,
  history: historyOf(record, relations),
});
