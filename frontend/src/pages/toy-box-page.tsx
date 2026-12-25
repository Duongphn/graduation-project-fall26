import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { App } from 'antd'
import { Archive, ChevronRight, Home, Search } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { QueryErrorAlert, useConfirmAction } from '../components/common'
import { childProfilesQuery } from '../features/child-profiles/child-profile-queries'
import { ToyBoxItemCard } from '../features/toy-box/components/toy-box-item-card'
import { removeToyBoxItem, type ToyBoxFilter, type ToyBoxItem } from '../features/toy-box/toy-box-api'
import { parseToyBoxFilter, TOY_BOX_ROOT_KEY, toyBoxQuery } from '../features/toy-box/toy-box-queries'
import { AccountLayout } from '../layouts/account/account-layout'
import { PATHS } from '../routes/paths'
import { getApiErrorMessage } from '../services/http-client'

const TOY_BOX_GRID = 'grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3'

const FILTERS: { value: ToyBoxFilter; label: string }[] = [
  { value: 'all', label: 'Tất cả' },
  { value: 'outgrown', label: 'Bé đã lớn' },
]

/** UC38 Toy box: đồ chơi đã mua / được tặng, nhắc khi bé đã lớn và đăng lại cho thuê / bán / quyên góp */
export function ToyBoxPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = parseToyBoxFilter(searchParams)
  const queryClient = useQueryClient()
  const { message } = App.useApp()
  const confirmAction = useConfirmAction()

  const toyBox = useQuery(toyBoxQuery(filter))
  // Chưa có hồ sơ trẻ thì không biết tuổi của bé: gợi ý thêm hồ sơ để được nhắc
  const children = useQuery(childProfilesQuery)
  const hasChildren = children.isSuccess && children.data.length > 0
  const noChildren = children.isSuccess && children.data.length === 0

  const remove = useMutation({
    mutationFn: (item: ToyBoxItem) => removeToyBoxItem(item.id),
    onSuccess: () => {
      message.success('Đã bỏ món đồ khỏi Tủ đồ chơi.')
      void queryClient.invalidateQueries({ queryKey: TOY_BOX_ROOT_KEY })
    },
    onError: (error) => message.error(getApiErrorMessage(error)),
  })

  useEffect(() => {
    document.title = 'Tủ đồ chơi - ToyFlow'
  }, [])

  const askRemove = (item: ToyBoxItem) =>
    confirmAction({
      title: `Bỏ “${item.title}” khỏi Tủ đồ chơi?`,
      content: 'Món đồ sẽ không hiện trong Tủ đồ chơi và bạn không nhận nhắc nhở cho món này nữa.',
      okText: 'Bỏ khỏi Tủ đồ chơi',
      danger: true,
      onOk: () => remove.mutateAsync(item),
    })

  const items = toyBox.data ?? []

  return (
    <AccountLayout activeItem="toyBox">
      <nav aria-label="Breadcrumb" className="tf-breadcrumb">
        <Link to={PATHS.home} className="tf-breadcrumb__link">
          <Home aria-hidden /> Trang chủ
        </Link>
        <ChevronRight aria-hidden />
        <span aria-current="page" className="tf-breadcrumb__current">
          Tủ đồ chơi
        </span>
      </nav>

      <header className="listings-header">
        <div className="listings-header__text">
          <h1 className="listings-header__title">Tủ đồ chơi</h1>
          <p className="listings-header__lead">
            Đồ chơi bạn đã mua hoặc được tặng trên ToyFlow. Khi bé đã lớn hơn độ tuổi của món đồ, ToyFlow sẽ nhắc để bạn
            đăng lại cho thuê, bán hoặc quyên góp.
          </p>
        </div>
      </header>

      {noChildren && (
        <p className="mb-4 rounded-lg bg-tf-surface/50 px-4 py-3 text-sm text-tf-ink dark:bg-night-800 dark:text-slate-200">
          Thêm hồ sơ của bé để ToyFlow biết khi nào món đồ đã chật tuổi.{' '}
          <Link to={PATHS.profile} className="font-semibold text-tf-primary">
            Thêm hồ sơ trẻ
          </Link>
        </p>
      )}

      <div role="group" aria-label="Lọc Tủ đồ chơi" className="mb-4 flex gap-2">
        {FILTERS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={filter === option.value}
            onClick={() => setSearchParams(option.value === 'all' ? {} : { filter: option.value }, { replace: true })}
            className={`h-9 rounded-full px-4 text-sm font-semibold ${
              filter === option.value
                ? 'bg-tf-primary text-white'
                : 'border border-tf-surface text-tf-ink dark:border-night-700 dark:text-slate-200'
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>

      {toyBox.isError ? (
        <QueryErrorAlert error={toyBox.error} onRetry={() => void toyBox.refetch()} />
      ) : toyBox.isPending ? (
        <p className="text-sm text-tf-ink-muted" aria-busy="true">
          Đang tải Tủ đồ chơi...
        </p>
      ) : items.length === 0 ? (
        <div className="favorites-empty">
          <span className="favorites-empty__icon">
            <Archive aria-hidden />
          </span>
          <p className="favorites-empty__title">
            {filter === 'outgrown' ? 'Chưa có món nào bé đã lớn hơn' : 'Tủ đồ chơi đang trống'}
          </p>
          <p className="favorites-empty__text">
            {filter === 'outgrown'
              ? hasChildren
                ? 'Các món đồ vẫn còn vừa tuổi với bé nhà bạn.'
                : 'ToyFlow cần tuổi của bé trong hồ sơ trẻ để biết món nào bé đã lớn hơn.'
              : 'Đồ chơi bạn mua hoặc được tặng sẽ tự xuất hiện ở đây khi đơn hoàn tất.'}
          </p>
          {filter === 'all' && (
            <Link to={PATHS.browseToys} className="tf-btn tf-btn--primary favorites-empty__action">
              <Search aria-hidden /> Tìm đồ chơi
            </Link>
          )}
        </div>
      ) : (
        <div className={TOY_BOX_GRID}>
          {items.map((item) => (
            <ToyBoxItemCard
              key={item.id}
              item={item}
              removing={remove.isPending && remove.variables?.id === item.id}
              onRemove={askRemove}
            />
          ))}
        </div>
      )}
    </AccountLayout>
  )
}
