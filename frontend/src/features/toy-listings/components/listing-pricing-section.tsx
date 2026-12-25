import { Banknote, Lock } from 'lucide-react'
import { Controller, useFormContext, useWatch } from 'react-hook-form'
import { usePublicSettings } from '../../system-settings/hooks'
import { formatPercent } from '../../toy-catalog/rental-policy-format'
import { formatVnd } from '../format-vnd'
import { FieldError, MoneyInput, RequiredMark, SectionTitle } from './listing-form-primitives'
import type { ListingType } from '../toy-listing-api'
import { PRICE_RULES, type ListingFormValues } from '../toy-listing-schema'

/**
 * Số tiền thực nhận khi bán (R03 III.3.1.2 (13)): giá bán trừ hoa hồng Admin đang đặt ở UC30, làm tròn
 * như server (purchase-order.service). Chưa đọc được mức hoa hồng thì nói rõ, không đoán số.
 */
function SaleNetAmount({ price }: { price: number | undefined }) {
  const settings = usePublicSettings()
  const rate = settings.data?.purchase?.commissionRate
  if (rate === undefined) {
    return (
      <p className="tf-caption">
        {settings.isLoading ? 'Đang tải mức hoa hồng…' : 'Chưa tải được mức hoa hồng nên chưa tính được số tiền bạn thực nhận.'}
      </p>
    )
  }
  const { min, max } = PRICE_RULES.sell
  const validPrice = price !== undefined && price >= min && price <= max
  const commission = validPrice ? Math.round(price * rate) : 0
  return (
    <div className="sale-net" aria-live="polite">
      <p className="sale-net__row">
        <span>Bạn thực nhận</span>
        <strong>{validPrice ? formatVnd(price - commission) : '—'}</strong>
      </p>
      <p className="tf-caption">
        {validPrice
          ? `Đã trừ hoa hồng ${formatPercent(rate)} (${formatVnd(commission)}).`
          : `Hoa hồng ${formatPercent(rate)} trên giá bán. Nhập giá để xem số tiền thực nhận.`}{' '}
        Chỉ thu khi đơn hoàn tất, đơn bị huỷ không mất phí.
      </p>
    </div>
  )
}

/** `typeLocked`: tin đã được duyệt không đổi được loại tin (GB-09) */
export function ListingPricingSection({ typeLocked = false }: { typeLocked?: boolean }) {
  const {
    control,
    setValue,
    formState: { errors },
  } = useFormContext<ListingFormValues>()
  const listingType = useWatch({ control, name: 'listingType' })
  const price = useWatch({ control, name: 'priceOrRate' })
  const isRent = listingType === 'rent'

  const switchType = (next: ListingType) => setValue('listingType', next, { shouldDirty: true, shouldValidate: true })

  return (
    <section className="tf-card tf-card--side">
      <div className="pricing-head">
        <SectionTitle size="sm" icon={<Banknote aria-hidden />}>
          Giá & Cọc
        </SectionTitle>
        <div className="tf-segmented" role="group" aria-label="Loại tin">
          <button type="button" aria-pressed={isRent} className={isRent ? 'is-active' : ''} disabled={typeLocked} onClick={() => switchType('rent')}>
            Thuê
          </button>
          <button type="button" aria-pressed={!isRent} className={!isRent ? 'is-active' : ''} disabled={typeLocked} onClick={() => switchType('sell')}>
            Bán lại
          </button>
        </div>
      </div>

      <div className="tf-field">
        <label htmlFor="priceOrRate" className="tf-label">
          {isRent ? 'Giá thuê theo ngày' : 'Giá bán mong muốn'}
          <RequiredMark />
        </label>
        <Controller
          control={control}
          name="priceOrRate"
          render={({ field }) => (
            <MoneyInput
              id="priceOrRate"
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              unit={isRent ? 'VND / ngày' : 'VND'}
              tone={isRent ? 'primary' : 'tertiary'}
              invalid={!!errors.priceOrRate}
            />
          )}
        />
        <FieldError id="priceOrRate-error" message={errors.priceOrRate?.message} />
        {!isRent && <SaleNetAmount price={price} />}
      </div>

      {isRent ? (
        <div className="tf-field">
          <label htmlFor="depositPrice" className="tf-label">
            Tiền cọc bảo chứng
            <RequiredMark />
          </label>
          <Controller
            control={control}
            name="depositPrice"
            render={({ field }) => (
              <MoneyInput
                id="depositPrice"
                value={field.value}
                onChange={field.onChange}
                onBlur={field.onBlur}
                unit="VND"
                invalid={!!errors.depositPrice}
              />
            )}
          />
          <FieldError id="depositPrice-error" message={errors.depositPrice?.message} />
        </div>
      ) : (
        // Backend luôn lưu quantity = 1 cho tin bán lại
        <div className="tf-field">
          <span className="tf-label">Số lượng sẵn có</span>
          <div className="tf-affix-input">
            <input type="text" disabled value="1 (Cố định)" className="tf-input tf-input--locked" aria-label="Số lượng sẵn có" />
            <Lock aria-hidden className="tf-affix-input__icon" />
          </div>
        </div>
      )}
    </section>
  )
}
