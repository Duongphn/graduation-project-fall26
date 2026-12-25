import mongoose, { type FilterQuery } from 'mongoose';

import { isOutgrown, type ChildBirth, type ToyBoxFilter } from '../constants/toy-box.js';
import type {
  ToyBoxItemDto,
  ToyBoxRelistDraftDto,
  ToyBoxReminderResult,
} from '../interfaces/toy-box.ports.js';
import { Category } from '../models/category.model.js';
import { ChildProfile } from '../models/child-profile.model.js';
import { DonationRequest } from '../models/donation-request.model.js';
import { PurchaseOrder } from '../models/purchase-order.model.js';
import { Toy } from '../models/toy.model.js';
import { ToyBoxItem, type IToyBoxItem } from '../models/toy-box-item.model.js';
import { AppError } from '../utils/app-error.js';
import { notify } from '../utils/notify.js';
import { notificationLinks } from './notification.links.js';

type ObjectId = mongoose.Types.ObjectId;

interface Acquisition {
  kind: 'purchase' | 'donation';
  refId: ObjectId;
  userId: ObjectId;
  toyId: ObjectId;
  acquiredAt: Date;
  price: number;
}

const itemNotFound = () =>
  new AppError(404, 'TOY_BOX_ITEM_NOT_FOUND', 'Không tìm thấy món đồ trong Tủ đồ chơi.');

const DUPLICATE_KEY = 11000;
/** Lỗi trùng khóa duy nhất (kể cả insertMany không thứ tự mà mọi lỗi con đều là trùng khóa). */
const isDuplicateKeyError = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) return false;
  const { code, writeErrors } = error as {
    code?: number;
    writeErrors?: Array<{ code?: number; err?: { code?: number } }>;
  };
  if (code === DUPLICATE_KEY) return true;
  return (
    Array.isArray(writeErrors) &&
    writeErrors.length > 0 &&
    writeErrors.every((writeError) => (writeError.code ?? writeError.err?.code) === DUPLICATE_KEY)
  );
};

/**
 * UC38 Toy box: đồ chơi người dùng đã mua (đơn mua COMPLETED) hoặc được tặng (yêu cầu nhận quà
 * completed, người nhận là cá nhân). System Scheduler nhắc khi mọi hồ sơ trẻ đã quá tuổi của món đồ;
 * người dùng đăng lại để cho thuê / bán / quyên góp với form điền sẵn từ tin cũ.
 *
 * Toy box không sửa luồng mua / tặng: các món được tạo bằng bước sync idempotent (theo đơn nguồn)
 * chạy trong job nhắc và mỗi lần người dùng mở Toy box, nên mọi đường hoàn tất đơn và dữ liệu cũ
 * đều được tính mà không cần backfill.
 */
export class ToyBoxService {
  public constructor(private readonly now: () => Date = () => new Date()) {}

  /** Tạo các món còn thiếu từ đơn đã hoàn tất (của một người dùng, hoặc toàn hệ thống). */
  public async syncAcquisitions(userId?: string): Promise<number> {
    const acquisitions = await this.findAcquisitions(userId);
    if (acquisitions.length === 0) return 0;

    const existing = new Set(
      (
        await ToyBoxItem.find(
          { 'source.refId': { $in: acquisitions.map((a) => a.refId) } },
          { 'source.refId': 1 },
        ).lean()
      ).map((item) => item.source.refId.toString()),
    );
    const missing = acquisitions.filter((a) => !existing.has(a.refId.toString()));
    if (missing.length === 0) return 0;

    const toys = new Map(
      (await Toy.find({ _id: { $in: missing.map((a) => a.toyId) } }).lean()).map((toy) => [
        toy._id.toString(),
        toy,
      ]),
    );

    // Tin gốc đã bị xóa trước khi kịp chụp: không còn độ tuổi để nhắc, nên bỏ qua.
    const docs = missing.flatMap((a) => {
      const toy = toys.get(a.toyId.toString());
      if (!toy) return [];
      return [
        {
          userId: a.userId,
          source: { kind: a.kind, refId: a.refId },
          originalToyId: a.toyId,
          acquiredAt: a.acquiredAt,
          snapshot: {
            title: toy.title,
            description: toy.description,
            condition: toy.condition,
            categoryId: toy.categoryId,
            ageRange: { minAge: toy.ageRange.minAge, maxAge: toy.ageRange.maxAge },
            listingType: toy.listingType,
            price: a.price,
            imageUrls: (toy.images ?? []).map((image) => image.url),
          },
          status: 'in_box' as const,
        },
      ];
    });
    if (docs.length === 0) return 0;

    try {
      const inserted = await ToyBoxItem.insertMany(docs, { ordered: false });
      return inserted.length;
    } catch (error) {
      // Hai lần sync chạy cùng lúc: món đã có thì bỏ qua (index source_unique).
      if (!isDuplicateKeyError(error)) throw error;
      const insertedDocs = (error as { insertedDocs?: unknown[] }).insertedDocs;
      return Array.isArray(insertedDocs) ? insertedDocs.length : 0;
    }
  }

  public async list(userId: string, filter: ToyBoxFilter = 'all'): Promise<ToyBoxItemDto[]> {
    await this.syncAcquisitions(userId);
    const [stored, children] = await Promise.all([
      ToyBoxItem.find({ userId, status: { $ne: 'removed' } })
        .sort({ acquiredAt: -1, _id: -1 })
        .lean(),
      this.loadChildren([userId]),
    ]);
    const items = await this.releaseDeletedPosts(stored);
    const now = this.now();
    const userChildren = children.get(userId) ?? [];
    const categoryNames = await this.loadCategoryNames(items.map((i) => i.snapshot.categoryId));

    return items
      .map((item) =>
        this.toDto(
          item,
          item.status === 'in_box' && isOutgrown(item.snapshot.ageRange.maxAge, userChildren, now),
          categoryNames,
        ),
      )
      .filter((item) => filter === 'all' || item.outgrown);
  }

  public async getRelistDraft(userId: string, itemId: string): Promise<ToyBoxRelistDraftDto> {
    const item = await this.findOwnedItem(userId, itemId);
    this.assertInBox(item);

    const category = await Category.findOne(
      { _id: item.snapshot.categoryId },
      { name: 1, status: 1 },
    ).lean();
    const categoryActive = category !== null && /^active$/i.test(String(category.status));

    return {
      itemId: item._id.toString(),
      title: item.snapshot.title,
      description: item.snapshot.description,
      condition: item.snapshot.condition,
      categoryId: categoryActive ? item.snapshot.categoryId.toString() : null,
      categoryName: categoryActive ? category.name : '',
      ageRange: { ...item.snapshot.ageRange },
      originalListingType: item.snapshot.listingType,
      referencePrice: item.snapshot.price,
      referenceImageUrls: [...item.snapshot.imageUrls],
    };
  }

  /** Gắn tin vừa đăng (POST /toys hoặc /donation-posts) với món trong Toy box. */
  public async markRelisted(userId: string, itemId: string, toyId: string): Promise<ToyBoxItemDto> {
    const item = await this.findOwnedItem(userId, itemId);
    this.assertInBox(item);

    const toy = mongoose.Types.ObjectId.isValid(toyId)
      ? await Toy.findById(toyId, { ownerId: 1, listingType: 1, createdAt: 1 }).lean()
      : null;
    if (!toy) {
      throw new AppError(404, 'LISTING_NOT_FOUND', 'Không tìm thấy tin đăng.');
    }
    if (toy.ownerId.toString() !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'Tin đăng này không phải của bạn.');
    }
    if (toy._id.equals(item.originalToyId) || toy.createdAt < item.acquiredAt) {
      throw new AppError(
        400,
        'RELIST_LISTING_INVALID',
        'Chỉ gắn được tin đăng mới tạo sau khi bạn nhận món đồ này.',
      );
    }

    let updated: IToyBoxItem | null;
    try {
      updated = await ToyBoxItem.findOneAndUpdate(
        { _id: item._id, status: 'in_box' },
        {
          $set: {
            status: 'relisted',
            relistedToyId: toy._id,
            relistedAs: toy.listingType,
            relistedAt: this.now(),
          },
        },
        { new: true },
      ).lean();
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new AppError(
          409,
          'RELIST_LISTING_ALREADY_LINKED',
          'Tin đăng này đã được gắn với một món khác trong Tủ đồ chơi.',
        );
      }
      throw error;
    }
    if (!updated) throw this.alreadyHandled();

    const categoryNames = await this.loadCategoryNames([updated.snapshot.categoryId]);
    return this.toDto(updated, false, categoryNames);
  }

  /** Bỏ món khỏi Toy box (không còn giữ): không hiện, không nhắc, sync không tạo lại. */
  public async remove(userId: string, itemId: string): Promise<void> {
    const item = await this.findOwnedItem(userId, itemId);
    await ToyBoxItem.updateOne(
      { _id: item._id },
      { $set: { status: 'removed', removedAt: this.now() } },
    );
  }

  /**
   * System Scheduler: sync toàn hệ thống rồi nhắc mỗi người dùng một thông báo cho các món vừa
   * chật tuổi. Mỗi món chỉ nhắc một lần; cập nhật có điều kiện nên hai lần chạy song song không
   * nhắc trùng.
   */
  public async remindOutgrown(): Promise<ToyBoxReminderResult> {
    const synced = await this.syncAcquisitions();
    const candidates = await ToyBoxItem.find(
      { status: 'in_box', outgrownNotifiedAt: { $exists: false } },
      { userId: 1, snapshot: 1 },
    ).lean();
    if (candidates.length === 0) return { synced, usersNotified: 0, itemsNotified: 0 };

    const byUser = new Map<string, typeof candidates>();
    for (const item of candidates) {
      const key = item.userId.toString();
      byUser.set(key, [...(byUser.get(key) ?? []), item]);
    }
    const children = await this.loadChildren([...byUser.keys()]);
    const now = this.now();

    let usersNotified = 0;
    let itemsNotified = 0;
    for (const [userId, items] of byUser) {
      const userChildren = children.get(userId) ?? [];
      const outgrown = items.filter((item) =>
        isOutgrown(item.snapshot.ageRange.maxAge, userChildren, now),
      );
      if (outgrown.length === 0) continue;

      const result = await ToyBoxItem.updateMany(
        {
          _id: { $in: outgrown.map((item) => item._id) },
          status: 'in_box',
          outgrownNotifiedAt: { $exists: false },
        },
        { $set: { outgrownNotifiedAt: now } },
      );
      if (result.modifiedCount === 0) continue;

      usersNotified += 1;
      itemsNotified += result.modifiedCount;
      notify({
        type: 'REMINDER',
        to: userId,
        title: 'Đồ chơi đã chật tuổi',
        body:
          outgrown.length === 1
            ? `Bé nhà bạn đã lớn hơn độ tuổi phù hợp của "${outgrown[0]!.snapshot.title}". ` +
              'Hãy đăng lại để cho thuê, bán hoặc quyên góp nhé!'
            : `Bé nhà bạn đã lớn hơn độ tuổi phù hợp của ${outgrown.length} món trong Tủ đồ chơi. ` +
              'Hãy đăng lại để cho thuê, bán hoặc quyên góp nhé!',
        link: notificationLinks.toyBox(),
      });
    }
    return { synced, usersNotified, itemsNotified };
  }

  private async findAcquisitions(userId?: string): Promise<Acquisition[]> {
    const userFilter = userId ? new mongoose.Types.ObjectId(userId) : undefined;

    const purchaseFilter: FilterQuery<unknown> = { status: 'COMPLETED' };
    if (userFilter) purchaseFilter.buyerId = userFilter;
    const donationFilter: FilterQuery<unknown> = {
      status: 'completed',
      'receiver.userId': userFilter ?? { $exists: true, $ne: null },
    };

    const [purchases, donations] = await Promise.all([
      PurchaseOrder.find(purchaseFilter, {
        buyerId: 1,
        toyId: 1,
        price: 1,
        completedAt: 1,
        updatedAt: 1,
      }).lean(),
      DonationRequest.find(donationFilter, {
        receiver: 1,
        toyId: 1,
        completedAt: 1,
        receivedAt: 1,
        updatedAt: 1,
      }).lean(),
    ]);

    return [
      ...purchases.map<Acquisition>((order) => ({
        kind: 'purchase',
        refId: order._id,
        userId: order.buyerId,
        toyId: order.toyId,
        acquiredAt: order.completedAt ?? order.updatedAt,
        price: order.price,
      })),
      ...donations.flatMap<Acquisition>((request) =>
        request.receiver?.userId
          ? [
              {
                kind: 'donation',
                refId: request._id,
                userId: request.receiver.userId,
                toyId: request.toyId,
                acquiredAt: request.completedAt ?? request.receivedAt ?? request.updatedAt,
                price: 0,
              },
            ]
          : [],
      ),
    ];
  }

  private async findOwnedItem(userId: string, itemId: string): Promise<IToyBoxItem> {
    if (!mongoose.Types.ObjectId.isValid(itemId)) throw itemNotFound();
    const item = await ToyBoxItem.findOne({
      _id: itemId,
      userId,
      status: { $ne: 'removed' },
    }).lean();
    if (!item) throw itemNotFound();
    const [current] = await this.releaseDeletedPosts([item]);
    return current!;
  }

  /**
   * Tin đăng lại đã bị xóa: món đồ về lại Tủ đồ chơi (in_box) để đăng lại được. Nếu tin đó đã bán
   * hoặc tặng xong rồi mới xóa thì người dùng không còn giữ đồ: vẫn là đã đăng lại, chỉ bỏ link tới
   * tin không còn. Kiểm tra khi đọc nên áp dụng cả cho tin đã xóa từ trước.
   */
  private async releaseDeletedPosts(items: IToyBoxItem[]): Promise<IToyBoxItem[]> {
    const relistedIds = items.flatMap((item) =>
      item.status === 'relisted' && item.relistedToyId ? [item.relistedToyId] : [],
    );
    if (relistedIds.length === 0) return items;
    const existing = new Set(
      (await Toy.find({ _id: { $in: relistedIds } }, { _id: 1 }).lean()).map((toy) =>
        toy._id.toString(),
      ),
    );
    const goneIds = relistedIds.filter((id) => !existing.has(id.toString()));
    if (goneIds.length === 0) return items;

    const [sold, donated] = await Promise.all([
      PurchaseOrder.find({ toyId: { $in: goneIds }, status: 'COMPLETED' }, { toyId: 1 }).lean(),
      DonationRequest.find({ toyId: { $in: goneIds }, status: 'completed' }, { toyId: 1 }).lean(),
    ]);
    const gone = new Set(goneIds.map(String));
    const handedOver = new Set([...sold, ...donated].map((order) => order.toyId.toString()));

    return Promise.all(
      items.map(async (item) => {
        const toyId = item.status === 'relisted' ? item.relistedToyId?.toString() : undefined;
        if (!toyId || !gone.has(toyId)) return item;
        const { relistedToyId, ...withoutLink } = item;
        if (handedOver.has(toyId)) return withoutLink;
        const released = await ToyBoxItem.findOneAndUpdate(
          { _id: item._id, status: 'relisted', relistedToyId },
          { $set: { status: 'in_box' }, $unset: { relistedToyId: 1, relistedAs: 1, relistedAt: 1 } },
          { new: true },
        ).lean();
        // Vừa được thao tác khác cập nhật: dùng bản mới nhất.
        return released ?? (await ToyBoxItem.findById(item._id).lean()) ?? withoutLink;
      }),
    );
  }

  private assertInBox(item: IToyBoxItem): void {
    if (item.status !== 'in_box') throw this.alreadyHandled();
  }

  private alreadyHandled(): AppError {
    return new AppError(
      409,
      'TOY_BOX_ITEM_ALREADY_RELISTED',
      'Món đồ này đã được đăng lại rồi.',
    );
  }

  private async loadChildren(userIds: string[]): Promise<Map<string, ChildBirth[]>> {
    const profiles = await ChildProfile.find(
      { userId: { $in: userIds }, status: 'active' },
      { userId: 1, birthYear: 1, birthMonth: 1 },
    ).lean();
    const map = new Map<string, ChildBirth[]>();
    for (const profile of profiles) {
      const key = profile.userId.toString();
      map.set(key, [
        ...(map.get(key) ?? []),
        { birthYear: profile.birthYear, birthMonth: profile.birthMonth },
      ]);
    }
    return map;
  }

  private async loadCategoryNames(ids: ObjectId[]): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const categories = await Category.find({ _id: { $in: ids } }, { name: 1 }).lean();
    return new Map(categories.map((category) => [category._id.toString(), category.name]));
  }

  private toDto(
    item: IToyBoxItem,
    outgrown: boolean,
    categoryNames: Map<string, string>,
  ): ToyBoxItemDto {
    const categoryId = item.snapshot.categoryId.toString();
    return {
      id: item._id.toString(),
      source: item.source.kind,
      sourceId: item.source.refId.toString(),
      originalToyId: item.originalToyId.toString(),
      acquiredAt: item.acquiredAt.toISOString(),
      title: item.snapshot.title,
      description: item.snapshot.description,
      condition: item.snapshot.condition,
      categoryId,
      categoryName: categoryNames.get(categoryId) ?? '',
      ageRange: { minAge: item.snapshot.ageRange.minAge, maxAge: item.snapshot.ageRange.maxAge },
      price: item.snapshot.price,
      imageUrls: [...item.snapshot.imageUrls],
      status: item.status === 'relisted' ? 'relisted' : 'in_box',
      outgrown,
      ...(item.outgrownNotifiedAt
        ? { outgrownNotifiedAt: item.outgrownNotifiedAt.toISOString() }
        : {}),
      ...(item.relistedToyId ? { relistedToyId: item.relistedToyId.toString() } : {}),
      ...(item.relistedAs ? { relistedAs: item.relistedAs } : {}),
      ...(item.relistedAt ? { relistedAt: item.relistedAt.toISOString() } : {}),
    };
  }
}
