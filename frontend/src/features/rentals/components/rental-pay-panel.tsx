import { useQuery } from '@tanstack/react-query'
import { App } from 'antd'
import { Check, Clock, Plus, RefreshCw, ShieldCheck, TicketPercent, Wallet, X } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { PATHS } from '../../../routes/paths'
import { formatVnd } from '../../toy-listings/format-vnd'
import {
  myWalletQuery,
  rentalVoucherOptionsQuery,
  useRentalPayment,
  useRentalVoucherPreview,
  type InsufficientBalance,
  type RentalOrderDetail,
  type RentalVoucherOption,
  type RentalVoucherPreview,
} from '../rental-orders-api'
import { suggestedTopupAmount, walletTopupLink } from '../../wallet/topup-session'
import { formatDateTime } from '../rental-display'
import { inVietnam } from '../../../utils/dayjs'

/** Số voucher hiện sẵn; phần còn lại mở bằng "Xem thêm" */
const VISIBLE_VOUCHER_OPTIONS = 3

const voucherOptionMeta = (option: RentalVoucherOption) =>
  [
    option.discountType === 'percentage'
      ? `${option.discountValue}%${option.maxDiscount ? `, tối đa ${formatVnd(option.maxDiscount)}` : ''}`
      : null,
    `còn ${option.remaining} lượt`,
    `HSD ${inVietnam(option.validTo).format('DD/MM/YYYY')}`,
  ]
    .filter(Boolean)
    .join(' · ')

interface RentalPayPanelProps {
  order: RentalOrderDetail
  /** "còn 5 giờ 12 phút" tới hạn thanh toán */
  remaining: string
}

/**
 * Người thuê trả tiền thuê + cọc bằng ví ToyFlow vào ký quỹ (UC08), có thể nhập voucher (UC09).
 * So số dư với số cần trả ngay trên khung; thiếu tiền thì chỉ rõ còn thiếu bao nhiêu và cách nạp.
 * Voucher chỉ giảm tiền thuê, tiền cọc giữ nguyên; lượt voucher chỉ bị trừ khi thanh toán thành công.
 */
export function RentalPayPanel({ order, remaining }: RentalPayPanelProps) {
  const { modal } = App.useApp()
  const { pathname } = useLocation()
  const wallet = useQuery(myWalletQuery)
  // Số thiếu do server báo khi bấm thanh toán (số dư có thể đổi sau lần tải ví gần nhất)
  const [serverShortfall, setServerShortfall] = useState<InsufficientBalance | null>(null)
  // Voucher đã kiểm tra hợp lệ (xem trước); gửi kèm khi bấm thanh toán
  const [voucherInput, setVoucherInput] = useState('')
  const [applied, setApplied] = useState<RentalVoucherPreview | null>(null)
  const [voucherError, setVoucherError] = useState<string | null>(null)
  const voucherInputId = useId()
  const voucherErrorId = useId()
  const preview = useRentalVoucherPreview(order.id, (error) => setVoucherError(error.message))
  // Voucher có sẵn để chọn; lỗi tải thì vẫn nhập mã tay được nên không báo
  const voucherOptions = useQuery(rentalVoucherOptionsQuery(order.id))
  const [showAllVouchers, setShowAllVouchers] = useState(false)
  const pay = useRentalPayment(order.id, setServerShortfall, (error) => {
    // Voucher vừa hết lượt hoặc hết hạn giữa lúc xem trước và lúc trả: bỏ mã, báo dưới ô nhập
    setApplied(null)
    setVoucherError(error.message)
  })

  const checkVoucher = (code: string) => {
    setVoucherError(null)
    preview.mutate(code, {
      onSuccess: (data) => {
        setApplied(data)
        setServerShortfall(null)
      },
    })
  }

  const applyVoucher = (event: FormEvent) => {
    event.preventDefault()
    const code = voucherInput.trim()
    if (!code) {
      setVoucherError('Nhập mã hoặc chọn một voucher bên dưới.')
      return
    }
    checkVoucher(code)
  }

  const chooseVoucher = (code: string) => {
    setVoucherInput(code)
    checkVoucher(code)
  }

  const options = voucherOptions.data ?? []
  const visibleOptions = showAllVouchers ? options : options.slice(0, VISIBLE_VOUCHER_OPTIONS)

  const removeVoucher = () => {
    setApplied(null)
    setVoucherInput('')
    setVoucherError(null)
    setServerShortfall(null)
  }

  const total = applied?.totalPayable ?? order.pricing.totalPayable
  const balance = serverShortfall?.balance ?? wallet.data?.balance
  const shortfall = serverShortfall?.shortfall ?? (balance !== undefined ? Math.max(0, total - balance) : 0)
  const enough = balance !== undefined && shortfall === 0

  const confirmPay = () => {
    modal.confirm({
      title: `Thanh toán ${formatVnd(total)} từ ví ToyFlow?`,
      content:
        'Tiền thuê và tiền cọc được chuyển vào ví ký quỹ. Chủ đồ chỉ nhận tiền thuê sau khi bạn trả đồ; tiền cọc được hoàn lại nếu đồ chơi còn tốt.',
      okText: 'Thanh toán',
      cancelText: 'Để sau',
      onOk: () => {
        setServerShortfall(null)
        pay.mutate(applied?.code)
      },
    })
  }

  return (
    <section className="rental-pay" aria-labelledby="pay-title">
      <p className="rental-decision__due">
        <Clock aria-hidden />
        Hạn thanh toán {order.timer ? formatDateTime(order.timer.dueAt) : ''} · <strong>{remaining}</strong>
      </p>
      <h2 id="pay-title" className="rental-decision__title">
        Chủ đồ đã chấp nhận. Thanh toán để giữ món đồ
      </h2>

      <dl className="rental-pay__ledger" aria-busy={wallet.isFetching}>
        <div>
          <dt>
            <Wallet aria-hidden /> Số dư ví
          </dt>
          <dd>
            {wallet.isError && !serverShortfall ? (
              <button type="button" className="rental-pay__retry" onClick={() => void wallet.refetch()}>
                Không tải được, thử lại
              </button>
            ) : balance === undefined ? (
              <span className="rental-skeleton-text rental-pay__skeleton" aria-hidden="true" />
            ) : (
              formatVnd(balance)
            )}
          </dd>
        </div>
        {applied && (
          <>
            <div>
              <dt>Tiền thuê</dt>
              <dd>{formatVnd(applied.rentalFee)}</dd>
            </div>
            <div className="rental-pay__discount">
              <dt>
                <TicketPercent aria-hidden /> Voucher {applied.code}
              </dt>
              <dd>−{formatVnd(applied.discountAmount)}</dd>
            </div>
            <div>
              <dt>Tiền cọc (không giảm)</dt>
              <dd>{formatVnd(applied.depositAmount)}</dd>
            </div>
          </>
        )}
        <div>
          <dt>Cần thanh toán (tiền thuê{applied ? ' sau giảm' : ''} + cọc)</dt>
          <dd>−{formatVnd(total)}</dd>
        </div>
        <div className={`rental-pay__result ${enough ? 'is-ok' : balance !== undefined ? 'is-short' : ''}`}>
          <dt>{enough || balance === undefined ? 'Số dư sau thanh toán' : 'Ví còn thiếu'}</dt>
          <dd>{balance === undefined ? '—' : enough ? formatVnd(balance - total) : formatVnd(shortfall)}</dd>
        </div>
      </dl>

      {applied ? (
        <div className="rental-pay__voucher-applied">
          <TicketPercent aria-hidden />
          <p>
            Đã áp mã <strong>{applied.code}</strong>: giảm {formatVnd(applied.discountAmount)} tiền thuê. Lượt dùng chỉ
            bị trừ khi thanh toán thành công.
          </p>
          <button
            type="button"
            className="rental-pay__voucher-remove"
            onClick={removeVoucher}
            disabled={pay.isPending}
            aria-label={`Bỏ voucher ${applied.code}`}
          >
            <X aria-hidden />
          </button>
        </div>
      ) : (
        <form className="rental-pay__voucher" onSubmit={applyVoucher} noValidate>
          <label htmlFor={voucherInputId} className="rental-pay__voucher-label">
            Mã giảm giá <span>(chỉ giảm tiền thuê, không giảm cọc)</span>
          </label>
          <div className="rental-pay__voucher-row">
            <input
              id={voucherInputId}
              className="rental-pay__voucher-input"
              value={voucherInput}
              onChange={(event) => {
                setVoucherInput(event.target.value.toUpperCase())
                if (voucherError) setVoucherError(null)
              }}
              placeholder="VD: GIAM20"
              maxLength={20}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={voucherError ? true : undefined}
              aria-describedby={voucherError ? voucherErrorId : undefined}
            />
            <button type="submit" className="rental-btn rental-btn--ghost" disabled={preview.isPending}>
              {preview.isPending ? 'Đang kiểm tra…' : 'Áp dụng'}
            </button>
          </div>
          {voucherError && (
            <p id={voucherErrorId} className="rental-pay__voucher-error" role="alert">
              {voucherError}
            </p>
          )}

          {options.length > 0 && (
            <div className="rental-pay__voucher-options">
              <p className="rental-pay__voucher-options-title">Hoặc chọn voucher có sẵn</p>
              <ul>
                {visibleOptions.map((option) => (
                  <li key={option.code}>
                    <button
                      type="button"
                      className="rental-pay__voucher-option"
                      disabled={!option.usable || preview.isPending}
                      onClick={() => chooseVoucher(option.code)}
                      aria-label={
                        option.usable
                          ? `Chọn voucher ${option.code}, giảm ${formatVnd(option.discountAmount)}`
                          : `Voucher ${option.code} chưa dùng được: ${option.reason ?? ''}`
                      }
                    >
                      <TicketPercent aria-hidden className="rental-pay__voucher-option-icon" />
                      <span className="rental-pay__voucher-option-body">
                        <span className="rental-pay__voucher-option-head">
                          <strong>{option.code}</strong>
                          {option.usable && <span>Giảm {formatVnd(option.discountAmount)}</span>}
                        </span>
                        <span className="rental-pay__voucher-option-meta">
                          {option.usable ? voucherOptionMeta(option) : option.reason}
                        </span>
                      </span>
                      {option.usable && <Check aria-hidden className="rental-pay__voucher-option-pick" />}
                    </button>
                  </li>
                ))}
              </ul>
              {options.length > VISIBLE_VOUCHER_OPTIONS && (
                <button
                  type="button"
                  className="rental-pay__voucher-more"
                  onClick={() => setShowAllVouchers((value) => !value)}
                  aria-expanded={showAllVouchers}
                >
                  {showAllVouchers ? 'Thu gọn' : `Xem thêm ${options.length - VISIBLE_VOUCHER_OPTIONS} voucher`}
                </button>
              )}
            </div>
          )}
        </form>
      )}

      {balance !== undefined && !enough && (
        <div className="rental-pay__topup" role="alert">
          <p>
            Nạp thêm ít nhất <strong>{formatVnd(shortfall)}</strong> vào ví ToyFlow rồi quay lại thanh toán trước hạn.
          </p>
          <p className="rental-pay__topup-note">
            Nạp bằng chuyển khoản QR qua PayOS, xong sẽ có nút quay lại đây để thanh toán.
          </p>
          <Link
            to={walletTopupLink(PATHS.wallet, suggestedTopupAmount(shortfall), pathname)}
            className="rental-btn rental-btn--primary"
          >
            <Plus aria-hidden /> Nạp {formatVnd(suggestedTopupAmount(shortfall))} vào ví
          </Link>
          <button
            type="button"
            className="rental-btn rental-btn--ghost"
            disabled={wallet.isFetching}
            onClick={() => {
              setServerShortfall(null)
              void wallet.refetch()
            }}
          >
            <RefreshCw aria-hidden /> {wallet.isFetching ? 'Đang kiểm tra…' : 'Kiểm tra lại số dư'}
          </button>
        </div>
      )}

      <button
        type="button"
        className="rental-btn rental-btn--primary rental-pay__submit"
        disabled={!enough || pay.isPending}
        onClick={confirmPay}
      >
        {pay.isPending ? 'Đang thanh toán…' : `Thanh toán ${formatVnd(total)}`}
      </button>

      <p className="rental-pay__escrow">
        <ShieldCheck aria-hidden />
        Tiền được giữ trong ví ký quỹ ToyFlow, không chuyển thẳng cho chủ đồ. Quá hạn chưa thanh toán, đơn hết hạn và món đồ
        được mở cho người khác thuê.
      </p>
    </section>
  )
}
