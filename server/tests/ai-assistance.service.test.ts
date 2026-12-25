import { describe, expect, it, vi } from 'vitest';

import type { AiAdvisorSettings } from '../src/config/ai.config.js';
import type {
  AdvisorCatalogPort,
  AdvisorUsageLogPort,
} from '../src/interfaces/ai-advisor.ports.js';
import { ADVISE_SYSTEM_PROMPT } from '../src/services/ai-advisor.prompts.js';
import {
  AiAssistanceService,
  LlmOutputError,
  parseLlmJson,
  startOfVietnamDay,
} from '../src/services/ai-assistance.service.js';
import type {
  AdvisorAskInput,
  AdvisorCategory,
  AdvisorLogEntry,
  AdvisorToyQuery,
  AdvisorToyRecord,
} from '../src/types/ai-advisor.types.js';
import { AppError } from '../src/utils/app-error.js';
import { FakeAdvisorLlm, RawLlmReply } from './support/fake-advisor-llm.js';

const USER_ID = '66b000000000000000000001';

const CATEGORIES: AdvisorCategory[] = [
  { id: 'cat-building', slug: 'lap-rap-xep-hinh', name: 'Lắp ráp & xếp hình' },
  { id: 'cat-dolls', slug: 'bup-be-thu-bong', name: 'Búp bê & thú bông' },
];

type CatalogToy = AdvisorToyRecord & { categoryId: string };

const toy = (index: number, overrides: Partial<CatalogToy> = {}): CatalogToy => ({
  id: `66a00000000000000000000${index}`,
  title: `Đồ chơi ${index}`,
  description: 'Mô tả đồ chơi.',
  listingType: 'rent',
  priceOrRate: 50_000,
  condition: 'Tốt (70–89%)',
  ageRange: { minAge: 3, maxAge: 6 },
  image: `https://img.test/${index}.jpg`,
  categoryId: 'cat-building',
  ...overrides,
});

/** Catalog giả: lọc trong bộ nhớ giống truy vấn MongoDB và đếm số lần tìm. */
class FakeCatalog implements AdvisorCatalogPort {
  public readonly searches: AdvisorToyQuery[] = [];

  public constructor(private readonly toys: CatalogToy[]) {}

  public async listActiveCategories(): Promise<AdvisorCategory[]> {
    return CATEGORIES;
  }

  public async findActive(query: AdvisorToyQuery): Promise<AdvisorToyRecord[]> {
    this.searches.push(query);
    return this.toys
      .filter(
        (item) =>
          (query.listingType === null || item.listingType === query.listingType) &&
          (query.categoryId === null || item.categoryId === query.categoryId) &&
          (query.maxPrice === null || item.priceOrRate <= query.maxPrice) &&
          (query.ageYears === null ||
            (item.ageRange.minAge <= query.ageYears && item.ageRange.maxAge >= query.ageYears)),
      )
      .slice(0, query.limit)
      .map(({ categoryId: _categoryId, ...record }) => record);
  }
}

class FakeUsageLog implements AdvisorUsageLogPort {
  public readonly entries: AdvisorLogEntry[] = [];
  public used = 0;
  public failOnRecord = false;

  public async countSince(): Promise<number> {
    return this.used;
  }

  public async record(entry: AdvisorLogEntry): Promise<void> {
    if (this.failOnRecord) throw new Error('Mất kết nối DB');
    this.entries.push(entry);
  }
}

const SETTINGS: AiAdvisorSettings = {
  enabled: true,
  modelName: 'fake-gemini',
  timeoutMs: 8_000,
  requestsPerMinute: null,
  dailyLimit: 20,
};

const silentLogger = { warn: () => undefined, error: () => undefined };

const setup = (
  llm: FakeAdvisorLlm,
  toys: CatalogToy[] = [toy(1), toy(2), toy(3)],
  logger: Pick<Console, 'warn' | 'error'> = silentLogger,
) => {
  const catalog = new FakeCatalog(toys);
  const usageLog = new FakeUsageLog();
  const service = new AiAssistanceService({
    llm,
    catalog,
    usageLog,
    settings: SETTINGS,
    logger,
  });
  return { service, catalog, usageLog };
};

const ask = (overrides: Partial<AdvisorAskInput> = {}): AdvisorAskInput => ({
  userId: USER_ID,
  message: 'Bé 4 tuổi thích xếp hình, muốn thuê dưới 150k',
  history: [],
  filtersFromButtons: false,
  ...overrides,
});

const EXTRACTED = {
  isToyRelated: true,
  ageYears: 4,
  category: 'lap-rap-xep-hinh',
  listingType: 'rent',
  maxPrice: 150_000,
};

describe('AiAssistanceService', () => {
  it('drops picks whose toyId was not in the list sent to the AI (case 2, BR-02)', async () => {
    const llm = new FakeAdvisorLlm([
      EXTRACTED,
      {
        intro: 'Gợi ý cho bé.',
        picks: [
          { toyId: toy(1).id, reason: 'Hợp tuổi.' },
          { toyId: '66a0000000000000000000ff', reason: 'Món AI tự bịa.' },
          { toyId: toy(1).id, reason: 'Trùng.' },
          { toyId: toy(2).id, reason: 'Phát triển tư duy.' },
        ],
      },
    ]);
    const { service } = setup(llm);

    const result = await service.getToyAdvice(ask());

    expect(result.source).toBe('ai');
    expect(result.listings.map((item) => item.id)).toEqual([toy(1).id, toy(2).id]);
    expect(result.listings[0]).toMatchObject({
      name: 'Đồ chơi 1',
      priceOrRate: 50_000,
      reason: 'Hợp tuổi.',
    });
  });

  it('turns a category outside the active list into "any" (case 3)', async () => {
    const llm = new FakeAdvisorLlm([
      { ...EXTRACTED, category: 'building' },
      { intro: 'Ok.', picks: [{ toyId: toy(1).id, reason: 'Hợp tuổi.' }] },
    ]);
    const { service, catalog } = setup(llm);

    const result = await service.getToyAdvice(ask());

    expect(result.filters.category).toBe('any');
    expect(catalog.searches[0]?.categoryId).toBeNull();
  });

  it('answers off-topic questions without searching (case 5)', async () => {
    const llm = new FakeAdvisorLlm([{ isToyRelated: false }]);
    const { service, catalog, usageLog } = setup(llm);

    const result = await service.getToyAdvice(
      ask({ message: 'Thời tiết Hà Nội hôm nay thế nào?' }),
    );

    expect(result).toMatchObject({ source: 'off_topic', listings: [] });
    expect(catalog.searches).toHaveLength(0);
    expect(llm.calls).toBe(1);
    expect(usageLog.entries[0]?.status).toBe('off_topic');
  });

  it('relaxes price then category, and calls Gemini once when nothing matches (case 6, BR-07)', async () => {
    const llm = new FakeAdvisorLlm([EXTRACTED]);
    const { service, catalog } = setup(llm, [toy(1, { ageRange: { minAge: 10, maxAge: 14 } })]);

    const result = await service.getToyAdvice(ask());

    expect(result).toMatchObject({ source: 'no_result', listings: [] });
    expect(llm.calls).toBe(1);
    expect(catalog.searches.map((query) => [query.maxPrice, query.categoryId])).toEqual([
      [150_000, 'cat-building'],
      [225_000, 'cat-building'],
      [150_000, null],
      [225_000, null],
    ]);
  });

  it('suggests toys within +50% budget and tags them overBudget when price is relaxed (DEF-ST-04)', async () => {
    const llm = new FakeAdvisorLlm([
      EXTRACTED,
      { intro: 'Có món hơi cao giá.', picks: [{ toyId: toy(1).id, reason: 'Hợp tuổi.' }] },
    ]);
    const { service } = setup(llm, [toy(1, { priceOrRate: 200_000 })]);

    const result = await service.getToyAdvice(ask());

    expect(result.source).toBe('ai');
    expect(result.advice).toContain('mức giá khác');
    expect(result.filters.maxPrice).toBe(150_000);
    expect(result.listings[0]).toMatchObject({ id: toy(1).id, overBudget: true });
  });

  it('never suggests toys more than 50% above maxPrice (DEF-ST-04)', async () => {
    const llm = new FakeAdvisorLlm([EXTRACTED]);
    const { service } = setup(llm, [toy(1, { priceOrRate: 300_000 })]);

    const result = await service.getToyAdvice(ask());

    expect(result).toMatchObject({ source: 'no_result', listings: [] });
    expect(llm.calls).toBe(1);
  });

  it('calls Gemini exactly once, for the advice, when filters come from buttons (case 7)', async () => {
    const llm = new FakeAdvisorLlm([
      { intro: 'Ok.', picks: [{ toyId: toy(1).id, reason: 'Hợp tuổi.' }] },
    ]);
    const { service } = setup(llm);

    const result = await service.getToyAdvice(
      ask({
        message: '',
        filtersFromButtons: true,
        filters: { ageYears: 4, listingType: 'rent', category: 'lap-rap-xep-hinh' },
      }),
    );

    expect(result.source).toBe('ai');
    expect(llm.calls).toBe(1);
    expect(llm.requests[0]?.systemInstruction).toBe(ADVISE_SYSTEM_PROMPT);
  });

  it.each([
    ['a timeout on the filter call', [new Error('Gemini không phản hồi sau 8000 ms.')]],
    ['broken JSON on the filter call', ['{"isToyRelated": tru']],
    ['an error on the advice call', [EXTRACTED, new Error('503 UNAVAILABLE')]],
    ['broken JSON on the advice call', [EXTRACTED, 'not json']],
    [
      'advice picking only unknown toys',
      [EXTRACTED, { intro: 'x', picks: [{ toyId: 'nope', reason: 'x' }] }],
    ],
  ])('falls back to plain search results on %s (case 8)', async (_label, replies) => {
    const llm = new FakeAdvisorLlm(replies as never[]);
    const { service, usageLog } = setup(llm);

    const result = await service.getToyAdvice(ask());

    expect(result.source).toBe('fallback');
    expect(result.listings.length).toBeGreaterThan(0);
    expect(result.listings[0]?.reason).toContain('Dành cho bé 3–6 tuổi');
    expect(result.advice).toContain('Trợ lý AI đang bận');
    expect(usageLog.entries[0]?.status).toBe('fallback');
  });

  // DEF-UT-05, MSG48 (UTC-AIA-013): AI lỗi khi chưa biết nhu cầu thì không gợi ý món mới nhất.
  it.each([
    ['a timeout', new Error('Gemini không phản hồi sau 8000 ms.')],
    ['broken JSON', '{"isToyRelated": tru'],
  ])('answers MSG48 with no toys when the filter call fails on %s and the need is unknown', async (_label, bad) => {
    const llm = new FakeAdvisorLlm([bad, bad]);
    const { service, catalog, usageLog } = setup(llm);

    const result = await service.getToyAdvice(ask({ message: 'Gợi ý giúp mình vài món hay hay' }));

    expect(result.source).toBe('fallback');
    expect(result.advice).toBe('Trợ lý AI hiện chưa sẵn sàng. Bạn vui lòng dùng chức năng Tìm kiếm nhé.');
    expect(result.listings).toEqual([]);
    expect(catalog.searches).toHaveLength(0);
    expect(usageLog.entries[0]?.status).toBe('fallback');
  });

  // TC-074: lượt nối tiếp {ageYears:17} + "Vậy tìm cho bé 5 tuổi cũng được" từng luôn rơi fallback
  // vì Gemini trả text rỗng ("Unexpected end of JSON input"). Giờ thử lại 1 lần với suy nghĩ MINIMAL.
  const FOLLOW_UP_5 = {
    message: 'Vậy tìm cho bé 5 tuổi cũng được',
    filters: { ageYears: 17 },
    history: [
      { role: 'user' as const, text: 'Bé 17 tuổi thích lego' },
      { role: 'assistant' as const, text: 'Chưa có món phù hợp.' },
    ],
  };

  it.each([
    ['empty text', new RawLlmReply('', { finishReason: 'STOP' })],
    [
      'thinking ran out of tokens',
      new RawLlmReply('', { finishReason: 'MAX_TOKENS', thoughts: 800 }),
    ],
    ['a cut JSON', new RawLlmReply('{"isToyRelated":tr', { finishReason: 'MAX_TOKENS' })],
    ['broken JSON', '{"isToyRelated": tru'],
  ])(
    'retries the filter call once with minimal thinking after %s (TC-074)',
    async (_label, bad) => {
      const llm = new FakeAdvisorLlm([
        bad,
        { isToyRelated: true, ageYears: 5 },
        { intro: 'Gợi ý cho bé 5 tuổi.', picks: [{ toyId: toy(1).id, reason: 'Hợp tuổi.' }] },
      ]);
      const warnings: string[] = [];
      const { service, catalog, usageLog } = setup(llm, undefined, {
        warn: (message: string) => warnings.push(message),
        error: () => undefined,
      });

      const result = await service.getToyAdvice(ask(FOLLOW_UP_5));

      expect(result.source).toBe('ai');
      expect(result.filters.ageYears).toBe(5);
      expect(catalog.searches[0]).toMatchObject({ ageYears: 5 });
      expect(llm.calls).toBe(3);
      expect(llm.requests[0]?.thinking).toBeUndefined();
      expect(llm.requests[1]?.thinking).toBe('minimal');
      expect(llm.requests[2]?.thinking).toBeUndefined();
      expect(usageLog.entries[0]?.tokenUsage.calls).toBe(3);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('thử lại 1 lần');
    },
  );

  it('falls back with a clear reason when the retry is empty too', async () => {
    const llm = new FakeAdvisorLlm([
      new RawLlmReply('', { finishReason: 'MAX_TOKENS', thoughts: 800 }),
      new RawLlmReply('', { finishReason: 'SAFETY' }),
    ]);
    const warnings: string[] = [];
    const { service } = setup(llm, undefined, {
      warn: (message: string) => warnings.push(message),
      error: () => undefined,
    });

    const result = await service.getToyAdvice(ask(FOLLOW_UP_5));

    expect(result.source).toBe('fallback');
    // Luật đọc tuổi từ câu hỏi vẫn chạy: fallback tìm cho bé 5 tuổi, không phải 17.
    expect(result.filters.ageYears).toBe(5);
    expect(llm.calls).toBe(2);
    expect(warnings[0]).toContain('finishReason=MAX_TOKENS, thoughts=800 token');
    expect(warnings[1]).toContain('chuyển sang fallback');
    expect(warnings[1]).toContain('finishReason=SAFETY');
    expect(warnings.join(' ')).not.toContain('Unexpected end of JSON input');
  });

  it('does not retry the filter call on a network error or timeout', async () => {
    const llm = new FakeAdvisorLlm([new Error('503 UNAVAILABLE')]);
    const { service } = setup(llm);

    const result = await service.getToyAdvice(ask(FOLLOW_UP_5));

    expect(result.source).toBe('fallback');
    expect(llm.calls).toBe(1);
  });

  // DEF-UT-10: mốc dừng riêng của từng bước trong giới hạn chung (8 giây và 18 giây của 20 giây).
  describe('per-step time limits (DEF-UT-10, UC32 5.3)', () => {
    const ADVICE = { intro: 'Ok.', picks: [{ toyId: toy(1).id, reason: 'Hợp tuổi.' }] };

    /** Gemini giả làm đồng hồ chạy thêm `tookMs[i]` ở lần gọi thứ i. */
    const setupTimed = (replies: unknown[], tookMs: number[], timeoutMs: number | null = 20_000) => {
      let now = 1_000_000;
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
      const llm = new FakeAdvisorLlm(replies as never[]);
      const answer = llm.generateJson.bind(llm);
      vi.spyOn(llm, 'generateJson').mockImplementation(async (request) => {
        now += tookMs[llm.calls] ?? 0;
        return answer(request);
      });
      const service = new AiAssistanceService({
        llm,
        catalog: new FakeCatalog([toy(1)]),
        usageLog: new FakeUsageLog(),
        settings: { ...SETTINGS, timeoutMs },
        logger: silentLogger,
      });
      return { llm, service, restore: () => clock.mockRestore() };
    };

    it('gives the filter call 8 s and the advice call until second 18', async () => {
      const { llm, service, restore } = setupTimed([EXTRACTED, ADVICE], [3_000, 0]);
      const result = await service.getToyAdvice(ask()).finally(restore);
      expect(result.source).toBe('ai');
      expect(llm.requests.map((request) => request.timeoutMs)).toEqual([8_000, 15_000]);
    });

    it('gives the only call of a quick filter 18 s', async () => {
      const { llm, service, restore } = setupTimed([ADVICE], [0]);
      await service
        .getToyAdvice(ask({ message: '', filtersFromButtons: true, filters: { ageYears: 4 } }))
        .finally(restore);
      expect(llm.requests.map((request) => request.timeoutMs)).toEqual([18_000]);
    });

    it('keeps the retry of the filter call inside its 8 s', async () => {
      const { llm, service, restore } = setupTimed(['{"cut', EXTRACTED, ADVICE], [5_000, 1_000, 0]);
      await service.getToyAdvice(ask()).finally(restore);
      expect(llm.requests.map((request) => request.timeoutMs)).toEqual([8_000, 3_000, 12_000]);
    });

    it('does not retry when the step has no time left', async () => {
      const { llm, service, restore } = setupTimed(['{"cut'], [8_000]);
      const result = await service.getToyAdvice(ask()).finally(restore);
      expect(result.source).toBe('fallback');
      expect(result.listings).toHaveLength(1);
      expect(llm.calls).toBe(1);
    });

    it('sets no limit when GEMINI_TIMEOUT_MS is 0', async () => {
      const { llm, service, restore } = setupTimed([EXTRACTED, ADVICE], [60_000, 0], null);
      const result = await service.getToyAdvice(ask()).finally(restore);
      expect(result.source).toBe('ai');
      expect(llm.requests.map((request) => request.timeoutMs)).toEqual([undefined, undefined]);
    });
  });

  // DEF-ST-113: AI điền "any" thay vì bỏ trống khu vực.
  it.each(['any', 'ANY', ' Any ', '"any"', 'N/A', 'null', 'Không rõ', 'khong ro', 'Tất cả', '—'])(
    'never shows the placeholder area %s in the reply',
    async (area) => {
      const llm = new FakeAdvisorLlm([{ ...EXTRACTED, area }, new Error('503 UNAVAILABLE')]);
      const result = await setup(llm).service.getToyAdvice(ask());
      expect(result.filters.area).toBe('');
      expect(result.advice).not.toContain('khu vực');
    },
  );

  it('still names a real area', async () => {
    const llm = new FakeAdvisorLlm([{ ...EXTRACTED, area: 'Cầu Giấy' }, new Error('503 UNAVAILABLE')]);
    const result = await setup(llm).service.getToyAdvice(ask());
    expect(result.advice).toContain('khu vực (Cầu Giấy)');
  });

  it('says the AI picked nothing instead of "busy" when it answers with an empty list (DEF-ST-113)', async () => {
    const llm = new FakeAdvisorLlm([EXTRACTED, { intro: 'Chưa hợp.', picks: [] }]);
    const result = await setup(llm).service.getToyAdvice(ask());
    expect(result.source).toBe('fallback');
    expect(result.listings.length).toBeGreaterThan(0);
    expect(result.advice).toContain('không phải do AI chọn');
    expect(result.advice).not.toContain('đang bận');
  });

  it.each([
    ['cut', new RawLlmReply('{"intro":"x', { finishReason: 'MAX_TOKENS', thoughts: 700 })],
    ['empty', new RawLlmReply('', { finishReason: 'STOP' })],
  ])('tries the advice call once more with minimal thinking when its answer is %s (DEF-ST-113)', async (_label, bad) => {
    const llm = new FakeAdvisorLlm([
      EXTRACTED,
      bad,
      { intro: 'Ok.', picks: [{ toyId: toy(1).id, reason: 'Hợp tuổi.' }] },
    ]);
    const result = await setup(llm).service.getToyAdvice(ask());
    expect(result.source).toBe('ai');
    expect(llm.requests[2]?.thinking).toBe('minimal');
  });

  // TC-EVAL-011/013: trích bộ lọc lỗi thì vẫn giữ tuổi, hình thức, ngân sách đọc được từ câu hỏi.
  it('keeps age, listing type and budget from the message when the filter call fails', async () => {
    const llm = new FakeAdvisorLlm([new Error('503 UNAVAILABLE')]);
    const { service, catalog } = setup(llm, [
      toy(1, { ageRange: { minAge: 10, maxAge: 14 }, priceOrRate: 500_000 }),
      toy(2, { listingType: 'sell', ageRange: { minAge: 3, maxAge: 6 } }),
      toy(3, { priceOrRate: 500_000 }),
      toy(4, { priceOrRate: 120_000 }),
    ]);

    const result = await service.getToyAdvice(ask());

    expect(result.source).toBe('fallback');
    expect(result.filters).toMatchObject({ ageYears: 4, listingType: 'rent', maxPrice: 150_000 });
    expect(catalog.searches[0]).toMatchObject({
      ageYears: 4,
      listingType: 'rent',
      maxPrice: 150_000,
    });
    expect(result.listings.map((item) => item.id)).toEqual([toy(4).id]);
    expect(llm.calls).toBe(1);
  });

  it('relaxes only the price (at most +50%), never age or listing type, in the rule-based fallback', async () => {
    const llm = new FakeAdvisorLlm([new Error('Gemini không phản hồi sau 8000 ms.')]);
    const { service } = setup(llm, [
      toy(1, { ageRange: { minAge: 10, maxAge: 14 }, priceOrRate: 50_000 }),
      toy(2, { listingType: 'sell', priceOrRate: 50_000 }),
      toy(3, { priceOrRate: 200_000 }),
      toy(4, { priceOrRate: 300_000 }),
    ]);

    const result = await service.getToyAdvice(ask());

    expect(result.listings.map((item) => item.id)).toEqual([toy(3).id]);
    expect(result.listings[0]?.overBudget).toBe(true);
    expect(result.advice).toContain('mức giá khác');
  });

  it('keeps the previous filters for what the message does not say when the filter call fails', async () => {
    const llm = new FakeAdvisorLlm([new Error('503 UNAVAILABLE')]);
    const { service } = setup(llm);

    const result = await service.getToyAdvice(
      ask({
        message: 'Có món nào rẻ hơn, dưới 80k không?',
        filters: {
          ageYears: 5,
          listingType: 'rent',
          category: 'lap-rap-xep-hinh',
          maxPrice: 150_000,
        },
      }),
    );

    expect(result.filters).toMatchObject({
      ageYears: 5,
      listingType: 'rent',
      category: 'lap-rap-xep-hinh',
      maxPrice: 80_000,
    });
  });

  it('sends only the 2 latest messages, each at most 300 characters (case 13)', async () => {
    const llm = new FakeAdvisorLlm([
      EXTRACTED,
      { intro: 'Ok.', picks: [{ toyId: toy(1).id, reason: 'Hợp tuổi.' }] },
    ]);
    const { service } = setup(llm);
    const history = Array.from({ length: 10 }, (_, index) => ({
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      text: `tin-${index} ${'x'.repeat(1_000)}`,
    }));

    await service.getToyAdvice(ask({ history }));

    const chatLines = (llm.requests[0]?.prompt ?? '')
      .split('\n')
      .filter((line) => /^(user|assistant): /.test(line));
    expect(chatLines).toHaveLength(2);
    expect(chatLines[0]).toMatch(/^user: tin-8 /);
    expect(chatLines[1]).toMatch(/^assistant: tin-9 /);
    for (const line of chatLines) {
      expect(line.replace(/^(user|assistant): /, '').length).toBeLessThanOrEqual(300);
    }
    // Lần gọi tư vấn không gửi lịch sử.
    expect(llm.requests[1]?.prompt).not.toContain('tin-9');
  });

  it('keeps the previous filters and changes only what the parent just said (US-02)', async () => {
    const llm = new FakeAdvisorLlm([
      { isToyRelated: true, maxPrice: 100_000 },
      { intro: 'Ok.', picks: [{ toyId: toy(1).id, reason: 'Rẻ hơn.' }] },
    ]);
    const { service } = setup(llm);

    const result = await service.getToyAdvice(
      ask({
        message: 'rẻ hơn được không',
        filters: {
          ageYears: 4,
          category: 'lap-rap-xep-hinh',
          listingType: 'rent',
          maxPrice: 150_000,
        },
      }),
    );

    expect(result.filters).toEqual({
      ageYears: 4,
      category: 'lap-rap-xep-hinh',
      listingType: 'rent',
      maxPrice: 100_000,
      area: '',
    });
    expect(llm.requests[0]?.prompt).toContain('"maxPrice":150000');
  });

  it('answers FAQ without Gemini, logs it as faq and still answers past the daily limit (US-03)', async () => {
    const llm = new FakeAdvisorLlm();
    const { service, usageLog } = setup(llm);
    usageLog.used = 20;

    const result = await service.getToyAdvice(ask({ message: 'Tiền cọc được hoàn lại thế nào?' }));

    expect(result.source).toBe('faq');
    expect(result.advice).toContain('Tiền cọc');
    expect(llm.calls).toBe(0);
    expect(usageLog.entries[0]).toMatchObject({
      status: 'faq',
      tokenUsage: { input: 0, output: 0, thoughts: 0, calls: 0 },
    });
    expect(usageLog.entries[0]?.modelName).toBeUndefined();
  });

  it('refuses with 429 once the daily limit is used up (BR-08)', async () => {
    const llm = new FakeAdvisorLlm();
    const { service, usageLog } = setup(llm);
    usageLog.used = 20;

    const error = await service.getToyAdvice(ask()).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ statusCode: 429, code: 'AI_DAILY_LIMIT' });
    expect(llm.calls).toBe(0);
  });

  it('warns about small parts for children under 3 (BR-05)', async () => {
    const llm = new FakeAdvisorLlm([
      { ...EXTRACTED, ageYears: 2, category: 'any', maxPrice: 0 },
      { intro: 'Ok.', picks: [{ toyId: toy(1).id, reason: 'Hợp tuổi.' }] },
    ]);
    const { service } = setup(llm, [toy(1, { ageRange: { minAge: 1, maxAge: 3 } })]);

    const result = await service.getToyAdvice(ask({ message: 'Bé 2 tuổi nên chơi gì?' }));

    expect(result.source).toBe('ai');
    expect(result.advice).toContain('chi tiết nhỏ');
  });

  it('masks phone numbers and emails before calling Gemini (BR-09)', async () => {
    const llm = new FakeAdvisorLlm([{ isToyRelated: false }]);
    const { service, usageLog } = setup(llm);

    await service.getToyAdvice(ask({ message: 'Gọi mình 0912 345 678 hoặc me@mail.com nhé' }));

    expect(llm.requests[0]?.prompt).not.toMatch(/0912|me@mail\.com/);
    expect(llm.requests[0]?.prompt).toContain('[SĐT]');
    expect(usageLog.entries[0]?.prompt).not.toContain('0912');
  });

  it('still answers when writing the AiRequest log fails', async () => {
    const llm = new FakeAdvisorLlm([{ isToyRelated: false }]);
    const { service, usageLog } = setup(llm);
    usageLog.failOnRecord = true;

    const result = await service.getToyAdvice(ask({ message: 'Hôm nay ăn gì?' }));

    expect(result.source).toBe('off_topic');
  });

  it('refuses with 503 when the advisor is turned off (US-08)', async () => {
    const service = new AiAssistanceService({
      llm: new FakeAdvisorLlm(),
      catalog: new FakeCatalog([]),
      usageLog: new FakeUsageLog(),
      settings: { ...SETTINGS, enabled: false },
    });

    await expect(service.getToyAdvice(ask())).rejects.toMatchObject({ statusCode: 503 });
  });
});

describe('parseLlmJson', () => {
  const usage = { input: 1, output: 2, thoughts: 3 };

  it('reads a JSON object', () => {
    expect(parseLlmJson({ text: '{"a":1}', usage, finishReason: 'STOP' })).toEqual({ a: 1 });
  });

  it.each([
    [{ text: '', usage, blockReason: 'PROHIBITED_CONTENT' }, 'blockReason=PROHIBITED_CONTENT'],
    [
      { text: '  ', usage, finishReason: 'STOP' },
      'Gemini trả về rỗng (finishReason=STOP, thoughts=3 token)',
    ],
    [{ text: '', usage }, 'finishReason=không rõ'],
    [{ text: '{"a":', usage, finishReason: 'MAX_TOKENS' }, 'hết maxOutputTokens'],
    [{ text: '{"a":', usage, finishReason: 'STOP' }, 'JSON hỏng (finishReason=STOP)'],
    [{ text: '[1]', usage }, 'không phải object'],
  ])('throws LlmOutputError with the reason for %o', (result, reason) => {
    expect(() => parseLlmJson(result)).toThrow(LlmOutputError);
    expect(() => parseLlmJson(result)).toThrow(reason);
  });
});

describe('startOfVietnamDay', () => {
  it('starts the day at midnight UTC+7', () => {
    expect(startOfVietnamDay(new Date('2026-11-04T16:59:00.000Z')).toISOString()).toBe(
      '2026-11-03T17:00:00.000Z',
    );
    expect(startOfVietnamDay(new Date('2026-11-04T17:00:00.000Z')).toISOString()).toBe(
      '2026-11-04T17:00:00.000Z',
    );
  });
});
