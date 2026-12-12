import { App } from 'antd'
import type { ReactNode } from 'react'

export interface ConfirmActionOptions {
  // e.g. "Xác nhận gửi yêu cầu thuê?"
  title: string
  // One short line: what happens after confirming (money moved, cannot be undone...).
  content?: ReactNode
  okText?: string
  danger?: boolean
  // Runs only after the user clicks "Xác nhận"; a returned promise keeps the OK button loading.
  onOk: () => unknown
}

/**
 * Hộp xác nhận dùng chung trước các thao tác quan trọng (gửi yêu cầu, đồng ý, xác nhận giao/nhận...):
 * bấm nút chỉ mở hộp, chỉ gửi API khi người dùng bấm "Xác nhận"; "Huỷ" thì không gửi gì.
 */
export function useConfirmAction() {
  const { modal } = App.useApp()
  return ({ title, content, okText = 'Xác nhận', danger = false, onOk }: ConfirmActionOptions) =>
    modal.confirm({
      title,
      content,
      okText,
      cancelText: 'Huỷ',
      okButtonProps: danger ? { danger: true } : undefined,
      onOk: () => {
        const result = onOk()
        return result instanceof Promise ? result.catch(() => undefined) : undefined
      },
    })
}
