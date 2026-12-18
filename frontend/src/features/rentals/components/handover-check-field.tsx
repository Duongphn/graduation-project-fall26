import { Input } from 'antd'
import { useId } from 'react'
import { HANDOVER_MISSING_NOTE_MAX, type HandoverCheck } from '../rental-orders-api'
import type { useHandoverCheck } from './use-handover-check'

type HandoverCheckState = ReturnType<typeof useHandoverCheck>

/** Hai lựa chọn bắt buộc; chọn "Có thiếu chi tiết" thì phải ghi thiếu gì (ảnh đã bắt buộc ở mọi lần bàn giao) */
export function HandoverCheckField({ state, disabled }: { state: HandoverCheckState; disabled?: boolean }) {
  const id = useId()
  const options = [
    { value: true, label: 'Đủ như mô tả', hint: 'Đủ chi tiết, phụ kiện như ảnh và mô tả của tin' },
    { value: false, label: 'Có thiếu chi tiết', hint: 'Thiếu bộ phận, phụ kiện so với ảnh và mô tả' },
  ]

  return (
    <fieldset
      className="rental-complaint__reasons"
      disabled={disabled}
      aria-invalid={Boolean(state.error)}
      aria-describedby={state.error ? `${id}-error` : undefined}
    >
      <legend className="rental-complaint__label">Đồ chơi có đủ như mô tả?</legend>
      {options.map((option) => (
        <label key={String(option.value)} className="rental-complaint__reason">
          <input
            type="radio"
            name={`${id}-complete`}
            checked={state.complete === option.value}
            onChange={() => state.setComplete(option.value)}
          />
          <span>
            <strong>{option.label}</strong>
            <small>{option.hint}</small>
          </span>
        </label>
      ))}
      {state.complete === false && (
        <div className="rental-return__note">
          <label htmlFor={`${id}-note`}>Thiếu chi tiết gì</label>
          <Input.TextArea
            id={`${id}-note`}
            value={state.missingNote}
            onChange={(event) => state.setMissingNote(event.target.value)}
            maxLength={HANDOVER_MISSING_NOTE_MAX}
            showCount
            autoSize={{ minRows: 2, maxRows: 4 }}
            placeholder="VD: Thiếu điều khiển từ xa và 1 bánh xe dự phòng."
          />
        </div>
      )}
      {state.error && (
        <p id={`${id}-error`} className="rental-photos__errors">
          {state.error}
        </p>
      )}
    </fieldset>
  )
}

/** Dòng kết quả kiểm tra trong hồ sơ bàn giao; `auto` khi hệ thống tự xác nhận vì quá hạn (tính là đủ, GB-41) */
export function HandoverCheckNote({ check, auto }: { check?: HandoverCheck | undefined; auto?: boolean }) {
  if (!check) return null
  if (check.complete) {
    return (
      <p className="rental-handover-record__check">
        Đủ như mô tả{auto ? ' (hệ thống tự xác nhận vì quá hạn)' : ''}
      </p>
    )
  }
  return (
    <p className="rental-handover-record__check is-missing">
      Thiếu chi tiết: {check.missingNote}
      {check.missingParts && check.missingParts.length > 0 && (
        <>
          <br />
          Bộ phận thiếu: {check.missingParts.join(', ')}
        </>
      )}
    </p>
  )
}
