import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { HomePage } from '../../pages/home-page'
import { PATHS } from '../../routes/paths'
import { httpClient } from '../../services/http-client'
import { renderWithProviders } from '../../test/render'
import type { HomeCategory, PublicToy, PublicToysPage } from './home-api'
import { featuredRentalsQuery, HOME_TOYS_PAGE_SIZE, selectRootCategories } from './home-queries'
import { CategoriesSection } from './sections/categories-section'
import { DonateToysSection } from './sections/donate-toys-section'
import { FeaturedRentalsSection } from './sections/featured-rentals-section'
import { ResaleSection } from './sections/resale-section'
import { formatAgeRange, shortCondition } from './toy-display'

// UC05 – Landing page / Home page: public showcase of rent, resale and donation toys, the root
// categories, and every state of a toy grid (loading, error, empty, data).

vi.mock('../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))
// The header and footer (theme, account, notifications) are tested on their own.
vi.mock('../../layouts/site/site-layout', () => ({
  SiteLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const get = vi.mocked(httpClient.get)

const WOOD: HomeCategory = { id: '64b000000000000000000001', name: 'Đồ chơi gỗ', slug: 'do-choi-go', parentId: null }
const PUZZLE: HomeCategory = { id: '64b000000000000000000002', name: 'Xếp hình', slug: 'xep-hinh', parentId: null }
const WOOD_TRAINS: HomeCategory = { id: '64b000000000000000000003', name: 'Tàu gỗ', slug: 'tau-go', parentId: WOOD.id }

const toy = (overrides: Partial<PublicToy> = {}): PublicToy => ({
  id: '64c000000000000000000001',
  categoryId: WOOD.id,
  title: 'Tàu hoả gỗ 3 toa',
  condition: 'Như mới (90–99%)',
  listingType: 'rent',
  priceOrRate: 20_000,
  depositPrice: 300_000,
  ageRange: { minAge: 3, maxAge: 6 },
  images: [],
  createdAt: '2026-11-01T00:00:00.000Z',
  ...overrides,
})

const page = (items: PublicToy[], total = items.length, pageNo = 1): PublicToysPage => ({
  items,
  page: pageNo,
  limit: HOME_TOYS_PAGE_SIZE,
  total,
})

type Showcase = Partial<Record<PublicToy['listingType'], PublicToysPage | Error>>

/** GET /toys/showcase answers per listing type; GET /categories answers `categories` */
const answer = (showcase: Showcase, categories: HomeCategory[] = [WOOD, PUZZLE]) =>
  get.mockImplementation(async (url, config) => {
    if (url === '/categories') return { data: categories }
    if (url === '/toys/showcase') {
      const { listingType } = config?.params as { listingType: PublicToy['listingType'] }
      const result = showcase[listingType] ?? page([])
      if (result instanceof Error) throw result
      return { data: result }
    }
    throw new Error(`not mocked: ${String(url)}`)
  })

const showcaseCalls = () =>
  get.mock.calls.filter(([url]) => url === '/toys/showcase').map(([, config]) => config?.params as Record<string, unknown>)

const renderAt = (element: ReactNode) => {
  const router = createMemoryRouter([{ path: '/', element }], { initialEntries: ['/'] })
  return { router, ...renderWithProviders(<RouterProvider router={router} />), user: userEvent.setup() }
}

beforeEach(() => {
  get.mockReset()
})

describe('UC05 home – display helpers', () => {
  it.each([
    [{ minAge: 3, maxAge: 6 }, '3–6 tuổi'],
    [{ minAge: 2, maxAge: 2 }, '2 tuổi'],
    [{ minAge: 12, maxAge: 99 }, '12+ tuổi'],
    [{ minAge: 8, maxAge: 120 }, '8+ tuổi'],
  ])('formats the age range %o as "%s"', (range, label) => {
    expect(formatAgeRange(range)).toBe(label)
  })

  it.each([
    ['Như mới (90–99%)', 'Như mới'],
    ['Tốt (70–89%)', 'Tốt'],
    ['Mới', 'Mới'],
  ])('shortens the condition "%s" to "%s" for the card', (condition, short) => {
    expect(shortCondition(condition)).toBe(short)
  })

  it('shows only root categories on the home page', () => {
    expect(selectRootCategories([WOOD, WOOD_TRAINS, PUZZLE])).toEqual([WOOD, PUZZLE])
  })

  it('asks for the next page only while the server has more toys', () => {
    const next = featuredRentalsQuery.getNextPageParam!
    expect(next(page([], 45, 1), [], 1, [1])).toBe(2)
    expect(next(page([], 40, 2), [], 2, [1, 2])).toBeUndefined()
    expect(next(page([], 0, 1), [], 1, [1])).toBeUndefined()
  })
})

describe('UC05 home – toy grid', () => {
  it('shows skeleton cards while the first page loads', () => {
    get.mockReturnValue(new Promise(() => undefined))
    const { container } = renderAt(<FeaturedRentalsSection />)
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()
    expect(screen.queryByRole('link', { name: /Tàu hoả/ })).not.toBeInTheDocument()
  })

  it('asks the public showcase for popular rentals, page 1 of 20', async () => {
    answer({ rent: page([toy()]) })
    renderAt(<FeaturedRentalsSection />)
    await screen.findByText('Tàu hoả gỗ 3 toa')
    expect(showcaseCalls()[0]).toEqual({ listingType: 'rent', sort: 'popular', page: 1, limit: HOME_TOYS_PAGE_SIZE })
  })

  it('shows a rent card with the daily rate, deposit, age, short condition and a link to the detail page', async () => {
    answer({ rent: page([toy()]) })
    renderAt(<FeaturedRentalsSection />)

    const link = await screen.findByRole('link', { name: 'Tàu hoả gỗ 3 toa' })
    expect(link).toHaveAttribute('href', '/toys/64c000000000000000000001')
    const card = link.closest('article')!
    expect(within(card).getByText('Cho thuê')).toBeInTheDocument()
    expect(card).toHaveTextContent('20.000 ₫ /ngày')
    expect(within(card).getByText('Cọc 300.000 ₫')).toBeInTheDocument()
    expect(within(card).getByText('3–6 tuổi')).toBeInTheDocument()
    expect(within(card).getByText('Như mới')).toBeInTheDocument()
    expect(screen.getByText('Đang xem 1 / 1 đồ chơi')).toBeInTheDocument()
  })

  it('shows a resale card with its price, no daily unit and no deposit', async () => {
    answer({ sell: page([toy({ listingType: 'sell', priceOrRate: 150_000, depositPrice: undefined })]) })
    renderAt(<ResaleSection />)

    const card = (await screen.findByRole('link', { name: 'Tàu hoả gỗ 3 toa' })).closest('article')!
    expect(within(card).getByText('Bán lại')).toBeInTheDocument()
    expect(card).toHaveTextContent('150.000 ₫')
    expect(card).not.toHaveTextContent('/ngày')
    expect(card).not.toHaveTextContent('Cọc')
    expect(showcaseCalls()[0]).toMatchObject({ listingType: 'sell', sort: 'newest' })
  })

  it('shows a donation card as free', async () => {
    answer({ donate: page([toy({ listingType: 'donate', priceOrRate: 0, depositPrice: undefined })]) })
    renderAt(<DonateToysSection />)

    const card = (await screen.findByRole('link', { name: 'Tàu hoả gỗ 3 toa' })).closest('article')!
    expect(within(card).getByText('Quyên góp')).toBeInTheDocument()
    expect(within(card).getByText('Miễn phí')).toBeInTheDocument()
    expect(card).not.toHaveTextContent('0 ₫')
  })

  it('shows the district only when the server sends one', async () => {
    answer({ rent: page([toy({ district: 'Quận 3, TP.HCM' }), toy({ id: '64c000000000000000000002', title: 'Ô tô gỗ' })]) })
    renderAt(<FeaturedRentalsSection />)

    const withDistrict = (await screen.findByRole('link', { name: 'Tàu hoả gỗ 3 toa' })).closest('article')!
    expect(withDistrict).toHaveTextContent('Quận 3, TP.HCM')
    const withoutDistrict = screen.getByRole('link', { name: 'Ô tô gỗ' }).closest('article')!
    expect(withoutDistrict).not.toHaveTextContent('Khu vực')
  })

  it('invites the user to post a toy when there is no rental yet', async () => {
    answer({ rent: page([]) })
    renderAt(<FeaturedRentalsSection />)

    expect(await screen.findByText('Chưa có đồ chơi cho thuê')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Đăng đồ cho thuê/ })).toHaveAttribute('href', PATHS.newListing)
  })

  it('shows the error with a retry that asks the server again', async () => {
    answer({ rent: new Error('Network Error') })
    const { user } = renderAt(<FeaturedRentalsSection />)

    expect(await screen.findByText('Chưa tải được danh sách đồ chơi', {}, { timeout: 5_000 })).toBeInTheDocument()
    const calls = showcaseCalls().length
    answer({ rent: page([toy()]) })
    await user.click(screen.getByRole('button', { name: 'Thử lại' }))

    expect(await screen.findByText('Tàu hoả gỗ 3 toa')).toBeInTheDocument()
    expect(showcaseCalls().length).toBeGreaterThan(calls)
  }, 15_000)

  it('shows two rows first and "Xem thêm" reveals more cards', async () => {
    // jsdom matches no media query: 2 columns, so 2 rows = 4 cards
    const toys = Array.from({ length: 6 }, (_, index) =>
      toy({ id: `64c00000000000000000001${index}`, title: `Đồ chơi ${index + 1}` }),
    )
    answer({ rent: page(toys) })
    const { user } = renderAt(<FeaturedRentalsSection />)

    await screen.findByText('Đồ chơi 1')
    expect(screen.getAllByRole('article')).toHaveLength(4)
    expect(screen.getByText('Đang xem 4 / 6 đồ chơi')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Xem thêm/ }))

    expect(screen.getAllByRole('article')).toHaveLength(6)
    expect(screen.queryByRole('button', { name: /Xem thêm/ })).not.toBeInTheDocument()
  })
})

describe('UC05 home – categories', () => {
  it('lists the root categories, each opening the browse page filtered by it', async () => {
    answer({}, [WOOD, WOOD_TRAINS, PUZZLE])
    renderAt(<CategoriesSection />)

    const nav = await screen.findByRole('navigation', { name: 'Danh mục đồ chơi' })
    const wood = await within(nav).findByRole('link', { name: /Đồ chơi gỗ/ })
    expect(wood.getAttribute('href')).toContain(`categoryId=${WOOD.id}`)
    expect(within(nav).getByRole('link', { name: /Xếp hình/ })).toBeInTheDocument()
    expect(within(nav).queryByRole('link', { name: /Tàu gỗ/ })).not.toBeInTheDocument()
  })

  it('hides the whole section when there is no category', async () => {
    answer({}, [])
    const { container } = renderAt(<CategoriesSection />)
    await vi.waitFor(() => expect(get).toHaveBeenCalledWith('/categories'))
    await vi.waitFor(() => expect(container.querySelector('nav')).toBeNull())
  })
})

describe('UC05 home – page', () => {
  it('sets the title and shows the rent, resale and donation sections with their toys', async () => {
    answer({
      rent: page([toy({ title: 'Tàu hoả cho thuê' })]),
      sell: page([toy({ id: '64c000000000000000000021', title: 'Lego bán lại', listingType: 'sell' })]),
      donate: page([toy({ id: '64c000000000000000000031', title: 'Gấu bông tặng', listingType: 'donate', priceOrRate: 0 })]),
    })
    renderAt(<HomePage />)

    expect(document.title).toBe('ToyFlow - Thuê, mua lại và quyên góp đồ chơi')
    expect(await screen.findByText('Tàu hoả cho thuê')).toBeInTheDocument()
    expect(await screen.findByText('Lego bán lại')).toBeInTheDocument()
    expect(await screen.findByText('Gấu bông tặng')).toBeInTheDocument()
    for (const name of [/Đồ cho thuê/, /Đồ cũ bán lại/, /Đồ chơi quyên góp/]) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument()
    }
    // Each section asks only for its own listing type
    expect(new Set(showcaseCalls().map((params) => params.listingType))).toEqual(new Set(['rent', 'sell', 'donate']))
  })
})
