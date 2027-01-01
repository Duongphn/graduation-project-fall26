import type { RentalDispute } from './rental-orders-api'

export interface DisputingStatusInput {
  /** Người xem là chủ đồ của đơn */
  isOwner: boolean
  /** Bên mở khiếu nại: người thuê khi nhận đồ (UC17), chủ đồ khi đối soát Hư hỏng (UC11) */
  claimant: 'owner' | 'renter'
  /** Khiếu nại của đơn; chưa tải xong thì coi như bên kia chưa phản hồi và còn hạn */
  dispute?: Pick<RentalDispute, 'response' | 'replyDueAt'> | undefined
  /** Chủ đồ báo người thuê không trả đồ (khác với báo hư hỏng) */
  notReturned?: boolean
  now: number
}

/**
 * Tiêu đề và lời nhắc của đơn "Đang khiếu nại". Chỉ nhắc hạn 72 giờ khi bên bị khiếu nại
 * chưa phản hồi và còn hạn; đã phản hồi hoặc hết hạn thì nói rõ đang chờ quản trị viên
 * (BUG-03 test prod 11/12).
 */
export function disputingStatusText({ isOwner, claimant, dispute, notReturned = false, now }: DisputingStatusInput): {
  title: string
  text: string
} {
  const viewerIsClaimant = (claimant === 'owner') === isOwner
  const responded = Boolean(dispute?.response)
  const expired = dispute ? new Date(dispute.replyDueAt).getTime() <= now : false
  const waitingReply = !responded && !expired

  if (claimant === 'renter') {
    if (viewerIsClaimant) {
      return {
        title: 'Đã gửi khiếu nại',
        text: waitingReply
          ? 'Chủ đồ có 72 giờ để phản hồi, sau đó quản trị viên ToyFlow xem ảnh của hai bên rồi quyết định phần tiền thuê.'
          : `${responded ? 'Chủ đồ đã phản hồi' : 'Chủ đồ không phản hồi trong hạn'}. Quản trị viên ToyFlow đang xem ảnh của hai bên rồi quyết định phần tiền thuê.`,
      }
    }
    return {
      title: 'Người thuê khiếu nại tình trạng đồ chơi',
      text: waitingReply
        ? 'Xem nội dung khiếu nại và gửi phản hồi kèm ảnh trong 72 giờ. Tiền thuê và tiền cọc được giữ đến khi có phán quyết.'
        : `${responded ? 'Bạn đã gửi phản hồi' : 'Đã hết hạn phản hồi'}. Tiền thuê và tiền cọc được giữ trong lúc quản trị viên ToyFlow xem xét và ra phán quyết.`,
    }
  }

  if (notReturned) {
    const held = 'Tiền thuê và tiền cọc đang được ToyFlow giữ.'
    if (viewerIsClaimant) {
      return {
        title: 'Đã báo người thuê không trả đồ',
        text: waitingReply
          ? `${held} Người thuê có 72 giờ để phản hồi, sau đó quản trị viên quyết định phần tiền cọc.`
          : `${held} ${responded ? 'Người thuê đã phản hồi' : 'Người thuê không phản hồi trong hạn'}, quản trị viên đang xem xét.`,
      }
    }
    return {
      title: 'Chủ đồ báo bạn không trả đồ',
      text: waitingReply
        ? `${held} Bạn có 72 giờ để phản hồi. Nếu đã gửi trả, hãy kèm ảnh biên nhận; nếu không, bạn có thể mất toàn bộ tiền cọc.`
        : `${held} ${responded ? 'Bạn đã gửi phản hồi' : 'Đã hết hạn phản hồi'}, quản trị viên đang xem xét.`,
    }
  }

  if (viewerIsClaimant) {
    return {
      title: 'Đã mở khiếu nại hư hỏng',
      text: 'Quản trị viên ToyFlow sẽ xem ảnh lúc giao, lúc trả và ảnh bằng chứng của bạn rồi quyết định phần tiền cọc.',
    }
  }
  return {
    title: 'Chủ đồ báo đồ chơi bị hư hỏng',
    text: waitingReply
      ? 'Tiền thuê và tiền cọc đang được giữ trong lúc quản trị viên ToyFlow xem xét. Bạn có 72 giờ để phản hồi kèm ảnh lúc nhận và lúc trả.'
      : `${responded ? 'Bạn đã gửi phản hồi' : 'Đã hết hạn phản hồi'}. Tiền thuê và tiền cọc được giữ trong lúc quản trị viên ToyFlow xem xét và ra phán quyết.`,
  }
}
