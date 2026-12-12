import { PlusOutlined } from '@ant-design/icons'
import { App, Button, Input, Select, Tag, Typography } from 'antd'
import type { TableColumnsType } from 'antd'
import { useState } from 'react'

import { DataTable, FilterBar, PageHeader } from '../../../components/common'
import { useClampPage, useListParams } from '../../../hooks/useListParams'
import { adminHomeCrumb } from '../../../routes/paths'
import { inVietnam } from '../../../utils/dayjs'
import { formatVnd } from '../../toy-listings/format-vnd'
import { VoucherFormModal } from '../components/voucher-form-modal'
import { useAdminVouchers, useSetVoucherActive, type Voucher, type VoucherStatus } from '../voucher-api'
import { voucherFiltersSchema } from '../voucher-schema'

type DisplayStatus = VoucherStatus | 'expired' | 'scheduled'

const STATUS_TAG: Record<DisplayStatus, { label: string; color: string }> = {
  active: { label: 'Đang hoạt động', color: 'green' },
  scheduled: { label: 'Chưa bắt đầu', color: 'blue' },
  used_up: { label: 'Hết lượt (Used Up)', color: 'orange' },
  disabled: { label: 'Đã tắt', color: 'default' },
  expired: { label: 'Hết hạn', color: 'default' },
}

const STATUS_FILTER_OPTIONS: { value: VoucherStatus; label: string }[] = [
  { value: 'active', label: 'Đang hoạt động' },
  { value: 'used_up', label: 'Hết lượt (Used Up)' },
  { value: 'disabled', label: 'Đã tắt' },
]

/** Hết hạn / chưa bắt đầu suy ra từ thời gian; các trạng thái còn lại do server lưu */
const displayStatus = (voucher: Voucher, now: number): DisplayStatus => {
  if (voucher.status !== 'active') return voucher.status
  if (new Date(voucher.validTo).getTime() < now) return 'expired'
  if (new Date(voucher.validFrom).getTime() > now) return 'scheduled'
  return 'active'
}

const discountText = (voucher: Voucher) =>
  voucher.discountType === 'percentage'
    ? `${voucher.discountValue}%${voucher.maxDiscount ? `, tối đa ${formatVnd(voucher.maxDiscount)}` : ''}`
    : formatVnd(voucher.discountValue)

const dateText = (iso: string) => inVietnam(iso).format('DD/MM/YYYY')

function VoucherRowActions({ voucher, onEdit }: { voucher: Voucher; onEdit: (voucher: Voucher) => void }) {
  const { modal } = App.useApp()
  const toggle = useSetVoucherActive()

  const confirmDisable = () =>
    modal.confirm({
      title: `Tắt voucher ${voucher.code}?`,
      content: 'Người thuê sẽ không dùng được mã này nữa. Đơn đã thanh toán bằng mã vẫn giữ nguyên giảm giá.',
      okText: 'Tắt voucher',
      okButtonProps: { danger: true },
      cancelText: 'Để sau',
      onOk: () => toggle.mutateAsync({ id: voucher.id, active: false }),
    })

  const confirmEnable = () =>
    modal.confirm({
      title: `Bật lại voucher ${voucher.code}?`,
      content: 'Người thuê dùng lại được mã này khi thanh toán, trong thời gian hiệu lực.',
      okText: 'Xác nhận',
      cancelText: 'Huỷ',
      onOk: () => toggle.mutateAsync({ id: voucher.id, active: true }),
    })

  return (
    <div className="flex gap-1">
      <Button size="small" onClick={() => onEdit(voucher)}>
        Sửa
      </Button>
      {voucher.status === 'disabled' ? (
        <Button size="small" loading={toggle.isPending} onClick={confirmEnable}>
          Bật lại
        </Button>
      ) : (
        <Button size="small" danger loading={toggle.isPending} onClick={confirmDisable}>
          Tắt
        </Button>
      )}
    </div>
  )
}

// UC36: Admin phát hành mã giảm tiền thuê cho mọi đơn thuê. Phần giảm do nền tảng chịu nên chủ đồ
// vẫn nhận đủ tiền thuê; tiền cọc không bao giờ bị giảm và voucher không dùng cho đơn mua.
export function AdminVouchersPage() {
  const { page, params, filters, setFilter, setPage, update } = useListParams({
    schema: voucherFiltersSchema,
    defaultLimit: 20,
  })
  const { status, q } = filters
  const vouchersQuery = useAdminVouchers(params)
  // Mốc thời gian lúc mở trang, để suy ra Hết hạn / Chưa bắt đầu (không gọi Date.now() khi render)
  const [now] = useState(() => Date.now())
  // `opening` remounts the form for each opening; the voucher stays set while it closes.
  const [form, setForm] = useState<{ open: boolean; opening: number; voucher?: Voucher }>({
    open: false,
    opening: 0,
  })
  const openForm = (voucher?: Voucher) =>
    setForm((current) => ({ open: true, opening: current.opening + 1, voucher }))

  const pagination = vouchersQuery.data?.pagination
  useClampPage(page, pagination?.totalPages, update)

  const columns: TableColumnsType<Voucher> = [
    {
      title: 'Mã',
      dataIndex: 'code',
      key: 'code',
      render: (code: string) => <Typography.Text strong copyable>{code}</Typography.Text>,
    },
    {
      title: 'Mức giảm tiền thuê',
      key: 'discount',
      render: (_, voucher) => (
        <div>
          <div>{discountText(voucher)}</div>
          {voucher.minOrderValue > 0 && (
            <Typography.Text type="secondary" className="text-xs">
              Tiền thuê từ {formatVnd(voucher.minOrderValue)}
            </Typography.Text>
          )}
        </div>
      ),
    },
    {
      title: 'Hiệu lực',
      key: 'period',
      render: (_, voucher) => `${dateText(voucher.validFrom)} – ${dateText(voucher.validTo)}`,
    },
    {
      title: 'Đã dùng',
      key: 'usage',
      render: (_, voucher) => (
        <div className="voucher-usage">
          <span>
            {voucher.usedCount}/{voucher.quantity} · còn {voucher.remaining}
          </span>
          <div className="voucher-usage__bar" aria-hidden>
            <span style={{ width: `${Math.min(100, (voucher.usedCount / voucher.quantity) * 100)}%` }} />
          </div>
        </div>
      ),
    },
    {
      title: 'Trạng thái',
      key: 'status',
      render: (_, voucher) => {
        const tag = STATUS_TAG[displayStatus(voucher, now)]
        return <Tag color={tag.color}>{tag.label}</Tag>
      },
    },
    {
      title: 'Thao tác',
      key: 'actions',
      fixed: 'right',
      render: (_, voucher) => <VoucherRowActions voucher={voucher} onEdit={openForm} />,
    },
  ]

  return (
    <>
      <PageHeader
        title="Voucher đơn thuê"
        description="Mã giảm tiền thuê người thuê nhập khi thanh toán. Nền tảng chịu phần giảm, chủ đồ vẫn nhận đủ; tiền cọc không được giảm và voucher không dùng cho đơn mua."
        breadcrumb={[adminHomeCrumb, { title: 'Voucher đơn thuê' }]}
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => openForm()}>
            Tạo voucher
          </Button>
        }
      />

      <FilterBar
        extra={
          <Typography.Text type="secondary">{pagination ? `${pagination.totalItems} voucher` : null}</Typography.Text>
        }
      >
        <div className="w-72">
          <Input.Search
            key={q ?? ''}
            allowClear
            defaultValue={q}
            placeholder="Tìm theo mã"
            aria-label="Tìm voucher"
            onSearch={(value) => setFilter('q', value.trim() || undefined)}
          />
        </div>
        <Select<VoucherStatus>
          className="w-52"
          allowClear
          placeholder="Tất cả trạng thái"
          aria-label="Lọc theo trạng thái"
          value={status}
          options={STATUS_FILTER_OPTIONS}
          onChange={(value) => setFilter('status', value)}
        />
      </FilterBar>

      <DataTable<Voucher>
        items={vouchersQuery.data?.items}
        pagination={
          pagination && (pagination.totalPages > 1 || page > pagination.totalPages) ? pagination : undefined
        }
        error={vouchersQuery.error}
        onRetry={() => void vouchersQuery.refetch()}
        loading={vouchersQuery.isFetching}
        columns={columns}
        onPageChange={setPage}
      />

      <VoucherFormModal
        key={form.opening}
        open={form.open}
        voucher={form.voucher}
        onClose={() => setForm((current) => ({ ...current, open: false }))}
      />
    </>
  )
}
