// System Settings (UC30). Shapes match server/src/validations/system-setting.validation.ts.

export type SettingGroup = 'RENTAL' | 'PURCHASE' | 'WALLET' | 'TRUST' | 'DONATION'

export type SettingUnit = 'PERCENT' | 'MULTIPLIER' | 'HOURS' | 'DAYS' | 'VND' | 'POINTS'

export interface AdminSetting {
  key: string
  group: SettingGroup
  groupLabel: string
  label: string
  description: string
  // Which transactions take a new value (GB-38).
  appliesTo: string
  unit: SettingUnit
  unitLabel: string
  // Allowed range and decimals, in the shown unit (percent for rates).
  min: number
  max: number
  decimals: number
  value: number
  defaultValue: number
  isDefault: boolean
  // Stored text that is not valid for the setting: the default is used instead.
  invalidStoredValue: string | null
  updatedAt: string | null
  updatedBy: { id: string; fullName: string | null } | null
}

export interface UpdateSettingInput {
  key: string
  value: number
  note?: string
}

export interface ResetSettingInput {
  key: string
  note?: string
}

/** Rental time limits (hours, may be below 1 on staging) and fees now in force */
export interface PublicRentalPolicy {
  ownerResponseHours: number
  paymentHours: number
  maxDays: number
  /** Hạn chủ đồ gửi hàng sau khi đơn được thanh toán */
  shipHours: number
  receiptAutoConfirmHours: number
  renterComplaintHours: number
  settlementHours: number
  /** Late fee per late day = daily rate × this multiplier */
  lateFeeMultiplier: number
  /** Fraction of the rental fee kept when the renter cancels a paid order before the start */
  cancelFeeRate: number
}

// GET /settings/public: values every user may see.
export interface PublicSettings {
  withdrawal: { minAmount: number; maxAmount: number }
  rental: PublicRentalPolicy
  /** Hoa hồng đơn mua, dạng phân số (server cũ có thể chưa trả) */
  purchase?: { commissionRate: number }
  /** UC24: số ngày mỗi bên được đánh giá sau khi đơn hoàn tất (server cũ có thể chưa trả) */
  reviewWindowDays?: number
}
