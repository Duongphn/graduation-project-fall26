import type { DisputeStatus } from '../../constants/domain'
import type { DisputeRuling, RentalHistoryEntry, RentalOrder } from '../rentals/rental-orders-api'
import type { ToyImage } from '../toy-listings/toy-listing-api'
import type { ConversationEvidence } from '../violation-reports/types'

// Shapes of the Admin dispute API (server routes/rental-dispute.routes.ts, UC19).

export type { DisputeRuling }

export type DisputeTab = 'open' | 'resolved'

export interface DisputeParty {
  id: string
  fullName: string
  avatar?: string
  trustScore?: number
}

export interface DisputeOwner extends DisputeParty {
  // Stars received as Owner or Seller; average null without a rating.
  rating?: { average: number | null; count: number }
}

/** Chat of the disputed order; null when the two sides have not written to each other. */
export type DisputeConversation = ConversationEvidence | null

export interface DisputeListItem {
  id: string
  code: string
  status: DisputeStatus
  reason: string
  openedAt: string
  // The other side may reply until then; the Admin decides after it (UC19).
  replyDueAt: string
  resolvedAt?: string
  claimant: 'owner' | 'renter'
  // R + D held in escrow.
  frozenAmount: number
  order: { id: string; code: string; status: string }
  toy: { id: string; title: string; image?: ToyImage } | null
  owner: DisputeOwner | null
  renter: DisputeParty | null
}

export interface DisputeResolution {
  ruling: DisputeRuling
  compensationRate: number
  compensationAmount: number
  rentRefundAmount: number
  ownerAmount: number
  renterAmount: number
  platformFee: number
  adminDecision: string
  resolvedBy?: string
  resolvedAt?: string
}

export interface DisputeDetail extends DisputeListItem {
  description: string
  /** Photos of the party who opened the dispute (Renter on receipt, Owner on return) */
  evidencePhotos: ToyImage[]
  /** Parts the Renter declared missing (reason MISSING_PARTS) */
  missingParts?: string[]
  /** The other party's one reply within 72 hours (UC18) */
  response?: { message: string; photos: ToyImage[]; respondedAt: string }
  rentalOrder: RentalOrder
  history: RentalHistoryEntry[]
  resolution?: DisputeResolution
}

export interface DisputeListParams {
  status: DisputeTab
  page?: number
  limit?: number
}

export interface ResolveDisputeInput {
  ruling: DisputeRuling
  compensationRate: number
  adminDecision: string
}
