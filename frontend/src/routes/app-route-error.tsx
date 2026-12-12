import { Button, Result } from 'antd'
import { useState } from 'react'
import { Link, useRouteError } from 'react-router-dom'

import { isChunkLoadError, reloadOnceForNewVersion } from './chunk-reload'
import { PATHS } from './paths'

// Error element của route gốc: thay trang lỗi mặc định của React Router.
// Lỗi thiếu chunk sau khi deploy bản mới thì tự tải lại trang một lần; nếu vẫn lỗi thì hiện nút Tải lại.
export function AppRouteError() {
  const error = useRouteError()
  const chunkError = isChunkLoadError(error)
  // Gọi một lần khi hiện lỗi; mốc 10 giây trong reloadOnceForNewVersion chặn việc tải lại lặp.
  const [reloading] = useState(() => chunkError && reloadOnceForNewVersion())

  if (reloading) return null

  return (
    <Result
      status={chunkError ? 'info' : 'error'}
      title={chunkError ? 'ToyFlow vừa có phiên bản mới' : 'Đã có lỗi xảy ra'}
      subTitle={
        chunkError
          ? 'Vui lòng tải lại trang để tiếp tục.'
          : 'Trang không mở được. Bạn thử tải lại hoặc quay về trang chủ.'
      }
      extra={[
        <Button key="reload" type="primary" onClick={() => window.location.reload()}>
          Tải lại trang
        </Button>,
        <Link key="home" to={PATHS.home}>
          <Button>Về trang chủ</Button>
        </Link>,
      ]}
    />
  )
}
