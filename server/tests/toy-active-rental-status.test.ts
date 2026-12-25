import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

import { Conversation } from '../src/models/conversation.model.js';
import { Message } from '../src/models/message.model.js';
import { Review } from '../src/models/review.model.js';
import {
  createToyCatalogPorts,
  MongoToyCatalogRepository,
} from '../src/repositories/toy-catalog.repository.js';
import { ToyCatalogService } from '../src/services/toy-catalog.service.js';
import { RentalOrder } from '../src/models/rental-order.model.js';
import { AtlasToyCatalogRepository } from '../src/repositories/atlas-toy-catalog.repository.js';
import { MongoAiAdvisorRepository } from '../src/repositories/ai-advisor.repository.js';
import { createRentToy, createUser } from './helpers/rental-fixtures.js';
import { useTestDatabase } from './support/test-database.js';

useTestDatabase();

const pricing = {
  days: 3,
  dailyRate: 50_000,
  rentalFee: 150_000,
  depositAmount: 200_000,
  platformFeeRate: 0.1,
  platformFee: 15_000,
  totalPayable: 350_000,
};

let codeCounter = 0;
async function createOrder(toyId: string, ownerId: string, status: string) {
  codeCounter += 1;
  return RentalOrder.create({
    code: `RO2612150000${String(codeCounter).padStart(2, '0')}`,
    toyId: new mongoose.Types.ObjectId(toyId),
    renterId: new mongoose.Types.ObjectId(),
    ownerId: new mongoose.Types.ObjectId(ownerId),
    status,
    pricing,
  });
}

describe('Trạng thái "đang được thuê" theo đơn hoạt động', () => {
  it('hasActiveRental: không có đơn thì false, đơn PENDING thì true, đơn COMPLETED thì false', async () => {
    const repo = new AtlasToyCatalogRepository();
    const owner = await createUser();
    const toy = await createRentToy(owner._id, { title: 'Xe tải đồ chơi A' });
    const toyId = toy._id.toString();

    expect(await repo.hasActiveRental(toyId)).toBe(false);

    await createOrder(toyId, owner._id.toString(), 'COMPLETED');
    expect(await repo.hasActiveRental(toyId)).toBe(false);

    await createOrder(toyId, owner._id.toString(), 'PENDING');
    expect(await repo.hasActiveRental(toyId)).toBe(true);
  });

  // DEF-ST-108: yêu cầu còn chờ duyệt không phải "đang được thuê"
  it('phân biệt chờ duyệt với đang thuê, cho thẻ và trang món đồ, và nhận ra đơn của chính người xem', async () => {
    const owner = await createUser();
    const pending = (await createRentToy(owner._id, { title: 'Món chờ duyệt' }))._id.toString();
    const rented = (await createRentToy(owner._id, { title: 'Món đang thuê' }))._id.toString();
    const free = (await createRentToy(owner._id, { title: 'Món rảnh' }))._id.toString();
    const order = await createOrder(pending, owner._id.toString(), 'PENDING');
    await createOrder(rented, owner._id.toString(), 'IN_USE');
    await createOrder(free, owner._id.toString(), 'COMPLETED');

    const service = new ToyCatalogService(
      new AtlasToyCatalogRepository(),
      new MongoToyCatalogRepository(),
      createToyCatalogPorts(),
    );
    const cards = await service.listByIds([pending, rented, free]);
    expect(cards.map((card) => card.rentalState)).toEqual(['pending', 'rented', undefined]);
    const page = await service.list({ sort: 'newest', page: 1, limit: 20 });
    expect(page.items.find((item) => item.id === pending)?.rentalState).toBe('pending');

    expect(await service.getAvailability(pending)).toEqual({ available: false, state: 'pending' });
    expect(await service.getAvailability(pending, order.renterId.toString())).toEqual({
      available: false,
      state: 'pending',
      myOrderId: order._id.toString(),
    });
    expect(await service.getAvailability(rented)).toEqual({ available: false, state: 'rented' });
    expect(await service.getAvailability(free)).toEqual({ available: true });
  });

  // DEF-UT-12: khối chủ đồ có ảnh đại diện, điểm trung bình và thời gian phản hồi
  it('trang món đồ có ảnh, điểm và thời gian phản hồi của chủ đồ', async () => {
    const owner = await createUser({ avatar: 'https://img.example/a.jpg' });
    const guest = new mongoose.Types.ObjectId();
    const toy = await createRentToy(owner._id);
    const service = new ToyCatalogService(
      new AtlasToyCatalogRepository(),
      new MongoToyCatalogRepository(),
      createToyCatalogPorts(),
    );
    expect((await service.getDetail(toy._id.toString())).owner).toMatchObject({
      rating: { average: null, count: 0 },
      responseMinutes: null,
    });

    const rate = (direction: string, userRating: number) => ({
      orderType: 'rental_order',
      orderId: new mongoose.Types.ObjectId(),
      direction,
      reviewerId: guest,
      revieweeId: owner._id,
      toyId: toy._id,
      userRating,
    });
    // Điểm nhận với vai người thuê không tính vào điểm chủ đồ
    await Review.create([rate('RENTER_TO_OWNER', 5), rate('BUYER_TO_SELLER', 4), rate('OWNER_TO_RENTER', 1)]);
    const now = Date.now();
    const conversation = await Conversation.create({
      participants: [{ userId: owner._id }, { userId: guest }],
      lastMessageAt: new Date(now),
    });
    await Message.create([
      { conversationId: conversation._id, senderId: guest, content: 'Còn không?', createdAt: new Date(now - 1_800_000) },
      { conversationId: conversation._id, senderId: owner._id, content: 'Còn nhé', createdAt: new Date(now) },
    ]);
    expect((await service.getDetail(toy._id.toString())).owner).toMatchObject({
      avatar: 'https://img.example/a.jpg',
      rating: { average: 4.5, count: 2 },
      responseMinutes: 30,
    });
  });

  it('hasActiveRental: id không hợp lệ thì false', async () => {
    const repo = new AtlasToyCatalogRepository();
    expect(await repo.hasActiveRental('không-phải-id')).toBe(false);
  });

  it('trợ lý AI không gợi ý món có đơn ACCEPTED chưa có period', async () => {
    const advisor = new MongoAiAdvisorRepository({ getSoldToyIds: async () => [] });
    const owner = await createUser();
    const free = await createRentToy(owner._id, { title: 'Bộ xếp hình trống' });
    const busy = await createRentToy(owner._id, { title: 'Bộ ghép hình bận' });
    await createOrder(busy._id.toString(), owner._id.toString(), 'ACCEPTED');

    const found = await advisor.findActive({
      ageYears: null,
      categoryId: null,
      listingType: 'rent',
      maxPrice: null,
      excludeOwnerId: new mongoose.Types.ObjectId().toString(),
      limit: 20,
    });
    const ids = found.map((t) => t.id);
    expect(ids).toContain(free._id.toString());
    expect(ids).not.toContain(busy._id.toString());
  });

  it('trợ lý AI nhận ra món được nhắc đích danh đang có đơn hoạt động', async () => {
    const advisor = new MongoAiAdvisorRepository({ getSoldToyIds: async () => [] });
    const owner = await createUser();
    const busy = await createRentToy(owner._id, { title: 'Robot biến hình độc nhất' });
    await createOrder(busy._id.toString(), owner._id.toString(), 'ACCEPTED');

    expect(await advisor.hasUnavailableNamedToy('Cho mình hỏi robot biến hình độc nhất nhé')).toBe(
      true,
    );
  });
});
