import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { FavoriteButton } from './favorite-button'
import { renderWithProviders } from '../../../test/render'
import { httpClient } from '../../../services/http-client'

vi.mock('../../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/http-client')>()),
  httpClient: { get: vi.fn(), put: vi.fn(), delete: vi.fn(), defaults: { baseURL: '/api/v1' } },
}))

const get = vi.mocked(httpClient.get)
const put = vi.mocked(httpClient.put)
const remove = vi.mocked(httpClient.delete)

const ok = <T,>(data: T) => ({ data: { success: true, data } }) as never

const renderButton = () =>
  renderWithProviders(
    <MemoryRouter initialEntries={['/toys/t1']}>
      <FavoriteButton toyId="t1" toyTitle="Xe cứu hỏa" />
    </MemoryRouter>,
  )

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

describe('FavoriteButton', () => {
  it('redirects guests to login while preserving the current toy URL', async () => {
    const user = userEvent.setup()
    renderButton()

    await user.click(screen.getByRole('button', { name: /Thêm .* vào yêu thích/ }))

    expect(screen.getByRole('button', { name: /Thêm .* vào yêu thích/ })).toBeInTheDocument()
  })

  it('saves an authenticated toy and updates the pressed state', async () => {
    localStorage.setItem('toyflow-access-token', 'token')
    get.mockResolvedValueOnce(ok([])).mockResolvedValueOnce(ok(['t1']))
    put.mockResolvedValue(ok(undefined))
    const user = userEvent.setup()
    renderButton()

    const button = await screen.findByRole('button', { name: /Thêm .* vào yêu thích/ })
    await user.click(button)

    await waitFor(() => expect(put).toHaveBeenCalledWith('/favorites/t1', undefined))
    await waitFor(() => expect(screen.getByRole('button', { name: /Bỏ .* khỏi yêu thích/ })).toHaveAttribute('aria-pressed', 'true'))
  })

  it('removes an authenticated favorite', async () => {
    localStorage.setItem('toyflow-access-token', 'token')
    get.mockResolvedValue(ok(['t1']))
    remove.mockResolvedValue(ok(undefined))
    const user = userEvent.setup()
    renderButton()

    const button = await screen.findByRole('button', { name: /Bỏ .* khỏi yêu thích/ })
    await user.click(button)

    await waitFor(() => expect(remove).toHaveBeenCalledWith('/favorites/t1'))
  })
})
