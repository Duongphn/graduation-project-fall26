// Khiếu nại của người thuê khi nhận đồ (UC17) và phản hồi của bên bị khiếu nại (UC18).

/** Lý do người thuê khiếu nại trong lúc thuê; chủ đồ khiếu nại qua quyết toán "Hư hỏng" (DAMAGED_ON_RETURN). */
export const renterComplaintReasons = [
  'DAMAGED_ON_RECEIPT',
  'MISSING_PARTS',
  'NOT_AS_DESCRIBED',
  'OTHER',
] as const;
export type RenterComplaintReason = (typeof renterComplaintReasons)[number];

/** Chủ đồ báo người thuê quá hạn mà không trả đồ (đơn IN_USE → DISPUTING) */
export const NOT_RETURNED_REASON = 'NOT_RETURNED';
export const NOT_RETURNED_DESCRIPTION_MIN = 5;
export const NOT_RETURNED_DESCRIPTION_MAX = 500;

/** Lý do bắt buộc người thuê liệt kê các bộ phận bị thiếu */
export const MISSING_PARTS_REASON: RenterComplaintReason = 'MISSING_PARTS';
/** Danh sách bộ phận bị thiếu: mỗi dòng một bộ phận */
export const MISSING_PARTS_MAX_ITEMS = 10;
export const MISSING_PART_MAX_LENGTH = 60;

export const COMPLAINT_DESCRIPTION_MIN = 10;
export const COMPLAINT_DESCRIPTION_MAX = 1000;
export const DISPUTE_RESPONSE_MIN = 10;
export const DISPUTE_RESPONSE_MAX = 1000;
