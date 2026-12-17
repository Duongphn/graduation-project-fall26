import { normalizeSearchText } from '../utils/text.js';

/** Kết quả kiểm tra của một lần bàn giao, như lưu trên đơn (GB-41) */
export interface RecordedHandoverCheck {
  complete: boolean;
  missingNote?: string | undefined;
  missingParts?: string[] | undefined;
}

/** Một lần bàn giao trước đó của cùng đơn: tên bước (hiện trong lỗi) và câu trả lời, nếu có */
export interface EarlierHandover {
  step: string;
  check?: RecordedHandoverCheck | null | undefined;
}

/** Các từ của chuỗi, không dấu, chữ thường, bỏ dấu câu: "Bánh xe (trước)!" → ["banh", "xe", "truoc"] */
const words = (text: string): string[] =>
  normalizeSearchText(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

/**
 * `text` nhắc tới bộ phận `part` khi các từ của `part` xuất hiện liền nhau, nguyên từ, trong `text`
 * (không phân biệt dấu, hoa thường, dấu câu): "Thiếu 1 BÁNH XE trước" nhắc tới "bánh xe", nhưng
 * "xe" không khớp với "xeng" và "bánh xe" không khớp với "xe bánh".
 */
export function mentionsPart(text: string, part: string): boolean {
  const needle = words(part);
  if (needle.length === 0) return false;
  const haystack = words(text);
  for (let start = 0; start + needle.length <= haystack.length; start++) {
    if (needle.every((word, offset) => haystack[start + offset] === word)) return true;
  }
  return false;
}

/**
 * GB-42: một bộ phận chỉ được báo thiếu khi lần bàn giao trước đã xác nhận "Đủ như mô tả", hoặc ghi chú
 * thiếu của nó không nhắc tới bộ phận đó. Trả về bộ phận đầu tiên đã được ghi thiếu ở một lần bàn giao
 * trước (ghi chú hoặc danh sách bộ phận của lần đó), cùng tên bước; null khi mọi bộ phận đều báo được.
 * Lần bàn giao không có câu trả lời (client cũ) hoặc trả lời "Đủ như mô tả" không chặn gì.
 */
export function findPartAlreadyReportedMissing(
  parts: readonly string[],
  earlier: readonly EarlierHandover[],
): { part: string; step: string } | null {
  for (const part of parts) {
    for (const { step, check } of earlier) {
      if (!check || check.complete) continue;
      const texts = [check.missingNote ?? '', ...(check.missingParts ?? [])];
      if (texts.some((text) => mentionsPart(text, part))) return { part, step };
    }
  }
  return null;
}

/** Lời từ chối (400 PART_ALREADY_REPORTED_MISSING) nêu tên bộ phận và lần bàn giao đã ghi thiếu */
export const partAlreadyReportedMessage = ({ part, step }: { part: string; step: string }): string =>
  `Không thể báo thiếu "${part}": bộ phận này đã được ghi thiếu ${step}. Chỉ báo thiếu được bộ phận chưa được ghi thiếu ở lần bàn giao trước.`;
