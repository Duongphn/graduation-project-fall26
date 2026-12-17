import type { IdentityImageStorage } from '../../interfaces/identity-verification.ports.js';
import type { RentalPhotoStorage } from '../../interfaces/rental-order.ports.js';
import type { ToyImageStorage } from '../../interfaces/toy-listing.ports.js';
import type { UserAvatarStorage } from '../../interfaces/user.ports.js';
import { AppError } from '../../utils/app-error.js';
import { configureCloudinary } from './cloudinary-client.js';
import { CloudinaryIdentityStorage } from './cloudinary-identity-storage.js';
import { CloudinaryImageStorage } from './cloudinary-image-storage.js';

/**
 * Adapter Cloudinary mặc định cho container.ts.
 * Thiếu khóa thì mọi kho ảnh (ảnh đại diện, giấy tờ định danh, ảnh đồ chơi, ảnh đơn thuê) đều báo lỗi
 * CLOUDINARY_NOT_CONFIGURED khi dùng, không bao giờ trả ảnh giả (DEF-ST-17). server.ts cảnh báo lúc
 * khởi động. Test cần kho giả thì truyền qua createApp(overrides).
 */

const CLOUDINARY_KEYS = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const;

/** Các khóa Cloudinary còn trống, đọc lúc gọi (dotenv đã nạp .env vào process.env) */
export function missingCloudinaryKeys(): string[] {
  return CLOUDINARY_KEYS.filter((key) => !process.env[key]?.trim());
}

/** Câu cảnh báo cho server.ts khi thiếu khóa (undefined: đủ khóa) */
export function cloudinaryConfigWarning(): string | undefined {
  const missing = missingCloudinaryKeys();
  if (missing.length === 0) return undefined;
  return (
    `[cloudinary] Thiếu ${missing.join(', ')} trong server/.env. ` +
    'Tải ảnh đại diện, giấy tờ định danh, ảnh đồ chơi và ảnh đơn thuê sẽ báo lỗi CLOUDINARY_NOT_CONFIGURED.'
  );
}

const cloudinaryClient = () => {
  if (missingCloudinaryKeys().length > 0) return null;
  return configureCloudinary({
    cloudName: process.env.CLOUDINARY_CLOUD_NAME!.trim(),
    apiKey: process.env.CLOUDINARY_API_KEY!.trim(),
    apiSecret: process.env.CLOUDINARY_API_SECRET!.trim(),
  });
};

const notConfigured = async (): Promise<never> => {
  throw new AppError(500, 'CLOUDINARY_NOT_CONFIGURED', 'Cloudinary credentials are not configured.');
};

export function createDefaultAvatarStorage(): UserAvatarStorage {
  const client = cloudinaryClient();
  if (!client) return { upload: notConfigured, delete: notConfigured };
  return new CloudinaryImageStorage({ client, folder: 'toyflow/avatars' });
}

export function createDefaultIdentityStorage(): IdentityImageStorage {
  const client = cloudinaryClient();
  if (!client) {
    return { upload: notConfigured, delete: notConfigured, getAuthorizedDelivery: notConfigured };
  }
  return new CloudinaryIdentityStorage({ client, folder: 'toyflow/identity' });
}

export function createDefaultToyImageStorage(): ToyImageStorage {
  const client = cloudinaryClient();
  if (!client) return { upload: notConfigured, delete: notConfigured };
  return new CloudinaryImageStorage({ client });
}

export function createDefaultRentalPhotoStorage(): RentalPhotoStorage {
  const client = cloudinaryClient();
  if (!client) return { upload: notConfigured, delete: notConfigured };
  return new CloudinaryImageStorage({ client, folder: 'toyflow/rentals' });
}
