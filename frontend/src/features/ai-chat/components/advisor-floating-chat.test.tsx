import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../../../services/http-client'
import { clearAuthTokens, saveAuthTokens } from '../../../services/token-storage'
import { renderWithProviders } from '../../../test/render'
import type { ToyAdviceDTO } from '../ai-chat-api'
import { AdvisorFloatingChat } from './advisor-floating-chat'

const renderChat = () =>
  renderWithProviders(
    <MemoryRouter initialEntries={['/toys?type=rent']}>
      <AdvisorFloatingChat />
    </MemoryRouter>,
  )

const answer: ToyAdviceDTO = {
  advice: 'Mình gợi ý món này nhé.',
  listings: [
    {
      id: '66a000000000000000000001',
      name: 'Bộ xếp hình gỗ',
      listingType: 'rent',
      priceOrRate: 40_000,
      condition: 'Tốt',
      image: '',
      reason: 'Hợp tuổi.',
    },
  ],
  filters: { ageYears: 4, category: 'any', listingType: 'rent', maxPrice: null, area: '' },
  source: 'ai',
}

/** Access token giả chỉ có phần payload chứa vai trò (frontend chỉ đọc claim role). */
const signInAs = (role: 'USER' | 'ADMIN') => {
  const payload = btoa(JSON.stringify({ sub: '66b000000000000000000001', role }))
  saveAuthTokens({ accessToken: `x.${payload}.y`, refreshToken: 'refresh' }, false)
}

afterEach(() => {
  vi.restoreAllMocks()
  clearAuthTokens()
})

describe('AdvisorFloatingChat', () => {
  it('shows only the floating button until it is opened', async () => {
    renderChat()

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Mở trợ lý AI Robo tư vấn đồ chơi' }))

    expect(screen.getByRole('dialog', { name: 'Trợ lý AI Robo' })).toBeInTheDocument()
    expect(screen.getByLabelText('Nhập câu hỏi cho trợ lý AI')).toHaveFocus()
  })

  it('closes with Escape and gives focus back to the button', async () => {
    renderChat()
    const toggle = screen.getByRole('button', { name: 'Mở trợ lý AI Robo tư vấn đồ chơi' })
    await userEvent.click(toggle)

    await userEvent.keyboard('{Escape}')

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(toggle).toHaveFocus()
  })

  it('sends the question to the advisor API and shows the suggested toys', async () => {
    const post = vi.spyOn(httpClient, 'post').mockResolvedValueOnce({ data: { success: true, data: answer } })
    renderChat()
    await userEvent.click(screen.getByRole('button', { name: 'Mở trợ lý AI Robo tư vấn đồ chơi' }))

    await userEvent.type(screen.getByLabelText('Nhập câu hỏi cho trợ lý AI'), 'Bé 4 tuổi thích xếp hình{Enter}')

    expect(post).toHaveBeenCalledWith(
      '/ai/toy-advice',
      expect.objectContaining({ message: 'Bé 4 tuổi thích xếp hình' }),
      expect.anything(),
    )
    await waitFor(() => expect(screen.getByText('Mình gợi ý món này nhé.')).toBeInTheDocument())
    expect(screen.getByRole('link', { name: /Bộ xếp hình gỗ/ })).toHaveAttribute(
      'href',
      '/toys/66a000000000000000000001',
    )
  })

  it('shows the Robo button for an Admin account', () => {
    signInAs('ADMIN')
    renderChat()

    expect(screen.getByRole('button', { name: 'Mở trợ lý AI Robo tư vấn đồ chơi' })).toBeInTheDocument()
  })

  it('shows the Robo button for a signed-in user', () => {
    signInAs('USER')
    renderChat()

    expect(screen.getByRole('button', { name: 'Mở trợ lý AI Robo tư vấn đồ chơi' })).toBeInTheDocument()
  })

  it('asks a guest to sign in and comes back to the same list', async () => {
    renderChat()
    await userEvent.click(screen.getByRole('button', { name: 'Mở trợ lý AI Robo tư vấn đồ chơi' }))

    expect(screen.getByRole('link', { name: 'Đăng nhập' })).toHaveAttribute(
      'href',
      `/login?redirect=${encodeURIComponent('/toys?type=rent')}`,
    )
  })

  it('renders an over-budget badge on relaxed cards (DEF-ST-04)', async () => {
    const overBudgetAnswer: ToyAdviceDTO = {
      ...answer,
      listings: [{ ...answer.listings[0]!, overBudget: true }],
    }
    vi.spyOn(httpClient, 'post').mockResolvedValueOnce({ data: { success: true, data: overBudgetAnswer } })
    renderChat()
    await userEvent.click(screen.getByRole('button', { name: 'Mở trợ lý AI Robo tư vấn đồ chơi' }))

    await userEvent.type(screen.getByLabelText('Nhập câu hỏi cho trợ lý AI'), 'Bé 4 tuổi dưới 30k{Enter}')

    await waitFor(() => expect(screen.getByText('Vượt ngân sách')).toBeInTheDocument())
  })

  it('links to the search page when the AI is down and the need is unknown (MSG48, DEF-UT-05)', async () => {
    const msg48: ToyAdviceDTO = {
      advice: 'Trợ lý AI hiện chưa sẵn sàng. Bạn vui lòng dùng chức năng Tìm kiếm nhé.',
      listings: [],
      filters: { ageYears: null, category: 'any', listingType: 'any', maxPrice: null, area: '' },
      source: 'fallback',
    }
    vi.spyOn(httpClient, 'post')
      .mockResolvedValueOnce({ data: { success: true, data: msg48 } })
      .mockResolvedValueOnce({ data: { success: true, data: answer } })
    renderChat()
    await userEvent.click(screen.getByRole('button', { name: 'Mở trợ lý AI Robo tư vấn đồ chơi' }))

    await userEvent.type(screen.getByLabelText('Nhập câu hỏi cho trợ lý AI'), 'Gợi ý vài món hay{Enter}')

    await waitFor(() => expect(screen.getByText(msg48.advice)).toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'Mở trang Tìm kiếm' })).toHaveAttribute('href', '/toys')

    // A normal answer with toys has no search link
    await userEvent.type(screen.getByLabelText('Nhập câu hỏi cho trợ lý AI'), 'Bé 4 tuổi{Enter}')
    await waitFor(() => expect(screen.getByText('Mình gợi ý món này nhé.')).toBeInTheDocument())
    expect(screen.getAllByRole('link', { name: 'Mở trang Tìm kiếm' })).toHaveLength(1)
  })
})
