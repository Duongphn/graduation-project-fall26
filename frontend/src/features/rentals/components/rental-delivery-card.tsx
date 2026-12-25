import { useQuery } from '@tanstack/react-query'
import { Select } from 'antd'
import { MapPin, Phone, UserRound } from 'lucide-react'
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { PATHS } from '../../../routes/paths'
import { addressesQuery } from '../../profile/profile-queries'
import { useRentalDelivery, type RentalDelivery, type RentalOrderDetail, type RentalStatus } from '../rental-orders-api'

/** Người thuê đổi được địa chỉ cho tới khi chủ đồ giao (giống server) */
const EDITABLE: readonly RentalStatus[] = ['PENDING', 'ACCEPTED', 'PAID']

const formatAddress = (address: Pick<RentalDelivery, 'street' | 'ward' | 'province'>) =>
  [address.street, address.ward, address.province].filter(Boolean).join(', ')

/**
 * Địa chỉ nhận đồ và liên hệ của người thuê (R03 IV.2.3). Server chỉ gửi `delivery` khi người xem được phép
 * thấy; người thuê chọn địa chỉ khác trong sổ địa chỉ cho riêng đơn này.
 */
export function RentalDeliveryCard({ order, isRenter }: { order: RentalOrderDetail; isRenter: boolean }) {
  const [editing, setEditing] = useState(false)
  const { delivery } = order
  const editable = isRenter && EDITABLE.includes(order.status)
  if (!delivery && !editable) return null

  return (
    <section className="rental-block" aria-labelledby="delivery-title">
      <h2 id="delivery-title" className="rental-section-title">
        Địa chỉ nhận đồ
      </h2>
      {delivery ? (
        <address className="rental-delivery">
          <span>
            <UserRound aria-hidden /> {delivery.recipientName}
          </span>
          <span>
            <Phone aria-hidden /> <a href={`tel:${delivery.phone}`}>{delivery.phone}</a>
          </span>
          <span>
            <MapPin aria-hidden /> {formatAddress(delivery)}
          </span>
        </address>
      ) : (
        <p className="rental-block__note">Đơn chưa có địa chỉ nhận đồ. Chọn địa chỉ để chủ đồ biết nơi giao.</p>
      )}
      {editable &&
        (editing ? (
          <AddressPicker orderId={order.id} onClose={() => setEditing(false)} />
        ) : (
          <button
            type="button"
            className="rental-btn rental-btn--ghost rental-delivery__edit"
            onClick={() => setEditing(true)}
          >
            {delivery ? 'Đổi địa chỉ' : 'Chọn địa chỉ'}
          </button>
        ))}
      <p className="rental-block__note">
        {isRenter
          ? 'Chủ đồ chỉ thấy địa chỉ và số điện thoại sau khi chấp nhận yêu cầu, cho đến khi đơn kết thúc.'
          : 'Chỉ dùng để giao nhận đơn này. Thông tin được ẩn khi đơn kết thúc.'}
      </p>
    </section>
  )
}

function AddressPicker({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const id = useId()
  const addresses = useQuery(addressesQuery)
  const save = useRentalDelivery(orderId, onClose)
  const [picked, setPicked] = useState<string>()

  if (addresses.data?.length === 0) {
    return (
      <p className="rental-block__note">
        Sổ địa chỉ của bạn đang trống. <Link to={PATHS.profile}>Thêm địa chỉ trong hồ sơ</Link> rồi quay lại chọn.
      </p>
    )
  }
  return (
    <div className="rental-delivery__picker">
      <label htmlFor={id}>Chọn từ sổ địa chỉ</label>
      <Select
        id={id}
        value={picked}
        onChange={setPicked}
        loading={addresses.isPending}
        status={addresses.isError ? 'error' : undefined}
        placeholder={addresses.isError ? 'Chưa tải được sổ địa chỉ' : 'Địa chỉ nhận đồ'}
        options={(addresses.data ?? []).map((address) => ({
          value: address.id,
          label: `${address.recipientName} · ${address.phone} · ${formatAddress(address)}`,
        }))}
      />
      <div className="rental-delivery__actions">
        <button
          type="button"
          className="rental-btn rental-btn--primary"
          disabled={!picked || save.isPending}
          onClick={() => picked && save.mutate(picked)}
        >
          {save.isPending ? 'Đang lưu…' : 'Lưu địa chỉ'}
        </button>
        <button type="button" className="rental-btn rental-btn--ghost" disabled={save.isPending} onClick={onClose}>
          Thôi
        </button>
      </div>
    </div>
  )
}
