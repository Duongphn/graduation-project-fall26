import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { renderWithProviders } from '../../../test/render'
import { categoriesApi } from '../../categories/api'
import { organizationsApi } from '../api'
import { OrganizationsPage } from './OrganizationsPage'

// No network: the api modules are replaced; the list is empty.
vi.mock('../api', () => ({
  organizationsApi: { list: vi.fn(), get: vi.fn(), create: vi.fn(), update: vi.fn() },
}))
vi.mock('../../categories/api', () => ({
  categoriesApi: { adminOptions: vi.fn() },
}))

beforeEach(() => {
  vi.mocked(organizationsApi.list).mockResolvedValue({
    data: [],
    pagination: { page: 1, limit: 10, total: 0, totalPages: 0, hasNextPage: false },
  } as never)
  vi.mocked(categoriesApi.adminOptions).mockResolvedValue([] as never)
})

// DEF-ST-80 (R5.4 TC-ACC-002): closing the form with Esc or "Huỷ" gives the keyboard focus back
// to the "Thêm tổ chức" button instead of losing it to the page body.
describe('OrganizationsPage form focus', () => {
  it.each([
    ['Esc', async (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ['Huỷ', async (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: 'Huỷ' }))],
  ])('returns the focus to the opening button after %s', async (_how, close) => {
    const user = userEvent.setup()
    renderWithProviders(
      <MemoryRouter>
        <OrganizationsPage />
      </MemoryRouter>,
    )
    const add = screen.getByRole('button', { name: /Thêm tổ chức/ })
    await user.click(add)
    expect(await screen.findByText('Thêm tổ chức từ thiện')).toBeInTheDocument()

    await close(user)
    await waitFor(() => expect(document.activeElement).toBe(add))
  })
})
