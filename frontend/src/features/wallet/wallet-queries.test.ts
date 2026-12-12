import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import { walletApi } from './wallet-api'
import {
  isIsoDate,
  parseWalletHistorySearch,
  toWalletHistorySearch,
  walletKeys,
  walletTransactionsQuery,
} from './wallet-queries'

describe('wallet history URL filters', () => {
  it('reads type, direction and page from the URL', () => {
    expect(parseWalletHistorySearch(new URLSearchParams('type=rental&direction=debit&page=3'))).toEqual({
      type: 'rental',
      direction: 'debit',
      page: 3,
    })
  })

  it('drops unknown values and bad pages', () => {
    expect(parseWalletHistorySearch(new URLSearchParams('type=gift&direction=up&page=-2'))).toEqual({
      type: undefined,
      direction: undefined,
      page: 1,
    })
    expect(parseWalletHistorySearch(new URLSearchParams('page=1.5'))).toMatchObject({ page: 1 })
  })

  it('writes only the filters that are set (page 1 is the default)', () => {
    expect(toWalletHistorySearch({ type: 'topup', page: 1 }).toString()).toBe('type=topup')
    expect(toWalletHistorySearch({ direction: 'credit', page: 2 }).toString()).toBe('direction=credit&page=2')
    expect(toWalletHistorySearch({ page: 1 }).toString()).toBe('')
  })

  // BUG-06: date range of the history
  it('reads and writes the date range as YYYY-MM-DD', () => {
    expect(parseWalletHistorySearch(new URLSearchParams('from=2026-12-01&to=2026-12-10&page=2'))).toEqual({
      from: '2026-12-01',
      to: '2026-12-10',
      page: 2,
    })
    expect(toWalletHistorySearch({ from: '2026-12-01', to: '2026-12-10', page: 1 }).toString()).toBe(
      'from=2026-12-01&to=2026-12-10',
    )
    expect(parseWalletHistorySearch(new URLSearchParams('to=2026-12-10'))).toMatchObject({ to: '2026-12-10' })
  })

  it('drops bad dates and a reversed range', () => {
    expect(parseWalletHistorySearch(new URLSearchParams('from=2026-02-30&to=10/12/2026'))).toMatchObject({
      from: undefined,
      to: undefined,
    })
    expect(parseWalletHistorySearch(new URLSearchParams('from=2026-12-11&to=2026-12-10'))).toMatchObject({
      from: undefined,
      to: undefined,
    })
    expect(isIsoDate('2028-02-29')).toBe(true)
    expect(isIsoDate('2026-13-01')).toBe(false)
  })

  it('sends the range to the server as startDate / endDate', async () => {
    const transactions = vi.spyOn(walletApi, 'transactions').mockResolvedValue({
      items: [],
      pagination: { page: 1, pageSize: 10, totalItems: 0, totalPages: 0 },
    } as unknown as Awaited<ReturnType<typeof walletApi.transactions>>)
    await new QueryClient().fetchQuery(
      walletTransactionsQuery({ type: 'topup', from: '2026-12-01', to: '2026-12-10', page: 1 }),
    )
    expect(transactions).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, startDate: '2026-12-01', endDate: '2026-12-10' }),
    )
    transactions.mockRestore()
  })

  it('keeps the history keys under the balance key so one invalidation refreshes both', () => {
    expect(walletKeys.transactions({ page: 1 }).slice(0, walletKeys.me.length)).toEqual([...walletKeys.me])
  })

  it('reads and serializes startDate and endDate, dropping invalid or inverted ranges', () => {
    expect(
      parseWalletHistorySearch(new URLSearchParams('startDate=2026-11-25&endDate=2026-11-27')),
    ).toEqual({
      type: undefined,
      direction: undefined,
      startDate: '2026-11-25',
      endDate: '2026-11-27',
      page: 1,
    })

    expect(
      parseWalletHistorySearch(new URLSearchParams('startDate=2026-02-30&endDate=2026-11-27')),
    ).toEqual({
      type: undefined,
      direction: undefined,
      endDate: '2026-11-27',
      page: 1,
    })

    expect(
      parseWalletHistorySearch(new URLSearchParams('startDate=2026-11-28&endDate=2026-11-20')),
    ).toEqual({
      type: undefined,
      direction: undefined,
      page: 1,
    })

    expect(
      toWalletHistorySearch({ startDate: '2026-11-25', endDate: '2026-11-27', page: 1 }).toString(),
    ).toBe('startDate=2026-11-25&endDate=2026-11-27')
  })
})
