import { ChevronRight, ToyBrick } from 'lucide-react'
import { Link } from 'react-router-dom'

import { myRentalPath } from '../../../routes/paths'
import { formatVnd } from '../../toy-listings/format-vnd'
import type { Conversation } from '../chat-api'

/** "2026-11-18" -> "18/11/2026" */
const formatDay = (date: string) => date.split('-').reverse().join('/')

/** Kỳ thuê chỉ có ngày từ lúc người thuê nhận đồ; trước đó chỉ biết số ngày */
const periodText = (rental: NonNullable<Conversation['rental']>): string | null => {
  const days = rental.days === null ? null : `${rental.days} ngày`
  if (rental.startDate && rental.endDate) {
    return `Kỳ thuê: ${formatDay(rental.startDate)} – ${formatDay(rental.endDate)}${days ? ` (${days})` : ''}`
  }
  return days && `Kỳ thuê: ${days}, tính từ lúc nhận đồ`
}

/**
 * Thanh thông tin đơn thuê trong phòng chat (R03 III.6.3.1, Chat room (4)): ảnh và tên đồ chơi, mã đơn,
 * kỳ thuê, tiền cọc đang giữ; bấm vào thì mở chi tiết đơn.
 */
export function BookingBar({ conversation }: { conversation: Conversation }) {
  const { subject, toy, rental } = conversation
  const period = rental ? periodText(rental) : null
  return (
    <Link to={myRentalPath(subject.id)} className="chat-booking">
      {toy?.imageUrl ? (
        <img src={toy.imageUrl} alt="" className="chat-booking__photo" />
      ) : (
        <span className="chat-booking__photo chat-booking__photo--empty">
          <ToyBrick aria-hidden />
        </span>
      )}
      <span className="chat-booking__text">
        <span className="chat-booking__title">{toy?.title ?? 'Đồ chơi không còn trên ToyFlow'}</span>
        <span className="chat-booking__facts">
          <span>Đơn thuê {subject.code}</span>
          {period && <span>{period}</span>}
          {rental && rental.depositAmount !== null && (
            <span>
              {rental.depositHeld ? 'Cọc đang giữ' : 'Tiền cọc'}: {formatVnd(rental.depositAmount)}
            </span>
          )}
        </span>
      </span>
      <ChevronRight aria-hidden className="chat-booking__arrow" />
    </Link>
  )
}
