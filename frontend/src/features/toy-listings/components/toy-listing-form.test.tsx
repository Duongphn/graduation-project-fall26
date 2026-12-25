import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { AxiosError, AxiosHeaders } from 'axios'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { httpClient } from '../../../services/http-client'
import { renderWithProviders } from '../../../test/render'
import type { Category, ToyListing } from '../toy-listing-api'
import { ToyListingForm } from './toy-listing-form'

// No network: the axios instance is replaced; each test decides what the server answers.
vi.mock('../../../services/http-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../services/http-client')>()),
  httpClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}))

const patch = vi.mocked(httpClient.patch)

const WOOD: Category = { id: '64b000000000000000000001', name: 'Đồ chơi gỗ', slug: 'do-choi-go', parentId: null }
const CARS: Category = { id: '64b000000000000000000002', name: 'Xe điều khiển', slug: 'xe-dieu-khien', parentId: null }

// Posted in "Đồ chơi nhập vai", which an Admin hid afterwards: GET /categories no longer lists it.
const listing: ToyListing = {
  id: '64c000000000000000000001',
  ownerId: '64a000000000000000000001',
  categoryId: '64b000000000000000000003',
  categoryName: 'Đồ chơi nhập vai',
  title: 'Bộ đồ nấu ăn mini',
  description: 'Bộ đồ nấu ăn bằng gỗ đủ 20 món, đã vệ sinh sạch sẽ và còn nguyên hộp đựng.',
  condition: 'Như mới (90–99%)',
  listingType: 'rent',
  priceOrRate: 20_000,
  depositPrice: 300_000,
  ageRange: { minAge: 3, maxAge: 6 },
  hasSmallParts: false,
  // A rental has at least 3 photos (GB-10).
  images: [1, 2, 3].map((n) => ({ url: `https://cdn.test/${n}.jpg`, publicId: `toyflow/toys/${n}` })),
  quantity: 1,
  status: 'active',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
}

const renderForm = (props: Partial<ComponentProps<typeof ToyListingForm>> = {}) => {
  const onSaved = vi.fn()
  renderWithProviders(
    <MemoryRouter>
      <ToyListingForm
        listing={listing}
        categories={[WOOD, CARS]}
        categoriesLoading={false}
        categoriesLoaded
        onSaved={onSaved}
        {...props}
      />
    </MemoryRouter>,
  )
  return { onSaved, user: userEvent.setup() }
}

const categorySelect = () => screen.getByRole('combobox', { name: /^Danh mục/ })
const optionNames = () => Array.from((categorySelect() as HTMLSelectElement).options, (option) => option.text)
// The multipart body of the n-th PATCH /toys/:id.
const sentForm = (call = 0) => patch.mock.calls[call]?.[1] as FormData

beforeAll(() => {
  // jsdom has no object URLs; the photo uploader previews the chosen files with them.
  URL.createObjectURL = () => 'blob:toy-photo'
  URL.revokeObjectURL = () => undefined
})

beforeEach(() => {
  patch.mockReset()
})

const saveButton = () => screen.getByRole('button', { name: 'Lưu thay đổi' })
const safetyGroup = () => screen.getByRole('group', { name: /Cam kết an toàn/ })
// UC05: every save of a rent or sale listing needs all safety commitments ticked.
const tickSafety = async (user: ReturnType<typeof userEvent.setup>) => {
  for (const box of within(safetyGroup()).getAllByRole('checkbox')) {
    if (!(box as HTMLInputElement).checked) await user.click(box)
  }
}
const photoErrors = () => screen.queryByRole('alert')

describe('ToyListingForm', () => {
  it('keeps a category the Admin hid after posting selected, and does not send it again', async () => {
    patch.mockResolvedValue({ data: { ...listing, title: 'Bộ đồ nấu ăn mini (mới)' } })
    const { onSaved, user } = renderForm()

    expect(categorySelect()).toHaveDisplayValue('Đồ chơi nhập vai (đã ẩn)')
    expect(optionNames()).toEqual(['Chọn danh mục', 'Đồ chơi gỗ', 'Xe điều khiển', 'Đồ chơi nhập vai (đã ẩn)'])

    await user.type(screen.getByRole('textbox', { name: /^Tên đồ chơi/ }), ' (mới)')
    await tickSafety(user)
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(patch).toHaveBeenCalledTimes(1)
    expect(patch.mock.calls[0]?.[0]).toBe(`/toys/${listing.id}`)
    expect(sentForm().get('title')).toBe('Bộ đồ nấu ăn mini (mới)')
    // Unchanged: the server keeps the toy's category, even though it is hidden now.
    expect(sentForm().has('categoryId')).toBe(false)
  })

  it('sends the category when the owner picks another one', async () => {
    patch.mockResolvedValue({ data: { ...listing, categoryId: CARS.id, categoryName: CARS.name } })
    const { onSaved, user } = renderForm()

    await user.selectOptions(categorySelect(), 'Xe điều khiển')
    await tickSafety(user)
    await user.click(screen.getByRole('button', { name: 'Lưu thay đổi' }))

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(sentForm().get('categoryId')).toBe(CARS.id)
  })

  it('names a category that no longer exists "Danh mục hiện tại"', () => {
    renderForm({ listing: { ...listing, categoryName: '' } })
    expect(categorySelect()).toHaveDisplayValue('Danh mục hiện tại (đã ẩn)')
  })

  it('adds no "(đã ẩn)" option for a category that is still active', () => {
    renderForm({ listing: { ...listing, categoryId: WOOD.id, categoryName: WOOD.name } })
    expect(categorySelect()).toHaveDisplayValue('Đồ chơi gỗ')
    expect(optionNames()).toEqual(['Chọn danh mục', 'Đồ chơi gỗ', 'Xe điều khiển'])
  })

  it('waits for GET /categories before it calls the saved category hidden', () => {
    renderForm({ categories: [], categoriesLoading: true, categoriesLoaded: false })
    expect(optionNames()).toEqual(['Đang tải danh mục...'])
  })
})

describe('ToyListingForm photo and price rules (GB-10, R03 III.3.1)', () => {
  it('asks for 3 photos for a rental and 4 for a sale before it saves (MSG21)', async () => {
    // Never approved yet, so its type can still change.
    const { user } = renderForm({ listing: { ...listing, status: 'pending' } })

    await user.click(screen.getByRole('button', { name: 'Xoá ảnh 3' }))
    await user.click(saveButton())
    expect(await screen.findByText('Vui lòng tải lên ít nhất 3 ảnh.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Bán lại' }))
    fireEvent.change(screen.getByRole('textbox', { name: /^Giá bán mong muốn/ }), { target: { value: '250000' } })
    await user.click(saveButton())
    expect(await screen.findByText('Vui lòng tải lên ít nhất 4 ảnh.')).toBeInTheDocument()
    expect(screen.getByText(/JPG, PNG hoặc WebP · tối đa 5 MB mỗi ảnh · từ 4 đến 8 ảnh/)).toBeInTheDocument()
    expect(patch).not.toHaveBeenCalled()
  })

  it('takes a sale with 3 photos only after a fourth is added (GB-10: 4–8 ảnh)', async () => {
    patch.mockResolvedValue({ data: listing })
    const { user } = renderForm({ listing: { ...listing, status: 'pending' } })
    await user.click(screen.getByRole('button', { name: 'Bán lại' }))
    fireEvent.change(screen.getByRole('textbox', { name: /^Giá bán mong muốn/ }), { target: { value: '250000' } })
    await tickSafety(user)

    await user.click(saveButton())
    expect(await screen.findByText('Vui lòng tải lên ít nhất 4 ảnh.')).toBeInTheDocument()
    expect(patch).not.toHaveBeenCalled()

    await user.upload(screen.getByLabelText(/Kéo thả ảnh vào đây/), new File(['toy'], 'toy-4.jpg', { type: 'image/jpeg' }))
    await user.click(saveButton())
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    expect(sentForm().get('listingType')).toBe('sell')
  })

  it('takes JPG, PNG and WebP photos only, at most 8', async () => {
    renderForm()
    // The file picker filters by `accept`; a dropped file is not filtered, so check without it.
    const user = userEvent.setup({ applyAccept: false })
    const input = screen.getByLabelText(/Kéo thả ảnh vào đây/)

    await user.upload(input, new File(['gif'], 'toy.gif', { type: 'image/gif' }))
    expect(
      within(photoErrors() as HTMLElement).getByText('"toy.gif" không phải ảnh JPG, PNG hoặc WebP.'),
    ).toBeInTheDocument()

    await user.upload(input, new File(['webp'], 'toy-4.webp', { type: 'image/webp' }))
    expect(screen.getAllByRole('img', { name: /^Ảnh đồ chơi/ })).toHaveLength(4)

    await user.upload(
      input,
      [5, 6, 7, 8, 9].map((n) => new File(['toy'], `toy-${n}.jpg`, { type: 'image/jpeg' })),
    )
    expect(screen.getByText('Chỉ đăng được tối đa 8 ảnh, đã bỏ qua "toy-9.jpg".')).toBeInTheDocument()
    expect(screen.getAllByRole('img', { name: /^Ảnh đồ chơi/ })).toHaveLength(8)
  })

  it('checks the daily price range and a deposit of at least one day', async () => {
    const { user } = renderForm()
    const price = screen.getByRole('textbox', { name: /^Giá thuê theo ngày/ })
    const deposit = screen.getByRole('textbox', { name: /^Tiền cọc bảo chứng/ })

    // The money inputs keep their formatted text; set the digits directly.
    fireEvent.change(price, { target: { value: '4000' } })
    await user.click(saveButton())
    expect(await screen.findByText('Giá phải từ 5.000 đ đến 5.000.000 đ')).toBeInTheDocument()

    fireEvent.change(price, { target: { value: '50000' } })
    fireEvent.change(deposit, { target: { value: '40000' } })
    await user.click(saveButton())
    expect(await screen.findByText('Tiền cọc tối thiểu bằng giá thuê một ngày')).toBeInTheDocument()
    expect(patch).not.toHaveBeenCalled()
  })

  it('shows the photo minimum the server sends with TOO_FEW_PHOTOS', async () => {
    patch.mockRejectedValueOnce(
      new AxiosError('Please upload at least 4 photos.', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 400,
        statusText: '',
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: { error: { code: 'TOO_FEW_PHOTOS', message: 'Please upload at least 4 photos.', details: { min: 4, max: 8 } } },
      }),
    )
    const { user } = renderForm()

    await tickSafety(user)
    await user.click(saveButton())
    expect(await screen.findByText('Vui lòng tải lên ít nhất 4 ảnh.')).toBeInTheDocument()
  })
})

describe('ToyListingForm contact details (GB-11, MSG22)', () => {
  const titleBox = () => screen.getByRole('textbox', { name: /^Tên đồ chơi/ })
  const descriptionBox = () => screen.getByRole('textbox', { name: /^Mô tả chi tiết/ })

  it('refuses a phone number, an email or a link before it saves', async () => {
    const { user } = renderForm()

    await user.clear(titleBox())
    await user.type(titleBox(), 'Bộ nấu ăn, gọi 0912 345 678')
    await user.click(descriptionBox())
    await user.paste(' Xem thêm ảnh tại https://shopee.vn/bo-nau-an')
    await user.click(saveButton())

    expect(
      await screen.findByText('Không được ghi số điện thoại, email hoặc đường link trong tên đồ chơi.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Không được ghi số điện thoại, email hoặc đường link trong mô tả.')).toBeInTheDocument()
    expect(patch).not.toHaveBeenCalled()
  })

  it('saves honest text that only warns the Admin', async () => {
    patch.mockResolvedValueOnce({ data: { ...listing, title: 'Bộ nấu ăn Momo' } })
    const { user } = renderForm()

    await user.clear(titleBox())
    await user.type(titleBox(), 'Bộ nấu ăn Momo')
    await user.click(descriptionBox())
    await user.paste(' Mã vạch 8936036022345, hàng Tobot.vn, hot trên TikTok.')
    await tickSafety(user)
    await user.click(saveButton())

    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
  })

  it('shows the CONTACT_DETAILS_NOT_ALLOWED refusal of the server under its field', async () => {
    patch.mockRejectedValueOnce(
      new AxiosError('refused', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 400,
        statusText: '',
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: {
          error: {
            code: 'CONTACT_DETAILS_NOT_ALLOWED',
            message: 'Không được ghi số điện thoại, email hoặc đường link trong mô tả.',
            details: { field: 'description' },
          },
        },
      }),
    )
    const { user } = renderForm()

    await tickSafety(user)
    await user.click(saveButton())
    await waitFor(() => expect(descriptionBox()).toHaveAttribute('aria-invalid', 'true'))
    // Under the description box, and in the panel next to the save button.
    expect(document.getElementById('description-error')).toHaveTextContent(
      'Không được ghi số điện thoại, email hoặc đường link trong mô tả.',
    )
    expect(titleBox()).toHaveAttribute('aria-invalid', 'false')
  })
})

describe('ToyListingForm and the Admin review (GB-08, GB-09)', () => {
  it('shows the rejection reason and sends the listing again', async () => {
    patch.mockResolvedValue({ data: { ...listing, status: 'pending', moderation: {} } })
    const { onSaved, user } = renderForm({
      listing: { ...listing, status: 'hidden', moderation: { rejectReason: 'Ảnh bị mờ, chụp lại giúp' } },
    })

    expect(screen.getByText('Ảnh bị mờ, chụp lại giúp')).toBeInTheDocument()
    // Never approved: the type can still change.
    expect(screen.getByRole('button', { name: 'Bán lại' })).toBeEnabled()
    await tickSafety(user)
    await user.click(screen.getByRole('button', { name: 'Gửi duyệt lại' }))
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
  })

  it('says an approved listing waits for the Admin again and keeps its type', () => {
    renderForm()

    expect(screen.getByText(/Sau khi lưu, tin sẽ/)).toHaveTextContent(
      'Sau khi lưu, tin sẽ Chờ duyệt lại và tạm ẩn khỏi sàn cho đến khi Quản trị viên phê duyệt.',
    )
    expect(screen.getByRole('button', { name: 'Bán lại' })).toBeDisabled()
    expect(screen.getByRole('radio', { name: /Bán lại/ })).toBeDisabled()
    expect(screen.getByText('Tin đã được duyệt nên không đổi được loại tin.')).toBeInTheDocument()
  })

  it('keeps the type fixed after an approved listing was edited back to pending', () => {
    renderForm({ listing: { ...listing, status: 'pending', moderation: { reviewedAt: '2026-11-01T08:00:00.000Z' } } })
    expect(screen.getByRole('button', { name: 'Bán lại' })).toBeDisabled()
    expect(screen.queryByText(/Sau khi lưu, tin sẽ/)).not.toBeInTheDocument()
  })
})

describe('ToyListingForm required fields (DEF-ST-76, MSG02)', () => {
  const REQUIRED = ['Vui lòng chọn danh mục', 'Vui lòng chọn độ tuổi', 'Vui lòng nhập giá', 'Vui lòng chọn Có hoặc Không.']

  it('marks every empty field of a new rental at once, the deposit and the commitments too', async () => {
    const { user } = renderForm({ listing: undefined })
    await user.click(screen.getByRole('button', { name: /^Đăng tin/ }))

    expect(await screen.findByText('Vui lòng nhập tiền cọc')).toBeInTheDocument()
    expect(within(safetyGroup()).getByText('Vui lòng xác nhận đủ các cam kết an toàn.')).toBeInTheDocument()
    for (const message of REQUIRED) expect(screen.getByText(message)).toBeInTheDocument()
    expect(screen.getByText('Vui lòng tải lên ít nhất 3 ảnh.')).toBeInTheDocument()
    expect(httpClient.post).not.toHaveBeenCalled()
  })

  it('asks for no deposit on a new sale', async () => {
    const { user } = renderForm({ listing: undefined, initialValues: { listingType: 'sell' } })
    await user.click(screen.getByRole('button', { name: /^Đăng tin/ }))

    expect(await screen.findByText('Vui lòng nhập giá')).toBeInTheDocument()
    expect(within(safetyGroup()).getByText('Vui lòng xác nhận đủ các cam kết an toàn.')).toBeInTheDocument()
    expect(screen.queryByText('Vui lòng nhập tiền cọc')).not.toBeInTheDocument()
  })

  it('checks a typed price and deposit while other fields are still empty', async () => {
    const { user } = renderForm({ listing: undefined, initialValues: { priceOrRate: 50_000, depositPrice: 40_000 } })
    await user.click(screen.getByRole('button', { name: /^Đăng tin/ }))

    expect(await screen.findByText('Tiền cọc tối thiểu bằng giá thuê một ngày')).toBeInTheDocument()
    expect(screen.getByText('Vui lòng chọn danh mục')).toBeInTheDocument()
  })
})

describe('ToyListingForm net amount of a sale (DEF-ST-08, R03 III.3.1.2 (13))', () => {
  const get = vi.mocked(httpClient.get)
  const setCommission = (purchase?: { commissionRate: number }) =>
    get.mockImplementation((url) =>
      url === '/settings/public'
        ? Promise.resolve({ data: { success: true, data: { withdrawal: {}, rental: {}, purchase } } })
        : Promise.reject(new Error(`unexpected GET ${url}`)),
    )
  const renderSale = () => renderForm({ listing: undefined, initialValues: { listingType: 'sell' } })
  const setPrice = (value: string) =>
    fireEvent.change(screen.getByRole('textbox', { name: /^Giá bán mong muốn/ }), { target: { value } })

  it.each([
    [0.05, '300.000', '285.000 ₫', /hoa hồng 5% \(15\.000 ₫\)/],
    [0.075, '10000', '9.250 ₫', /hoa hồng 7,5% \(750 ₫\)/],
    [0.05, '10.009', '9.509 ₫', /hoa hồng 5% \(500 ₫\)/],
    [0, '50000000', '50.000.000 ₫', /hoa hồng 0%/],
  ])('takes the rate %s of the settings off the price %s', async (commissionRate, price, net, note) => {
    setCommission({ commissionRate })
    renderSale()
    setPrice(price)
    expect(await screen.findByText(net)).toBeInTheDocument()
    expect(screen.getByText(note)).toBeInTheDocument()
  })

  it.each(['', '9999', '50000001'])('shows no net amount for the price "%s"', async (price) => {
    setCommission({ commissionRate: 0.05 })
    renderSale()
    setPrice(price)
    expect(await screen.findByText(/Nhập giá để xem số tiền thực nhận/)).toBeInTheDocument()
    expect(screen.getByText('—')).toBeInTheDocument()
  })

  it('guesses no rate when the server does not send it', async () => {
    setCommission(undefined)
    renderSale()
    setPrice('300000')
    expect(await screen.findByText(/Chưa tải được mức hoa hồng/)).toBeInTheDocument()
    expect(screen.queryByText('285.000 ₫')).not.toBeInTheDocument()
  })

  it('shows no net amount on a rental', () => {
    setCommission({ commissionRate: 0.05 })
    renderForm({ listing: undefined })
    expect(screen.queryByText('Bạn thực nhận')).not.toBeInTheDocument()
  })
})

describe('ToyListingForm safety commitments (UC05)', () => {
  it('does not save until every safety commitment is ticked', async () => {
    patch.mockResolvedValue({ data: listing })
    const { user } = renderForm()

    await user.click(saveButton())
    expect(await within(safetyGroup()).findByText('Vui lòng xác nhận đủ các cam kết an toàn.')).toBeInTheDocument()
    expect(within(safetyGroup()).getAllByRole('checkbox')).toHaveLength(5)
    expect(patch).not.toHaveBeenCalled()

    await tickSafety(user)
    await user.click(saveButton())
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    expect(sentForm().get('safetyDeclaration')).toBe('true')
  })

  it('asks for the commitments again after an edit is saved', async () => {
    patch.mockResolvedValue({ data: listing })
    const { user, onSaved } = renderForm()

    await tickSafety(user)
    await user.click(saveButton())
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))

    for (const box of within(safetyGroup()).getAllByRole('checkbox')) expect(box).not.toBeChecked()
    await user.click(saveButton())
    expect(await within(safetyGroup()).findByText('Vui lòng xác nhận đủ các cam kết an toàn.')).toBeInTheDocument()
    expect(patch).toHaveBeenCalledTimes(1)
  })

  it('shows the SAFETY_DECLARATION_REQUIRED refusal of the server at the commitments', async () => {
    patch.mockRejectedValue(
      new AxiosError('Vui lòng xác nhận cam kết an toàn trước khi đăng tin.', 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 400,
        statusText: 'Bad Request',
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: {
          error: {
            code: 'SAFETY_DECLARATION_REQUIRED',
            message: 'Vui lòng xác nhận cam kết an toàn trước khi đăng tin.',
            details: { field: 'safetyDeclaration' },
          },
        },
      }),
    )
    const { user } = renderForm()

    await tickSafety(user)
    await user.click(saveButton())
    expect(await within(safetyGroup()).findByText('Vui lòng xác nhận đủ các cam kết an toàn.')).toBeInTheDocument()
  })
})

// GB-45 (STC_CSF_10): small parts, small magnets or a button cell need a minimum age of 3 years.
describe('ToyListingForm small parts question (GB-45)', () => {
  const smallPartsGroup = () =>
    screen.getByRole('group', { name: /Đồ chơi có chi tiết nhỏ, nam châm nhỏ hoặc pin cúc áo không\?/ })
  const ageSelect = () => screen.getByRole('combobox', { name: /^Độ tuổi phù hợp/ })
  const AGE_ERROR =
    'Đồ chơi có chi tiết nhỏ, nam châm nhỏ hoặc pin cúc áo chỉ dành cho trẻ từ 3 tuổi trở lên. Vui lòng chọn độ tuổi từ 3 - 6 tuổi trở lên.'

  it('bắt trả lời câu hỏi khi tin cũ chưa có câu trả lời', async () => {
    const { user } = renderForm({ listing: { ...listing, hasSmallParts: undefined } })
    await tickSafety(user)
    await user.click(saveButton())
    expect(await within(smallPartsGroup()).findByText('Vui lòng chọn Có hoặc Không.')).toBeInTheDocument()
    expect(patch).not.toHaveBeenCalled()
  })

  it('báo ngay ở ô độ tuổi khi chọn Có với nhóm 1 - 3 tuổi, đổi sang 3 - 6 tuổi thì lưu được', async () => {
    patch.mockResolvedValue({ data: listing })
    const { user } = renderForm()
    await user.selectOptions(ageSelect(), '1-3')
    await user.click(within(smallPartsGroup()).getByRole('radio', { name: 'Có' }))

    // Chưa bấm lưu đã thấy lỗi ở ô độ tuổi
    expect(await screen.findByText(AGE_ERROR)).toBeInTheDocument()
    expect(ageSelect()).toHaveAttribute('aria-invalid', 'true')

    await tickSafety(user)
    await user.click(saveButton())
    expect(patch).not.toHaveBeenCalled()

    await user.selectOptions(ageSelect(), '3-6')
    await waitFor(() => expect(screen.queryByText(AGE_ERROR)).not.toBeInTheDocument())
    await user.click(saveButton())
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    expect(sentForm().get('hasSmallParts')).toBe('true')
    expect(sentForm().get('ageRange')).toBe(JSON.stringify({ minAge: 3, maxAge: 6 }))
  })

  it('chọn Không thì nhóm dưới 3 tuổi vẫn lưu được', async () => {
    patch.mockResolvedValue({ data: listing })
    const { user } = renderForm({ listing: { ...listing, hasSmallParts: true } })
    await user.selectOptions(ageSelect(), '1-3')
    expect(await screen.findByText(AGE_ERROR)).toBeInTheDocument()
    await user.click(within(smallPartsGroup()).getByRole('radio', { name: 'Không' }))
    await waitFor(() => expect(screen.queryByText(AGE_ERROR)).not.toBeInTheDocument())

    await tickSafety(user)
    await user.click(saveButton())
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1))
    expect(sentForm().get('hasSmallParts')).toBe('false')
  })

  it('hiện lời từ chối SMALL_PARTS_AGE_TOO_LOW của máy chủ ở ô độ tuổi', async () => {
    patch.mockRejectedValue(
      new AxiosError(AGE_ERROR, 'ERR_BAD_REQUEST', undefined, undefined, {
        status: 400,
        statusText: 'Bad Request',
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: { error: { code: 'SMALL_PARTS_AGE_TOO_LOW', message: AGE_ERROR, details: { field: 'ageRange', minAge: 3 } } },
      }),
    )
    const { user } = renderForm()
    await tickSafety(user)
    await user.click(saveButton())
    await waitFor(() => expect(ageSelect()).toHaveAttribute('aria-invalid', 'true'))
    expect(screen.getAllByText(AGE_ERROR).length).toBeGreaterThan(0)
  })
})
