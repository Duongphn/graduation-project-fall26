import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../services/http-client'
import { createTestQueryClient, renderWithProviders } from '../test/render'
import type { ToyDetail } from '../features/toy-catalog/toy-catalog-api'
import { OwnerCard } from './toy-detail-page'

vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const get = vi.mocked(httpClient.get)
const tokenWithRole = (role: string) => `h.${btoa(JSON.stringify({ role }))}.s`
const profileCalls = () => get.mock.calls.filter(([url]) => String(url) === '/users/profile').length
const toy = { id: 't1', owner: { id: 'o1', displayName: 'Chủ đồ' } } as unknown as ToyDetail

const renderCard = () =>
  renderWithProviders(
    <MemoryRouter>
      <OwnerCard toy={toy} />
    </MemoryRouter>,
    createTestQueryClient(),
  )

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  get.mockResolvedValue({ data: { success: true, data: { id: 'u1' } } } as never)
})

// GET /users/profile is for user accounts only: the server answers 403 to an Admin token.
describe('OwnerCard profile lookup', () => {
  it('does not load a user profile for an Admin', async () => {
    localStorage.setItem('toyflow-access-token', tokenWithRole('ADMIN'))
    renderCard()
    await new Promise((r) => setTimeout(r, 30))
    expect(profileCalls()).toBe(0)
  })

  it('loads the profile for a signed-in user (to hide chat with oneself)', async () => {
    localStorage.setItem('toyflow-access-token', tokenWithRole('USER'))
    renderCard()
    await vi.waitFor(() => expect(profileCalls()).toBe(1))
  })
})
