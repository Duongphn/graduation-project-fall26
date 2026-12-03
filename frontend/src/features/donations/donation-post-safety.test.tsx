import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Form } from 'antd'
import { useForm, useWatch } from 'react-hook-form'
import { describe, expect, it, vi } from 'vitest'

import { DonationPostSummary } from './components/donation-post-summary'
import { DonationSafetySection } from './components/donation-safety-section'
import {
  allowedHandoverMethods,
  BANNED_TOY_TERMS,
  donationPostSchema,
  EMPTY_DONATION_POST,
  findBannedTerms,
  isPhotoCountValid,
  MIN_DONATION_PHOTOS,
  SAFETY_COMMITMENTS,
  type DonationPostValues,
} from './donation-post-schema'

// UC27 – Donor creates a donation ticket: the toy, 3–10 photos, the handover method, and the
// safety gate that blocks unsafe toys (4 mandatory commitments + the banned toy list).

const ALL_SAFE = { noSharpParts: true, batteriesRemoved: true, noSmallParts: true, cleaned: true }

const valid: DonationPostValues = {
  title: 'Bộ xếp hình gỗ 30 chi tiết',
  categoryId: '64b000000000000000000001',
  minAge: 3,
  maxAge: 6,
  condition: 'Tốt (70–89%)',
  description: 'Bộ xếp hình gỗ đủ 30 chi tiết, đã lau khử khuẩn, các góc bo tròn, không có mảnh vỡ hay mảnh nhọn.',
  safety: ALL_SAFE,
  receiver: 'AUTO',
  handoverMethod: 'CARRIER',
  note: '',
}

const issuesOf = (values: Partial<DonationPostValues>) => {
  const result = donationPostSchema.safeParse({ ...valid, ...values })
  return result.success ? [] : result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }))
}

describe('UC27 ticket – banned toys', () => {
  it('finds a banned toy whatever the accents or letter case', () => {
    expect(findBannedTerms('SÚNG BẮN ĐẠN nhựa')).toEqual(['súng bắn đạn'])
    expect(findBannedTerms('sung ban dan')).toEqual(['súng bắn đạn'])
    expect(findBannedTerms('Hộp Slime 12 màu')).toEqual(['slime'])
  })

  it('looks in the title and the description together and lists every banned term once', () => {
    expect(findBannedTerms('Bộ đồ chơi khoa học', 'Kèm pháo hoa mini và hoá chất thí nghiệm')).toEqual([
      'pháo hoa',
      'hoá chất',
    ])
  })

  it('matches whole words only, so safe toys with similar words pass', () => {
    expect(findBannedTerms('Bảng nam châm ghép hình cho bé')).toEqual([])
    expect(findBannedTerms('Hoa gỗ xếp hình', 'Sung sướng khi chơi')).toEqual([])
    expect(findBannedTerms('slimes')).toEqual([])
  })

  it.each(BANNED_TOY_TERMS.map(({ label }) => label))('blocks "%s"', (label) => {
    expect(findBannedTerms(`Đồ chơi ${label} cho bé`)).toContain(label)
  })

  it('refuses a ticket for a banned toy with the reason under the name', () => {
    expect(issuesOf({ title: 'Súng hơi đồ chơi trẻ em' })).toContainEqual({
      path: 'title',
      message: 'Đồ chơi thuộc danh mục bị từ chối tiếp nhận, không thể tạo phiếu.',
    })
  })
})

describe('UC27 ticket – safety commitments', () => {
  it('accepts a complete, safe ticket', () => {
    expect(issuesOf({})).toEqual([])
  })

  it.each(SAFETY_COMMITMENTS.map(({ key }) => key))('refuses the ticket while "%s" is not confirmed', (key) => {
    expect(issuesOf({ safety: { ...ALL_SAFE, [key]: false } })).toContainEqual({
      path: 'safety',
      message: 'Cần xác nhận đủ 4 tiêu chí an toàn trước khi gửi phiếu.',
    })
  })

  it('starts the form with nothing confirmed, "let ToyFlow match" and carrier handover', () => {
    expect(Object.values(EMPTY_DONATION_POST.safety!).every((checked) => !checked)).toBe(true)
    expect(EMPTY_DONATION_POST.receiver).toBe('AUTO')
    expect(EMPTY_DONATION_POST.handoverMethod).toBe('CARRIER')
  })
})

describe('UC27 ticket – item fields and photos', () => {
  it('asks for a toy name of at least 5 characters', () => {
    expect(issuesOf({ title: 'Xe' })).toContainEqual({ path: 'title', message: 'Tên đồ chơi tối thiểu 5 ký tự' })
  })

  it.each([
    ['categoryId', { categoryId: '' }, 'Vui lòng chọn danh mục'],
    ['condition', { condition: '' }, 'Vui lòng chọn tình trạng'],
  ] as const)('requires the %s', (path, values, message) => {
    expect(issuesOf(values)).toContainEqual({ path, message })
  })

  it('requires an age range', () => {
    expect(issuesOf({ minAge: undefined as never }).map((issue) => issue.path)).toContain('minAge')
  })

  it.each([
    [0, false],
    [MIN_DONATION_PHOTOS - 1, false],
    [MIN_DONATION_PHOTOS, true],
    [10, true],
    [11, false],
  ])('%i photos valid: %s (3 to 10)', (count, ok) => {
    expect(isPhotoCountValid(count)).toBe(ok)
  })
})

describe('UC27 ticket – delivery method', () => {
  const point = (acceptsDropOff: boolean, acceptsParcel: boolean) => ({
    receivingPoint: { province: 'Huế', ward: 'Phú Hội', street: '1', openingHours: '8–17', acceptsDropOff, acceptsParcel },
  })

  it('offers both methods while no organization is chosen', () => {
    expect(allowedHandoverMethods(undefined)).toEqual(['CARRIER', 'SELF'])
  })

  it.each([
    [true, true, ['CARRIER', 'SELF']],
    [true, false, ['SELF']],
    [false, true, ['CARRIER']],
  ])('drop-off %s / parcel %s → %o', (dropOff, parcel, methods) => {
    expect(allowedHandoverMethods(point(dropOff, parcel))).toEqual(methods)
  })
})

/** The safety step with a real form, like the page wires it */
function SafetyHarness({ bannedTerms = [] as string[] }) {
  const { control } = useForm<DonationPostValues>({ defaultValues: EMPTY_DONATION_POST as DonationPostValues })
  const safety = useWatch({ control, name: 'safety' })
  const checked = Object.values(safety ?? {}).filter(Boolean).length
  return (
    <Form component="div">
      <DonationSafetySection control={control} checkedCount={checked} bannedTerms={bannedTerms} />
    </Form>
  )
}

describe('UC27 ticket – safety step on screen', () => {
  it('counts the commitments left and passes once all 4 are ticked', async () => {
    const user = userEvent.setup()
    render(<SafetyHarness />)

    expect(screen.getByRole('status')).toHaveTextContent('Còn 4 tiêu chí chưa xác nhận.')
    const boxes = screen.getAllByRole('checkbox')
    expect(boxes).toHaveLength(4)
    for (const box of boxes.slice(0, 3)) await user.click(box)
    expect(screen.getByRole('status')).toHaveTextContent('Còn 1 tiêu chí chưa xác nhận.')
    await user.click(boxes[3]!)
    expect(screen.getByRole('status')).toHaveTextContent('Đạt đủ tiêu chí an toàn.')
  })

  it('names the banned terms found and never passes, even with every box ticked', async () => {
    const user = userEvent.setup()
    render(<SafetyHarness bannedTerms={['súng hơi']} />)

    for (const box of screen.getAllByRole('checkbox')) await user.click(box)
    expect(screen.getByRole('status')).toHaveTextContent('Đồ chơi có "súng hơi" thuộc danh mục bị từ chối tiếp nhận.')
  })

  it('lists the refused toy categories so the donor knows before filling the form', () => {
    render(<SafetyHarness />)
    expect(screen.getByText(/súng bắn đạn, súng hơi, pháo hoa/)).toBeInTheDocument()
  })
})

describe('UC27 ticket – preview and submit', () => {
  const renderSummary = (props: Partial<Parameters<typeof DonationPostSummary>[0]> = {}) => {
    const onSubmit = vi.fn()
    render(
      <DonationPostSummary
        title="Bộ xếp hình gỗ"
        coverUrl={undefined}
        ageLabel="3–6 tuổi"
        condition="Tốt (70–89%)"
        receiverName="Mái ấm Hoa Hồng"
        handoverMethod="SELF"
        safetyChecked={4}
        safetyTotal={4}
        blocked={false}
        submitting={false}
        error={null}
        onSubmit={onSubmit}
        {...props}
      />,
    )
    return { onSubmit, button: screen.getByRole('button', { name: /tạo phiếu quyên góp|Đang gửi phiếu/ }) }
  }

  it('previews the toy, receiver, handover method and safety score, then submits', async () => {
    const { onSubmit, button } = renderSummary()
    const preview = screen.getByRole('complementary', { name: 'Xem trước phiếu quyên góp' })
    expect(preview).toHaveTextContent('Bộ xếp hình gỗ')
    expect(preview).toHaveTextContent('3–6 tuổi · Tốt (70–89%)')
    expect(preview).toHaveTextContent('Mái ấm Hoa Hồng')
    expect(preview).toHaveTextContent('Tự mang đến tận nơi')
    expect(preview).toHaveTextContent('4/4')
    await userEvent.setup().click(button)
    expect(onSubmit).toHaveBeenCalledOnce()
  })

  it('disables the submit button for a banned toy and shows "Bị từ chối"', () => {
    const { button } = renderSummary({ blocked: true })
    expect(button).toBeDisabled()
    expect(screen.getByText('Bị từ chối')).toBeInTheDocument()
  })

  it('disables the button while sending and shows the server error', () => {
    const { button } = renderSummary({ submitting: true, error: 'Bạn cần xác thực danh tính (CCCD) trước khi quyên góp.' })
    expect(button).toBeDisabled()
    expect(button).toHaveTextContent('Đang gửi phiếu…')
    expect(screen.getByRole('alert')).toHaveTextContent('Bạn cần xác thực danh tính')
  })

  it('shows placeholders before the toy is described', () => {
    renderSummary({ title: '', ageLabel: undefined, condition: '' })
    expect(screen.getByText('Chưa nhập tên đồ chơi')).toBeInTheDocument()
    expect(screen.getByText('Chưa chọn độ tuổi, tình trạng')).toBeInTheDocument()
  })
})
