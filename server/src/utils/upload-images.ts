import type { ToyImage, ToyImageStorage } from '../interfaces/toy-listing.ports.js';

/**
 * Tải các ảnh lên kho cùng lúc và trả về theo đúng thứ tự tệp: tải lần lượt thì 8 ảnh 5 MB vượt
 * mức 5 giây mỗi ảnh (R03 IV.2.2). Một ảnh lỗi thì chờ các ảnh còn lại xong, xoá những ảnh đã
 * lên kho rồi mới báo lỗi, để không còn ảnh thừa.
 */
export async function uploadImages(
  storage: ToyImageStorage,
  files: ReadonlyArray<{ buffer: Buffer; mimetype: string }>,
): Promise<ToyImage[]> {
  const results = await Promise.allSettled(
    files.map(async (file) => storage.upload(file.buffer, file.mimetype)),
  );
  const uploaded = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) {
    if (uploaded.length > 0) {
      await storage.delete(uploaded.map((image) => image.publicId)).catch(() => undefined);
    }
    throw failed.reason;
  }
  return uploaded;
}
