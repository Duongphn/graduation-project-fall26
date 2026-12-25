import { Alert, Button } from 'antd'
import { Link } from 'react-router-dom'

import { PATHS } from '../../../routes/paths'
import { getApiErrorCode, getApiErrorMessage } from '../../../services/http-client'

interface RelistDraftErrorProps {
  error: unknown
  onRetry: () => void
}

/** Món đã đăng lại, hoặc không còn trong tủ: thử lại cũng không được, chỉ quay về Tủ đồ chơi */
const FINAL_CODES = new Set(['TOY_BOX_ITEM_ALREADY_RELISTED', 'TOY_BOX_ITEM_NOT_FOUND'])

/** Không mở được form đăng lại (UC38 3.2): nói rõ lý do máy chủ trả về và đường về Tủ đồ chơi */
export function RelistDraftError({ error, onRetry }: RelistDraftErrorProps) {
  const final = FINAL_CODES.has(getApiErrorCode(error) ?? '')
  return (
    <Alert
      type={final ? 'warning' : 'error'}
      showIcon
      title={getApiErrorMessage(error)}
      description={
        <Link to={PATHS.toyBox} className="font-semibold text-tf-primary">
          Về Tủ đồ chơi
        </Link>
      }
      action={
        !final && (
          <Button size="small" onClick={onRetry}>
            Thử lại
          </Button>
        )
      }
    />
  )
}
