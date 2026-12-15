import { useQuery } from '@tanstack/react-query'
import { Baby, ShieldAlert, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useIsAdminAccount } from '../../../hooks/use-is-admin-account'
import { useIsSignedIn } from '../../../hooks/use-is-signed-in'
import { PATHS } from '../../../routes/paths'
import type { CatalogFilters } from '../../toy-catalog/toy-catalog-api'
import {
  buildChildCatalogFilterPatch,
  isChildProfileActiveOnCatalog,
  type ChildProfile,
} from '../child-profile-api'
import { childProfilesQuery } from '../child-profile-queries'
import { getAvatarEmoji } from '../child-profile-schema'

interface ChildProfileQuickBarProps {
  filters: CatalogFilters
  onChange: (patch: Partial<CatalogFilters>) => void
}

/**
 * Thanh chọn nhanh hồ sơ trẻ em trên trang /toys (chỉ hiển thị với USER đã đăng nhập).
 * Một chạm để lọc theo tuổi + danh mục yêu thích + hình thức & ngân sách của bé; chạm lại để gỡ.
 */
export function ChildProfileQuickBar({ filters, onChange }: ChildProfileQuickBarProps) {
  const isSignedIn = useIsSignedIn()
  const isAdmin = useIsAdminAccount()
  const enabled = isSignedIn && !isAdmin

  const profilesQuery = useQuery({
    ...childProfilesQuery,
    enabled,
  })

  if (!enabled || profilesQuery.isPending || profilesQuery.isError) return null

  const profiles = profilesQuery.data ?? []

  if (profiles.length === 0) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-tf-primary/15 bg-tf-primary/5 px-3.5 py-2.5 text-xs text-tf-ink">
        <span className="flex items-center gap-2 font-medium">
          <Sparkles className="size-4 text-tf-primary" aria-hidden="true" />
          Lưu hồ sơ cho con/cháu để lọc nhanh đồ chơi đúng độ tuổi & sở thích chỉ bằng 1 chạm.
        </span>
        <Link
          to={`${PATHS.profile}#child-profiles`}
          className="font-semibold text-tf-primary underline-offset-2 hover:underline"
        >
          Tạo hồ sơ bé →
        </Link>
      </div>
    )
  }

  const activeChild = profiles.find((child) => isChildProfileActiveOnCatalog(child, filters))

  const handleToggle = (child: ChildProfile) => {
    const isSelected = activeChild?.id === child.id
    if (isSelected) {
      onChange({
        ageMin: undefined,
        ageMax: undefined,
        categoryId: undefined,
        categoryIds: undefined,
        type: undefined,
        minPrice: undefined,
        maxPrice: undefined,
      })
      return
    }
    onChange(buildChildCatalogFilterPatch(child))
  }

  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-tf-primary/20 bg-tf-primary/5 px-3.5 py-2.5"
        role="group"
        aria-labelledby="child-quick-bar-label"
      >
        <span
          id="child-quick-bar-label"
          className="flex items-center gap-1.5 text-xs font-semibold text-tf-primary"
        >
          <Baby className="size-4" aria-hidden="true" />
          Tìm nhanh cho bé:
        </span>

        <div className="flex flex-wrap items-center gap-1.5">
          {profiles.map((child) => {
            const isOn = activeChild?.id === child.id
            return (
              <button
                key={child.id}
                type="button"
                aria-pressed={isOn}
                onClick={() => handleToggle(child)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  isOn
                    ? 'border-tf-primary bg-tf-primary text-white shadow-xs'
                    : 'border-tf-outline/30 bg-white text-tf-ink hover:border-tf-primary/60'
                }`}
              >
                <span aria-hidden="true">{getAvatarEmoji(child.avatarKey)}</span>
                <span>{child.nickname}</span>
                <span className={isOn ? 'text-white/85' : 'text-tf-ink-muted'}>({child.ageLabel})</span>
              </button>
            )
          })}
        </div>

        <Link
          to={`${PATHS.profile}#child-profiles`}
          className="ml-auto text-xs font-medium text-tf-ink-muted underline-offset-2 hover:text-tf-primary hover:underline"
        >
          Quản lý
        </Link>
      </div>

      {activeChild?.needsSmallPartsCaution && (
        <p className="flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <ShieldAlert className="size-4 shrink-0 text-amber-600" aria-hidden="true" />
          <span>
            Đang lọc cho <strong>{activeChild.nickname}</strong> ({activeChild.ageLabel}): bố mẹ lưu ý chọn đồ chơi
            chi tiết lớn, an toàn cho trẻ dưới 3 tuổi.
          </span>
        </p>
      )}
    </div>
  )
}
