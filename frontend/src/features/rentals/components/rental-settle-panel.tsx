import { App, Input } from 'antd'
import { BadgeCheck, Clock, PackageX, Scale, ShieldAlert, ShieldCheck } from 'lucide-react'
import { useId, useState } from 'react'
import { ImageGallery } from '../../../components/common'
import { formatPercent } from '../../toy-catalog/rental-policy-format'
import { formatVnd } from '../../toy-listings/format-vnd'
import { useListingPhotos } from '../../toy-listings/hooks/use-listing-photos'
import type { ToyImage } from '../../toy-listings/toy-listing-api'
import {
  DAMAGE_DESCRIPTION_MAX,
  DAMAGE_DESCRIPTION_MIN,
  MISSING_PARTS_MAX_ITEMS,
  useRentalSettle,
  type HandoverCheck,
  type RentalOrderDetail,
  type RentalRulingSummary,
  type SettlementResult,
} from '../rental-orders-api'
import { formatDateTime } from '../rental-display'
import { missingPartsErrorOf, parseMissingParts } from '../missing-parts'
import { HandoverCheckField, HandoverCheckNote } from './handover-check-field'
import { handoverCheckSummary, useHandoverCheck } from './use-handover-check'
import { RentalPhotoPicker } from './rental-photo-picker'
import { AiDamageAssessmentCard } from './ai-damage-assessment-card'

const NO_PHOTOS: ToyImage[] = []

/** Tiền ký quỹ chia khi đồ còn tốt, theo bút toán của server: chủ đồ R − F + L, người thuê D − L */
const goodSplit = (order: RentalOrderDetail) => {
  const { rentalFee, platformFee, depositAmount } = order.pricing
  const lateFee = order.returnInfo?.lateFee ?? 0
  return { lateFee, ownerGets: rentalFee - platformFee + lateFee, renterRefund: depositAmount - lateFee }
}

/**
 * Bảng chia tiền khi quyết toán Tốt: phần của chủ đồ và phần cọc hoàn cho người thuê.
 * Server không gửi phí nền tảng cho người thuê (rental-order.mapper), nên người thuê chỉ thấy phần cọc của mình.
 */
function GoodSplit({ order, isOwner }: { order: RentalOrderDetail; isOwner: boolean }) {
  const { rentalFee, platformFee, platformFeeRate } = order.pricing
  if (!isOwner && !Number.isFinite(platformFee)) return <RenterGoodSplit order={order} />
  const { lateFee, ownerGets, renterRefund } = goodSplit(order)
  return (
    <dl className="rental-money rental-settle__split">
      <div>
        <dt>Tiền thuê</dt>
        <dd>{formatVnd(rentalFee)}</dd>
      </div>
      <div>
        <dt>Phí nền tảng {formatPercent(platformFeeRate)}</dt>
        <dd>−{formatVnd(platformFee)}</dd>
      </div>
      {lateFee > 0 && (
        <div>
          <dt>Phí trả trễ (trừ từ cọc)</dt>
          <dd>+{formatVnd(lateFee)}</dd>
        </div>
      )}
      <div className="rental-money__total">
        <dt>{isOwner ? 'Bạn nhận' : 'Chủ đồ nhận'}</dt>
        <dd>{formatVnd(ownerGets)}</dd>
      </div>
      <div className="rental-settle__refund">
        <dt>{isOwner ? 'Hoàn cọc cho người thuê' : 'Cọc hoàn lại cho bạn'}</dt>
        <dd>{formatVnd(renterRefund)}</dd>
      </div>
    </dl>
  )
}

/** Phần của người thuê khi quyết toán Tốt: tiền cọc, phí trả trễ trừ từ cọc và cọc được hoàn */
function RenterGoodSplit({ order }: { order: RentalOrderDetail }) {
  const { lateFee, renterRefund } = goodSplit(order)
  return (
    <dl className="rental-money rental-settle__split">
      <div>
        <dt>Tiền cọc</dt>
        <dd>{formatVnd(order.pricing.depositAmount)}</dd>
      </div>
      {lateFee > 0 && (
        <div>
          <dt>Phí trả trễ (trừ từ cọc)</dt>
          <dd>−{formatVnd(lateFee)}</dd>
        </div>
      )}
      <div className="rental-settle__refund">
        <dt>Cọc hoàn lại cho bạn</dt>
        <dd>{formatVnd(renterRefund)}</dd>
      </div>
    </dl>
  )
}

const CHOICES: { value: SettlementResult; title: string; hint: string; icon: typeof BadgeCheck }[] = [
  { value: 'GOOD', title: 'Còn tốt', hint: 'Như lúc giao, đủ phụ kiện', icon: BadgeCheck },
  { value: 'DAMAGED', title: 'Có hư hỏng hoặc thiếu', hint: 'Giữ cọc, mở khiếu nại', icon: PackageX },
]

/** Một lần bàn giao trước: ảnh và câu trả lời đủ/thiếu đặt cạnh nhau */
function EarlierHandover({
  label,
  photos,
  check,
  auto,
}: {
  label: string
  photos: ToyImage[]
  check?: HandoverCheck | undefined
  auto?: boolean
}) {
  return (
    <li className="rental-settle__earlier-item">
      <p className="rental-handover-record__label">{label}</p>
      {photos.length > 0 && (
        <ImageGallery images={photos.map((photo) => ({ url: photo.url, key: photo.publicId }))} size={56} />
      )}
      {check ? (
        <HandoverCheckNote check={check} auto={auto} />
      ) : (
        <p className="rental-handover-record__empty">Chưa có câu trả lời đủ/thiếu.</p>
      )}
    </li>
  )
}

/**
 * UC12: lúc kiểm tra, chủ đồ thấy các câu trả lời đủ/thiếu trước đó cạnh ảnh của từng lần bàn giao (GB-41),
 * để biết bộ phận nào đã được ghi thiếu từ trước (GB-42).
 */
export function EarlierHandoverChecks({ order }: { order: RentalOrderDetail }) {
  const { handover, returnInfo } = order
  if (!handover && !returnInfo) return null
  return (
    <section className="rental-settle__earlier" aria-labelledby={`earlier-${order.id}`}>
      <h3 id={`earlier-${order.id}`} className="rental-complaint__label">
        Các lần bàn giao trước
      </h3>
      <ul>
        {handover && (
          <EarlierHandover label="Lúc giao · chủ đồ" photos={handover.ownerPhotos ?? []} check={handover.ownerCheck} />
        )}
        {handover && (handover.receivedAt || handover.autoConfirmed) && (
          <EarlierHandover
            label="Lúc nhận · người thuê"
            photos={handover.renterPhotos ?? []}
            check={handover.renterCheck ?? (handover.autoConfirmed ? { complete: true } : undefined)}
            auto={Boolean(handover.autoConfirmed && !handover.receivedAt)}
          />
        )}
        {returnInfo && <EarlierHandover label="Lúc trả · người thuê" photos={returnInfo.photos ?? []} check={returnInfo.check} />}
      </ul>
    </section>
  )
}

/**
 * Chủ đồ nhận lại và quyết toán (UC11, UC12): trả lời đủ/thiếu (GB-41) rồi chọn Còn tốt → tiền thuê (trừ phí)
 * vào ví chủ đồ, cọc (trừ phí trễ) hoàn cho người thuê, Hoàn tất; Có hư hỏng hoặc thiếu → ảnh bằng chứng + mô
 * tả, cọc giữ nguyên, Đang khiếu nại. Báo thiếu phải kể tên bộ phận và luôn mở khiếu nại (GB-42).
 * Quá hạn kiểm tra thì server không nhận báo hư hỏng nữa, chỉ còn xác nhận Tốt.
 */
export function RentalSettlePanel({ order, remaining }: { order: RentalOrderDetail; remaining: string | null }) {
  const { modal } = App.useApp()
  const descriptionId = useId()
  const partsId = useId()
  const canReportDamage = Boolean(remaining)
  const [choice, setChoice] = useState<SettlementResult>('GOOD')
  const photos = useListingPhotos(NO_PHOTOS)
  const [description, setDescription] = useState('')
  const [partsText, setPartsText] = useState('')
  const [touched, setTouched] = useState(false)
  const handoverCheck = useHandoverCheck()
  const settle = useRentalSettle(order.id)
  // Có thiếu chi tiết thì chỉ còn đường khiếu nại (GB-42)
  const missing = canReportDamage && handoverCheck.complete === false
  const damaged = canReportDamage && (choice === 'DAMAGED' || missing)
  const { ownerGets, renterRefund } = goodSplit(order)
  const descriptionLength = description.trim().length
  const descriptionError =
    touched && descriptionLength < DAMAGE_DESCRIPTION_MIN
      ? `Mô tả rõ hư hỏng hoặc phần thiếu, ít nhất ${DAMAGE_DESCRIPTION_MIN} ký tự.`
      : null
  const missingParts = parseMissingParts(partsText)
  const partsInvalid = missing ? missingPartsErrorOf(missingParts) : null
  const partsError = touched ? partsInvalid : null

  const confirm = () => {
    // Hết hạn kiểm tra thì không hỏi nữa: chỉ còn xác nhận Tốt
    const answer = canReportDamage ? handoverCheck.validate() : undefined
    if (canReportDamage && !answer) return
    const check: HandoverCheck | undefined = answer
      ? answer.complete
        ? answer
        : { ...answer, missingParts }
      : undefined
    const checkNote = check ? ` ${handoverCheckSummary(check)}` : ''

    if (!damaged) {
      modal.confirm({
        title: 'Xác nhận đồ chơi còn tốt?',
        content: `${formatVnd(ownerGets)} vào ví của bạn, ${formatVnd(renterRefund)} tiền cọc hoàn cho người thuê và đơn hoàn tất. Không thể báo hư hỏng sau bước này.${checkNote}`,
        okText: 'Quyết toán',
        cancelText: 'Xem lại',
        onOk: () => settle.mutateAsync({ result: 'GOOD', ...(check ? { check } : {}) }).catch(() => undefined),
      })
      return
    }
    setTouched(true)
    const files = photos.newFiles
    if (files.length === 0 || descriptionLength < DAMAGE_DESCRIPTION_MIN || partsInvalid) return
    const partsNote = missing ? ` Bộ phận thiếu: ${missingParts.join(', ')}.` : ''
    modal.confirm({
      title: missing ? 'Báo thiếu chi tiết và mở khiếu nại?' : 'Báo hư hỏng và mở khiếu nại?',
      content: `Tiền thuê và tiền cọc tiếp tục được ToyFlow giữ cho đến khi khiếu nại được giải quyết. ${files.length} ảnh bằng chứng và mô tả của bạn được gửi cho người thuê và quản trị viên.${checkNote}${partsNote}`,
      okText: 'Mở khiếu nại',
      okButtonProps: { danger: true },
      cancelText: 'Xem lại',
      onOk: () =>
        settle
          .mutateAsync({ result: 'DAMAGED', photos: files, description, ...(check ? { check } : {}) })
          .catch(() => undefined),
    })
  }

  return (
    <section className={`rental-handover ${damaged ? 'rental-settle--damaged' : ''}`} aria-labelledby="settle-title">
      {order.timer && (
        <p className="rental-decision__due">
          <Clock aria-hidden />
          {remaining ? (
            <>
              Hạn kiểm tra {formatDateTime(order.timer.dueAt)} · <strong>{remaining}</strong>
            </>
          ) : (
            'Đã hết hạn kiểm tra, đơn sẽ được quyết toán là đồ còn tốt'
          )}
        </p>
      )}

      <h2 id="settle-title" className="rental-decision__title">
        Đồ chơi trả về có còn tốt?
      </h2>
      <p className="rental-decision__text">
        Đối chiếu đồ chơi với ảnh lúc giao và ảnh người thuê chụp lúc trả, kiểm tra cả phụ kiện kèm theo.
      </p>

      <EarlierHandoverChecks order={order} />

      <AiDamageAssessmentCard orderId={order.id} />

      {canReportDamage && <HandoverCheckField state={handoverCheck} disabled={settle.isPending} />}

      {missing && (
        <div className="rental-return__note">
          <label htmlFor={partsId}>Bộ phận bị thiếu</label>
          <Input.TextArea
            id={partsId}
            value={partsText}
            onChange={(event) => setPartsText(event.target.value)}
            autoSize={{ minRows: 2, maxRows: 6 }}
            status={partsError ? 'error' : undefined}
            aria-invalid={Boolean(partsError)}
            aria-describedby={`${partsId}-hint${partsError ? ` ${partsId}-error` : ''}`}
            disabled={settle.isPending}
            placeholder={'VD:\nBánh xe trước\nĐiều khiển từ xa'}
          />
          <p id={`${partsId}-hint`} className="rental-complaint__hint">
            Mỗi dòng một bộ phận, tối đa {MISSING_PARTS_MAX_ITEMS} bộ phận. Bộ phận đã được ghi thiếu ở lần bàn giao
            trước thì không báo lại được.
          </p>
          {partsError && (
            <p id={`${partsId}-error`} className="rental-photos__errors">
              {partsError}
            </p>
          )}
        </div>
      )}

      {canReportDamage && (
        <fieldset className="rental-settle__choices" disabled={settle.isPending}>
          <legend className="sr-only">Tình trạng đồ chơi khi nhận lại</legend>
          {CHOICES.map(({ value, title, hint, icon: Icon }) => (
            <label key={value} className={`rental-settle__choice rental-settle__choice--${value.toLowerCase()}`}>
              <input
                type="radio"
                name={`settle-${order.id}`}
                value={value}
                checked={(damaged ? 'DAMAGED' : 'GOOD') === value}
                disabled={missing && value === 'GOOD'}
                onChange={() => setChoice(value)}
              />
              <Icon aria-hidden />
              <span>
                <strong>{title}</strong>
                <small>{missing && value === 'GOOD' ? 'Không chọn được khi có thiếu chi tiết' : hint}</small>
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {damaged ? (
        <>
          <RentalPhotoPicker
            label="Ảnh bằng chứng hư hỏng hoặc phần thiếu"
            photos={photos.photos}
            rejections={photos.rejections}
            missing={touched && photos.photos.length === 0}
            disabled={settle.isPending}
            onAddFiles={photos.addFiles}
            onRemove={photos.removePhoto}
          />
          <div className="rental-return__note">
            <label htmlFor={descriptionId}>Mô tả hư hỏng hoặc phần thiếu</label>
            <Input.TextArea
              id={descriptionId}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              onBlur={() => setTouched(true)}
              maxLength={DAMAGE_DESCRIPTION_MAX}
              showCount
              autoSize={{ minRows: 3, maxRows: 6 }}
              status={descriptionError ? 'error' : undefined}
              aria-invalid={Boolean(descriptionError)}
              aria-describedby={descriptionError ? `${descriptionId}-error` : undefined}
              disabled={settle.isPending}
              placeholder="VD: Gãy càng trước bên trái, mất 1 bánh xe dự phòng so với ảnh lúc giao."
            />
            {descriptionError && (
              <p id={`${descriptionId}-error`} className="rental-photos__errors">
                {descriptionError}
              </p>
            )}
          </div>
        </>
      ) : (
        <GoodSplit order={order} isOwner />
      )}

      <button
        type="button"
        className={`rental-btn rental-handover__submit ${damaged ? 'rental-btn--danger' : 'rental-btn--primary'}`}
        disabled={settle.isPending}
        onClick={confirm}
      >
        {damaged ? <ShieldAlert aria-hidden /> : <BadgeCheck aria-hidden />}
        {settle.isPending
          ? 'Đang gửi…'
          : missing
            ? 'Báo thiếu và mở khiếu nại'
            : damaged
              ? 'Báo hư hỏng và mở khiếu nại'
              : 'Xác nhận còn tốt, quyết toán'}
      </button>

      <p className="rental-pay__escrow">
        <ShieldCheck aria-hidden />
        {damaged
          ? 'Cọc được giữ nguyên trong ví ký quỹ. Quản trị viên xem ảnh của cả hai bên trước khi quyết định.'
          : 'Tiền được chuyển ngay từ ví ký quỹ ToyFlow khi bạn xác nhận.'}
      </p>
    </section>
  )
}

const RULING_LABELS: Record<RentalRulingSummary['ruling'], string> = {
  RENTER_AT_FAULT: 'Người thuê có lỗi',
  OWNER_AT_FAULT: 'Chủ đồ có lỗi',
  UNDETERMINED: 'Không xác định được lỗi',
  FAIR_WEAR_AND_TEAR: 'Hao mòn tự nhiên',
}

/** Phán quyết của quản trị viên (UC19): số tiền mỗi bên nhận từ khoản đang giữ và lý do */
function RulingRecord({ resolution, isOwner }: { resolution: RentalRulingSummary; isOwner: boolean }) {
  return (
    <div className="rental-handover-record__side">
      <dl className="rental-money rental-settle__split">
        <div>
          <dt>Phán quyết</dt>
          <dd>{RULING_LABELS[resolution.ruling]}</dd>
        </div>
        {resolution.compensationAmount > 0 && (
          <div>
            <dt>Bồi thường cho chủ đồ (trừ từ cọc)</dt>
            <dd>{formatVnd(resolution.compensationAmount)}</dd>
          </div>
        )}
        {resolution.rentRefundAmount > 0 && (
          <div>
            <dt>Hoàn tiền thuê</dt>
            <dd>{formatVnd(resolution.rentRefundAmount)}</dd>
          </div>
        )}
        <div className="rental-money__total">
          <dt>{isOwner ? 'Bạn nhận' : 'Chủ đồ nhận'}</dt>
          <dd>{formatVnd(resolution.ownerAmount)}</dd>
        </div>
        <div className="rental-settle__refund">
          <dt>{isOwner ? 'Người thuê nhận' : 'Hoàn lại cho bạn'}</dt>
          <dd>{formatVnd(resolution.renterAmount)}</dd>
        </div>
      </dl>
      <blockquote className="rental-return-record__note">{resolution.adminDecision}</blockquote>
    </div>
  )
}

/** Kết quả quyết toán ở cột chính: Tốt → bảng chia tiền; Hư hỏng → ảnh bằng chứng + mô tả của chủ đồ */
export function RentalSettlementRecord({ order, isOwner }: { order: RentalOrderDetail; isOwner: boolean }) {
  const settlement = order.settlement
  if (!settlement) return null
  const good = settlement.result === 'GOOD'
  const resolution = settlement.resolution
  if (resolution) {
    return (
      <section className="rental-block" aria-labelledby="settlement-title">
        <h2 id="settlement-title" className="rental-section-title">
          Quyết toán
        </h2>
        <p className="rental-settle__verdict is-damaged">
          <Scale aria-hidden />
          <span>
            <strong>
              {/* Báo hư hỏng có result; báo không trả đồ chỉ có disputeId; người thuê khiếu nại thì không có cả hai */}
              {settlement.result === 'DAMAGED'
                ? 'Quản trị viên đã giải quyết khiếu nại hư hỏng'
                : settlement.disputeId
                  ? 'Quản trị viên đã giải quyết khiếu nại không trả đồ'
                  : 'Quản trị viên đã giải quyết khiếu nại của người thuê'}
            </strong>
            <time dateTime={resolution.resolvedAt}>{formatDateTime(resolution.resolvedAt)}</time>
          </span>
        </p>
        <HandoverCheckNote check={settlement.check} />
        {settlement.evidencePhotos && settlement.evidencePhotos.length > 0 && (
          <ImageGallery
            images={settlement.evidencePhotos.map((photo) => ({ url: photo.url, key: photo.publicId }))}
            size={72}
          />
        )}
        <RulingRecord resolution={resolution} isOwner={isOwner} />
      </section>
    )
  }

  return (
    <section className="rental-block" aria-labelledby="settlement-title">
      <h2 id="settlement-title" className="rental-section-title">
        Quyết toán
      </h2>
      <p className={`rental-settle__verdict ${good ? 'is-good' : 'is-damaged'}`}>
        {good ? <BadgeCheck aria-hidden /> : <Scale aria-hidden />}
        <span>
          <strong>{good ? 'Đồ chơi còn tốt' : 'Chủ đồ báo hư hỏng, đang khiếu nại'}</strong>
          {settlement.settledAt && (
            <time dateTime={settlement.settledAt}>
              {formatDateTime(settlement.settledAt)}
              {settlement.autoSettled && ' · hệ thống tự quyết toán vì hết hạn kiểm tra'}
            </time>
          )}
        </span>
      </p>
      <HandoverCheckNote check={settlement.check} auto={settlement.autoSettled} />

      {good ? (
        <div className="rental-settle__record-split">
          <GoodSplit order={order} isOwner={isOwner} />
        </div>
      ) : (
        <div className="rental-handover-record__side">
          {settlement.evidencePhotos && settlement.evidencePhotos.length > 0 && (
            <ImageGallery
              images={settlement.evidencePhotos.map((photo) => ({ url: photo.url, key: photo.publicId }))}
              size={72}
            />
          )}
          {settlement.description && (
            <blockquote className="rental-return-record__note">{settlement.description}</blockquote>
          )}
          <p className="rental-block__note">
            Tiền thuê và tiền cọc ({formatVnd(order.pricing.totalPayable)}) được ToyFlow
            giữ cho đến khi quản trị viên giải quyết khiếu nại.
          </p>
        </div>
      )}
    </section>
  )
}
