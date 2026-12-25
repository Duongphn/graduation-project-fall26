import { describe, expect, it } from 'vitest'
import { historyNoteText } from './rental-display'

// DEF-ST-53: mã nội bộ của server không hiện ra lịch sử đơn
describe('historyNoteText', () => {
  it.each([
    ['cancel:RENTER: Đổi ý', 'Lý do huỷ: Đổi ý'],
    ['cancel:OWNER: Lý do: có dấu hai chấm\nvà xuống dòng', 'Lý do huỷ: Lý do: có dấu hai chấm\nvà xuống dòng'],
    ['cancel:OWNER:', undefined],
    ['system:OWNER_RESPONSE', 'Chủ đồ không phản hồi trong thời hạn.'],
    ['system:PAYMENT', 'Người thuê không thanh toán trong thời hạn.'],
    ['system:RECEIPT_CONFIRM - auto', 'Người thuê không xác nhận trong thời hạn nên hệ thống tự xác nhận đã nhận đồ.'],
    ['system:SETTLEMENT', 'Chủ đồ không kiểm tra trong thời hạn nên đơn được quyết toán là còn tốt.'],
    ['system:NEW_TIMER', undefined],
    ['Đồ bị trầy', 'Đồ bị trầy'],
    ['', undefined],
    [undefined, undefined],
  ])('%j -> %j', (note, text) => expect(historyNoteText(note)).toBe(text))
})
