import type { RentalDispute } from './rental-orders-api'

export interface DisputingStatusInput {
  /** Người xem là chủ đồ của đơn */
  isOwner: boolean
  /** Bên mở khiếu nại: người thuê khi nhận đồ (UC17), chủ đồ khi đối soát Hư hỏng (UC11) */
  claimant: 'owner' | 'renter'
  /** Khiếu nại của đơn; chưa tải xong thì coi như bên kia chưa phản hồi và còn hạn */
  dispute?: Pick<RentalDispute, 'response' | 'replyDueAt'> | undefined
  now: number
}

/**
 * Tiêu đề và lời nhắc của đơn "Đang khiếu nại". Chỉ nhắc hạn 72 giờ khi bên bị khiếu nại
 * chưa phản hồi và còn hạn; đã phản hồi hoặc hết hạn thì nói rõ đang chờ quản trị viên
 * (BUG-03 test prod 11/12).
 */
export function disputingStatusText({ isOwner, claimant, dispute, now }: DisputingStatusInput): {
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
