import { type DisputeRuling } from '../constants/dispute-ruling.js';
import { type ToyImage } from '../interfaces/toy-listing.ports.js';
import { type RatingSummary } from '../services/review.mapper.js';
import { type RentalHistoryEntryDto, type RentalOrderDto } from './rental-order.types.js';

export type DisputeTab = 'open' | 'resolved';

export interface DisputePartyDto {
  id: string;
  fullName: string;
  avatar?: string | undefined;
  trustScore?: number | undefined;
}

/** Chủ đồ kèm điểm sao trung bình nhận được với vai chủ đồ hoặc người bán (R03 III.7.4.1 (1)) */
export interface DisputeOwnerDto extends DisputePartyDto {
  rating: RatingSummary;
}

export interface DisputeResolutionDto {
  ruling: DisputeRuling;
  compensationRate: number;
  compensationAmount: number;
  rentRefundAmount: number;
  ownerAmount: number;
  renterAmount: number;
  platformFee: number;
  adminDecision: string;
  resolvedBy?: string | undefined;
  resolvedAt?: Date | undefined;
}

/** Một dòng trong danh sách khiếu nại của Admin. */
export interface DisputeListItemDto {
  id: string;
  code: string;
  status: string;
  reason: string;
  openedAt: Date;
  /** Hạn bên bị khiếu nại phản hồi; sau hạn này Admin mới quyết định (UC19) */
  replyDueAt: Date;
  resolvedAt?: Date | undefined;
  /** Bên mở khiếu nại */
  claimant: 'owner' | 'renter';
  /** R + D đang bị giữ */
  frozenAmount: number;
  order: { id: string; code: string; status: string };
  toy: { id: string; title: string; image?: ToyImage | undefined } | null;
  owner: DisputeOwnerDto | null;
  renter: DisputePartyDto | null;
}

/** Hồ sơ khiếu nại: bằng chứng hai bên, lịch sử đơn và phán quyết (nếu đã có). */
export interface DisputeDetailDto extends DisputeListItemDto {
  description: string;
  /** Ảnh của bên khiếu nại: người thuê gửi khi khiếu nại, chủ đồ gửi khi quyết toán Hư hỏng */
  evidencePhotos: ToyImage[];
  /** Bộ phận người thuê khai báo bị thiếu (lý do MISSING_PARTS) */
  missingParts?: string[] | undefined;
  /** Phản hồi của bên bị khiếu nại (UC18), nếu đã có */
  response?: DisputeResponseDto | undefined;
  rentalOrder: RentalOrderDto;
  history: RentalHistoryEntryDto[];
  resolution?: DisputeResolutionDto | undefined;
}

/** Phản hồi của bên bị khiếu nại (UC18). */
export interface DisputeResponseDto {
  message: string;
  photos: ToyImage[];
  respondedAt: Date;
}

/**
 * Khiếu nại của một đơn thuê như hai bên thấy (UC17–UC19): nội dung khiếu nại, ảnh bằng chứng,
 * hạn và lời phản hồi. Số tiền theo phán quyết nằm ở settlement.resolution của đơn.
 */
export interface PartyDisputeDto {
  id: string;
  code: string;
  status: string;
  reason: string;
  description: string;
  claimant: 'owner' | 'renter';
  /** Vai của người đang xem trong khiếu nại này */
  viewerRole: 'claimant' | 'respondent';
  evidencePhotos: ToyImage[];
  /** Bộ phận người thuê khai báo bị thiếu (lý do MISSING_PARTS) */
  missingParts?: string[] | undefined;
  openedAt: Date;
  replyDueAt: Date;
  /** Người xem là bên bị khiếu nại, chưa phản hồi và còn trong hạn */
  canRespond: boolean;
  response?: DisputeResponseDto | undefined;
  resolvedAt?: Date | undefined;
}
