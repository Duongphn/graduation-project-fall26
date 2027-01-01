import { App, Input } from 'antd'
import { AlarmClock, CalendarClock, PackageCheck, ShieldCheck, Undo2 } from 'lucide-react'
import { useId, useState } from 'react'
import { ImageGallery } from '../../../components/common'
import { formatVnd } from '../../toy-listings/format-vnd'
import { useListingPhotos } from '../../toy-listings/hooks/use-listing-photos'
import type { ToyImage } from '../../toy-listings/toy-listing-api'
import {
  RETURN_NOTE_MAX,
  useRentalReturn,
  type RentalOrderDetail,
  type RentalRulingSummary,
} from '../rental-orders-api'
import { describeReturnDue, estimateLateFee, formatDateTime, formatFullDate } from '../rental-display'
import { HandoverCheckField, HandoverCheckNote } from './handover-check-field'
import { handoverCheckSummary, useHandoverCheck } from './use-handover-check'
import { RentalPhotoPicker } from './rental-photo-picker'

const NO_PHOTOS: ToyImage[] = []

/**
 * Tiền cọc → phí trả trễ trừ vào cọc → phần cọc hoàn lại; dùng cho cả bản tạm tính lẫn bản server đã chốt.
 * Đang khiếu nại: chưa hứa hoàn tiền, chỉ ghi phần cọc còn lại chờ phán quyết. Có phán quyết: thêm bồi thường
 * (trừ từ cọc) và hoàn tiền thuê, số cuối là số người thuê thật sự nhận.
 */
function DepositBreakdown({
  deposit,
  lateDays,
  lateFee,
  dailyRate,
  refundLabel,
  disputed = false,
  ruling,
}: {
  deposit: number
  lateDays: number
  lateFee: number
  dailyRate: number
  refundLabel: string
  disputed?: boolean
  ruling?: RentalRulingSummary
}) {
  return (
    <dl className="rental-money rental-return__deposit">
      <div>
        <dt>Tiền cọc đang giữ</dt>
        <dd>{formatVnd(deposit)}</dd>
      </div>
      <div className={lateFee > 0 ? 'rental-return__fee' : undefined}>
        <dt>
          {lateDays > 0 ? `Phí trả trễ ${lateDays} ngày` : 'Phí trả trễ'}
          {lateDays > 0 && (
            <small className="rental-return__formula">
              {lateFee === deposit ? 'Đã chạm mức tối đa bằng tiền cọc' : `${formatVnd(dailyRate)} × ${lateDays} ngày`}
            </small>
          )}
        </dt>
        <dd>{lateFee > 0 ? `−${formatVnd(lateFee)}` : formatVnd(0)}</dd>
      </div>
      {ruling && ruling.compensationAmount > 0 && (
        <div className="rental-return__fee">
          <dt>Bồi thường cho chủ đồ (phán quyết)</dt>
          <dd>−{formatVnd(ruling.compensationAmount)}</dd>
        </div>
      )}
      {ruling && ruling.rentRefundAmount > 0 && (
        <div>
          <dt>Hoàn tiền thuê (phán quyết)</dt>
          <dd>+{formatVnd(ruling.rentRefundAmount)}</dd>
        </div>
      )}
      <div className="rental-money__total">
        <dt>{disputed && !ruling ? 'Cọc còn lại, chờ phán quyết' : refundLabel}</dt>
        <dd>{formatVnd(ruling ? ruling.renterAmount : deposit - lateFee)}</dd>
      </div>
    </dl>
  )
}

/**
 * Gửi trả đồ chơi (UC10), cho người thuê khi đơn đang thuê: nhắc hạn trả (đỏ khi đã quá hạn), tạm tính phí
 * trả trễ trừ vào cọc, chụp ảnh tình trạng lúc trả + ghi chú cho chủ đồ → Đang trả đồ.
 */
export function RentalReturnPanel({ order, now }: { order: RentalOrderDetail; now: number }) {
  const { modal } = App.useApp()
  const noteId = useId()
  const photos = useListingPhotos(NO_PHOTOS)
  const [note, setNote] = useState('')
  const [missing, setMissing] = useState(false)
  const returning = useRentalReturn(order.id)
  const check = useHandoverCheck()
  const endDate = order.period?.endDate
  const due = describeReturnDue(endDate ?? '', now)
  const { lateDays, lateFee } = estimateLateFee(order, now)
  const { depositAmount, dailyRate } = order.pricing

  // Kỳ thuê luôn có sau khi nhận đồ; chưa có thì chưa có gì để trả
  if (!endDate) return null

  const confirm = () => {
    const files = photos.newFiles
    const result = check.validate()
    if (files.length === 0) setMissing(true)
    if (files.length === 0 || !result) return
    modal.confirm({
      title: 'Gửi yêu cầu trả đồ chơi?',
      content:
        lateFee > 0
          ? `Bạn trả trễ ${lateDays} ngày: phí khoảng ${formatVnd(lateFee)} được trừ vào tiền cọc, hệ thống chốt con số khi nhận yêu cầu. ${files.length} ảnh của bạn được lưu làm bằng chứng tình trạng lúc trả. ${handoverCheckSummary(result)}`
          : `Bạn trả đúng hạn nên không mất phí trễ. ${files.length} ảnh của bạn được lưu làm bằng chứng tình trạng lúc trả; chủ đồ kiểm tra rồi quyết toán tiền cọc. ${handoverCheckSummary(result)}`,
      okText: 'Gửi trả',
      cancelText: 'Xem lại',
      // Giữ hộp thoại ở trạng thái chờ trong lúc tải ảnh; lỗi đã được useApiMutation báo
      onOk: () => returning.mutateAsync({ photos: files, note, check: result }).catch(() => undefined),
    })
  }

  return (
    <section className={`rental-handover ${due.late ? 'rental-return--late' : ''}`} aria-labelledby="return-panel-title">
      {due.late ? (
        <p className="rental-return__alert" role="status">
          <AlarmClock aria-hidden />
          <span>
            <strong>Đã quá hạn trả {lateDays} ngày.</strong> Phí trễ đang tính thêm {formatVnd(dailyRate)} mỗi ngày
            và trừ vào tiền cọc, hãy gửi trả sớm nhất có thể.
            {order.notReturnedFrom &&
              ` Từ ${formatDateTime(order.notReturnedFrom)} chủ đồ có thể báo bạn không trả đồ và bạn có thể mất toàn bộ tiền cọc.`}
          </span>
        </p>
      ) : (
        <p className="rental-decision__due">
          <CalendarClock aria-hidden />
          Hạn trả hết ngày {formatFullDate(endDate)} · <strong>{due.text}</strong>
        </p>
      )}

      <h2 id="return-panel-title" className="rental-decision__title">
        Trả đồ chơi cho chủ đồ
      </h2>
      <p className="rental-decision__text">
        Chụp đồ chơi từ các góc như lúc nhận, kèm phụ kiện, ngay trước khi gửi trả. Chủ đồ đối chiếu với ảnh lúc giao để
        quyết toán tiền cọc.
      </p>

      <DepositBreakdown
        deposit={depositAmount}
        lateDays={lateDays}
        lateFee={lateFee}
        dailyRate={dailyRate}
        refundLabel={lateFee > 0 ? 'Cọc hoàn lại (tạm tính)' : 'Cọc hoàn lại'}
      />

      <RentalPhotoPicker
        label="Ảnh tình trạng lúc trả"
        photos={photos.photos}
        rejections={photos.rejections}
        missing={missing && photos.photos.length === 0}
        disabled={returning.isPending}
        onAddFiles={(files) => {
          setMissing(false)
          photos.addFiles(files)
        }}
        onRemove={photos.removePhoto}
      />

      <HandoverCheckField state={check} disabled={returning.isPending} />

      <div className="rental-return__note">
        <label htmlFor={noteId}>
          Ghi chú cho chủ đồ <span>(không bắt buộc)</span>
        </label>
        <Input.TextArea
          id={noteId}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={RETURN_NOTE_MAX}
          showCount
          autoSize={{ minRows: 2, maxRows: 5 }}
          disabled={returning.isPending}
          placeholder="VD: Gửi qua GHN, mã vận đơn 8312…; pin đã được tháo ra."
        />
      </div>

      <button
        type="button"
        className="rental-btn rental-btn--primary rental-handover__submit"
        disabled={returning.isPending}
        onClick={confirm}
      >
        <Undo2 aria-hidden />
        {returning.isPending ? 'Đang tải ảnh lên…' : 'Gửi yêu cầu trả đồ'}
      </button>

      <p className="rental-pay__escrow">
        <ShieldCheck aria-hidden />
        Phí trễ được tính đến lúc bạn gửi yêu cầu này. Nếu đồ còn tốt hoặc chủ đồ không báo hư hỏng trong thời hạn
        kiểm tra, phần cọc còn lại tự hoàn về ví của bạn.
      </p>
    </section>
  )
}

/** Hồ sơ trả đồ ở cột chính: ảnh lúc trả, ghi chú, mốc gửi và phí trễ server đã chốt trừ vào cọc */
export function RentalReturnRecord({ order, isOwner }: { order: RentalOrderDetail; isOwner: boolean }) {
  const info = order.returnInfo
  if (!info) return null
  const disputed = order.settlement?.result === 'DAMAGED'
  const ruling = order.settlement?.resolution

  return (
    <section className="rental-block" aria-labelledby="return-title">
      <h2 id="return-title" className="rental-section-title">
        Trả đồ
      </h2>
      <div className="rental-return-record">
        <div className="rental-handover-record__side">
          <p className="rental-handover-record__label">
            <PackageCheck aria-hidden /> Lúc trả · người thuê
          </p>
          <time className="rental-handover-record__time" dateTime={info.requestedAt}>
            {formatDateTime(info.requestedAt)}
            {info.lateDays > 0 ? (
              <span className="rental-term__due is-late"> · trễ {info.lateDays} ngày</span>
            ) : (
              <span className="rental-term__due"> · đúng hạn</span>
            )}
          </time>
          <ImageGallery images={info.photos.map((photo) => ({ url: photo.url, key: photo.publicId }))} size={72} />
          <HandoverCheckNote check={info.check} />
          {info.note && <blockquote className="rental-return-record__note">{info.note}</blockquote>}
        </div>

        <DepositBreakdown
          deposit={order.pricing.depositAmount}
          lateDays={info.lateDays}
          lateFee={info.lateFee}
          dailyRate={order.pricing.dailyRate}
          refundLabel={isOwner ? (ruling ? 'Người thuê nhận' : 'Hoàn lại người thuê') : 'Hoàn lại cho bạn'}
          disputed={disputed}
          ruling={ruling}
        />
      </div>
      <p className="rental-block__note">
        {ruling
          ? 'Số tiền theo phán quyết của quản trị viên, xem chi tiết ở mục Quyết toán.'
          : disputed
            ? 'Chủ đồ báo hư hỏng: tiền thuê và tiền cọc được ToyFlow giữ, quản trị viên quyết định phần hoàn lại.'
            : 'Cọc được hoàn khi đồ chơi còn tốt; nếu có hư hỏng, chủ đồ mở khiếu nại để ToyFlow xem xét.'}
        {!disputed &&
          isOwner &&
          info.lateFee > 0 &&
          ` Phí trả trễ ${formatVnd(info.lateFee)} được cộng cho bạn khi quyết toán.`}
      </p>
    </section>
  )
}
