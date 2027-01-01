import { describe, expect, it } from 'vitest'

import { disputingStatusText } from './dispute-status-text'

const NOW = Date.parse('2026-12-11T13:40:00Z')
const open = { replyDueAt: '2026-12-14T13:31:00Z' }
const expired = { replyDueAt: '2026-12-11T13:00:00Z' }
const reply = { message: 'Lúc trả thang vẫn còn nguyên.', photos: [], respondedAt: '2026-12-11T13:34:00Z' }

describe('disputingStatusText (BUG-03 test prod 11/12)', () => {
  it('nhắc người thuê còn 72 giờ khi chủ đồ báo hư hỏng và người thuê chưa phản hồi', () => {
    const { title, text } = disputingStatusText({ isOwner: false, claimant: 'owner', dispute: open, now: NOW })
    expect(title).toBe('Chủ đồ báo đồ chơi bị hư hỏng')
    expect(text).toMatch(/Bạn có 72 giờ để phản hồi/)
  })

  it('không còn nhắc hạn 72 giờ khi người thuê đã phản hồi', () => {
    const { text } = disputingStatusText({
      isOwner: false,
      claimant: 'owner',
      dispute: { ...open, response: reply },
      now: NOW,
    })
    expect(text).not.toMatch(/72 giờ/)
    expect(text).toMatch(/^Bạn đã gửi phản hồi\. .*quản trị viên ToyFlow xem xét và ra phán quyết/)
  })

  it('báo đã hết hạn phản hồi khi quá hạn mà chưa phản hồi', () => {
    const { text } = disputingStatusText({ isOwner: false, claimant: 'owner', dispute: expired, now: NOW })
    expect(text).toMatch(/^Đã hết hạn phản hồi\./)
  })

  it('chủ đồ báo không trả đồ: hai bên thấy đúng việc, không nói hư hỏng', () => {
    const ask = (isOwner: boolean, dispute: object) =>
      disputingStatusText({ isOwner, claimant: 'owner', notReturned: true, dispute: dispute as never, now: NOW })
    expect(ask(true, open).title).toBe('Đã báo người thuê không trả đồ')
    expect(ask(false, open).text).toMatch(/Bạn có 72 giờ để phản hồi.*mất toàn bộ tiền cọc/)
    expect(ask(false, { ...open, response: reply }).text).toMatch(/Bạn đã gửi phản hồi/)
    expect(ask(true, expired).text).toMatch(/Người thuê không phản hồi trong hạn/)
  })

  it('giữ lời nhắc cũ khi chưa tải xong khiếu nại', () => {
    const { text } = disputingStatusText({ isOwner: false, claimant: 'owner', now: NOW })
    expect(text).toMatch(/72 giờ/)
  })

  it('chủ đồ mở khiếu nại hư hỏng luôn thấy lời chờ quản trị viên', () => {
    const { title } = disputingStatusText({ isOwner: true, claimant: 'owner', dispute: open, now: NOW })
    expect(title).toBe('Đã mở khiếu nại hư hỏng')
  })

  it('người thuê khiếu nại khi nhận: báo chủ đồ đã phản hồi', () => {
    const renterView = disputingStatusText({
      isOwner: false,
      claimant: 'renter',
      dispute: { ...open, response: reply },
      now: NOW,
    })
    expect(renterView.title).toBe('Đã gửi khiếu nại')
    expect(renterView.text).toMatch(/^Chủ đồ đã phản hồi\./)

    const ownerView = disputingStatusText({ isOwner: true, claimant: 'renter', dispute: open, now: NOW })
    expect(ownerView.title).toBe('Người thuê khiếu nại tình trạng đồ chơi')
    expect(ownerView.text).toMatch(/trong 72 giờ/)
  })
})
