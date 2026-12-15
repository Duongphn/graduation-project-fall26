import { CalendarCheck, Clock, PackageCheck, ShieldCheck, Undo2, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { QueryErrorAlert } from '../../../components/common'
import { usePublicSettings } from '../../system-settings/hooks'
import type { PublicRentalPolicy } from '../../system-settings/types'
import { formatVnd } from '../../toy-listings/format-vnd'
import { formatHours, formatPercent } from '../rental-policy-format'

interface PolicyItem {
  icon: LucideIcon
  title: string
  body: ReactNode
}

function policyItems(policy: PublicRentalPolicy, dailyRate: number, deposit: number | null): PolicyItem[] {
  const lateFeePerDay = Math.round(dailyRate * policy.lateFeeMultiplier)
  const cancelFee = Math.round(dailyRate * policy.cancelFeeRate)

  return [
    {
      icon: CalendarCheck,
      title: 'Đặt thuê và thanh toán',
      body: (
        <>
          Bạn chọn số ngày thuê (tối đa {policy.maxDays} ngày) rồi gửi yêu cầu. Thời gian thuê bắt đầu từ ngày bạn nhận
          đồ. Chủ đồ trả lời trong{' '}
          <strong>{formatHours(policy.ownerResponseHours)}</strong>; khi được đồng ý, bạn thanh toán bằng ví ToyFlow
          trong <strong>{formatHours(policy.paymentHours)}</strong>, nếu không yêu cầu tự hết hạn. Tiền thuê và tiền
          cọc được ToyFlow giữ hộ cho tới khi đơn hoàn tất. Sau khi bạn thanh toán, chủ đồ cần gửi đồ trong{' '}
          <strong>{formatHours(policy.shipHours)}</strong>.
        </>
      ),
    },
    {
      icon: ShieldCheck,
      title: 'Tiền cọc',
      body: (
        <>
          {deposit ? (
            <>
              Món này cọc <strong>{formatVnd(deposit)}</strong>, hoàn lại đầy đủ khi bạn trả đồ đúng hạn và đồ còn
              nguyên vẹn.
            </>
          ) : (
            <>Tiền cọc hoàn lại đầy đủ khi bạn trả đồ đúng hạn và đồ còn nguyên vẹn.</>
          )}{' '}
          Sau khi nhận lại đồ, chủ đồ kiểm tra trong <strong>{formatHours(policy.settlementHours)}</strong>; quá hạn
          mà chủ đồ chưa kiểm tra, ToyFlow tự hoàn cọc cho bạn.
        </>
      ),
    },
    {
      icon: PackageCheck,
      title: 'Nhận đồ',
      body: (
        <>
          Khi nhận đồ, bạn chụp ảnh tình trạng và bấm xác nhận. Nếu chưa xác nhận sau{' '}
          <strong>{formatHours(policy.receiptAutoConfirmHours)}</strong> kể từ lúc chủ đồ gửi, đơn tự chuyển sang
          đang thuê. Đồ có vấn đề, hãy báo trong <strong>{formatHours(policy.renterComplaintHours)}</strong> đầu tiên
          để ToyFlow xem xét.
        </>
      ),
    },
    {
      icon: Clock,
      title: 'Trả trễ hạn',
      body: (
        <>
          Mỗi ngày trả trễ tính <strong>{formatVnd(lateFeePerDay)}</strong>
          {policy.lateFeeMultiplier !== 1 && ` (${policy.lateFeeMultiplier.toLocaleString('vi-VN')} × giá thuê một ngày)`}
          , trừ vào tiền cọc. Tổng phí trễ không vượt quá tiền cọc.
        </>
      ),
    },
    {
      icon: Undo2,
      title: 'Huỷ đơn',
      body: (
        <>
          Huỷ miễn phí khi chưa thanh toán. Hạn gửi hàng là{' '}
          <strong>{formatHours(policy.shipHours)}</strong> kể từ lúc bạn thanh toán. Đã thanh toán mà huỷ trước hạn gửi
          hàng, bạn chịu phí <strong>{formatPercent(policy.cancelFeeRate)} tiền thuê</strong> (ví dụ{' '}
          {formatVnd(cancelFee)} cho mỗi ngày thuê), phần còn lại hoàn về ví. Chủ đồ huỷ, hoặc quá hạn gửi hàng mà chủ
          đồ chưa gửi đồ, bạn được hoàn đủ. Đồ đã được gửi đi thì không huỷ được nữa, có vấn đề hãy mở khiếu nại.
        </>
      ),
    },
  ]
}

/** Tab "Chính sách thuê & cọc": thời hạn và mức phí đang áp dụng (GET /settings/public, Admin chỉnh ở UC30) */
export function RentalPolicy({ dailyRate, deposit }: { dailyRate: number; deposit: number | null }) {
  const settings = usePublicSettings()

  if (settings.isPending) {
    return (
      <div className="rental-policy" aria-busy="true">
        {Array.from({ length: 3 }, (_, index) => (
          <span key={index} aria-hidden className="rental-policy__skeleton" />
        ))}
      </div>
    )
  }

  if (settings.isError) {
    return <QueryErrorAlert error={settings.error} onRetry={() => void settings.refetch()} />
  }

  return (
    <div className="rental-policy">
      <ul className="rental-policy__list">
        {policyItems(settings.data.rental, dailyRate, deposit).map(({ icon: Icon, title, body }) => (
          <li key={title} className="rental-policy__item">
            <span className="rental-policy__icon" aria-hidden>
              <Icon />
            </span>
            <div>
              <h3 className="rental-policy__title">{title}</h3>
              <p className="rental-policy__text">{body}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="rental-policy__note">
        Các mức trên do ToyFlow quy định và áp dụng cho yêu cầu thuê gửi từ bây giờ; đơn đã tạo giữ nguyên mức lúc tạo.
      </p>
    </div>
  )
}
