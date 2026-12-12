export const resaleOrderStatuses = [
  'PENDING',
  'PAID',
  'SHIPPING',
  'DELIVERED',
  'COMPLETED',
  'CANCELLED',
  'DISPUTING',
] as const;

export type ResaleOrderStatus = (typeof resaleOrderStatuses)[number];
