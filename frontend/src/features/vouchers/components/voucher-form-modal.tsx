import { zodResolver } from '@hookform/resolvers/zod'
import { DatePicker, Input, InputNumber, Radio } from 'antd'
import type { Dayjs } from 'dayjs'
import { useCallback, useMemo, useRef } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { FormField, FormModal } from '../../../components/common'
import { ApiError } from '../../../services/api-error'
import { dayjs, inVietnam, VN_TIME_ZONE } from '../../../utils/dayjs'
import { useCreateVoucher, useUpdateVoucher, type Voucher, type VoucherInput } from '../voucher-api'
import { createVoucherFormSchema, type VoucherFormValues } from '../voucher-schema'

interface VoucherFormModalProps {
  open: boolean
  /** Sửa voucher này; không có thì tạo mới */
  voucher?: Voucher
  onClose: () => void
}

const toFormValues = (voucher?: Voucher): VoucherFormValues => ({
  code: voucher?.code ?? '',
  discountType: voucher?.discountType ?? 'percentage',
  discountValue: voucher?.discountValue ?? 10,
  maxDiscount: voucher?.maxDiscount ?? null,
  minOrderValue: voucher?.minOrderValue || null,
  quantity: voucher?.quantity ?? 10,
  period: voucher
    ? [inVietnam(voucher.validFrom).format('YYYY-MM-DD'), inVietnam(voucher.validTo).format('YYYY-MM-DD')]
    : null,
})

const pickerDay = (day: string) => dayjs(day)
const vnStartOfDay = (day: string) => dayjs.tz(day, VN_TIME_ZONE).toISOString()
const vnEndOfDay = (day: string) => dayjs.tz(day, VN_TIME_ZONE).endOf('day').toISOString()

const vnd = (value: number | string | undefined) =>
  value === undefined || value === '' ? '' : `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
const parseVnd = (value: string | undefined) => Number((value ?? '').replace(/\D/g, '')) || 0

/**
 * Admin tạo hoặc sửa voucher đơn thuê (UC36); áp dụng cho mọi đơn thuê, nền tảng chịu phần giảm. Mã không đổi được sau khi tạo vì người thuê có thể đã nhận mã.
 * Trạng thái "Hết lượt" do server tự suy ra từ số lượt, nên form không có ô trạng thái.
 */
export function VoucherFormModal({ open, voucher, onClose }: VoucherFormModalProps) {
  const editing = Boolean(voucher)
  // Voucher đã hết hạn vẫn sửa được ô khác; voucher mới hoặc đang chạy không được có ngày kết thúc đã qua
  const schema = useMemo(() => createVoucherFormSchema({ storedValidTo: voucher?.validTo }), [voucher])
  const { control, handleSubmit, setError } = useForm<VoucherFormValues>({
    resolver: zodResolver(schema),
    defaultValues: toFormValues(voucher),
  })
  const discountType = useWatch({ control, name: 'discountType' })

  const onServerError = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.code === 'VOUCHER_CODE_TAKEN') {
        setError('code', { message: error.message })
        return true
      }
      if (error instanceof ApiError && (error.code === 'VOUCHER_PERIOD_ENDED' || error.code === 'VALIDATION_ERROR') && /kết thúc/.test(error.message)) {
        setError('period', { message: error.message })
        return true
      }
      if (error instanceof ApiError && error.code === 'INVALID_QUANTITY') {
        setError('quantity', { message: error.message })
        return true
      }
      if (error instanceof ApiError && error.status === 404) onClose()
      return false
    },
    [setError, onClose],
  )
  const create = useCreateVoucher(onServerError)
  const update = useUpdateVoucher(onServerError)
  const submittingRef = useRef(false)
  const release = () => {
    submittingRef.current = false
  }

  const onValid = (values: VoucherFormValues) => {
    const [from, to] = values.period!
    const input: VoucherInput = {
      discountType: values.discountType,
      discountValue: values.discountValue,
      minOrderValue: values.minOrderValue ?? 0,
      quantity: values.quantity,
      validFrom: vnStartOfDay(from),
      validTo: vnEndOfDay(to),
      // Giảm cố định không có trần; khi sửa gửi null để xoá trần cũ
      maxDiscount: values.discountType === 'percentage' ? values.maxDiscount : null,
    }
    if (voucher) {
      update.mutate({ id: voucher.id, input }, { onSuccess: onClose, onSettled: release })
    } else {
      const { maxDiscount, ...rest } = input
      create.mutate(
        { ...rest, code: values.code.trim().toUpperCase(), ...(maxDiscount ? { maxDiscount } : {}) },
        { onSuccess: onClose, onSettled: release },
      )
    }
  }

  const submit = () => {
    if (submittingRef.current || create.isPending || update.isPending) return
    submittingRef.current = true
    void handleSubmit(onValid, release)()
  }

  return (
    <FormModal
      open={open}
      title={editing ? `Sửa voucher ${voucher!.code}` : 'Tạo voucher'}
      okText={editing ? 'Lưu' : 'Tạo voucher'}
      loading={create.isPending || update.isPending}
      width={560}
      onCancel={onClose}
      onSubmit={submit}
    >
      <FormField
        control={control}
        name="code"
        label="Mã voucher"
        required={!editing}
        extra={editing ? 'Không đổi được mã sau khi tạo.' : 'Người thuê nhập mã này khi thanh toán đơn thuê.'}
      >
        {(field) => (
          <Input
            {...field}
            onChange={(event) => field.onChange(event.target.value.toUpperCase())}
            disabled={editing}
            maxLength={20}
            placeholder="VD: GIAMHE20"
            autoFocus={!editing}
          />
        )}
      </FormField>

      <FormField control={control} name="discountType" label="Kiểu giảm" required>
        {(field) => (
          <Radio.Group
            {...field}
            optionType="button"
            options={[
              { value: 'percentage', label: 'Theo %' },
              { value: 'fixed', label: 'Số tiền cố định' },
            ]}
          />
        )}
      </FormField>

      <div className="voucher-form__row">
        <FormField
          control={control}
          name="discountValue"
          label={discountType === 'percentage' ? 'Mức giảm (%)' : 'Số tiền giảm (đ)'}
          required
        >
          {(field) =>
            discountType === 'percentage' ? (
              // No min/max here: antd would silently clamp 150 to 100; the schema shows the 1–100% error instead
              <InputNumber {...field} precision={0} className="w-full" />
            ) : (
              <InputNumber {...field} min={1} step={10_000} formatter={vnd} parser={parseVnd} className="w-full" />
            )
          }
        </FormField>
        {discountType === 'percentage' && (
          <FormField control={control} name="maxDiscount" label="Giảm tối đa (đ)" extra="Để trống nếu không giới hạn.">
            {(field) => (
              <InputNumber {...field} min={1} step={10_000} formatter={vnd} parser={parseVnd} className="w-full" />
            )}
          </FormField>
        )}
      </div>

      <div className="voucher-form__row">
        <FormField control={control} name="quantity" label="Số lượt phát hành" required>
          {(field) => <InputNumber {...field} min={1} precision={0} className="w-full" />}
        </FormField>
        <FormField
          control={control}
          name="minOrderValue"
          label="Tiền thuê tối thiểu (đ)"
          extra="Tính trên tiền thuê, không gồm cọc."
        >
          {(field) => <InputNumber {...field} min={0} step={10_000} formatter={vnd} parser={parseVnd} className="w-full" />}
        </FormField>
      </div>

      <FormField control={control} name="period" label="Thời gian hiệu lực" required>
        {(field) => (
          // Enter confirms the typed date in the picker; it must not also submit the whole form
          <div onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}>
          <DatePicker.RangePicker
            id={field.name}
            ref={field.ref}
            onBlur={field.onBlur}
            className="w-full"
            format="DD/MM/YYYY"
            placeholder={['Từ ngày', 'Đến ngày']}
            value={field.value ? [pickerDay(field.value[0]), pickerDay(field.value[1])] : null}
            onChange={(range: [Dayjs | null, Dayjs | null] | null) =>
              field.onChange(
                range?.[0] && range[1] ? [range[0].format('YYYY-MM-DD'), range[1].format('YYYY-MM-DD')] : null,
              )
            }
          />
          </div>
        )}
      </FormField>

    </FormModal>
  )
}
