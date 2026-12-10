import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../../../services/http-client'
import { createTestQueryClient, renderWithProviders } from '../../../test/render'
import { RequestDonationCard } from './request-donation-card'

vi.mock('../../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const get = vi.mocked(httpClient.get)
const tokenWithRole = (role: string) => `h.${btoa(JSON.stringify({ role }))}.s`
const profileCalls = () => get.mock.calls.filter(([url]) => String(url) === '/users/profile').length

const renderCard = () => {
  const router = createMemoryRouter(
    [{ path: '/toys/:id', element: <RequestDonationCard toyId="t1" ownerId="o1" /> }],
    { initialEntries: ['/toys/t1'] },
  )
  renderWithProviders(<RouterProvider router={router} />, createTestQueryClient())
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  get.mockResolvedValue({ data: { success: true, data: { id: 'u1', verificationStatus: 'verified' } } } as never)
})

// GET /users/profile is for user accounts only: the server answers 403 to an Admin token.
describe('RequestDonationCard profile lookup', () => {
  it('does not load a user profile for an Admin', async () => {
    localStorage.setItem('toyflow-access-token', tokenWithRole('ADMIN'))
    renderCard()
    await new Promise((r) => setTimeout(r, 30))
    expect(profileCalls()).toBe(0)
  })

  it('loads the profile for a signed-in user', async () => {
    localStorage.setItem('toyflow-access-token', tokenWithRole('USER'))
    renderCard()
    await vi.waitFor(() => expect(profileCalls()).toBe(1))
  })
})
