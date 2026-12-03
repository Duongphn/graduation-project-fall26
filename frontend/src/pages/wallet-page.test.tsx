import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WalletTransaction, WithdrawalRequest } from '../features/wallet/wallet-api'
import { PATHS } from '../routes/paths'
import { httpClient } from '../services/http-client'
import { renderWithProviders } from '../test/render'
import { WalletPage } from './wallet-page'

// View Wallet Transactions: available / held balances, the history filtered by type and by
// direction (money in / out), 10 per page, and the withdrawal button rule.

vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))
vi.mock('../layouts/account/account-layout', () => ({
  AccountLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const get = vi.mocked(httpClient.get)

const transaction = (index: number, overrides: Partial<WalletTransaction> = {}): WalletTransaction => ({
  id: `64f00000000000000000000${index}`,
  amount: 100_000,
  type: 'credit',
  description: `Giao dịch ${index}`,
  reference: { kind: 'payment', id: `p${index}` },
  createdAt: '2026-11-20T03:00:00.000Z',
  ...overrides,
})

const envelope = (data: unknown) => ({ data: { success: true, data } })
const listPage = <T,>(items: T[], total = items.length, page = 1, limit = 10) => ({
  items,
  total,
  page,
  limit,
  totalPages: Math.max(1, Math.ceil(total / limit)),
})

interface Answers {
  wallet?: { availableBalance: number; holdingBalance: number } | Error
  history?: (params: Record<string, unknown>) => ReturnType<typeof listPage<WalletTransaction>> | Error
  withdrawals?: WithdrawalRequest[]
}

const answer = ({ wallet = { availableBalance: 1_250_000, holdingBalance: 300_000 }, history, withdrawals = [] }: Answers) =>
  get.mockImplementation(async (url, config) => {
    if (url === '/wallets/me') {
      if (wallet instanceof Error) throw wallet
      return envelope({ ...wallet, balance: wallet.availableBalance, currency: 'VND' })
    }
    if (url === '/wallets/me/transactions') {
      const result = history ? history(config?.params as Record<string, unknown>) : listPage([transaction(1)])
      if (result instanceof Error) throw result
      return envelope(result)
    }
    if (url === '/wallets/withdrawals') return envelope(listPage(withdrawals, withdrawals.length, 1, 5))
    if (url === '/settings/public') return envelope({ withdrawal: { minAmount: 50_000, maxAmount: 20_000_000 } })
    throw new Error(`not mocked: ${String(url)}`)
  })

const historyCalls = () =>
  get.mock.calls.filter(([url]) => url === '/wallets/me/transactions').map(([, config]) => config?.params as Record<string, unknown>)

const renderPage = (url: string = PATHS.wallet) => {
  const router = createMemoryRouter([{ path: PATHS.wallet, element: <WalletPage /> }], { initialEntries: [url] })
  renderWithProviders(<RouterProvider router={router} />)
  return { router, user: userEvent.setup() }
}

beforeEach(() => {
  get.mockReset()
})

describe('Wallet screen – balances', () => {
  it('shows the available and the held balance separately', async () => {
    answer({})
    renderPage()

    const available = screen.getByRole('region', { name: 'Số dư khả dụng' })
    const held = screen.getByRole('region', { name: 'Đang tạm giữ' })
    expect(await within(available).findByText('1.250.000 ₫')).toBeInTheDocument()
    expect(within(held).getByText('300.000 ₫')).toBeInTheDocument()
    expect(document.title).toBe('Ví ToyFlow | ToyFlow')
  })

  it('shows an error with a retry when the wallet cannot be loaded', async () => {
    answer({ wallet: new Error('Network Error') })
    const { user } = renderPage()

    const retry = await screen.findByRole('button', { name: /Thử lại/ }, { timeout: 5_000 })
    answer({})
    await user.click(retry)
    expect(await screen.findByText('1.250.000 ₫')).toBeInTheDocument()
  })
})

describe('Wallet screen – history', () => {
  it('asks for the newest page of 10 without filters', async () => {
    answer({})
    renderPage()

    expect(await screen.findByText('Giao dịch 1')).toBeInTheDocument()
    expect(historyCalls()[0]).toEqual({ page: 1, limit: 10 })
  })

  it('filters by transaction type (sent as `kind`) and keeps it in the URL', async () => {
    answer({})
    const { router, user } = renderPage()
    await screen.findByText('Giao dịch 1')

    const types = screen.getByRole('group', { name: 'Loại giao dịch' })
    await user.click(within(types).getByRole('button', { name: 'Thuê đồ chơi' }))

    await waitFor(() => expect(historyCalls().at(-1)).toEqual({ page: 1, limit: 10, kind: 'rental_order' }))
    expect(router.state.location.search).toBe('?type=rental')
  })

  it('filters by direction (sent as `type`), combined with the type filter', async () => {
    answer({})
    const { router, user } = renderPage(`${PATHS.wallet}?type=topup`)
    await screen.findByText('Giao dịch 1')

    await user.click(within(screen.getByRole('group', { name: 'Tiền vào hoặc tiền ra' })).getByRole('button', { name: 'Tiền ra' }))

    await waitFor(() => expect(historyCalls().at(-1)).toEqual({ page: 1, limit: 10, kind: 'payment', type: 'debit' }))
    expect(new URLSearchParams(router.state.location.search).get('direction')).toBe('debit')
  })

  it('pages through the history and goes back to page 1 when a filter changes', async () => {
    answer({ history: (params) => listPage([transaction(Number(params.page))], 25, Number(params.page)) })
    const { router, user } = renderPage()
    await screen.findByText('Giao dịch 1')

    await user.click(screen.getByTitle('2'))
    expect(await screen.findByText('Giao dịch 2')).toBeInTheDocument()
    expect(historyCalls().at(-1)).toMatchObject({ page: 2 })
    expect(router.state.location.search).toBe('?page=2')

    await user.click(within(screen.getByRole('group', { name: 'Loại giao dịch' })).getByRole('button', { name: 'Rút tiền' }))
    await waitFor(() => expect(historyCalls().at(-1)).toMatchObject({ page: 1, kind: 'withdrawal' }))
  })

  it('hides the pagination when everything fits on one page', async () => {
    answer({ history: () => listPage([transaction(1)], 10) })
    renderPage()
    await screen.findByText('Giao dịch 1')
    expect(screen.queryByTitle('2')).not.toBeInTheDocument()
  })

  it('moves an out-of-range page (old link) back to the last page', async () => {
    answer({ history: (params) => listPage([transaction(Number(params.page))], 25, Number(params.page)) })
    const { router } = renderPage(`${PATHS.wallet}?page=9`)

    await waitFor(() => expect(router.state.location.search).toBe('?page=3'))
    expect(await screen.findByText('Giao dịch 3')).toBeInTheDocument()
  })

  it('ignores unknown filter values in the URL', async () => {
    answer({})
    renderPage(`${PATHS.wallet}?type=lottery&direction=sideways&page=-4`)
    await screen.findByText('Giao dịch 1')
    expect(historyCalls()[0]).toEqual({ page: 1, limit: 10 })
  })

  it('says no transaction matches a filter, or that the wallet has none yet', async () => {
    answer({ history: () => listPage([]) })
    const { user } = renderPage()

    expect(await screen.findByText('Ví của bạn chưa có giao dịch nào.')).toBeInTheDocument()
    await user.click(within(screen.getByRole('group', { name: 'Tiền vào hoặc tiền ra' })).getByRole('button', { name: 'Tiền vào' }))
    expect(await screen.findByText('Không có giao dịch nào khớp bộ lọc.')).toBeInTheDocument()
  })
})

describe('Wallet screen – withdrawal button', () => {
  const pending: WithdrawalRequest = {
    id: '650000000000000000000001',
    code: 'WD-0001',
    amount: 200_000,
    bankInfo: { bankName: 'Vietcombank', accountNumber: '0123456789', accountHolderName: 'NGUYEN VAN A' },
    status: 'pending',
    createdAt: '2026-11-20T03:00:00.000Z',
    updatedAt: '2026-11-20T03:00:00.000Z',
  }

  it('allows one pending withdrawal at a time', async () => {
    answer({ withdrawals: [pending] })
    renderPage()

    expect(await screen.findByText(/Bạn có một lệnh đang chờ xử lý/)).toBeInTheDocument()
    // The header button, not the "Rút tiền" type filter chip
    const button = screen.getAllByRole('button', { name: /Rút tiền/ }).find((element) => !element.closest('[role="group"]'))!
    expect(button).toBeDisabled()
    expect(button).toHaveAttribute('title', 'Bạn đang có một lệnh rút chờ xử lý')
  })

  it('opens the withdrawal dialog when nothing is pending', async () => {
    answer({ withdrawals: [{ ...pending, status: 'completed' }] })
    const { user } = renderPage()

    await screen.findByText('1.250.000 ₫')
    const button = screen.getAllByRole('button', { name: /Rút tiền/ }).find((element) => !element.closest('[role="group"]'))!
    expect(button).toBeEnabled()
    await user.click(button)
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })
})
