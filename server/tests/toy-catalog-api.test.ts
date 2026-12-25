import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createToyCatalogRouter } from '../src/routes/toy-catalog.routes.js';
import { ToyCatalogService } from '../src/services/toy-catalog.service.js';
import type {
  ToyCardDto,
  ToyCatalogReadPort,
  ToyDetailDto,
} from '../src/interfaces/toy-catalog.ports.js';
import type {
  CatalogToyRecord,
  ToyCatalogFilter,
  ToyCatalogPorts,
  ToyCatalogRepository,
} from '../src/types/toy-catalog.types.js';
import { errorHandler } from '../src/middlewares/error-handler.js';

describe('UC05 Toy Catalog API', () => {
  let app: express.Express;
  let mockPort: ToyCatalogReadPort;
  let service: ToyCatalogService;

  const sampleCard: ToyCardDto = {
    id: '64b000000000000000000001',
    title: 'LEGO Star Wars X-Wing',
    primaryImage: { url: 'https://cloudinary.com/xwing.jpg', publicId: 'toyflow/xwing' },
    listingType: 'rent',
    priceOrRate: 50000,
    depositPrice: 200000,
    category: { id: '64b000000000000000000099', name: 'Building Toys', slug: 'building-toys' },
    ageRange: { minAge: 8, maxAge: 14 },
    condition: 'like_new',
    rating: { average: 4.5, count: 2 },
    location: { type: 'Point', coordinates: [106.66, 10.76] },
    createdAt: '2026-10-14T00:00:00.000Z',
  };

  const sampleDetail: ToyDetailDto = {
    id: '64b000000000000000000001',
    title: 'LEGO Star Wars X-Wing',
    description: 'Detailed LEGO set with Luke Skywalker minifigure.',
    images: [{ url: 'https://cloudinary.com/xwing.jpg', publicId: 'toyflow/xwing' }],
    listingType: 'rent',
    priceOrRate: 50000,
    depositPrice: 200000,
    category: { id: '64b000000000000000000099', name: 'Building Toys', slug: 'building-toys' },
    ageRange: { minAge: 8, maxAge: 14 },
    condition: 'like_new',
    rating: { average: 4.5, count: 2 },
    location: { type: 'Point', coordinates: [106.66, 10.76] },
    owner: { id: '64b000000000000000000088', displayName: 'Nguyen Van A' },
    createdAt: '2026-10-14T00:00:00.000Z',
    updatedAt: '2026-10-14T00:00:00.000Z',
    sold: false,
  };

  beforeEach(() => {
    mockPort = {
      search: async () => ({
        items: [sampleCard],
        total: 1,
      }),
      findActiveDetail: async (toyId: string) => {
        if (toyId === sampleDetail.id) {
          return sampleDetail;
        }
        return null;
      },
      hasActiveRental: async () => false,
    };

    service = new ToyCatalogService(mockPort, createFakeRepository([]), noopCatalogPorts);
    app = express();
    app.use(express.json());
    app.use('/api/v1/toys', createToyCatalogRouter(service));
    app.use(errorHandler);
  });

  describe('GET /api/v1/toys (search)', () => {
    it('returns 200 with search results and empty suggestions when items exist', async () => {
      const res = await request(app).get('/api/v1/toys?q=lego&page=1&limit=20');

      expect(res.status).toBe(200);
      expect(res.body.total).toBe(1);
      expect(res.body.page).toBe(1);
      expect(res.body.limit).toBe(20);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].title).toBe('LEGO Star Wars X-Wing');
      expect(res.body.suggestions).toEqual([]);
    });

    it('returns actionable suggestions when search results are empty', async () => {
      mockPort.search = async () => ({ items: [], total: 0 });

      const res = await request(app).get(
        '/api/v1/toys?q=nonexistent&type=rent&ageMin=5&ageMax=10&minPrice=10000&maxPrice=50000&lat=10.76&lng=106.66&radiusKm=5',
      );

      expect(res.status).toBe(200);
      expect(res.body.total).toBe(0);
      expect(res.body.items).toEqual([]);
      expect(res.body.suggestions.length).toBeGreaterThan(0);

      const filters = res.body.suggestions.map((s: { filter: string }) => s.filter);
      expect(filters).toContain('keyword');
      expect(filters).toContain('type');
      expect(filters).toContain('ageRange');
      expect(filters).toContain('priceRange');
      expect(filters).toContain('area');
    });

    it('returns 400 when coordinates are provided without radiusKm', async () => {
      const res = await request(app).get('/api/v1/toys?lat=10.76&lng=106.66');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 400 when radiusKm is outside (0, 100]', async () => {
      const res1 = await request(app).get('/api/v1/toys?lat=10.76&lng=106.66&radiusKm=0');
      expect(res1.status).toBe(400);

      const res2 = await request(app).get('/api/v1/toys?lat=10.76&lng=106.66&radiusKm=105');
      expect(res2.status).toBe(400);
    });

    it('returns 400 when sort=distance is requested without coordinates', async () => {
      const res = await request(app).get('/api/v1/toys?sort=distance');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    // DEF-ST-56 (R03 IV.2.1): mọi lời báo lỗi 400 của GET /toys bằng tiếng Việt.
    it.each([
      'type=gift', 'categoryId=abc', 'categoryIds=abc', 'ageMin=-1', 'ageMin=abc', 'ageMax=1.5', 'ageMin=10&ageMax=5',
      'minPrice=-1', 'maxPrice=abc', 'minPrice=5&maxPrice=1', 'lat=91&lng=106&radiusKm=5', 'lat=10&lng=106&radiusKm=0',
      'lat=10', 'sort=cheapest', 'sort=distance', 'page=0', 'page=abc', 'limit=0', 'limit=101',
    ])('explains ?%s in Vietnamese', async (query) => {
      const res = await request(app).get(`/api/v1/toys?${query}`);

      expect(res.status).toBe(400);
      expect(res.body.error.message).not.toMatch(/\bmust\b|invalid/i);
      expect(res.body.error.message).toMatch(/[à-ỹđ]/i);
    });

    it('returns 400 when ageMin > ageMax', async () => {
      const res = await request(app).get('/api/v1/toys?ageMin=10&ageMax=5');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 400 when minPrice > maxPrice', async () => {
      const res = await request(app).get('/api/v1/toys?minPrice=50000&maxPrice=10000');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/toys/:toyId (detail)', () => {
    it('returns 200 with detail and safe owner summary', async () => {
      const res = await request(app).get(`/api/v1/toys/${sampleDetail.id}`);

      expect(res.status).toBe(200);
      expect(res.body.id).toBe(sampleDetail.id);
      expect(res.body.title).toBe(sampleDetail.title);
      expect(res.body.owner).toEqual({
        id: '64b000000000000000000088',
        displayName: 'Nguyen Van A',
      });
      // Verify no sensitive fields leaked
      expect(res.body.owner.email).toBeUndefined();
      expect(res.body.owner.phone).toBeUndefined();
      expect(res.body.owner.passwordHash).toBeUndefined();
    });

    it('returns 400 when toyId is not a valid ObjectId', async () => {
      const res = await request(app).get('/api/v1/toys/invalid-id');

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_TOY_ID');
    });

    it('returns 404 when toy is not found or not active', async () => {
      const res = await request(app).get('/api/v1/toys/64b000000000000000000000');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });

    it('DEF-ST-87: a sold resale toy still returns 200 with sold true', async () => {
      const soldId = '64b000000000000000000002';
      mockPort.findActiveDetail = async (toyId: string) =>
        toyId === soldId ? { ...sampleDetail, id: soldId, listingType: 'sell', depositPrice: null, sold: true } : null;

      const res = await request(app).get(`/api/v1/toys/${soldId}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ id: soldId, listingType: 'sell', sold: true });
    });

    it('DEF-ST-87: a sold toy has no rental calendar (404)', async () => {
      mockPort.findActiveDetail = async () => ({ ...sampleDetail, sold: true });

      const res = await request(app).get(`/api/v1/toys/${sampleDetail.id}/availability`);

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('GET /api/v1/toys/:toyId/availability', () => {
    it('trả { available: true } khi món không có đơn hoạt động', async () => {
      const res = await request(app).get(`/api/v1/toys/${sampleDetail.id}/availability`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ available: true });
    });

    it('trả { available: false } khi món đang có đơn hoạt động', async () => {
      mockPort.hasActiveRental = async () => true;

      const res = await request(app).get(`/api/v1/toys/${sampleDetail.id}/availability`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ available: false });
    });

    it('bỏ qua tham số from/to cũ', async () => {
      const res = await request(app).get(
        `/api/v1/toys/${sampleDetail.id}/availability?from=2030-01-01&to=bad`,
      );

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ available: true });
    });

    it('trả 404 khi món không tồn tại', async () => {
      const res = await request(app).get('/api/v1/toys/64b000000000000000000000/availability');

      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });
});

const SAMPLE_TOY_ID = '64b000000000000000000001';

const noopCatalogPorts: ToyCatalogPorts = {
  getSoldToyIds: async () => [],
  getRentalCountsSince: async () => new Map(),
};

/** readPort giả cho Atlas Search: có đúng một tin SAMPLE_TOY_ID */
const fakeReadPort: ToyCatalogReadPort = {
  search: async () => ({ items: [], total: 0 }),
  findActiveDetail: async (toyId: string) =>
    toyId === SAMPLE_TOY_ID
      ? {
          id: SAMPLE_TOY_ID,
          title: 'LEGO',
          description: 'Bộ LEGO',
          images: [],
          listingType: 'rent',
          priceOrRate: 50_000,
          depositPrice: 200_000,
          category: { id: '64b000000000000000000099', name: 'Lắp ráp', slug: 'lap-rap' },
          ageRange: { minAge: 6, maxAge: 12 },
          condition: 'like_new',
          rating: { average: null, count: 0 },
          owner: { id: '64b000000000000000000088', displayName: 'A' },
          createdAt: '2026-10-14T00:00:00.000Z',
          updatedAt: '2026-10-14T00:00:00.000Z',
          sold: false,
        }
      : null,
  hasActiveRental: async () => false,
};

const CATEGORY_A = new mongoose.Types.ObjectId().toString();
const CATEGORY_B = new mongoose.Types.ObjectId().toString();
const NOW = new Date('2026-10-14T00:00:00.000Z');

interface FakeToy extends CatalogToyRecord {
  status: 'pending' | 'active' | 'hidden';
  ownerId: string;
}

let sequence = 0;

function makeToy(overrides: Partial<FakeToy> = {}): FakeToy {
  sequence += 1;
  return {
    id: new mongoose.Types.ObjectId().toString(),
    ownerId: new mongoose.Types.ObjectId().toString(),
    categoryId: CATEGORY_A,
    title: `Đồ chơi ${sequence}`,
    condition: 'Như mới (90–99%)',
    listingType: 'rent',
    priceOrRate: 25_000,
    depositPrice: 400_000,
    ageRange: { minAge: 3, maxAge: 8 },
    images: [],
    createdAt: new Date(NOW.getTime() - sequence * 60_000),
    rating: { average: null, count: 0 },
    status: 'active',
    ...overrides,
  };
}

/** Repository giả: áp dụng cùng bộ lọc như MongoToyCatalogRepository trên mảng trong bộ nhớ */
function createFakeRepository(toys: FakeToy[]): ToyCatalogRepository {
  const matches = (toy: FakeToy, filter: ToyCatalogFilter) =>
    toy.status === 'active' &&
    (!filter.listingType || toy.listingType === filter.listingType) &&
    (!filter.categoryId || toy.categoryId === filter.categoryId) &&
    (filter.maxAge === undefined || toy.ageRange.minAge <= filter.maxAge) &&
    (filter.minAge === undefined || toy.ageRange.maxAge >= filter.minAge) &&
    !filter.excludeIds.includes(toy.id);

  // Chỉ giữ các trường công khai, giống projection của repository thật
  const toRecord = (toy: FakeToy): CatalogToyRecord => ({
    id: toy.id,
    categoryId: toy.categoryId,
    title: toy.title,
    condition: toy.condition,
    listingType: toy.listingType,
    priceOrRate: toy.priceOrRate,
    depositPrice: toy.depositPrice,
    ageRange: toy.ageRange,
    images: toy.images,
    createdAt: toy.createdAt,
    rating: toy.rating,
  });

  return {
    async count(filter) {
      return toys.filter((toy) => matches(toy, filter)).length;
    },
    async findNewest(filter, skip, limit) {
      return toys
        .filter((toy) => matches(toy, filter))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .slice(skip, skip + limit)
        .map(toRecord);
    },
    async findByIds(filter, ids) {
      return toys.filter((toy) => ids.includes(toy.id) && matches(toy, filter)).map(toRecord);
    },
  };
}

function setup(toys: FakeToy[], ports: Partial<ToyCatalogPorts> = {}) {
  const service = new ToyCatalogService(fakeReadPort, createFakeRepository(toys), {
    ...noopCatalogPorts,
    ...ports,
  });

  const app = express();
  app.use('/api/v1/toys', createToyCatalogRouter(service));
  app.use(errorHandler);
  return app;
}

describe('GET /api/v1/toys/showcase (home showcase)', () => {
  it('lets guests list toys without authentication', async () => {
    const app = setup([makeToy()]);

    const response = await request(app).get('/api/v1/toys/showcase');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ page: 1, limit: 20, total: 1 });
    expect(response.body.items).toHaveLength(1);
  });

  it('returns only active, unsold listings', async () => {
    const active = makeToy();
    const sold = makeToy({ listingType: 'sell', depositPrice: undefined });
    const app = setup([active, sold, makeToy({ status: 'pending' }), makeToy({ status: 'hidden' })], {
      getSoldToyIds: async () => [sold.id],
    });

    const response = await request(app).get('/api/v1/toys/showcase');

    expect(response.body.total).toBe(1);
    expect(response.body.items.map((item: { id: string }) => item.id)).toEqual([active.id]);
  });

  it('never exposes owner, location or image public ids', async () => {
    const app = setup([makeToy({ images: [{ url: 'https://img.example/toy.jpg' }] })]);

    const [item] = (await request(app).get('/api/v1/toys/showcase')).body.items;

    expect(item).not.toHaveProperty('ownerId');
    expect(item).not.toHaveProperty('location');
    expect(item).not.toHaveProperty('status');
    expect(item.images).toEqual([{ url: 'https://img.example/toy.jpg' }]);
  });

  it('only returns depositPrice for rental listings', async () => {
    const app = setup([
      makeToy({ listingType: 'rent', depositPrice: 300_000 }),
      makeToy({ listingType: 'sell', depositPrice: 999 }),
    ]);

    const response = await request(app).get('/api/v1/toys/showcase');
    const byType = Object.fromEntries(
      response.body.items.map((item: { listingType: string }) => [item.listingType, item]),
    );

    expect(byType.rent.depositPrice).toBe(300_000);
    expect(byType.sell).not.toHaveProperty('depositPrice');
  });

  it('filters by listing type, category and overlapping age range', async () => {
    const match = makeToy({ listingType: 'sell', categoryId: CATEGORY_B, ageRange: { minAge: 6, maxAge: 12 } });
    const app = setup([
      match,
      makeToy({ listingType: 'rent', categoryId: CATEGORY_B, ageRange: { minAge: 6, maxAge: 12 } }),
      makeToy({ listingType: 'sell', categoryId: CATEGORY_A, ageRange: { minAge: 6, maxAge: 12 } }),
      makeToy({ listingType: 'sell', categoryId: CATEGORY_B, ageRange: { minAge: 0, maxAge: 2 } }),
    ]);

    const response = await request(app)
      .get('/api/v1/toys/showcase')
      .query({ listingType: 'sell', categoryId: CATEGORY_B, minAge: 9, maxAge: 12 });

    expect(response.status).toBe(200);
    expect(response.body.items.map((item: { id: string }) => item.id)).toEqual([match.id]);
  });

  it('sorts newest first by default and paginates', async () => {
    const [newest, middle, oldest] = [makeToy(), makeToy(), makeToy()]; // tin tạo sau có createdAt cũ hơn
    const app = setup([oldest, newest, middle]);

    const firstPage = await request(app).get('/api/v1/toys/showcase').query({ limit: 2 });
    const secondPage = await request(app).get('/api/v1/toys/showcase').query({ page: 2, limit: 2 });

    expect(firstPage.body.items.map((item: { id: string }) => item.id)).toEqual([newest.id, middle.id]);
    expect(secondPage.body).toMatchObject({ page: 2, limit: 2, total: 3 });
    expect(secondPage.body.items.map((item: { id: string }) => item.id)).toEqual([oldest.id]);
  });

  it('puts recently rented toys first for sort=popular, then falls back to newest', async () => {
    const [newest, middle, oldest] = [makeToy(), makeToy(), makeToy()];
    let requestedSince: Date | undefined;
    const app = setup([newest, middle, oldest], {
      getRentalCountsSince: async (since) => {
        requestedSince = since;
        return new Map([
          [oldest.id, 5],
          [middle.id, 2],
        ]);
      },
    });

    const firstPage = await request(app).get('/api/v1/toys/showcase').query({ sort: 'popular', limit: 2 });
    const secondPage = await request(app).get('/api/v1/toys/showcase').query({ sort: 'popular', limit: 2, page: 2 });

    expect(firstPage.body.items.map((item: { id: string }) => item.id)).toEqual([oldest.id, middle.id]);
    expect(secondPage.body.items.map((item: { id: string }) => item.id)).toEqual([newest.id]);
    expect(firstPage.body.total).toBe(3);
    expect(requestedSince).toBeInstanceOf(Date);
  });

  it('caps limit at 100', async () => {
    const app = setup([makeToy()]);

    const response = await request(app).get('/api/v1/toys/showcase').query({ limit: 500 });

    expect(response.body.limit).toBe(100);
  });

  it.each([
    // 'donate' is valid since the donation flow (home "donate" section); 'gift' is not a type.
    ['listingType', { listingType: 'gift' }],
    ['sort', { sort: 'cheapest' }],
    ['categoryId', { categoryId: 'not-an-id' }],
    ['page', { page: 0 }],
    ['limit', { limit: 'abc' }],
    ['minAge > maxAge', { minAge: 8, maxAge: 3 }],
  ])('rejects invalid %s with 400 VALIDATION_ERROR', async (_label, query) => {
    const app = setup([makeToy()]);

    const response = await request(app).get('/api/v1/toys/showcase').query(query);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    // DEF-ST-56 (R03 IV.2.1): lời báo lỗi bằng tiếng Việt.
    expect(response.body.error.message).not.toMatch(/\bmust\b|invalid/i);
    expect(response.body.error.message).toMatch(/[à-ỹđ]/i);
  });

  it('rejects repeated query parameters', async () => {
    const app = setup([makeToy()]);

    const response = await request(app).get('/api/v1/toys/showcase?listingType=rent&listingType=sell');

    expect(response.status).toBe(400);
  });
});

describe('API router mount order', () => {
  function createAppWithFullRouter() {
    return createApp({
      toyCatalogReadPort: fakeReadPort,
      toyCatalogRepository: createFakeRepository([makeToy()]),
      toyCatalogPorts: noopCatalogPorts,
    });
  }

  it('serves GET /toys publicly', async () => {
    const response = await request(createAppWithFullRouter()).get('/api/v1/toys');

    expect(response.status).toBe(200);
  });

  it('still requires authentication for the listing routes', async () => {
    const app = createAppWithFullRouter();

    const [mine, create] = await Promise.all([
      request(app).get('/api/v1/toys/mine'),
      request(app).post('/api/v1/toys').send({}),
    ]);

    expect(mine.status).toBe(401);
    expect(create.status).toBe(401);
  });

  it('serves GET /toys/showcase publicly and does not treat it as a toyId', async () => {
    const res = await request(createAppWithFullRouter()).get('/api/v1/toys/showcase');

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('items');
    expect(res.body).not.toHaveProperty('suggestions');
  });

  it('serves toy detail and availability publicly', async () => {
    const app = createAppWithFullRouter();

    const detail = await request(app).get(`/api/v1/toys/${SAMPLE_TOY_ID}`);
    const availability = await request(app).get(`/api/v1/toys/${SAMPLE_TOY_ID}/availability`);

    expect(detail.status).toBe(200);
    expect(detail.body.id).toBe(SAMPLE_TOY_ID);
    expect(availability.status).toBe(200);
    expect(availability.body).toEqual({ available: true });
  });
});
