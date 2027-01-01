import { describe, expect, it, vi } from 'vitest';
import { uploadImages } from '../../src/utils/upload-images.js';

const file = (name: string) => ({ buffer: Buffer.from(name), mimetype: 'image/jpeg' });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('uploadImages', () => {
  it('tải các ảnh cùng lúc và giữ đúng thứ tự tệp', async () => {
    let running = 0;
    let peak = 0;
    const storage = {
      upload: vi.fn(async (buffer: Buffer) => {
        peak = Math.max(peak, ++running);
        // Ảnh đầu xong sau cùng.
        await wait(buffer.toString() === 'a' ? 30 : 5);
        running -= 1;
        return { url: `https://img/${buffer}`, publicId: buffer.toString() };
      }),
      delete: vi.fn(async () => undefined),
    };
    const images = await uploadImages(storage, ['a', 'b', 'c'].map(file));
    expect(images.map((i) => i.publicId)).toEqual(['a', 'b', 'c']);
    expect(peak).toBe(3);
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it('một ảnh lỗi thì xoá cả ảnh lên kho sau lúc lỗi và trả lỗi gốc', async () => {
    const storage = {
      upload: vi.fn(async (buffer: Buffer) => {
        if (buffer.toString() === 'b') throw new Error('kho ảnh lỗi');
        await wait(20);
        return { url: 'u', publicId: buffer.toString() };
      }),
      delete: vi.fn(async () => {
        throw new Error('xoá lỗi');
      }),
    };
    await expect(uploadImages(storage, ['a', 'b', 'c'].map(file))).rejects.toThrow('kho ảnh lỗi');
    expect(storage.delete).toHaveBeenCalledWith(['a', 'c']);
  });
});
