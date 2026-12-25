import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { AxiosRequestConfig } from 'axios'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ToyBoxItem } from '../features/toy-box/toy-box-api'
import { PATHS } from '../routes/paths'
import { httpClient } from '../services/http-client'
import { renderWithProviders } from '../test/render'
import { ToyBoxPage } from './toy-box-page'

// Không gọi mạng: thay axios, mỗi test quyết định máy chủ trả gì.
vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

vi.mock('../layouts/account/account-layout', () => ({
  AccountLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const get = vi.mocked(httpClient.get)
const del = vi.mocked(httpClient.delete)

const item = (id: string, title: string, extra: Partial<ToyBoxItem> = {}): ToyBoxItem => ({
  id,
  source: 'purchase',
  sourceId: `po-${id}`,
  originalToyId: `toy-${id}`,
  acquiredAt: '2026-10-01T03:00:00.000Z',
  title,
  description: 'Mô tả',
  condition: 'Như mới (90–99%)',
  categoryId: 'cat1',
  categoryName: 'Lắp ráp',
  ageRange: { minAge: 1, maxAge: 3 },
  price: 200_000,
  imageUrls: [],
  status: 'in_box',
  outgrown: false,
  ...extra,
})

let box: ToyBoxItem[]
let children: unknown[]

const ok = (data: unknown) => Promise.resolve({ data: { success: true, data } })

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  localStorage.setItem('toyflow-access-token', 'access')
  box = [
    item('i1', 'Lego Duplo', { outgrown: true }),
    item('i2', 'Xúc xắc', { source: 'donation', price: 0 }),
    item('i3', 'Xe đạp', { status: 'relisted', relistedAs: 'rent', relistedToyId: 'newToy' }),
  ]
  children = [{ id: 'c1' }]
  get.mockImplementation((url: string, config?: AxiosRequestConfig) => {
    if (url === '/toy-box') {
      const filter = (config?.params as { filter?: string } | undefined)?.filter
      const list = filter === 'outgrown' ? box.filter((entry) => entry.outgrown) : box
      return ok(list)
    }
    if (url === '/users/child-profiles') return ok(children)
    return Promise.resolve({ data: [] })
  })
  del.mockImplementation((url: string) => {
    box = box.filter((entry) => `/toy-box/${entry.id}` !== url)
    return ok(null)
  })
})

const renderPage = (entry: string = PATHS.toyBox) => {
  const router = createMemoryRouter([{ path: PATHS.toyBox, element: <ToyBoxPage /> }], {
    initialEntries: [entry],
  })
  renderWithProviders(<RouterProvider router={router} />)
  return userEvent.setup()
}

describe('Trang Tủ đồ chơi', () => {
  it('hiện đồ đã mua / được tặng, nhắc món bé đã lớn và link đăng lại điền sẵn', async () => {
    renderPage()

    const lego = await screen.findByRole('article', { name: 'Lego Duplo' })
    expect(within(lego).getByText('Bé đã lớn')).toBeInTheDocument()
    expect(within(lego).getByRole('link', { name: 'Cho thuê "Lego Duplo"' })).toHaveAttribute(
      'href',
      '/listings/new?fromToyBox=i1&type=rent',
    )
    expect(within(lego).getByRole('link', { name: 'Bán lại "Lego Duplo"' })).toHaveAttribute(
      'href',
      '/listings/new?fromToyBox=i1&type=sell',
    )
    expect(within(lego).getByRole('link', { name: 'Quyên góp "Lego Duplo"' })).toHaveAttribute(
      'href',
      '/donations/new?fromToyBox=i1',
    )

    const gift = screen.getByRole('article', { name: 'Xúc xắc' })
    expect(within(gift).getByText(/Được tặng/)).toBeInTheDocument()
    expect(within(gift).queryByText('Bé đã lớn')).not.toBeInTheDocument()

    const relisted = screen.getByRole('article', { name: 'Xe đạp' })
    expect(within(relisted).getByText(/Đã đăng lại để cho thuê/)).toBeInTheDocument()
    expect(within(relisted).queryByRole('link', { name: /Cho thuê/ })).not.toBeInTheDocument()
  })

  // DEF-ST-121
  it('dùng tên tiếng Việt "Tủ đồ chơi"', async () => {
    renderPage()
    expect(await screen.findByRole('heading', { level: 1, name: 'Tủ đồ chơi' })).toBeInTheDocument()
    await screen.findByRole('article', { name: 'Lego Duplo' })
    expect(document.title).toBe('Tủ đồ chơi - ToyFlow')
    expect(document.body).not.toHaveTextContent(/toy box/i)
  })

  // DEF-ST-118: tin đăng lại không còn (đã bán rồi xóa) thì không có link
  it('không dẫn tới tin đăng lại đã bị xóa', async () => {
    box = [item('i3', 'Xe đạp', { status: 'relisted', relistedAs: 'sell' })]
    renderPage()
    const card = await screen.findByRole('article', { name: 'Xe đạp' })
    expect(within(card).getByText(/Đã đăng lại để bán lại/)).toBeInTheDocument()
    expect(within(card).queryByRole('link', { name: 'Xem tin' })).not.toBeInTheDocument()
  })

  // DEF-ST-119
  it('tab "Bé đã lớn" trống: chỉ nói đồ còn vừa tuổi khi đã có hồ sơ trẻ', async () => {
    box = []
    children = []
    renderPage(`${PATHS.toyBox}?filter=outgrown`)
    expect(await screen.findByText(/ToyFlow cần tuổi của bé trong hồ sơ trẻ/)).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Thêm hồ sơ trẻ' })).toBeInTheDocument()
    expect(screen.queryByText(/vẫn còn vừa tuổi/)).not.toBeInTheDocument()
  })

  it('tab "Bé đã lớn" trống khi có hồ sơ trẻ: các món vẫn còn vừa tuổi', async () => {
    box = []
    renderPage(`${PATHS.toyBox}?filter=outgrown`)
    expect(await screen.findByText('Các món đồ vẫn còn vừa tuổi với bé nhà bạn.')).toBeInTheDocument()
  })

  it('lọc riêng các món bé đã lớn', async () => {
    const user = renderPage()
    await screen.findByRole('article', { name: 'Xúc xắc' })

    await user.click(screen.getByRole('button', { name: 'Bé đã lớn' }))

    await waitFor(() => expect(screen.queryByRole('article', { name: 'Xúc xắc' })).not.toBeInTheDocument())
    expect(screen.getByRole('article', { name: 'Lego Duplo' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Bé đã lớn' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('bỏ một món khỏi Tủ đồ chơi sau khi xác nhận', async () => {
    const user = renderPage()
    await user.click(await screen.findByRole('button', { name: 'Bỏ "Xúc xắc" khỏi Tủ đồ chơi' }))
    await user.click(await screen.findByRole('button', { name: 'Bỏ khỏi Tủ đồ chơi' }))

    await waitFor(() => expect(del).toHaveBeenCalledWith('/toy-box/i2'))
    await waitFor(() => expect(screen.queryByRole('article', { name: 'Xúc xắc' })).not.toBeInTheDocument())
  })

  it('gợi ý thêm hồ sơ trẻ khi chưa có, và báo Tủ đồ chơi trống', async () => {
    box = []
    children = []
    renderPage()

    expect(await screen.findByText('Tủ đồ chơi đang trống')).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Thêm hồ sơ trẻ' })).toHaveAttribute('href', PATHS.profile)
  })
})
