import mongoose from 'mongoose';
import { Favorite } from '../models/favorite.model.js';
import { Toy } from '../models/toy.model.js';
import type { PublicToyDto } from '../types/toy-catalog.types.js';
import { AppError } from '../utils/app-error.js';
import type { ToyCatalogService } from './toy-catalog.service.js';

/** Giới hạn để danh sách trả về một lần, không cần phân trang */
export const MAX_FAVORITES = 200;

const toToyObjectId = (toyId: string): mongoose.Types.ObjectId => {
  if (!mongoose.Types.ObjectId.isValid(toyId)) {
    throw new AppError(400, 'INVALID_TOY_ID', 'Mã đồ chơi không hợp lệ.');
  }
  return new mongoose.Types.ObjectId(toyId);
};

/**
 * Danh sách yêu thích của người dùng. Lưu và bỏ lưu đều idempotent: bấm ♡ nhanh nhiều lần
 * hay gửi lại khi mạng chập chờn vẫn cho đúng kết quả.
 */
export class FavoriteService {
  public constructor(private readonly catalog: Pick<ToyCatalogService, 'listByIds'>) {}

  /** Id các tin đã lưu, mới lưu trước: để tô ♡ trên thẻ đồ chơi */
  public async listIds(userId: string): Promise<string[]> {
    const rows = await Favorite.find({ userId }, { toyId: 1 })
      .sort({ createdAt: -1, _id: -1 })
      .lean<{ toyId: mongoose.Types.ObjectId }[]>();
    return rows.map((row) => row.toyId.toString());
  }

  /**
   * Tin đã lưu còn hiển thị công khai, mới lưu trước. Tin đã ẩn, bị gỡ hoặc đã bán không hiện;
   * hiddenCount cho biết có bao nhiêu tin như vậy để giao diện báo người dùng.
   */
  public async list(userId: string): Promise<{ items: PublicToyDto[]; hiddenCount: number }> {
    const ids = await this.listIds(userId);
    const items = await this.catalog.listByIds(ids);
    return { items, hiddenCount: ids.length - items.length };
  }

  public async add(userId: string, toyId: string): Promise<void> {
    const toyObjectId = toToyObjectId(toyId);
    const toy = await Toy.exists({ _id: toyObjectId, status: 'active' });
    if (!toy) throw new AppError(404, 'TOY_NOT_FOUND', 'Không tìm thấy đồ chơi hoặc tin đã ẩn.');

    if (await Favorite.exists({ userId, toyId: toyObjectId })) return;
    if ((await Favorite.countDocuments({ userId })) >= MAX_FAVORITES) {
      throw new AppError(
        400,
        'FAVORITES_LIMIT',
        `Danh sách yêu thích tối đa ${MAX_FAVORITES} món. Hãy bỏ bớt món cũ trước.`,
      );
    }

    // upsert + unique index: hai lần bấm gần như cùng lúc không tạo bản trùng
    await Favorite.updateOne(
      { userId, toyId: toyObjectId },
      { $setOnInsert: { userId, toyId: toyObjectId } },
      { upsert: true },
    );
  }

  public async remove(userId: string, toyId: string): Promise<void> {
    await Favorite.deleteOne({ userId, toyId: toToyObjectId(toyId) });
  }
}
