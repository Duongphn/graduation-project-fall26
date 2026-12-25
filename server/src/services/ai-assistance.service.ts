import type { AiAdvisorSettings } from '../config/ai.config.js';
import type { AdvisorSource } from '../constants/ai-advisor.js';
import type {
  AdvisorCatalogPort,
  AdvisorLlm,
  AdvisorUsageLogPort,
  LlmJsonRequest,
  LlmJsonResult,
} from '../interfaces/ai-advisor.ports.js';
import {
  ANY_FILTER,
  type AdvisorAskInput,
  type AdvisorCategory,
  type AdvisorFilters,
  type AdvisorFiltersInput,
  type AdvisorListingType,
  type ToyAdviceDTO,
  type AdvisorTokenUsage,
  type AdvisorToy,
  type AdvisorToyQuery,
  type AdvisorToyRecord,
} from '../types/ai-advisor.types.js';
import { serviceUnavailable, tooManyRequests } from '../utils/http-errors.js';
import { matchFaq, normalizeVietnamese } from './ai-advisor.faq.js';
import {
  extractFiltersByRules,
  normalizeRentBudgetToDaily,
} from './ai-advisor.rule-filters.js';
import {
  ADVISE_JSON_SCHEMA,
  ADVISE_SYSTEM_PROMPT,
  ADVISOR_LIMITS,
  type AdvisorRelaxation,
  EXTRACT_JSON_SCHEMA,
  buildAdvisePrompt,
  buildExtractPrompt,
  buildExtractSystemPrompt,
  compactFilters,
  maskPersonalInfo,
  recentHistory,
  truncate,
} from './ai-advisor.prompts.js';

const MAX_AGE = 18;
const MAX_PRICE = 1_000_000_000;
const AREA_CHARS = 60;
const INTRO_CHARS = 400;
const LISTING_TYPES: readonly AdvisorListingType[] = ['any', 'rent', 'sell'];
/**
 * Mốc dừng của từng lần gọi Gemini, tính từ lúc nhận câu hỏi, theo phần của giới hạn cả lượt
 * (GEMINI_TIMEOUT_MS, mặc định 20 giây): trích bộ lọc dừng ở giây thứ 8, tư vấn dừng ở giây thứ 18,
 * phần còn lại để trả kết quả tìm kiếm thường trước giây thứ 20 (R03 UC32 bước 5.3).
 */
const STEP_DEADLINE_RATIO = Object.freeze({ extract: 0.4, advise: 0.9 });
type AdvisorStep = keyof typeof STEP_DEADLINE_RATIO;
const STEP_NAMES: Record<AdvisorStep, string> = { extract: 'trích bộ lọc', advise: 'tư vấn' };
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

const REPLIES = Object.freeze({
  offTopic:
    'Mình là Robo, chỉ tư vấn chọn đồ chơi trên ToyFlow. Bạn cho mình biết bé mấy tuổi, thích gì, muốn thuê hay mua và mức giá nhé!',
  noResult:
    'Hiện chưa có đồ chơi nào phù hợp trên ToyFlow. Bạn thử đổi độ tuổi, loại đồ chơi, hình thức hoặc mức giá nhé.',
  toyUnavailable:
    'Đồ chơi bạn hỏi hiện không còn khả dụng trên ToyFlow (chưa được duyệt, đã ẩn, đã bán hoặc tạm ngừng). Bạn có thể cho mình biết độ tuổi, loại đồ chơi và mức giá để mình gợi ý các món khác đang có sẵn nhé!',
  freeToyRedirect:
    'Robo chỉ gợi ý đồ chơi cho thuê hoặc đang bán lại, không tìm đồ chơi miễn phí (0 đồng). Bạn có thể vào mục Quyên góp / Đồ tặng trên ToyFlow để xem hoặc gửi yêu cầu nhận đồ chơi tặng nhé!',
  aiBusy: 'Trợ lý AI đang bận, mình gửi bạn các món phù hợp với bộ lọc hiện tại.',
  // AI trả lời được nhưng không chọn món nào: không phải AI bận (DEF-ST-113).
  noPick:
    'Robo chưa chọn được món nào thật sự hợp với mong muốn của bạn. Đây là các món khớp bộ lọc từ kết quả tìm kiếm thường, không phải do AI chọn.',
  // MSG48 (R03 IV.1.3): AI lỗi khi chưa biết nhu cầu thì không đoán món, mời dùng Tìm kiếm.
  aiUnavailable: 'Trợ lý AI hiện chưa sẵn sàng. Bạn vui lòng dùng chức năng Tìm kiếm nhé.',
  defaultIntro: 'Đây là các món mình thấy phù hợp với bé.',
  smallParts:
    'Lưu ý: bé dưới 3 tuổi, bố mẹ kiểm tra kỹ các chi tiết nhỏ có thể gây hóc trước khi cho bé chơi.',
  disabled: 'Trợ lý AI đang tạm tắt. Bạn vẫn có thể tìm đồ chơi trong mục Khám phá.',
});

const RELAXATION_REPLIES: Record<AdvisorRelaxation, string | null> = {
  none: null,
  price:
    'Không có món nào đúng mức giá bạn đặt, mình gợi ý thêm các món ở mức giá khác (cao hơn tối đa 50%).',
  category: 'Chưa có món đúng loại bạn tìm, mình gợi ý thêm các loại khác phù hợp.',
  price_and_category:
    'Chưa có món đúng loại và mức giá bạn đặt, mình gợi ý thêm các món khác phù hợp (giá cao hơn tối đa 50%).',
};

const LISTING_LABELS: Record<AdvisorToy['listingType'], string> = {
  rent: 'cho thuê',
  sell: 'đang bán',
};

export const DEFAULT_ADVISOR_FILTERS: AdvisorFilters = Object.freeze({
  ageYears: null,
  category: ANY_FILTER,
  listingType: 'any',
  maxPrice: null,
  area: '',
});

/** 0h hôm nay theo giờ Việt Nam (UTC+7, không đổi giờ theo mùa). */
export const startOfVietnamDay = (now: Date): Date => {
  const local = new Date(now.getTime() + VIETNAM_OFFSET_MS);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - VIETNAM_OFFSET_MS);
};

// ---------- Làm sạch bộ lọc: kết quả AI và dữ liệu client luôn được kiểm tra lại ----------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asAge = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_AGE
    ? value
    : null;

/** 0, số âm hoặc không phải số: không giới hạn giá. */
const asPrice = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.min(Math.round(value), MAX_PRICE)
    : null;

/** Slug không thuộc danh mục đang hoạt động thì về 'any'. */
const asCategory = (value: unknown, slugs: ReadonlySet<string>): string =>
  typeof value === 'string' && slugs.has(value.trim()) ? value.trim() : ANY_FILTER;

const asListingType = (value: unknown): AdvisorListingType =>
  LISTING_TYPES.find((type) => type === value) ?? 'any';

/** Giá trị "không có khu vực" mà AI hay điền thay vì bỏ trống (DEF-ST-113). */
const NO_AREA = new Set([
  'any', 'all', 'none', 'null', 'undefined', 'unknown', 'n a', 'na', 'khong', 'khong co', 'khong ro', 'bat ky', 'tat ca',
]);

const asArea = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  const key = normalizeVietnamese(value).replace(/[^a-z0-9]+/g, ' ').trim();
  return !key || NO_AREA.has(key) ? '' : truncate(maskPersonalInfo(value), AREA_CHARS);
};

export const sanitizeFilters = (
  raw: AdvisorFiltersInput | undefined,
  slugs: ReadonlySet<string>,
): AdvisorFilters => ({
  ageYears: asAge(raw?.ageYears),
  category: asCategory(raw?.category, slugs),
  listingType: asListingType(raw?.listingType),
  maxPrice: asPrice(raw?.maxPrice),
  area: asArea(raw?.area),
});

/** Nhận diện câu hỏi tìm đồ chơi miễn phí / 0 đồng (loại trừ "miễn phí ship/giao hàng/huỷ"). */
const isFreeToyInquiry = (message: string): boolean => {
  const normalized = normalizeVietnamese(message);
  if (!normalized) return false;
  const withoutFreeShipping = normalized.replace(
    /\b(?:mien phi|free)\s*(?:ship|giao|van chuyen|huy|dich vu)\b/g,
    ' ',
  );
  return /\b(?:mien phi|0\s*(?:d|dong|vnd)|khong mat tien|do tang|free)\b/.test(withoutFreeShipping);
};

/** US-02: giữ bộ lọc lượt trước, chỉ đổi các trường AI trích được từ câu vừa hỏi. */
export const mergeExtractedFilters = (
  current: AdvisorFilters,
  extracted: Record<string, unknown>,
  slugs: ReadonlySet<string>,
): AdvisorFilters => {
  const next = { ...current };
  const age = asAge(extracted.ageYears);
  if (age !== null) next.ageYears = age;
  if (extracted.category !== undefined) next.category = asCategory(extracted.category, slugs);
  const prevListingType = current.listingType;
  if (extracted.listingType !== undefined) next.listingType = asListingType(extracted.listingType);
  const switchedRentSell =
    (prevListingType === 'rent' && next.listingType === 'sell') ||
    (prevListingType === 'sell' && next.listingType === 'rent');
  if (extracted.maxPrice !== undefined) {
    next.maxPrice = asPrice(extracted.maxPrice);
  } else if (switchedRentSell) {
    // Giá thuê/ngày không tương thích với giá bán (và ngược lại) -> tự xoá trần giá cũ.
    next.maxPrice = null;
  }
  if (extracted.area !== undefined) next.area = asArea(extracted.area);
  return next;
};

/** Gemini trả lời được nhưng nội dung không dùng được (rỗng, bị cắt, bị chặn, JSON hỏng). */
export class LlmOutputError extends Error {
  public override readonly name = 'LlmOutputError';
}

/**
 * Đọc JSON object từ câu trả lời của Gemini. Text rỗng hoặc bị cắt thì báo rõ lý do
 * (blockReason, finishReason, số token suy nghĩ) thay vì "Unexpected end of JSON input".
 */
export const parseLlmJson = (result: LlmJsonResult): Record<string, unknown> => {
  const finish = result.finishReason ?? 'không rõ';
  if (result.blockReason) {
    throw new LlmOutputError(`Gemini chặn câu hỏi (blockReason=${result.blockReason}).`);
  }
  if (!result.text.trim()) {
    throw new LlmOutputError(
      `Gemini trả về rỗng (finishReason=${finish}, thoughts=${result.usage.thoughts} token).`,
    );
  }
  if (result.finishReason === 'MAX_TOKENS') {
    throw new LlmOutputError(
      `Gemini bị cắt do hết maxOutputTokens (thoughts=${result.usage.thoughts}, output=${result.usage.output} token).`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new LlmOutputError(`Gemini trả JSON hỏng (finishReason=${finish}): ${reason}`);
  }
  if (!isRecord(parsed)) throw new LlmOutputError('Gemini trả về JSON không phải object.');
  return parsed;
};

/** Đã biết ít nhất một nhu cầu (tuổi, loại, thuê hay mua, giá) để tìm món. */
const isNeedKnown = (filters: AdvisorFilters): boolean =>
  filters.ageYears !== null ||
  filters.category !== 'any' ||
  filters.listingType !== 'any' ||
  filters.maxPrice !== null;

const fallbackReason = (toy: AdvisorToyRecord) =>
  `Dành cho bé ${toy.ageRange.minAge}–${toy.ageRange.maxAge} tuổi, ${LISTING_LABELS[toy.listingType]}.`;

const toAdvisorToy = (
  toy: AdvisorToyRecord,
  reason: string,
  maxPrice: number | null = null,
): AdvisorToy => ({
  id: toy.id,
  name: toy.title,
  listingType: toy.listingType,
  priceOrRate: toy.priceOrRate,
  condition: toy.condition,
  image: toy.image,
  reason: truncate(reason, ADVISOR_LIMITS.reasonChars),
  ...(maxPrice !== null && toy.priceOrRate > maxPrice ? { overBudget: true } : {}),
});

/** BR-02, BR-03: chỉ giữ toyId nằm trong danh sách đã gửi cho AI, không trùng, tối đa 5 món. */
export const pickListedToys = (
  picks: unknown,
  toys: readonly AdvisorToyRecord[],
  maxPrice: number | null = null,
): AdvisorToy[] => {
  if (!Array.isArray(picks)) return [];
  const listed = new Map(toys.map((toy) => [toy.id, toy]));
  const chosen = new Map<string, AdvisorToy>();
  for (const pick of picks) {
    if (chosen.size >= ADVISOR_LIMITS.maxToys) break;
    if (!isRecord(pick) || typeof pick.toyId !== 'string') continue;
    const toy = listed.get(pick.toyId.trim());
    if (!toy || chosen.has(toy.id)) continue;
    const reason =
      typeof pick.reason === 'string' && pick.reason.trim() ? pick.reason : fallbackReason(toy);
    chosen.set(toy.id, toAdvisorToy(toy, reason, maxPrice));
  }
  return [...chosen.values()];
};

export interface AiAdvisorDependencies {
  llm: AdvisorLlm;
  catalog: AdvisorCatalogPort;
  usageLog: AdvisorUsageLogPort;
  settings: AiAdvisorSettings;
  clock?: { now(): Date };
  logger?: Pick<Console, 'warn' | 'error'>;
}

interface TurnContext {
  userId: string;
  prompt: string;
  startedAt: number;
  usage: AdvisorTokenUsage;
}

/**
 * Trợ lý AI tư vấn đồ chơi (POST /api/v1/ai/toy-advice, R04 3.4). AI chỉ gợi ý, phụ huynh tự quyết định.
 * Các mã US-xx, BR-xx, "mục 8.x" trong code: server/docs/ai-advisor-design.md
 */
export class AiAssistanceService {
  private readonly clock: { now(): Date };
  private readonly logger: Pick<Console, 'warn' | 'error'>;
  /** Chống race condition hạn mức ngày khi cùng 1 tài khoản gửi nhiều request song song (TC-EVAL-323). */
  private readonly inFlightByUser = new Map<string, number>();

  public constructor(private readonly deps: AiAdvisorDependencies) {
    this.clock = deps.clock ?? { now: () => new Date() };
    this.logger = deps.logger ?? console;
  }

  public get isEnabled(): boolean {
    return this.deps.settings.enabled;
  }

  /** Lỗi 503 khi Admin tắt trợ lý (US-08). */
  public disabledError() {
    return serviceUnavailable('AI_ADVISOR_DISABLED', REPLIES.disabled);
  }

  public async getToyAdvice(input: AdvisorAskInput): Promise<ToyAdviceDTO> {
    if (!this.isEnabled) throw this.disabledError();

    const message = maskPersonalInfo(input.message.trim());
    const categories = await this.deps.catalog.listActiveCategories();
    const slugs = new Set(categories.map((category) => category.slug));
    let filters = sanitizeFilters(input.filters, slugs);
    const startedAt = Date.now();
    const turn: TurnContext = {
      userId: input.userId,
      prompt: message || `[Bộ lọc] ${compactFilters(filters)}`,
      startedAt,
      usage: { input: 0, output: 0, thoughts: 0, calls: 0 },
    };

    // 1. FAQ: trả lời ngay, không gọi Gemini, không tính lượt (US-03, BR-08, mục 8.7).
    if (!input.filtersFromButtons) {
      const answer = matchFaq(message);
      if (answer) return this.finish(turn, 'faq', answer, filters);
    }

    // 2. Giới hạn lượt hỏi mỗi ngày (BR-08) — giữ slot nguyên tử trước await để chống race condition.
    const reserved = (this.inFlightByUser.get(input.userId) ?? 0) + 1;
    this.inFlightByUser.set(input.userId, reserved);
    try {
      const used = await this.deps.usageLog.countSince(
        input.userId,
        startOfVietnamDay(this.clock.now()),
      );
      if (used + reserved > this.deps.settings.dailyLimit) {
        throw tooManyRequests(
          'AI_DAILY_LIMIT',
          `Bạn đã dùng hết ${this.deps.settings.dailyLimit} lượt hỏi trợ lý AI hôm nay. Hẹn bạn ngày mai nhé!`,
        );
      }

      // 2a. Câu chỉ chứa emoji / dấu câu không có chữ hay số (TC-EVAL-202) -> off_topic ngay, không tốn token.
      if (!input.filtersFromButtons && message && !/[\p{L}\p{N}]/u.test(message)) {
        return await this.finish(turn, 'off_topic', REPLIES.offTopic, filters);
      }

      // 2b. Câu hỏi đồ miễn phí / 0 đồng (TC-EVAL-165): không bỏ trần giá, hướng dẫn sang Quyên góp.
      if (!input.filtersFromButtons && message && isFreeToyInquiry(message)) {
        return await this.finish(turn, 'no_result', REPLIES.freeToyRedirect, filters);
      }

      // 2c. DEF-ST-134 (STC_AI_06): nếu hỏi đích danh tên đồ chơi không còn khả dụng, báo rõ thay vì chào chung chung.
      if (!input.filtersFromButtons && message) {
        const unavailable = await this.deps.catalog.hasUnavailableNamedToy?.(message);
        if (unavailable) return await this.finish(turn, 'no_result', REPLIES.toyUnavailable, filters);
      }

      // 3. Lần gọi 1: trích bộ lọc. Bỏ qua khi chọn bằng nút bấm (US-04, mục 8.7).
      let aiFailed = false;
      if (!input.filtersFromButtons) {
        try {
          const extracted = await this.callJsonWithRetry(
            turn,
            {
              systemInstruction: buildExtractSystemPrompt([...slugs]),
              prompt: buildExtractPrompt({ message, filters, history: recentHistory(input.history) }),
              responseJsonSchema: EXTRACT_JSON_SCHEMA,
              maxOutputTokens: ADVISOR_LIMITS.extractMaxOutputTokens,
            },
            'extract',
          );
          if (extracted.isToyRelated === false) {
            return await this.finish(turn, 'off_topic', REPLIES.offTopic, filters);
          }
          if (extracted.isToyRelated !== true) throw new Error('Thiếu isToyRelated.');
          filters = mergeExtractedFilters(filters, extracted, slugs);
          filters = {
            ...filters,
            maxPrice: normalizeRentBudgetToDaily(message, filters.listingType, filters.maxPrice),
          };
        } catch (error) {
          aiFailed = true;
          this.warn('trích bộ lọc', error);
          // US-05: Gemini lỗi thì vẫn giữ tuổi, hình thức, ngân sách đọc được từ câu hỏi bằng luật,
          // để fallback không gợi ý món sai tuổi hoặc vượt ngân sách.
          filters = mergeExtractedFilters(
            filters,
            { ...extractFiltersByRules(message, filters.maxPrice) },
            slugs,
          );
          // DEF-UT-05: không đọc được tuổi, loại, hình thức hay giá thì trả MSG48, không gợi ý món mới nhất.
          if (!isNeedKnown(filters)) {
            return await this.finish(turn, 'fallback', REPLIES.aiUnavailable, filters);
          }
        }
      }

      // 4. Tìm trong MongoDB trước (mục 8.1), nới bộ lọc nếu cần (BR-07).
      const { toys, relaxation } = await this.searchWithRelaxation(filters, input.userId, categories);
      if (toys.length === 0) {
        // Không có món nào: trả lời mẫu, KHÔNG gọi Gemini lần hai.
        return aiFailed
          ? await this.finish(turn, 'fallback', `${REPLIES.aiBusy}\n${REPLIES.noResult}`, filters)
          : await this.finish(turn, 'no_result', REPLIES.noResult, filters);
      }
      if (aiFailed) return await this.fallback(turn, filters, toys, relaxation);

      // 5. Lần gọi 2: tư vấn trên tối đa 5 món đã tìm được.
      try {
        const advice = await this.callJsonWithRetry(
          turn,
          {
            systemInstruction: ADVISE_SYSTEM_PROMPT,
            prompt: buildAdvisePrompt({ message, filters, toys, relaxation }),
            responseJsonSchema: ADVISE_JSON_SCHEMA,
            maxOutputTokens: ADVISOR_LIMITS.adviseMaxOutputTokens,
          },
          'advise',
        );
        if (Array.isArray(advice.picks) && advice.picks.length === 0) {
          this.logger.warn('[ai-advisor] Gemini không chọn món nào, trả kết quả tìm kiếm thường.');
          return await this.fallback(turn, filters, toys, relaxation, REPLIES.noPick);
        }
        const picked = pickListedToys(advice.picks, toys, filters.maxPrice);
        if (picked.length === 0) throw new Error('AI không chọn món nào trong danh sách.');
        const intro =
          typeof advice.intro === 'string' && advice.intro.trim()
            ? truncate(advice.intro, INTRO_CHARS)
            : REPLIES.defaultIntro;
        return await this.finish(
          turn,
          'ai',
          this.composeReply(intro, filters, relaxation, picked),
          filters,
          picked,
        );
      } catch (error) {
        this.warn('tư vấn', error);
        return await this.fallback(turn, filters, toys, relaxation);
      }
    } finally {
      const remaining = (this.inFlightByUser.get(input.userId) ?? 1) - 1;
      if (remaining <= 0) this.inFlightByUser.delete(input.userId);
      else this.inFlightByUser.set(input.userId, remaining);
    }
  }

  private async searchWithRelaxation(
    filters: AdvisorFilters,
    userId: string,
    categories: readonly AdvisorCategory[],
  ): Promise<{ toys: AdvisorToyRecord[]; relaxation: AdvisorRelaxation }> {
    const query: AdvisorToyQuery = {
      ageYears: filters.ageYears,
      categoryId: categories.find((category) => category.slug === filters.category)?.id ?? null,
      listingType: filters.listingType === 'any' ? null : filters.listingType,
      maxPrice: filters.maxPrice,
      excludeOwnerId: userId,
      limit: ADVISOR_LIMITS.maxToys,
    };
    const exact = await this.deps.catalog.findActive(query);
    if (exact.length > 0) return { toys: exact, relaxation: 'none' };

    // DEF-ST-04: nới ngân sách tối đa +50% thay vì bỏ hẳn giới hạn giá; sau đó mới bỏ danh mục.
    const relaxedMaxPrice = query.maxPrice !== null ? Math.round(query.maxPrice * 1.5) : null;
    if (relaxedMaxPrice !== null) {
      const withinRelaxedPrice = await this.deps.catalog.findActive({
        ...query,
        maxPrice: relaxedMaxPrice,
      });
      if (withinRelaxedPrice.length > 0) {
        return { toys: withinRelaxedPrice, relaxation: 'price' };
      }
    }
    if (query.categoryId !== null) {
      const withoutCategory = await this.deps.catalog.findActive({
        ...query,
        categoryId: null,
      });
      if (withoutCategory.length > 0) {
        return { toys: withoutCategory, relaxation: 'category' };
      }
      if (relaxedMaxPrice !== null) {
        const relaxed = await this.deps.catalog.findActive({
          ...query,
          maxPrice: relaxedMaxPrice,
          categoryId: null,
        });
        if (relaxed.length > 0) {
          return { toys: relaxed, relaxation: 'price_and_category' };
        }
      }
    }
    return { toys: [], relaxation: 'none' };
  }

  private composeReply(
    intro: string,
    filters: AdvisorFilters,
    relaxation: AdvisorRelaxation,
    toys: readonly AdvisorToy[],
  ): string {
    const lines = [intro];
    const relaxed = RELAXATION_REPLIES[relaxation];
    if (relaxed) lines.push(relaxed);
    // BR-05: luôn nhắc khi bé dưới 3 tuổi, không phụ thuộc AI có nhớ hay không.
    if (filters.ageYears !== null && filters.ageYears < 3 && toys.length > 0) {
      lines.push(REPLIES.smallParts);
    }
    if (filters.area) {
      lines.push(
        `Mình chưa lọc được theo khu vực (${filters.area}), bạn trao đổi với chủ đồ chơi về địa điểm giao nhận nhé.`,
      );
    }
    return lines.join('\n');
  }

  /** US-05: Gemini lỗi, quá thời gian hoặc trả JSON hỏng: trả kết quả tìm kiếm thường. */
  private fallback(
    turn: TurnContext,
    filters: AdvisorFilters,
    records: readonly AdvisorToyRecord[],
    relaxation: AdvisorRelaxation,
    intro: string = REPLIES.aiBusy,
  ): Promise<ToyAdviceDTO> {
    const toys = records.map((toy) => toAdvisorToy(toy, fallbackReason(toy), filters.maxPrice));
    return this.finish(
      turn,
      'fallback',
      this.composeReply(intro, filters, relaxation, toys),
      filters,
      toys,
    );
  }

  private async callJson(
    turn: TurnContext,
    request: LlmJsonRequest,
    step: AdvisorStep,
  ): Promise<Record<string, unknown>> {
    let remainingMs: number | undefined;
    const { timeoutMs } = this.deps.settings;
    if (timeoutMs !== null) {
      const limitMs = Math.round(timeoutMs * STEP_DEADLINE_RATIO[step]);
      remainingMs = turn.startedAt + limitMs - Date.now();
      if (remainingMs <= 0) {
        throw new Error(`Gemini không phản hồi trong giới hạn ${limitMs} ms.`);
      }
    }
    turn.usage.calls += 1;
    const result = await this.deps.llm.generateJson(
      remainingMs !== undefined ? { ...request, timeoutMs: remainingMs } : request,
    );
    turn.usage.input += result.usage.input;
    turn.usage.output += result.usage.output;
    turn.usage.thoughts += result.usage.thoughts;
    return parseLlmJson(result);
  }

  /**
   * Nếu Gemini trả rỗng, bị cắt hoặc JSON hỏng thì thử lại đúng 1 lần với
   * suy nghĩ MINIMAL (để phần suy nghĩ không ăn hết maxOutputTokens). Lỗi mạng, timeout, 503
   * không thử lại: phải về fallback ngay. Lần thử lại vẫn nằm trong mốc dừng của bước đó.
   */
  private async callJsonWithRetry(
    turn: TurnContext,
    request: LlmJsonRequest,
    step: AdvisorStep,
  ): Promise<Record<string, unknown>> {
    try {
      return await this.callJson(turn, request, step);
    } catch (error) {
      if (!(error instanceof LlmOutputError)) throw error;
      this.logger.warn(`[ai-advisor] Gemini lỗi ở bước ${STEP_NAMES[step]}, thử lại 1 lần: ${error.message}`);
      return this.callJson(turn, { ...request, thinking: 'minimal' }, step);
    }
  }

  /** US-07: mỗi lượt hỏi đúng 1 bản ghi AiRequest; lỗi ghi log không làm hỏng câu trả lời. */
  private async finish(
    turn: TurnContext,
    source: AdvisorSource,
    reply: string,
    filters: AdvisorFilters,
    toys: AdvisorToy[] = [],
  ): Promise<ToyAdviceDTO> {
    try {
      await this.deps.usageLog.record({
        userId: turn.userId,
        status: source,
        prompt: turn.prompt,
        response: reply,
        tokenUsage: { ...turn.usage },
        latencyMs: Date.now() - turn.startedAt,
        modelName: turn.usage.calls > 0 ? this.deps.llm.modelName : undefined,
      });
    } catch (error) {
      this.logger.error('[ai-advisor] Không ghi được log AiRequest.', error);
    }
    return { advice: reply, listings: toys, filters, source };
  }

  private warn(step: string, error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    this.logger.warn(`[ai-advisor] Gemini lỗi ở bước ${step}, chuyển sang fallback: ${reason}`);
  }
}
