export const voucherStatuses = ['active', 'used_up', 'disabled'] as const;
export type VoucherStatus = (typeof voucherStatuses)[number];

export const voucherDiscountTypes = ['percentage', 'fixed'] as const;
export type VoucherDiscountType = (typeof voucherDiscountTypes)[number];
