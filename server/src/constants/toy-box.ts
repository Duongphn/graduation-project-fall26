import { computeChildAge } from './child-profile.js';

/** Nguồn của một món trong Toy box: đơn mua đã hoàn tất hoặc yêu cầu nhận quà tặng đã hoàn tất. */
export const TOY_BOX_SOURCES = ['purchase', 'donation'] as const;
export type ToyBoxSource = (typeof TOY_BOX_SOURCES)[number];

/**
 * in_box: đang giữ; relisted: đã đăng lại (cho thuê / bán / quyên góp);
 * removed: người dùng bỏ khỏi Toy box (không còn giữ), không bao giờ được sync tạo lại.
 */
export const TOY_BOX_ITEM_STATUSES = ['in_box', 'relisted', 'removed'] as const;
export type ToyBoxItemStatus = (typeof TOY_BOX_ITEM_STATUSES)[number];

export const TOY_BOX_FILTERS = ['all', 'outgrown'] as const;
export type ToyBoxFilter = (typeof TOY_BOX_FILTERS)[number];

/** Nhóm "12+ tuổi" lưu maxAge 99: không có tuổi trần nên không bao giờ "chật tuổi". */
export const OPEN_ENDED_MAX_AGE = 99;

export interface ChildBirth {
  birthYear: number;
  birthMonth: number;
}

/**
 * Món đồ đã chật tuổi khi người dùng có ít nhất một hồ sơ trẻ và MỌI hồ sơ đều đã đủ
 * maxAge năm (tính theo tháng, giờ Việt Nam). Chưa có hồ sơ trẻ thì không biết tuổi: không nhắc.
 */
export function isOutgrown(maxAge: number, children: readonly ChildBirth[], now: Date): boolean {
  if (children.length === 0 || !Number.isFinite(maxAge) || maxAge >= OPEN_ENDED_MAX_AGE) {
    return false;
  }
  const limitMonths = maxAge * 12;
  return children.every(
    (child) => computeChildAge(child.birthYear, child.birthMonth, now).ageMonths >= limitMonths,
  );
}
