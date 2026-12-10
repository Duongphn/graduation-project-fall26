import { renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { useChatUnreadCount } from './chat-queries'
import { httpClient } from '../../services/http-client'

vi.mock('../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/http-client')>()),
  httpClient: { get: vi.fn(), defaults: { baseURL: '/api/v1' } },
}))

const get = vi.mocked(httpClient.get)
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
)
const tokenWithRole = (role: string) => `h.${btoa(JSON.stringify({ role }))}.s`

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

describe('useChatUnreadCount', () => {
  it('does not ask an Admin for the unread count (the inbox is for users; 403 for Admin)', async () => {
    localStorage.setItem('toyflow-access-token', tokenWithRole('ADMIN'))
    const { result } = renderHook(() => useChatUnreadCount(), { wrapper })

    await new Promise((r) => setTimeout(r, 20))
    expect(result.current).toBe(0)
    expect(get.mock.calls.some(([url]) => String(url).includes('/conversations/unread-count'))).toBe(false)
  })

  it('asks a signed-in user for the unread count', async () => {
    localStorage.setItem('toyflow-access-token', tokenWithRole('USER'))
    get.mockResolvedValue({ data: { success: true, data: { count: 3 } } } as never)
    renderHook(() => useChatUnreadCount(), { wrapper })

    await vi.waitFor(() =>
      expect(get.mock.calls.some(([url]) => String(url).includes('/conversations/unread-count'))).toBe(true),
    )
  })
})
