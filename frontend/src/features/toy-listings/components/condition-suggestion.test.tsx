import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { ApiError } from '../../../services/api-error'
import { apiGet, apiPostForm } from '../../../services/http'
import { deferred, renderWithProviders } from '../../../test/render'
import type { ConditionSuggestionResult } from '../toy-condition-api'
import { ToyListingForm } from './toy-listing-form'

vi.mock('../../../services/http', () => ({ apiGet: vi.fn(), apiPostForm: vi.fn() }))
const get = vi.mocked(apiGet)
const post = vi.mocked(apiPostForm)

const photo = (name: string) => new File([name], name, { type: 'image/jpeg' })
const good: ConditionSuggestionResult = {
  label: 'tot',
  confidence: 0.829,
  suggestedCondition: 'Tốt (70–89%)',
  needsManualCheck: false,
  imageProblem: null,
}

const renderForm = () => {
  renderWithProviders(
    <MemoryRouter>
      <ToyListingForm categories={[]} categoriesLoading={false} categoriesLoaded onSaved={vi.fn()} />
    </MemoryRouter>,
  )
  const user = userEvent.setup()
  const upload = (...names: string[]) =>
    user.upload(document.querySelector<HTMLInputElement>('input[type=file]')!, names.map(photo))
  return { user, upload }
}
const option = (name: RegExp) => screen.getByRole('radio', { name })

beforeAll(() => {
  URL.createObjectURL = () => 'blob:toy-photo'
  URL.revokeObjectURL = () => undefined
})
beforeEach(() => {
  get.mockReset().mockResolvedValue({ enabled: true })
  post.mockReset().mockResolvedValue(good)
})

describe('Gợi ý tình trạng trên form đăng tin', () => {
  it('chỉ gửi ảnh chính, hiện gợi ý và không tự điền', async () => {
    const { user, upload } = renderForm()
    expect(post).not.toHaveBeenCalled()
    await upload('a.jpg', 'b.jpg')

    expect(await screen.findByText(/độ tin cậy 82%/)).toBeInTheDocument()
    expect(post).toHaveBeenCalledTimes(1)
    expect((post.mock.calls[0]?.[1].get('image') as File).name).toBe('a.jpg')
    expect(option(/^Tốt/)).not.toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Dùng gợi ý' }))
    expect(option(/^Tốt/)).toBeChecked()
    expect(screen.queryByRole('button', { name: 'Dùng gợi ý' })).not.toBeInTheDocument()

    await user.click(option(/^Cũ nhiều/))
    expect(option(/^Cũ nhiều/)).toBeChecked()
  })

  it('đổi ảnh chính thì hỏi lại theo ảnh mới, giữ lựa chọn của người dùng', async () => {
    const { user, upload } = renderForm()
    await upload('a.jpg', 'b.jpg')
    await user.click(option(/^Mới/))
    post.mockResolvedValue({ ...good, label: 'tray_xuoc', suggestedCondition: 'Cũ nhiều' })
    await user.click(screen.getByRole('button', { name: 'Đặt làm ảnh chính' }))

    await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
    expect((post.mock.calls[1]?.[1].get('image') as File).name).toBe('b.jpg')
    expect(await screen.findByText('Cũ nhiều', { selector: 'strong' })).toBeInTheDocument()
    expect(option(/^Mới/)).toBeChecked()
  })

  it.each([
    ['tin cậy thấp', { ...good, confidence: 0.599, suggestedCondition: null, needsManualCheck: true }, /chưa đủ chắc chắn \(59%\)/],
    ['đồ hỏng', { ...good, label: 'hong' as const, suggestedCondition: null, needsManualCheck: true }, /dấu hiệu hỏng/],
    ['ảnh mờ', { ...good, imageProblem: 'blurry' as const, suggestedCondition: null, needsManualCheck: true }, /quá mờ/],
    ['ảnh tối', { ...good, label: 'hong' as const, imageProblem: 'dark' as const, suggestedCondition: null, needsManualCheck: true }, /quá tối/],
  ])('%s: yêu cầu tự chọn, không có nút dùng gợi ý', async (_name, result, text) => {
    post.mockResolvedValue(result)
    const { upload } = renderForm()
    await upload('a.jpg')
    expect(await screen.findByText(text)).toHaveTextContent(/tự chọn tình trạng/)
    expect(screen.queryByRole('button', { name: 'Dùng gợi ý' })).not.toBeInTheDocument()
  })

  it('đang chờ thì báo, lỗi thì vẫn tự chọn được', async () => {
    const wait = deferred<ConditionSuggestionResult>()
    post.mockReturnValue(wait.promise)
    const { user, upload } = renderForm()
    await upload('a.jpg')
    expect(await screen.findByText(/AI đang xem ảnh/)).toBeInTheDocument()
    wait.reject(new ApiError(503, 'CONDITION_AI_UNAVAILABLE', 'x'))
    expect(await screen.findByText(/AI chưa gợi ý được/)).toBeInTheDocument()
    await user.click(option(/^Mới/))
    expect(option(/^Mới/)).toBeChecked()
  })

  it.each([
    ['tắt', () => get.mockResolvedValue({ enabled: false })],
    ['không hỏi được trạng thái', () => get.mockRejectedValue(new ApiError(0, 'NETWORK_ERROR', 'x'))],
  ])('máy chủ %s: không gửi ảnh, không hiện gì', async (_name, arrange) => {
    arrange()
    const { upload } = renderForm()
    await upload('a.jpg')
    await waitFor(() => expect(get).toHaveBeenCalled())
    expect(post).not.toHaveBeenCalled()
    expect(screen.queryByText(/AI/)).not.toBeInTheDocument()
  })
})
