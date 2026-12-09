import type { LoaderFunction } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../services/http-client'
import { router } from './app-routes'
import { PATHS } from './paths'

vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const get = vi.mocked(httpClient.get)
const tokenWithRole = (role: string) => `h.${btoa(JSON.stringify({ role }))}.s`

const runLoader = async (path: string) => {
  // Các trang là con của route gốc (RootRoute: đặt lại vị trí cuộn)
  const route = router.routes[0]?.children?.find((r) => r.path === path)
  const loader = route?.loader as LoaderFunction
  return loader({
    request: new Request(`http://localhost${path}`),
    params: {},
    context: undefined,
  } as unknown as Parameters<LoaderFunction>[0])
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  get.mockResolvedValue({ data: { success: true, data: { items: [], pagination: {} } } } as never)
})

// User pages answer 403 to an Admin token; RequireAuth sends the Admin to /admin instead.
describe('loaders of user-only pages', () => {
  it('call no API for an Admin (e.g. /donations -> /donation-requests/incoming)', async () => {
    localStorage.setItem('toyflow-access-token', tokenWithRole('ADMIN'))
    await runLoader(PATHS.myDonations)
    await runLoader(PATHS.wallet)
    expect(get).not.toHaveBeenCalled()
  })

  it('still preload the data for a signed-in user', async () => {
    localStorage.setItem('toyflow-access-token', tokenWithRole('USER'))
    await runLoader(PATHS.myDonations)
    expect(get.mock.calls.some(([url]) => String(url).includes('/donation-requests/incoming'))).toBe(true)
  })
})
