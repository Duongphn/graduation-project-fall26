import { Input } from 'antd'
import { useId } from 'react'
import { CARRIER_NAME_MAX, TRACKING_CODE_MAX, type HandoverMethodInput } from '../rental-orders-api'

const OPTIONS = [
  { value: 'DELIVERY', label: 'Giao tận nơi', hint: 'Bạn tự giao hoặc gửi qua đơn vị vận chuyển' },
  { value: 'LOCAL_PICKUP', label: 'Người thuê đến lấy', hint: 'Hai bên hẹn thời gian, địa điểm trong chat' },
] as const

interface HandoverMethodFieldProps {
  value: HandoverMethodInput
  onChange: (value: HandoverMethodInput) => void
  disabled?: boolean
}

/** Cách giao hai bên đã thống nhất trong chat (R03 III.4.1.2 (8)); đơn vị vận chuyển và mã vận đơn không bắt buộc */
export function HandoverMethodField({ value, onChange, disabled }: HandoverMethodFieldProps) {
  const id = useId()
  return (
    <fieldset className="rental-complaint__reasons" disabled={disabled}>
      <legend className="rental-complaint__label">Cách giao</legend>
      {OPTIONS.map((option) => (
        <label key={option.value} className="rental-complaint__reason">
          <input
            type="radio"
            name={`${id}-method`}
            checked={value.method === option.value}
            onChange={() => onChange({ ...value, method: option.value })}
          />
          <span>
            <strong>{option.label}</strong>
            <small>{option.hint}</small>
          </span>
        </label>
      ))}
      {value.method === 'DELIVERY' && (
        <>
          <div className="rental-return__note">
            <label htmlFor={`${id}-carrier`}>Đơn vị vận chuyển (không bắt buộc)</label>
            <Input
              id={`${id}-carrier`}
              value={value.carrierName}
              maxLength={CARRIER_NAME_MAX}
              onChange={(event) => onChange({ ...value, carrierName: event.target.value })}
              placeholder="VD: Giao Hàng Nhanh"
            />
          </div>
          <div className="rental-return__note">
            <label htmlFor={`${id}-tracking`}>Mã vận đơn (không bắt buộc)</label>
            <Input
              id={`${id}-tracking`}
              value={value.trackingCode}
              maxLength={TRACKING_CODE_MAX}
              onChange={(event) => onChange({ ...value, trackingCode: event.target.value })}
            />
          </div>
        </>
      )}
    </fieldset>
  )
}
