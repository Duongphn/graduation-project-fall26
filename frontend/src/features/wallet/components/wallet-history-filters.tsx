import { useId, useState } from 'react'
import {
  walletTransactionDirections,
  walletTransactionTypes,
  type WalletTransactionDirection,
  type WalletTransactionType,
} from '../wallet-api'
import { WALLET_DIRECTION_LABELS, WALLET_TYPE_LABELS } from '../wallet-display'

interface ChipGroupProps<T extends string> {
  label: string
  options: readonly T[]
  labels: Record<T, string>
  value: T | undefined
  onChange: (value: T | undefined) => void
}

function ChipGroup<T extends string>({ label, options, labels, value, onChange }: ChipGroupProps<T>) {
  const chip = (active: boolean) =>
    `inline-flex h-9 items-center rounded-full border px-4 text-sm font-semibold transition-colors ${
      active
        ? 'border-tf-primary bg-tf-primary text-white'
        : 'border-tf-surface bg-white text-tf-ink-muted hover:border-tf-primary hover:text-tf-primary'
    }`

  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      <button type="button" aria-pressed={value === undefined} className={chip(value === undefined)} onClick={() => onChange(undefined)}>
        Tất cả
      </button>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          className={chip(value === option)}
          onClick={() => onChange(option)}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  )
}

interface WalletHistoryFiltersProps {
  type: WalletTransactionType | undefined
  direction: WalletTransactionDirection | undefined
  startDate?: string
  endDate?: string
  onTypeChange: (type: WalletTransactionType | undefined) => void
  onDirectionChange: (direction: WalletTransactionDirection | undefined) => void
  onDateRangeChange?: (range: { startDate?: string; endDate?: string }) => void
}

const DATE_INPUT =
  'h-9 rounded-lg border border-tf-surface bg-white px-3 text-sm text-tf-ink focus:border-tf-primary focus:outline-none'

/** Lọc lịch sử theo loại giao dịch, chiều tiền (vào / ra) và khoảng ngày */
export function WalletHistoryFilters({
  type,
  direction,
  startDate,
  endDate,
  onTypeChange,
  onDirectionChange,
  onDateRangeChange,
}: WalletHistoryFiltersProps) {
  const startId = useId()
  const endId = useId()
  const [dateError, setDateError] = useState<string | null>(null)

  const handleDateChange = (nextStart: string | undefined, nextEnd: string | undefined) => {
    if (nextStart && nextEnd && nextStart > nextEnd) {
      setDateError('Ngày bắt đầu không được sau ngày kết thúc.')
      return
    }
    setDateError(null)
    onDateRangeChange?.({
      ...(nextStart ? { startDate: nextStart } : {}),
      ...(nextEnd ? { endDate: nextEnd } : {}),
    })
  }

  return (
    <div className="flex flex-col gap-3">
      <ChipGroup
        label="Loại giao dịch"
        options={walletTransactionTypes}
        labels={WALLET_TYPE_LABELS}
        value={type}
        onChange={onTypeChange}
      />
      <ChipGroup
        label="Tiền vào hoặc tiền ra"
        options={walletTransactionDirections}
        labels={WALLET_DIRECTION_LABELS}
        value={direction}
        onChange={onDirectionChange}
      />
      {onDateRangeChange && (
        <div className="flex flex-col gap-1.5">
          <div role="group" aria-label="Khoảng ngày" className="flex flex-wrap items-end gap-3">
            <label htmlFor={startId} className="flex flex-col gap-1 text-xs font-medium text-tf-ink-muted">
              Từ ngày
              <input
                id={startId}
                type="date"
                value={startDate ?? ''}
                max={endDate ?? undefined}
                onChange={(event) => handleDateChange(event.target.value || undefined, endDate)}
                className={DATE_INPUT}
              />
            </label>
            <label htmlFor={endId} className="flex flex-col gap-1 text-xs font-medium text-tf-ink-muted">
              Đến ngày
              <input
                id={endId}
                type="date"
                value={endDate ?? ''}
                min={startDate ?? undefined}
                onChange={(event) => handleDateChange(startDate, event.target.value || undefined)}
                className={DATE_INPUT}
              />
            </label>
            {(startDate || endDate || dateError) && (
              <button
                type="button"
                onClick={() => handleDateChange(undefined, undefined)}
                className="inline-flex h-9 items-center rounded-lg border border-tf-surface bg-white px-3 text-xs font-semibold text-tf-ink-muted hover:border-tf-primary hover:text-tf-primary"
              >
                Xóa lọc ngày
              </button>
            )}
          </div>
          {dateError && (
            <p role="alert" className="text-xs font-medium text-red-600">
              {dateError}
            </p>
          )}
        </div>
      )}
    </div>
  )
}
