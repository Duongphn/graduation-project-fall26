export type VerificationStatus = 'pending' | 'verified' | 'rejected';
export type UserVerificationStatus = 'unverified' | 'pending' | 'verified' | 'rejected';

export interface UserAddress {
  province: string;
  /** Optional: no district level since 01/07/2025 (R03 III.6.1.1 (10)). */
  district?: string;
  ward: string;
  street: string;
}

export interface StoredIdentityImage {
  publicId: string;
  deliveryType: 'authenticated';
}

export interface UploadedImageFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

export interface IdentityVerificationFiles {
  frontImage: UploadedImageFile;
  backImage: UploadedImageFile;
  selfie: UploadedImageFile;
}

export interface IdentityImageStorage {
  upload(buffer: Buffer, mimeType: string): Promise<StoredIdentityImage>;
  delete(images: StoredIdentityImage[]): Promise<void>;
  getAuthorizedDelivery(publicId: string): Promise<{ url: string; expiresAt: Date }>;
}

export interface ReviewReceipt {
  id: string;
  status: VerificationStatus;
  reviewedAt: Date;
  reviewedBy: string;
  rejectionReason?: string;
}

export interface IdentityVerificationEvents {
  publishStatusChanged(userId: string, status: VerificationStatus, rejectionReason?: string): Promise<void>;
}
