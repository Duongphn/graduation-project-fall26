import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../../test/render'
import { disputesApi } from '../api'
import type { DisputeDetail } from '../types'
import { DisputeCaseCard } from './DisputeCasePanels'
import { DisputeConversationCard } from './DisputeConversationCard'

vi.mock('../api', () => ({ disputesApi: { conversation: vi.fn() } }))

const conversation = vi.mocked(disputesApi.conversation)

const dispute = {
  id: 'd1',
  code: 'DP1',
  status: 'resolved',
  reason: 'DAMAGED_ON_RETURN',
  claimant: 'owner',
  openedAt: '2026-11-22T13:42:00.000Z',
  replyDueAt: '2026-11-25T13:42:00.000Z',
  frozenAmount: 350_000,
  order: { id: 'o1', code: 'RO1', status: 'DISPUTING' },
  toy: null,
  owner: { id: 'owner', fullName: 'Chủ Đồ', rating: { average: 4.3, count: 3 } },
  renter: { id: 'renter', fullName: 'Người Thuê', trustScore: 80 },
  rentalOrder: { pricing: { rentalFee: 150_000, depositAmount: 200_000 } },
  history: [],
} as unknown as DisputeDetail

const message = (id: string, senderId: string, senderName: string, text: string) => ({
  id,
  senderId,
  senderName,
  text,
  images: [],
  masked: text.includes('***'),
  createdAt: '2026-11-22T01:00:00.000Z',
})

beforeEach(() => vi.clearAllMocks())

describe('Hồ sơ khiếu nại cho Admin (UC19, DEF-ST-33)', () => {
  it('hiện sao trung bình của chủ đồ và điểm tin cậy của người thuê', () => {
    renderWithProviders(<DisputeCaseCard dispute={dispute} />)
    expect(screen.getByText('4,3/5 ★ (3 đánh giá)')).toBeInTheDocument()
    expect(screen.getByText('Điểm tin cậy 80')).toBeInTheDocument()
  })

  it('chủ đồ chưa được đánh giá', () => {
    const owner = { ...dispute.owner!, rating: { average: null, count: 0 } }
    renderWithProviders(<DisputeCaseCard dispute={{ ...dispute, owner }} />)
    expect(screen.getByText('Chưa có đánh giá')).toBeInTheDocument()
  })

  it('chỉ tải tin nhắn khi Admin bấm xem, chỉ đọc và phân biệt hai bên', async () => {
    conversation.mockResolvedValue({
      id: 'c1',
      participants: [],
      messages: [message('m1', 'renter', 'Người Thuê', 'Gọi tôi ***'), message('m2', 'owner', 'Chủ Đồ', 'Càng bị gãy')],
      hasEarlier: false,
      hasLater: false,
    })
    renderWithProviders(<DisputeConversationCard dispute={dispute} />)
    expect(conversation).not.toHaveBeenCalled()
    expect(screen.getByText(/Lượt xem được ghi vào nhật ký hệ thống/)).toBeInTheDocument()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Xem tin nhắn' }))
    const [first, second] = within(await screen.findByRole('list')).getAllByRole('listitem')
    expect(first).toHaveTextContent('Gọi tôi ***')
    expect(within(first).getAllByText('Người thuê')).toHaveLength(1)
    expect(within(second).getAllByText('Chủ đồ')).toHaveLength(1)
    expect(conversation).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('đơn chưa có tin nhắn', async () => {
    conversation.mockResolvedValue(null)
    renderWithProviders(<DisputeConversationCard dispute={dispute} />)
    await userEvent.setup().click(screen.getByRole('button', { name: 'Xem tin nhắn' }))
    await waitFor(() => expect(screen.getByText('Hai bên chưa nhắn tin về đơn thuê này.')).toBeInTheDocument())
  })
})
