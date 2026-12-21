// Đọc bộ lọc cơ bản từ câu phụ huynh bằng luật, không gọi Gemini.
// Chỉ dùng khi bước trích bộ lọc bằng Gemini lỗi (US-05): fallback vẫn giữ tuổi, hình thức và
// ngân sách phụ huynh vừa nói thay vì gợi ý món bất kỳ. Trường nào không đọc chắc được thì bỏ qua
// (giữ bộ lọc lượt trước). Danh mục và khu vực để Gemini hiểu, luật không đoán.

import type { AdvisorListingType, AdvisorToyListingType } from '../types/ai-advisor.types.js';
import { normalizeVietnamese } from './ai-advisor.faq.js';

export interface RuleExtractedFilters {
  ageYears?: number;
  listingType?: AdvisorToyListingType;
  maxPrice?: number;
}

// "4 tuổi", "4t", "bé 18 tháng", "18 tháng tuổi", "18m", "bé 3 tuần tuổi" (tháng/tuần đổi ra số tuổi tròn năm).
const AGE_YEARS = /(\d{1,2})\s*(?:tuoi\b|t\b)/;
const AGE_MONTHS = /(?:\bbe\s*(\d{1,2})\s*(?:thang|m\b)|(\d{1,2})\s*(?:thang\s*tuoi|m\b))/;
const AGE_WEEKS = /(?:\bbe\s*(?:nha minh\s*)?(?:moi sinh\s*(?:duoc\s*)?)?(\d{1,2})\s*tuan|(\d{1,2})\s*tuan\s*tuoi)/;

// Số tiền có đơn vị chuẩn + tiếng lóng phổ biến ("150k", "1tr2", "1,5 triệu", "5 chục", "2 lít", "nửa củ", "1 củ rưỡi").
const SLANG_HALF_MILLION = /\bnua\s*cu\b/g;
const SLANG_CU_RUOI = /(\d+)\s*cu\s*ruoi\b/g;
const TR_SHORTHAND = /(\d+)\s*(?:tr|trieu)\s*(\d)\b/g;
const AMOUNT = /(\d+(?:[.,]\d+)*)\s*(k|nghin|ngan|tr|trieu|d|dong|vnd|chuc|lit|cu)\b/g;
// Số tiền không kèm đơn vị khi đứng sau từ khóa giá: "dưới 100000", "tầm 150.000".
const PLAIN_AMOUNT =
  /(?:\b(?:duoi|tam|khoang|gia|toi da|ngan sach)\s*|<=?\s*)(\d{1,3}(?:[.,]\d{3})+|\d{4,9})(?!\s*(?:tuoi|thang|nam|cm|kg|chi tiet))\b/g;
const UNIT_FACTOR: Record<string, number> = {
  k: 1_000,
  nghin: 1_000,
  ngan: 1_000,
  chuc: 10_000,
  lit: 100_000,
  tr: 1_000_000,
  trieu: 1_000_000,
  cu: 1_000_000,
  d: 1,
  dong: 1,
  vnd: 1,
};

const RENT = /\bthue\b|\bmuon\b(?=\s+(?:do|bo|xe|xep|lap))/;
// "mùa hè/đông/mưa..." cũng bỏ dấu thành "mua": loại các cụm này.
const SELL = /\bmua\b(?!\s*(?:he|dong|thu|xuan|mua|ve)\b)|\bdang ban\b|\bban lai\b/;

// Kỳ hạn thuê dùng để quy đổi tổng ngân sách thuê (theo tháng/tuần/N ngày) sang giá/ngày.
const EXPLICIT_PER_DAY = /(?:\b(?:1|mot)\s*ngay\b|\/\s*ngay\b|\bmoi ngay\b|\bper day\b|\ba day\b)/;

/** Đọc số ngày của kỳ hạn thuê từ câu đã bỏ dấu; trả null nếu là giá/ngày hoặc không nêu kỳ hạn. */
export const detectRentalPeriodDays = (normalizedText: string): number | null => {
  if (EXPLICIT_PER_DAY.test(normalizedText)) return null;
  // Loại bỏ cụm tuổi theo tháng/tuần ("bé 8 tháng", "18 tháng tuổi", "3 tuần tuổi") và mốc thời điểm ("cuối năm", "năm sau").
  const cleaned = normalizedText
    .replace(/\b(?:be|con|chau)(?:\s+\w+){0,3}\s+\d{1,2}\s*(?:thang|tuan)(?:\s*tuoi)?\b/g, ' ')
    .replace(/\b\d{1,2}\s*(?:thang|tuan)\s*tuoi\b/g, ' ')
    .replace(/\b(?:cuoi|dau|giua|sang|tet)\s+nam\b/g, ' ')
    .replace(/\bnam\s+(?:nay|sau|ngoai|toi|moi)\b/g, ' ');

  if (/\bnua\s*nam\b/.test(cleaned)) return 180;

  const yearMatch =
    /(?:(?:\b(?:tren|cho|trong|thue|khoang|tam)\s*|\/\s*)(\d+|mot)?\s*nam\b|\b(\d+|mot)\s*nam\b)/.exec(
      cleaned,
    );
  if (yearMatch) {
    const raw = yearMatch[1] ?? yearMatch[2];
    const count = !raw || raw === 'mot' ? 1 : Number(raw);
    if (Number.isInteger(count) && count >= 1 && count <= 5) return count * 365;
  }

  if (/\bnua\s*thang\b/.test(cleaned)) return 15;

  const monthMatch =
    /(?:(?:\b(?:tren|cho|trong|thue|khoang|tam)\s*|\/\s*)(\d+|mot)?\s*thang\b|\b(\d+|mot)\s*thang\b)/.exec(
      cleaned,
    );
  if (monthMatch) {
    const raw = monthMatch[1] ?? monthMatch[2];
    const count = !raw || raw === 'mot' ? 1 : Number(raw);
    if (Number.isInteger(count) && count >= 1 && count <= 12) return count * 30;
  }

  const weekMatch =
    /(?:(?:\b(?:tren|cho|trong|thue|khoang|tam)\s*|\/\s*)(\d+|mot)?\s*tuan\b|\b(\d+|mot)\s*tuan\b)/.exec(
      cleaned,
    );
  if (weekMatch) {
    const raw = weekMatch[1] ?? weekMatch[2];
    const count = !raw || raw === 'mot' ? 1 : Number(raw);
    if (Number.isInteger(count) && count >= 1 && count <= 12) return count * 7;
  }

  const daysMatch = /(?:(?:\b(?:thue|cho|trong|tren)\s*|\/\s*)(\d{1,2})\s*ngay\b|\b(\d{1,2})\s*ngay\b)/.exec(
    cleaned,
  );
  if (daysMatch) {
    const count = Number(daysMatch[1] ?? daysMatch[2]);
    if (Number.isInteger(count) && count >= 2 && count <= 90) return count;
  }

  return null;
};

const parseAge = (text: string): number | undefined => {
  const years = AGE_YEARS.exec(text);
  if (years) return Number(years[1]);
  const months = AGE_MONTHS.exec(text);
  const monthVal = months?.[1] ?? months?.[2];
  if (monthVal !== undefined) return Math.floor(Number(monthVal) / 12);
  if (AGE_WEEKS.test(text)) return 0;
  return undefined;
};

const toNumber = (raw: string, unit: string): number => {
  const factor = UNIT_FACTOR[unit] ?? 1;
  // Với đơn vị đồng, dấu chấm/phẩy là phân cách hàng nghìn; với k/triệu/lóng là phần thập phân.
  const value = factor === 1 ? Number(raw.replace(/[.,]/g, '')) : Number(raw.replace(',', '.'));
  return Math.round(value * factor);
};

interface ParsedPriceMatch {
  amount: number;
  index: number;
  endIndex: number;
}

/** Đọc các mốc số tiền (bỏ qua tiền cọc). Nếu có khoảng "200k đến 500k" lấy cận trên; nếu có nhiều mốc ưu tiên mốc gắn với "thuê/dưới/tối đa/ngân sách". */
const parseRawMaxPrice = (text: string): number | undefined => {
  const isDepositClause = (index: number) => {
    const clauseStart = Math.max(text.lastIndexOf(',', index), text.lastIndexOf('.', index - 1));
    const before = text.slice(Math.max(clauseStart + 1, index - 20), index);
    return /\bcoc\b/.test(before);
  };

  const candidates: ParsedPriceMatch[] = [];
  for (const match of text.matchAll(SLANG_HALF_MILLION)) {
    if (isDepositClause(match.index)) continue;
    candidates.push({ amount: 500_000, index: match.index, endIndex: match.index + match[0].length });
  }
  for (const match of text.matchAll(SLANG_CU_RUOI)) {
    if (isDepositClause(match.index)) continue;
    candidates.push({
      amount: Math.round((Number(match[1]) + 0.5) * 1_000_000),
      index: match.index,
      endIndex: match.index + match[0].length,
    });
  }
  for (const match of text.matchAll(TR_SHORTHAND)) {
    if (isDepositClause(match.index)) continue;
    candidates.push({
      amount: Number(match[1]) * 1_000_000 + Number(match[2]) * 100_000,
      index: match.index,
      endIndex: match.index + match[0].length,
    });
  }
  for (const match of text.matchAll(AMOUNT)) {
    if (isDepositClause(match.index)) continue;
    // Bỏ qua nếu nằm trùng với cụm "1tr2" hoặc "1 củ rưỡi" đã bắt ở trên.
    if (candidates.some((c) => match.index >= c.index && match.index < c.endIndex)) continue;
    const amount = toNumber(match[1] ?? '', match[2] ?? '');
    if (Number.isFinite(amount) && amount > 0) {
      candidates.push({ amount, index: match.index, endIndex: match.index + match[0].length });
    }
  }
  for (const match of text.matchAll(PLAIN_AMOUNT)) {
    if (isDepositClause(match.index)) continue;
    if (candidates.some((c) => match.index >= c.index && match.index < c.endIndex)) continue;
    const amount = Number((match[1] ?? '').replace(/[.,]/g, ''));
    if (Number.isFinite(amount) && amount >= 1000) {
      candidates.push({
        amount: Math.round(amount),
        index: match.index,
        endIndex: match.index + match[0].length,
      });
    }
  }

  if (candidates.length === 0) return undefined;
  candidates.sort((a, b) => a.index - b.index);
  if (candidates.length === 1) return candidates[0]!.amount;

  // Nếu là khoảng giá ("200k đến 500k", "200k - 500k"), lấy cận trên làm maxPrice.
  for (let i = 0; i < candidates.length - 1; i++) {
    const between = text.slice(candidates[i]!.endIndex, candidates[i + 1]!.index);
    if (/^\s*(?:den|toi|-|–)\s*$/.test(between)) {
      return candidates[i + 1]!.amount;
    }
  }
  // Nếu có nhiều số tiền khác nhau (vd "mua mới 1 triệu, thuê dưới 40k/ngày"), ưu tiên số gắn với từ khóa thuê/giới hạn.
  const prioritized = candidates.find((c) => {
    const before = text.slice(Math.max(0, c.index - 24), c.index);
    return /\b(thue|duoi|toi da|ngan sach|tam)\b|<=?/.test(before);
  });
  return prioritized?.amount ?? candidates[0]!.amount;
};

/**
 * Quy đổi ngân sách thuê theo kỳ hạn (tuần/tháng/N ngày) về trần giá/ngày (VND/ngày).
 * Nếu AI đã tự chia rồi (maxPrice nhỏ hơn rõ rệt so với tổng ngân sách kỳ hạn) thì giữ nguyên,
 * tuyệt đối không chia 2 lần.
 */
export const normalizeRentBudgetToDaily = (
  message: string,
  listingType: AdvisorListingType,
  maxPrice: number | null,
): number | null => {
  if (listingType !== 'rent' || maxPrice === null || maxPrice <= 0) return maxPrice;
  const text = normalizeVietnamese(message);
  const days = detectRentalPeriodDays(text);
  if (days === null || days < 2) return maxPrice;
  const rawTotal = parseRawMaxPrice(text);
  // Chỉ chia khi maxPrice đang xấp xỉ tổng tiền cả kỳ hạn (tức AI chưa chia theo ngày).
  if (rawTotal !== undefined && maxPrice >= rawTotal * 0.9) {
    return Math.max(1_000, Math.floor(maxPrice / days));
  }
  return maxPrice;
};

const parseListingType = (text: string): AdvisorToyListingType | undefined => {
  const rent = RENT.test(text);
  const sell = SELL.test(text);
  if (rent === sell) return undefined;
  return rent ? 'rent' : 'sell';
};

/** Tuổi, hình thức, giá tối đa đọc được từ câu hỏi; trường không đọc được thì không có trong kết quả. */
export const extractFiltersByRules = (
  message: string,
  currentMaxPrice?: number | null,
): RuleExtractedFilters => {
  const text = normalizeVietnamese(message);
  const result: RuleExtractedFilters = {};
  const ageYears = parseAge(text);
  if (ageYears !== undefined) result.ageYears = ageYears;
  const listingType = parseListingType(text);
  if (listingType) result.listingType = listingType;
  const rawMaxPrice = parseRawMaxPrice(text);
  if (rawMaxPrice !== undefined) {
    const days = listingType === 'rent' ? detectRentalPeriodDays(text) : null;
    result.maxPrice =
      days !== null && days >= 2 ? Math.max(1_000, Math.floor(rawMaxPrice / days)) : rawMaxPrice;
  } else if (currentMaxPrice && currentMaxPrice > 0 && /\bre hon\b/.test(text)) {
    result.maxPrice = Math.max(1_000, Math.round(currentMaxPrice * 0.7));
  }
  return result;
};
