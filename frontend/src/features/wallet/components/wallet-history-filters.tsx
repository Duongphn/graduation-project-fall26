import { useId, useState } from 'react'

import {
  walletTransactionDirections,
  walletTransactionTypes,
  type WalletTransactionDirection,
  type WalletTransactionType,
} from '../wallet-api'
import { WALLET_DIRECTION_LABELS, WALLET_TYPE_LABELS } from '../wallet-display'
import { isDateRangeValid } from '../wallet-queries'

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

export const DATE_RANGE_ERROR = 'Từ ngày không được sau Đến ngày.'

interface DateRangeProps {
  from: string | undefined
  to: string | undefined
  onChange: (from: string | undefined, to: string | undefined) => void
}

/**
 * Hai ô ngày "Từ ngày / Đến ngày" (BUG-06). Giữ giá trị đang gõ; chỉ báo lên khi khoảng hợp lệ
 * (từ ≤ đến), ngược lại hiện lỗi dưới ô và giữ nguyên bộ lọc đang áp dụng.
 */
function DateRange({ from, to, onChange }: DateRangeProps) {
  const id = useId()
  const [draft, setDraft] = useState({ from: from ?? '', to: to ?? '' })
  const [error, setError] = useState<string>()

  const update = (next: { from: string; to: string }) => {
    setDraft(next)
    const nextFrom = next.from || undefined
    const nextTo = next.to || undefined
    if (!isDateRangeValid(nextFrom, nextTo)) {
      setError(DATE_RANGE_ERROR)
      return
    }
    setError(undefined)
    if (nextFrom !== from || nextTo !== to) onChange(nextFrom, nextTo)
  }

  const input =
    'h-9 rounded-full border bg-white px-4 text-sm text-tf-ink focus:border-tf-primary focus:outline-none'
  const border = error ? 'border-red-500' : 'border-tf-surface'

  return (
    <div role="group" aria-label="Khoảng ngày" className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={`${id}-from`} className="text-sm font-semibold text-tf-ink-muted">
          Từ ngày
        </label>
        <input
          id={`${id}-from`}
          type="date"
          value={draft.from}
          max={draft.to || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`${input} ${border}`}
          onChange={(event) => update({ ...draft, from: event.target.value })}
        />
        <label htmlFor={`${id}-to`} className="text-sm font-semibold text-tf-ink-muted">
          Đến ngày
        </label>
        <input
          id={`${id}-to`}
          type="date"
          value={draft.to}
          min={draft.from || undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`${input} ${border}`}
          onChange={(event) => update({ ...draft, to: event.target.value })}
        />
        {(from || to) && (
          <button
            type="button"
            className="inline-flex h-9 items-center rounded-full px-3 text-sm font-semibold text-tf-primary hover:underline"
            onClick={() => update({ from: '', to: '' })}
          >
            Bỏ chọn ngày
          </button>
        )}
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-tf-error">
          {error}
        </p>
      )}
    </div>
  )
}

interface WalletHistoryFiltersProps {
  type: WalletTransactionType | undefined
  direction: WalletTransactionDirection | undefined
  onTypeChange: (type: WalletTransactionType | undefined) => void
  onDirectionChange: (direction: WalletTransactionDirection | undefined) => void
  from?: string | undefined
  to?: string | undefined
  onDateRangeChange?: (from: string | undefined, to: string | undefined) => void
}

/** Lọc lịch sử theo loại giao dịch, chiều tiền (vào / ra) và khoảng ngày */
export function WalletHistoryFilters({
  type,
  direction,
  onTypeChange,
  onDirectionChange,
  from,
  to,
  onDateRangeChange,
}: WalletHistoryFiltersProps) {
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
      {/* key: URL đổi (Back, link khác) thì ô ngày hiện lại đúng bộ lọc đang áp dụng */}
      {onDateRangeChange && (
        <DateRange key={`${from ?? ''}|${to ?? ''}`} from={from} to={to} onChange={onDateRangeChange} />
      )}
    </div>
  )
}
