// Đọc bộ lọc cơ bản từ câu phụ huynh bằng luật, không gọi Gemini.
// Chỉ dùng khi bước trích bộ lọc bằng Gemini lỗi (US-05): fallback vẫn giữ tuổi, hình thức và
// ngân sách phụ huynh vừa nói thay vì gợi ý món bất kỳ. Trường nào không đọc chắc được thì bỏ qua
// (giữ bộ lọc lượt trước). Danh mục và khu vực để Gemini hiểu, luật không đoán.

import type { AdvisorToyListingType } from '../types/ai-advisor.types.js';
import { normalizeVietnamese } from './ai-advisor.faq.js';

export interface RuleExtractedFilters {
  ageYears?: number;
  listingType?: AdvisorToyListingType;
  maxPrice?: number;
}

// "4 tuổi", "bé 18 tháng", "18 tháng tuổi" (tháng đổi ra số tuổi tròn năm).
const AGE_YEARS = /(\d{1,2})\s*tuoi/;
const AGE_MONTHS = /(?:\bbe\s*(\d{1,2})\s*thang|(\d{1,2})\s*thang\s*tuoi)/;

// Số tiền: "150k", "150 nghìn", "1tr", "1,5 triệu", "150.000đ", "150000 vnd".
const AMOUNT = /(\d+(?:[.,]\d+)*)\s*(k|nghin|ngan|tr|trieu|d|dong|vnd)\b/g;
const UNIT_FACTOR: Record<string, number> = {
  k: 1_000,
  nghin: 1_000,
  ngan: 1_000,
  tr: 1_000_000,
  trieu: 1_000_000,
  d: 1,
  dong: 1,
  vnd: 1,
};

const RENT = /\bthue\b/;
// "mùa hè/đông..." cũng bỏ dấu thành "mua": loại các cụm này.
const SELL = /\bmua\b(?!\s*(?:he|dong|thu|xuan|mua|ve)\b)|\bdang ban\b|\bban lai\b/;

const parseAge = (text: string): number | undefined => {
  const years = AGE_YEARS.exec(text);
  if (years) return Number(years[1]);
  const months = AGE_MONTHS.exec(text);
  const value = months?.[1] ?? months?.[2];
  return value === undefined ? undefined : Math.floor(Number(value) / 12);
};

const toNumber = (raw: string, unit: string): number => {
  const factor = UNIT_FACTOR[unit] ?? 1;
  // Với đơn vị đồng, dấu chấm/phẩy là phân cách hàng nghìn; với k/triệu là phần thập phân.
  const value = factor === 1 ? Number(raw.replace(/[.,]/g, '')) : Number(raw.replace(',', '.'));
  return Math.round(value * factor);
};

/** Số tiền đầu tiên không nói về tiền cọc ("cọc dưới 200k" không phải giá thuê/giá bán). */
const parseMaxPrice = (text: string): number | undefined => {
  for (const match of text.matchAll(AMOUNT)) {
    const clauseStart = Math.max(text.lastIndexOf(',', match.index), text.lastIndexOf('.', match.index - 1));
    const before = text.slice(Math.max(clauseStart + 1, match.index - 20), match.index);
    if (/\bcoc\b/.test(before)) continue;
    const amount = toNumber(match[1] ?? '', match[2] ?? '');
    if (Number.isFinite(amount) && amount > 0) return amount;
  }
  return undefined;
};

const parseListingType = (text: string): AdvisorToyListingType | undefined => {
  const rent = RENT.test(text);
  const sell = SELL.test(text);
  if (rent === sell) return undefined;
  return rent ? 'rent' : 'sell';
};

/** Tuổi, hình thức, giá tối đa đọc được từ câu hỏi; trường không đọc được thì không có trong kết quả. */
export const extractFiltersByRules = (message: string): RuleExtractedFilters => {
  const text = normalizeVietnamese(message);
  const result: RuleExtractedFilters = {};
  const ageYears = parseAge(text);
  if (ageYears !== undefined) result.ageYears = ageYears;
  const listingType = parseListingType(text);
  if (listingType) result.listingType = listingType;
  const maxPrice = parseMaxPrice(text);
  if (maxPrice !== undefined) result.maxPrice = maxPrice;
  return result;
};
