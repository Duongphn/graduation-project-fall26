import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError, AxiosHeaders } from 'axios'
import type { ReactNode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Category } from '../features/toy-listings/toy-listing-api'
import { categoriesQuery } from '../features/toy-listings/toy-listing-queries'
import { PATHS } from '../routes/paths'
import { httpClient } from '../services/http-client'
import { createTestQueryClient, renderWithProviders } from '../test/render'
import { NewDonationPage } from './new-donation-page'

// No network: the axios instance is replaced; each test decides what the server answers.
vi.mock('../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

// The account sidebar (menu, sign-out, theme) is not part of this form.
vi.mock('../layouts/account/account-layout', () => ({
  AccountLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

const get = vi.mocked(httpClient.get)
const post = vi.mocked(httpClient.post)

const WOOD: Category = { id: '64b000000000000000000001', name: 'Đồ chơi gỗ', slug: 'do-choi-go', parentId: null }
const CARS: Category = { id: '64b000000000000000000002', name: 'Xe điều khiển', slug: 'xe-dieu-khien', parentId: null }

// How httpClient (axios) rejects a backend error envelope.
const httpError = (status: number, code: string, message: string) =>
  new AxiosError(message, 'ERR_BAD_REQUEST', undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data: { success: false, error: { code, message } },
  })

const receivingPoint = {
  province: 'Hà Nội',
  ward: 'Phường Hoàn Kiếm',
  street: '12 Hàng Bài',
  openingHours: '8:00–17:00',
  acceptsDropOff: true,
  acceptsParcel: false,
}
const HOA_SEN = {
  id: '66a000000000000000000001',
  name: 'Mái ấm Hoa Sen',
  address: '12 Hàng Bài, Hà Nội',
  supportCriteria: 'Đồ chơi gỗ cho bé 3–6 tuổi',
  receivingPoint,
  ageGroups: [{ minAge: 3, maxAge: 6 }],
  categoryIds: [WOOD.id],
  areaProvince: 'Hà Nội',
  isRemoteArea: false,
  isAccepting: true,
}
const MU_CANG_CHAI = {
  ...HOA_SEN,
  id: '66a000000000000000000002',
  name: 'Trường vùng cao Mù Cang Chải',
  address: 'Xã Mù Cang Chải, Lào Cai',
  receivingPoint: { ...receivingPoint, province: 'Lào Cai', acceptsDropOff: false, acceptsParcel: true },
  areaProvince: 'Lào Cai',
  isRemoteArea: true,
}

/** GET /organizations/suggestions answers `items`; the Donor's default address is in Hà Nội. */
const mockSuggestions = (items: unknown[]) =>
  get.mockImplementation(async (url) => {
    if (url === '/categories') return { data: [WOOD] }
    if (url === '/organizations/suggestions') return { data: { success: true, data: items } }
    if (url === '/users/addresses') {
      return { data: { success: true, data: [{ id: 'a1', province: 'Hà Nội', isDefault: true }] } }
    }
    throw httpError(404, 'NOT_FOUND', 'Not found')
  })

// Every antd Radio.Group in jsdom gets the same name, so `checked` is unreliable across groups:
// read antd's checked class instead.
const chosen = (radio: HTMLElement) =>
  radio.closest('.ant-radio-wrapper')?.classList.contains('ant-radio-wrapper-checked') ?? false

const renderPage = (entry: string = PATHS.newDonation) => {
  const queryClient = createTestQueryClient()
  // What newDonationLoader puts in the cache before the page renders.
  queryClient.setQueryData(categoriesQuery.queryKey, [WOOD, CARS])
  const router = createMemoryRouter([{ path: PATHS.newDonation, element: <NewDonationPage /> }], {
    initialEntries: [entry],
  })
  renderWithProviders(<RouterProvider router={router} />, queryClient)
  return { user: userEvent.setup() }
}

const categoryField = () => screen.getByText('Danh mục phân loại').closest('.ant-form-item') as HTMLElement

const pickCategory = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
  await user.click(within(categoryField()).getByRole('combobox'))
  await user.click(await screen.findByTitle(name))
}

const submit = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Xác nhận & tạo phiếu quyên góp' }))

// A valid form opens the confirmation dialog first: nothing is sent until "Xác nhận".
const submitAndConfirm = async (user: ReturnType<typeof userEvent.setup>) => {
  const sent = post.mock.calls.length
  await submit(user)
  expect(await screen.findAllByText('Xác nhận gửi phiếu quyên góp?')).not.toHaveLength(0)
  expect(post).toHaveBeenCalledTimes(sent)
  await user.click(screen.getByRole('button', { name: 'Xác nhận' }))
}

// GB-45: câu hỏi có/không bắt buộc ở mục an toàn
const answerSmallParts = (user: ReturnType<typeof userEvent.setup>, answer: 'Có' | 'Không') =>
  user.click(
    within(screen.getByText(/Đồ chơi có chi tiết nhỏ, nam châm nhỏ/).closest('.ant-form-item') as HTMLElement).getByRole(
      'radio',
      { name: answer },
    ),
  )

beforeAll(() => {
  // jsdom has no object URLs; the photo uploader previews the chosen files with them.
  URL.createObjectURL = () => 'blob:toy-photo'
  URL.revokeObjectURL = () => undefined
})

beforeEach(() => {
  get.mockReset()
  post.mockReset()
  // GET /categories now lists WOOD only: an Admin hid "Xe điều khiển" after the page loaded.
  // Other GETs (organizations, header) are not needed here.
  get.mockImplementation(async (url) => {
    if (url === '/categories') return { data: [WOOD] }
    throw httpError(404, 'NOT_FOUND', 'Not found')
  })
})

describe('NewDonationPage', () => {
  it('reloads the categories and clears the choice when the server says the chosen one is no longer active', async () => {
    post.mockRejectedValueOnce(httpError(400, 'CATEGORY_NOT_FOUND', 'Category does not exist or is inactive'))
    const { user } = renderPage()

    await user.click(screen.getByPlaceholderText(/^VD: Bộ đồ chơi lắp ráp/))
    await user.paste('Bộ xe điều khiển địa hình')
    await pickCategory(user, CARS.name)
    await user.click(screen.getByRole('radio', { name: '3 - 6 tuổi (Mẫu giáo)' }))
    await user.click(screen.getByRole('radio', { name: /^Như mới/ }))
    await user.click(screen.getByPlaceholderText(/^Đồ chơi gồm những gì/))
    await user.paste('Xe chạy tốt, đủ điều khiển và bộ sạc, đã lau sạch, vỏ không nứt vỡ hay trầy xước.')
    await user.upload(screen.getByLabelText(/Kéo thả ảnh vào đây/), [
      new File(['1'], '1.jpg', { type: 'image/jpeg' }),
      new File(['2'], '2.jpg', { type: 'image/jpeg' }),
      new File(['3'], '3.jpg', { type: 'image/jpeg' }),
    ])
    for (const box of screen.getAllByRole('checkbox')) await user.click(box)
    await answerSmallParts(user, 'Không')
    await submitAndConfirm(user)

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expect((post.mock.calls[0]?.[1] as FormData).get('categoryId')).toBe(CARS.id)
    // BUG-01: the four ticked safety checks go to the server, which checks them like POST /toys
    expect((post.mock.calls[0]?.[1] as FormData).get('safetyDeclaration')).toBe('true')
    // "Để ToyFlow ghép": the post stays open, no organization is sent (FE-02).
    expect((post.mock.calls[0]?.[1] as FormData).get('organizationId')).toBeNull()
    // The panel explains the refusal, and the category field asks for another category.
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Danh mục đã chọn không còn hoạt động. Vui lòng chọn danh mục khác.',
    )
    expect(
      within(categoryField()).getByText('Danh mục vừa chọn không còn hoạt động, vui lòng chọn danh mục khác'),
    ).toBeInTheDocument()
    // The removed category is no longer selected: the select shows its placeholder.
    expect(within(categoryField()).getByText('Chọn danh mục')).toBeInTheDocument()
    expect(within(categoryField()).queryByText(CARS.name)).not.toBeInTheDocument()
    await waitFor(() => expect(get).toHaveBeenCalledWith('/categories'))

    // The next submit is blocked until a category is picked: the removed one is not sent again.
    await submit(user)
    expect(await within(categoryField()).findByText('Vui lòng chọn danh mục')).toBeInTheDocument()
    expect(post).toHaveBeenCalledTimes(1)

    // The refetched list no longer offers the hidden category.
    await user.click(within(categoryField()).getByRole('combobox'))
    expect(await screen.findByTitle(WOOD.name)).toBeInTheDocument()
    expect(screen.queryByTitle(CARS.name)).not.toBeInTheDocument()
    await user.click(screen.getByTitle(WOOD.name))

    post.mockResolvedValueOnce({
      data: { success: true, data: { id: '64c000000000000000000001', title: 'Bộ xe điều khiển địa hình' } },
    })
    await submitAndConfirm(user)
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
    expect((post.mock.calls[1]?.[1] as FormData).get('categoryId')).toBe(WOOD.id)
    expect(await screen.findByText('Đã gửi phiếu quyên góp')).toBeInTheDocument()
  }, 30_000)

  it('shows the CONTACT_DETAILS_NOT_ALLOWED refusal under the description, and checks it before sending', async () => {
    post.mockRejectedValueOnce(
      new AxiosError('refused', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 400,
        statusText: '',
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: {
          success: false,
          error: {
            code: 'CONTACT_DETAILS_NOT_ALLOWED',
            message: 'Không được ghi số điện thoại, email hoặc đường link trong mô tả.',
            details: { field: 'description' },
          },
        },
      }),
    )
    const { user } = renderPage()
    const descriptionField = () => screen.getByText('Mô tả đồ chơi').closest('.ant-form-item') as HTMLElement

    await user.click(screen.getByPlaceholderText(/^VD: Bộ đồ chơi lắp ráp/))
    await user.paste('Bộ xe điều khiển địa hình')
    await pickCategory(user, WOOD.name)
    await user.click(screen.getByRole('radio', { name: '3 - 6 tuổi (Mẫu giáo)' }))
    await user.click(screen.getByRole('radio', { name: /^Như mới/ }))
    const description = screen.getByPlaceholderText(/^Đồ chơi gồm những gì/)
    await user.click(description)
    await user.paste('Xe chạy tốt, đủ điều khiển và bộ sạc, đã lau sạch. Hỏi thêm qua 0912 345 678.')
    await user.upload(screen.getByLabelText(/Kéo thả ảnh vào đây/), [
      new File(['1'], '1.jpg', { type: 'image/jpeg' }),
      new File(['2'], '2.jpg', { type: 'image/jpeg' }),
      new File(['3'], '3.jpg', { type: 'image/jpeg' }),
    ])
    for (const box of screen.getAllByRole('checkbox')) await user.click(box)
    await answerSmallParts(user, 'Không')

    // The form refuses the phone number before sending.
    await submit(user)
    expect(
      await within(descriptionField()).findByText('Không được ghi số điện thoại, email hoặc đường link trong mô tả.'),
    ).toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()

    // Whatever the server still refuses is shown under the same field.
    await user.clear(description)
    await user.click(description)
    await user.paste('Xe chạy tốt, đủ điều khiển và bộ sạc, đã lau sạch, vỏ không nứt vỡ hay trầy xước.')
    await submitAndConfirm(user)
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    expect(
      await within(descriptionField()).findByText('Không được ghi số điện thoại, email hoặc đường link trong mô tả.'),
    ).toBeInTheDocument()
  }, 30_000)

  // UC33 steps 4-5: the chosen organization and handover method are sent as fields of the post (the
  // server creates the request to the organization once the Admin approves it), not as text added
  // to the description.
  it('sends the chosen organization and handover method with the post, not in the description', async () => {
    mockSuggestions([HOA_SEN])
    post.mockResolvedValue({
      data: {
        success: true,
        data: {
          id: '64c000000000000000000001',
          title: 'Bộ xe điều khiển địa hình',
          donationTarget: { organizationId: HOA_SEN.id, handoverMethod: 'drop_off' },
        },
      },
    })
    const { user } = renderPage()
    const text = 'Xe chạy tốt, đủ điều khiển và bộ sạc, đã lau sạch, vỏ không nứt vỡ hay trầy xước.'

    await user.click(screen.getByPlaceholderText(/^VD: Bộ đồ chơi lắp ráp/))
    await user.paste('Bộ xe điều khiển địa hình')
    await pickCategory(user, WOOD.name)
    await user.click(screen.getByRole('radio', { name: '3 - 6 tuổi (Mẫu giáo)' }))
    await user.click(screen.getByRole('radio', { name: /^Như mới/ }))
    await user.click(screen.getByPlaceholderText(/^Đồ chơi gồm những gì/))
    await user.paste(text)
    await user.upload(screen.getByLabelText(/Kéo thả ảnh vào đây/), [
      new File(['1'], '1.jpg', { type: 'image/jpeg' }),
      new File(['2'], '2.jpg', { type: 'image/jpeg' }),
      new File(['3'], '3.jpg', { type: 'image/jpeg' }),
    ])
    for (const box of screen.getAllByRole('checkbox')) await user.click(box)
    await answerSmallParts(user, 'Không')
    // R03 III.5.2.1 (8): the note to the organization appears once an organization is chosen.
    expect(screen.queryByLabelText('Ghi chú cho tổ chức')).not.toBeInTheDocument()
    await user.click(await screen.findByRole('radio', { name: /Mái ấm Hoa Sen/ }))
    await user.click(screen.getByRole('radio', { name: /Tự mang đến tận nơi/ }))
    const note = screen.getByLabelText('Ghi chú cho tổ chức')
    expect(note).toHaveAttribute('maxlength', '300')
    await user.click(note)
    await user.paste('  Thiếu 1 bánh xe sau  ')
    await submitAndConfirm(user)

    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    const form = post.mock.calls[0]?.[1] as FormData
    expect(form.get('organizationId')).toBe(HOA_SEN.id)
    expect(form.get('handoverMethod')).toBe('drop_off')
    expect(form.get('note')).toBe('Thiếu 1 bánh xe sau')
    expect(form.get('description')).toBe(text)
    expect(await screen.findByText(/yêu cầu quyên góp tới Mái ấm Hoa Sen được tạo/)).toBeInTheDocument()
  }, 30_000)

  // GB-54: the list is the suggestions for the toy's category and age (Donor's province first),
  // with their needs; GB-51: only the methods of the chosen receiving point can be picked.
  it('lists the GB-54 suggestions for the toy and limits the handover method to the chosen point', async () => {
    mockSuggestions([MU_CANG_CHAI, HOA_SEN])
    const { user } = renderPage()

    // Before a category and an age range are chosen, nothing is suggested yet.
    expect(screen.getByText(/Chọn danh mục và độ tuổi ở bước 01/)).toBeInTheDocument()
    await pickCategory(user, WOOD.name)
    await user.click(screen.getByRole('radio', { name: '3 - 6 tuổi (Mẫu giáo)' }))

    const parcelOnly = await screen.findByRole('radio', { name: /Trường vùng cao Mù Cang Chải/ })
    expect(get).toHaveBeenCalledWith('/organizations/suggestions', {
      params: { categoryId: WOOD.id, minAge: 3, maxAge: 6, province: 'Hà Nội' },
    })
    // The full organization list is not used any more.
    expect(get).not.toHaveBeenCalledWith('/organizations', expect.anything())
    expect(screen.getByText('Vùng khó khăn')).toBeInTheDocument()
    expect(screen.getAllByText('Đồ chơi gỗ').length).toBeGreaterThan(0)

    // A parcel-only point: "Tự mang đến" is disabled and the method is the carrier.
    await user.click(screen.getByRole('radio', { name: /Gửi qua đơn vị vận chuyển/ }))
    await user.click(parcelOnly)
    expect(screen.getByRole('radio', { name: /Tự mang đến tận nơi/ })).toBeDisabled()
    expect(chosen(screen.getByRole('radio', { name: /Gửi qua đơn vị vận chuyển/ }))).toBe(true)

    // A drop-off-only point: the chosen carrier switches to drop-off.
    await user.click(screen.getByRole('radio', { name: /Mái ấm Hoa Sen/ }))
    expect(screen.getByRole('radio', { name: /Gửi qua đơn vị vận chuyển/ })).toBeDisabled()
    expect(chosen(screen.getByRole('radio', { name: /Tự mang đến tận nơi/ }))).toBe(true)
  }, 30_000)

  it('shows MSG50 and keeps the post open when no organization accepts the toy', async () => {
    mockSuggestions([])
    const { user } = renderPage()
    await pickCategory(user, WOOD.name)
    await user.click(screen.getByRole('radio', { name: '3 - 6 tuổi (Mẫu giáo)' }))
    expect(await screen.findByText('Hiện chưa có tổ chức nào phù hợp với lựa chọn của bạn.')).toBeInTheDocument()
    expect(chosen(screen.getByRole('radio', { name: /Để ToyFlow ghép/ }))).toBe(true)
  }, 30_000)

  // GB-06: R03 chặn ngay khi mở Donation Request Form với người chưa xác minh (như form đăng tin)
  it('blocks the form on open for an unverified user (MSG17) and links to identity verification', async () => {
    get.mockImplementation(async (url) => {
      if (url === '/categories') return { data: [WOOD] }
      if (url === '/users/profile') return { data: { success: true, data: { id: 'u1', verificationStatus: 'unverified' } } }
      throw httpError(404, 'NOT_FOUND', 'Not found')
    })
    renderPage()

    expect(await screen.findByText('Vui lòng xác minh danh tính trước khi tiếp tục.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Xác minh danh tính' })).toHaveAttribute('href', PATHS.identityVerification)
    expect(screen.queryByRole('button', { name: 'Xác nhận & tạo phiếu quyên góp' })).toBeNull()
  })

  it('UC38: điền sẵn từ món trong Tủ đồ chơi, bắt tải ảnh mới và gắn tin quyên góp với món đó', async () => {
    get.mockImplementation(async (url) => {
      if (url === '/categories') return { data: [WOOD] }
      if (url === '/toy-box/i1/relist-draft') {
        return {
          data: {
            success: true,
            data: {
              itemId: 'i1',
              title: 'Bộ đồ chơi gỗ xếp hình',
              description: 'Bộ xếp hình gỗ đủ 30 khối, đã lau sạch, không nứt vỡ, sơn còn đẹp và an toàn.',
              condition: 'Như mới (90–99%)',
              categoryId: WOOD.id,
              categoryName: WOOD.name,
              ageRange: { minAge: 3, maxAge: 6 },
              originalListingType: 'sell',
              referencePrice: 150_000,
              referenceImageUrls: ['https://img.example/old.jpg'],
            },
          },
        }
      }
      throw httpError(404, 'NOT_FOUND', 'Not found')
    })
    const { user } = renderPage(`${PATHS.newDonation}?fromToyBox=i1`)

    expect(await screen.findByText(/Đăng lại “Bộ đồ chơi gỗ xếp hình” từ Tủ đồ chơi/)).toBeInTheDocument()
    expect(screen.getByPlaceholderText(/^VD: Bộ đồ chơi lắp ráp/)).toHaveValue('Bộ đồ chơi gỗ xếp hình')
    expect(within(categoryField()).getByText(WOOD.name)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: '3 - 6 tuổi (Mẫu giáo)' })).toBeChecked()
    expect(screen.getByAltText('Ảnh tin cũ')).toBeInTheDocument()

    await user.upload(screen.getByLabelText(/Kéo thả ảnh vào đây/), [
      new File(['1'], '1.jpg', { type: 'image/jpeg' }),
      new File(['2'], '2.jpg', { type: 'image/jpeg' }),
      new File(['3'], '3.jpg', { type: 'image/jpeg' }),
    ])
    for (const box of screen.getAllByRole('checkbox')) await user.click(box)
    await answerSmallParts(user, 'Không')
    post.mockImplementation(async (url) =>
      url === '/donation-posts'
        ? { data: { success: true, data: { id: '64c000000000000000000009', title: 'Bộ đồ chơi gỗ xếp hình' } } }
        : { data: { success: true, data: {} } },
    )
    await submitAndConfirm(user)

    await waitFor(() =>
      expect(post).toHaveBeenCalledWith('/toy-box/i1/relisted', { toyId: '64c000000000000000000009' }),
    )
    expect((post.mock.calls[0]?.[1] as FormData).get('title')).toBe('Bộ đồ chơi gỗ xếp hình')
  }, 30_000)

  // DEF-ST-117: nói đúng lý do thay cho lỗi chung, không mời thử lại
  it('UC38: món đã đăng lại rồi thì báo rõ và dẫn về Tủ đồ chơi', async () => {
    get.mockImplementation(async (url) => {
      if (url === '/categories') return { data: [WOOD] }
      if (url === '/toy-box/i1/relist-draft') {
        throw httpError(409, 'TOY_BOX_ITEM_ALREADY_RELISTED', 'Món đồ này đã được đăng lại rồi.')
      }
      throw httpError(404, 'NOT_FOUND', 'Not found')
    })
    renderPage(`${PATHS.newDonation}?fromToyBox=i1`)

    expect(await screen.findByText('Món đồ này đã được đăng lại rồi.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Về Tủ đồ chơi' })).toHaveAttribute('href', PATHS.toyBox)
    expect(screen.queryByRole('button', { name: 'Thử lại' })).not.toBeInTheDocument()
  })

  // DEF-ST-28: tìm danh mục không cần gõ dấu, hoa/thường, thừa dấu cách
  it.each(['do choi', 'ĐỒ CHƠI', 'choi go', '  Do   Choi '])('tìm danh mục khi gõ "%s"', async (text) => {
    const { user } = renderPage()
    const search = within(categoryField()).getByRole('combobox')
    await user.click(search)
    await user.type(search, text)
    expect(await screen.findByTitle(WOOD.name)).toBeInTheDocument()
    expect(screen.queryByTitle(CARS.name)).not.toBeInTheDocument()
  })

  it('shows the form to a verified user', async () => {
    get.mockImplementation(async (url) => {
      if (url === '/categories') return { data: [WOOD] }
      if (url === '/users/profile') return { data: { success: true, data: { id: 'u1', verificationStatus: 'verified' } } }
      throw httpError(404, 'NOT_FOUND', 'Not found')
    })
    renderPage()

    expect(await screen.findByRole('button', { name: 'Xác nhận & tạo phiếu quyên góp' })).toBeInTheDocument()
    expect(screen.queryByText('Vui lòng xác minh danh tính trước khi tiếp tục.')).toBeNull()
  })

  // E2E 26/11 #15: the photo hint gives the GB-10 minimum of the donation form (3), not 1.
  it('tells the donor to add from 3 to 10 photos', async () => {
    get.mockImplementation(async (url) => {
      if (url === '/categories') return { data: [WOOD] }
      if (url === '/users/profile') return { data: { success: true, data: { id: 'u1', verificationStatus: 'verified' } } }
      throw httpError(404, 'NOT_FOUND', 'Not found')
    })
    renderPage()

    expect(await screen.findByText(/từ 3 đến 10 ảnh/)).toBeInTheDocument()
    expect(screen.queryByText(/từ 1 đến 10 ảnh/)).toBeNull()
  })

  // GB-45 (STC_CSF_10): chi tiết nhỏ với độ tuổi 1–3 bị chặn ngay ở ô độ tuổi; đổi sang 3–6 thì gửi được
  it('chặn đồ chơi có chi tiết nhỏ cho trẻ dưới 3 tuổi, đổi sang 3 - 6 tuổi thì gửi được', async () => {
    const AGE_ERROR =
      'Đồ chơi có chi tiết nhỏ, nam châm nhỏ hoặc pin cúc áo chỉ dành cho trẻ từ 3 tuổi trở lên. Vui lòng chọn độ tuổi từ 3 - 6 tuổi trở lên.'
    const { user } = renderPage()

    await user.click(screen.getByPlaceholderText(/^VD: Bộ đồ chơi lắp ráp/))
    await user.paste('Bộ xếp hình nam châm')
    await pickCategory(user, WOOD.name)
    await user.click(screen.getByRole('radio', { name: '1 - 3 tuổi (Mầm non)' }))
    await user.click(screen.getByRole('radio', { name: /^Như mới/ }))
    await user.click(screen.getByPlaceholderText(/^Đồ chơi gồm những gì/))
    await user.paste('Bộ xếp hình 40 mảnh, đủ hộp, đã lau sạch, các mảnh không nứt vỡ hay trầy xước gì cả.')
    await user.upload(screen.getByLabelText(/Kéo thả ảnh vào đây/), [
      new File(['1'], '1.jpg', { type: 'image/jpeg' }),
      new File(['2'], '2.jpg', { type: 'image/jpeg' }),
      new File(['3'], '3.jpg', { type: 'image/jpeg' }),
    ])
    for (const box of screen.getAllByRole('checkbox')) await user.click(box)
    await answerSmallParts(user, 'Có')

    // Chưa bấm gửi đã thấy lỗi ở ô độ tuổi
    const ageField = screen.getByText('Độ tuổi phù hợp').closest('.ant-form-item') as HTMLElement
    expect(await within(ageField).findByText(AGE_ERROR)).toBeInTheDocument()
    await submit(user)
    expect(screen.queryByText('Xác nhận gửi phiếu quyên góp?')).not.toBeInTheDocument()
    expect(post).not.toHaveBeenCalled()

    await user.click(screen.getByRole('radio', { name: '3 - 6 tuổi (Mẫu giáo)' }))
    await waitFor(() => expect(within(ageField).queryByText(AGE_ERROR)).not.toBeInTheDocument())
    post.mockResolvedValueOnce({ data: { success: true, data: { id: '64c000000000000000000002', title: 'Bộ xếp hình' } } })
    await submitAndConfirm(user)
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1))
    const sent = post.mock.calls[0]?.[1] as FormData
    expect(sent.get('hasSmallParts')).toBe('true')
    expect(sent.get('ageRange')).toBe(JSON.stringify({ minAge: 3, maxAge: 6 }))
  }, 30_000)
})
