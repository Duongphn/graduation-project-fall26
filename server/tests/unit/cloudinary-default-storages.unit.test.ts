import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  cloudinaryConfigWarning,
  createDefaultAvatarStorage,
  createDefaultIdentityStorage,
  missingCloudinaryKeys,
} from '../../src/integrations/cloudinary/default-storages.js';
import { CloudinaryIdentityStorage } from '../../src/integrations/cloudinary/cloudinary-identity-storage.js';
import { CloudinaryImageStorage } from '../../src/integrations/cloudinary/cloudinary-image-storage.js';

const KEYS = ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET'] as const;
const notConfigured = { statusCode: 500, code: 'CLOUDINARY_NOT_CONFIGURED' };

// DEF-ST-17 (UC03, UC04): thiếu khóa Cloudinary thì không được lặng lẽ dùng kho ảnh giả
describe('Kho ảnh Cloudinary mặc định khi thiếu khóa (DEF-ST-17)', () => {
  const saved: Partial<Record<(typeof KEYS)[number], string | undefined>> = {};

  beforeEach(() => {
    for (const key of KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });
  afterEach(() => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('UT-CL-01 liệt kê các khóa còn thiếu', () => {
    expect(missingCloudinaryKeys()).toEqual([...KEYS]);
    process.env.CLOUDINARY_CLOUD_NAME = 'demo';
    process.env.CLOUDINARY_API_KEY = '   ';
    expect(missingCloudinaryKeys()).toEqual(['CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']);
  });

  it('UT-CL-02 ảnh đại diện báo lỗi CLOUDINARY_NOT_CONFIGURED thay vì trả ảnh giả', async () => {
    const storage = createDefaultAvatarStorage();
    await expect(storage.upload(Buffer.from([0x01]), 'image/jpeg')).rejects.toMatchObject(notConfigured);
  });

  it('UT-CL-03 ảnh giấy tờ định danh báo lỗi CLOUDINARY_NOT_CONFIGURED ở mọi thao tác', async () => {
    const storage = createDefaultIdentityStorage();
    await expect(storage.upload(Buffer.from([0x01]), 'image/jpeg')).rejects.toMatchObject(notConfigured);
    await expect(storage.getAuthorizedDelivery('toyflow/identity/x')).rejects.toMatchObject(notConfigured);
    await expect(storage.delete([{ publicId: 'toyflow/identity/x', deliveryType: 'authenticated' }])).rejects.toMatchObject(notConfigured);
  });

  it('UT-CL-04 chỉ thiếu một khóa cũng không dùng kho thật hay kho giả', async () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'demo';
    process.env.CLOUDINARY_API_KEY = 'key';
    const storage = createDefaultAvatarStorage();
    expect(storage).not.toBeInstanceOf(CloudinaryImageStorage);
    await expect(storage.upload(Buffer.from([0x01]), 'image/jpeg')).rejects.toMatchObject(notConfigured);
  });

  it('UT-CL-05 đủ khóa thì dùng kho Cloudinary thật', () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'demo';
    process.env.CLOUDINARY_API_KEY = 'key';
    process.env.CLOUDINARY_API_SECRET = 'secret';
    expect(createDefaultAvatarStorage()).toBeInstanceOf(CloudinaryImageStorage);
    expect(createDefaultIdentityStorage()).toBeInstanceOf(CloudinaryIdentityStorage);
  });

  it('UT-CL-06 cảnh báo lúc khởi động nêu tên khóa thiếu; đủ khóa thì không cảnh báo', () => {
    process.env.CLOUDINARY_CLOUD_NAME = 'demo';
    const warning = cloudinaryConfigWarning();
    expect(warning).toContain('CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET');
    expect(warning).toContain('Tải ảnh');
    process.env.CLOUDINARY_API_KEY = 'key';
    process.env.CLOUDINARY_API_SECRET = 'secret';
    expect(cloudinaryConfigWarning()).toBeUndefined();
  });
});
