import mongoose from 'mongoose';
import { describe, expect, it } from 'vitest';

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
