import {
  AuditOutlined,
  BankOutlined,
  IdcardOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import { Button, Card, Col, Row, Statistic, Typography } from 'antd'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { PageHeader, QueryErrorAlert } from '../../../components/common'
import { adminPaths } from '../../../routes/paths'
import { useAdminDashboardSummary } from '../hooks'
import type { AdminDashboardSummary } from '../types'

interface WorkloadTile {
  key: keyof AdminDashboardSummary
  title: string
  icon: ReactNode
  /** The list page on the tab the count is taken from */
  to: string
}

// Each tile opens its list on the same tab the server counts (status=pending / open).
const tiles: WorkloadTile[] = [
  {
    key: 'pendingToys',
    title: 'Tin đăng chờ duyệt',
    icon: <AuditOutlined />,
    to: `${adminPaths.toys}?status=pending`,
  },
  {
    key: 'pendingIdentityVerifications',
    title: 'Xác minh danh tính chờ duyệt',
    icon: <IdcardOutlined />,
    to: `${adminPaths.identityVerifications}?status=pending`,
  },
  {
    key: 'openDisputes',
    title: 'Khiếu nại đang mở',
    icon: <SafetyCertificateOutlined />,
    to: `${adminPaths.disputes}?status=open`,
  },
  {
    key: 'pendingViolationReports',
    title: 'Báo cáo vi phạm mới',
    icon: <WarningOutlined />,
    to: `${adminPaths.violationReports}?status=pending`,
  },
  {
    key: 'pendingWithdrawals',
    title: 'Lệnh rút tiền chờ chuyển khoản',
    icon: <BankOutlined />,
    to: `${adminPaths.withdrawals}?status=pending`,
  },
]

// Admin Dashboard (screen 40, R03 III.7.1.1 (2), UC27): the work waiting today. Each tile shows
// the total of its list and opens it; the counts are read again on every page load.
export function AdminDashboardPage() {
  const summary = useAdminDashboardSummary()

  return (
    <>
      <PageHeader
        title="Tổng quan"
        description="Công việc đang chờ Admin xử lý. Chọn một ô để mở danh sách tương ứng."
        actions={
          <Button
            icon={<ReloadOutlined />}
            loading={summary.isFetching}
            onClick={() => void summary.refetch()}
          >
            Tải lại
          </Button>
        }
      />
      {summary.isError && !summary.data ? (
        <QueryErrorAlert error={summary.error} onRetry={() => void summary.refetch()} />
      ) : (
        <Row gutter={[16, 16]}>
          {tiles.map((tile) => {
            const count = summary.data?.[tile.key]
            return (
              <Col key={tile.key} xs={24} sm={12} xl={8}>
                <Link
                  to={tile.to}
                  aria-label={count === undefined ? tile.title : `${tile.title}: ${count}`}
                  className="block h-full"
                >
                  <Card hoverable loading={summary.isPending} className="h-full">
                    <Statistic title={tile.title} value={count ?? 0} prefix={tile.icon} />
                    <Typography.Text type="secondary">Xem danh sách →</Typography.Text>
                  </Card>
                </Link>
              </Col>
            )
          })}
        </Row>
      )}
    </>
  )
}
