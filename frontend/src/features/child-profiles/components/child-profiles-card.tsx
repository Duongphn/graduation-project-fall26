import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Modal, Popconfirm } from 'antd'
import { Baby, Pencil, Plus, Search, ShieldAlert, Star, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { useNavigate } from 'react-router-dom'
import { PATHS } from '../../../routes/paths'
import { getApiErrorMessage } from '../../../services/http-client'
import { toCatalogSearch } from '../../toy-catalog/catalog-search-params'
import { formatVnd } from '../../toy-listings/format-vnd'
import { categoriesQuery } from '../../toy-listings/toy-listing-queries'
import {
  buildChildCatalogFilterPatch,
  createChildProfile,
  deleteChildProfile,
  updateChildProfile,
  type ChildProfile,
  type ChildProfilePayload,
} from '../child-profile-api'
import { childProfilesQuery } from '../child-profile-queries'
import {
  AVATAR_OPTIONS,
  BIRTH_MONTH_OPTIONS,
  GENDER_LABELS,
  LISTING_TYPE_LABELS,
  LISTING_TYPE_SHORT_LABELS,
  MAX_CHILD_PROFILES,
  MAX_FAVORITE_CATEGORIES,
  RELATIONSHIP_LABELS,
  childProfileFormSchema,
  formatBudgetInput,
  getAvatarEmoji,
  getBirthYearOptions,
  nextBudgetText,
  parseBudget,
  type ChildProfileFormValues,
} from '../child-profile-schema'

type Editing = ChildProfile | 'new' | null

interface ChildProfilesCardProps {
  onSaved: (message: string) => void
}

function toPayload(values: ChildProfileFormValues): ChildProfilePayload {
  const maxBudget =
    values.preferredListingType === 'donate' || values.maxBudgetText.trim() === ''
      ? null
      : (parseBudget(values.maxBudgetText) ?? null)

  return {
    nickname: values.nickname.trim(),
    relationship: values.relationship,
    birthYear: values.birthYear,
    birthMonth: values.birthMonth,
    gender: values.gender,
    avatarKey: values.avatarKey,
    favoriteCategoryIds: values.favoriteCategoryIds,
    preferredListingType: values.preferredListingType,
    maxBudget,
    notes: values.notes.trim() || null,
    isDefault: values.isDefault,
  }
}

export function ChildProfilesCard({ onSaved }: ChildProfilesCardProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const profilesResult = useQuery(childProfilesQuery)
  const categoriesResult = useQuery(categoriesQuery)
  const [editing, setEditing] = useState<Editing>(null)

  const list = profilesResult.data ?? []
  const categories = categoriesResult.data ?? []
  const reachedLimit = list.length >= MAX_CHILD_PROFILES

  const refresh = () => queryClient.invalidateQueries({ queryKey: childProfilesQuery.queryKey })

  const saveMutation = useMutation({
    mutationFn: (values: ChildProfileFormValues) =>
      editing && editing !== 'new'
        ? updateChildProfile(editing.id, toPayload(values))
        : createChildProfile(toPayload(values)),
    onSuccess: async () => {
      const added = editing === 'new'
      await refresh()
      setEditing(null)
      onSaved(added ? 'Đã thêm hồ sơ trẻ em.' : 'Đã cập nhật hồ sơ trẻ em.')
    },
  })

  const deleteMutation = useMutation({
    mutationFn: deleteChildProfile,
    onSuccess: async () => {
      await refresh()
      onSaved('Đã xoá hồ sơ trẻ em.')
    },
  })

  const setDefaultMutation = useMutation({
    mutationFn: (childId: string) => updateChildProfile(childId, { isDefault: true }),
    onSuccess: async () => {
      await refresh()
      onSaved('Đã đổi hồ sơ bé mặc định.')
    },
  })

  const openEditor = (target: Exclude<Editing, null>) => {
    saveMutation.reset()
    setEditing(target)
  }

  const handleFindToys = (profile: ChildProfile) => {
    const patch = buildChildCatalogFilterPatch(profile)
    const search = toCatalogSearch({ ...patch, page: 1 }).toString()
    void navigate(`${PATHS.toys}${search ? `?${search}` : ''}`)
  }

  const now = new Date()
  const initialValues: ChildProfileFormValues =
    editing && editing !== 'new'
      ? {
          nickname: editing.nickname,
          relationship: editing.relationship,
          birthYear: editing.birthYear,
          birthMonth: editing.birthMonth,
          gender: editing.gender,
          avatarKey: editing.avatarKey,
          favoriteCategoryIds: editing.favoriteCategories.map((c) => c.id),
          preferredListingType: editing.preferredListingType,
          maxBudgetText: editing.maxBudget !== undefined ? formatBudgetInput(String(editing.maxBudget)) : '',
          notes: editing.notes ?? '',
          isDefault: editing.isDefault,
        }
      : {
          nickname: '',
          relationship: 'child',
          birthYear: now.getFullYear() - 3,
          birthMonth: now.getMonth() + 1,
          gender: 'unspecified',
          avatarKey: 'star',
          favoriteCategoryIds: [],
          preferredListingType: 'any',
          maxBudgetText: '',
          notes: '',
          isDefault: list.length === 0,
        }

  return (
    <section
      id="child-profiles"
      className="tf-card tf-card--roomy profile-section"
      aria-labelledby="profile-children-title"
    >
      <div className="tf-card__head tf-card__head--wrap">
        <div>
          <h2 id="profile-children-title" className="tf-section-title tf-section-title--md">
            <span className="tf-section-title__icon">
              <Baby aria-hidden />
            </span>
            Hồ sơ trẻ em ({list.length}/{MAX_CHILD_PROFILES})
          </h2>
          <p className="mt-1 text-sm text-tf-ink-muted">
            Lưu độ tuổi và sở thích của con hoặc cháu để tra cứu đồ chơi phù hợp chỉ với một chạm. Thông tin chỉ hiển thị riêng cho bạn.
          </p>
        </div>
        <button
          type="button"
          className="tf-btn tf-btn--soft tf-btn--inline"
          disabled={reachedLimit}
          title={reachedLimit ? `Tối đa ${MAX_CHILD_PROFILES} hồ sơ trẻ em` : undefined}
          onClick={() => openEditor('new')}
        >
          <Plus aria-hidden />
          Thêm hồ sơ bé
        </button>
      </div>

      {profilesResult.isError ? (
        <div className="address-empty" role="alert">
          {getApiErrorMessage(profilesResult.error)}{' '}
          <button type="button" className="address-card__edit inline-flex" onClick={() => void profilesResult.refetch()}>
            Thử lại
          </button>
        </div>
      ) : profilesResult.isPending ? (
        <p className="address-empty">Đang tải danh sách hồ sơ trẻ em...</p>
      ) : list.length === 0 ? (
        <p className="address-empty">
          Chưa có hồ sơ trẻ em nào. Thêm hồ sơ cho con hoặc cháu để lọc nhanh đồ chơi đúng độ tuổi và sở thích.
        </p>
      ) : (
        <ul className="address-book" aria-label="Danh sách hồ sơ trẻ em">
          {list.map((child) => (
            <li key={child.id} className="address-card">
              <div className="address-card__head">
                <span className="address-card__who">
                  <span className="text-lg leading-none" aria-hidden="true">
                    {getAvatarEmoji(child.avatarKey)}
                  </span>
                  <span className="font-semibold text-tf-ink">{child.nickname}</span>
                  <span className="rounded-full bg-tf-surface-low px-2 py-0.5 text-xs font-medium text-tf-ink-muted">
                    {RELATIONSHIP_LABELS[child.relationship]}
                  </span>
                  <span className="text-xs font-medium text-tf-primary">· {child.ageLabel}</span>
                </span>
                {child.isDefault && (
                  <span className="address-card__default">
                    <Star aria-hidden /> Mặc định
                  </span>
                )}
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-tf-ink-muted">
                <span>
                  Sinh {String(child.birthMonth).padStart(2, '0')}/{child.birthYear}
                </span>
                {child.gender !== 'unspecified' && <span>· {GENDER_LABELS[child.gender]}</span>}
                <span>· {LISTING_TYPE_SHORT_LABELS[child.preferredListingType]}</span>
                {child.maxBudget !== undefined && child.preferredListingType !== 'donate' && (
                  <span>· Ngân sách ≤ {formatVnd(child.maxBudget)}</span>
                )}
              </div>

              {child.favoriteCategories.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Danh mục yêu thích">
                  {child.favoriteCategories.map((cat) => (
                    <span
                      key={cat.id}
                      className="rounded-full border border-tf-outline/30 bg-white px-2.5 py-0.5 text-xs font-medium text-tf-ink"
                    >
                      {cat.name}
                    </span>
                  ))}
                </div>
              )}

              {child.notes && <p className="mt-1.5 text-xs text-tf-ink-muted">Ghi chú: {child.notes}</p>}

              {child.needsSmallPartsCaution && (
                <p className="mt-2 flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
                  <ShieldAlert className="size-3.5 shrink-0" aria-hidden />
                  Bé dưới 3 tuổi: ưu tiên đồ chơi chi tiết lớn, tránh chi tiết nhỏ dễ hóc.
                </p>
              )}

              <div className="address-card__actions mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="tf-btn tf-btn--primary tf-btn--inline !h-8 !px-3 !text-xs"
                  onClick={() => handleFindToys(child)}
                >
                  <Search className="size-3.5" aria-hidden />
                  Tìm đồ chơi cho bé
                </button>
                {!child.isDefault && (
                  <button
                    type="button"
                    className="address-card__edit"
                    disabled={setDefaultMutation.isPending}
                    onClick={() => setDefaultMutation.mutate(child.id)}
                    aria-label={`Đặt ${child.nickname} làm mặc định`}
                  >
                    <Star aria-hidden />
                    Đặt mặc định
                  </button>
                )}
                <button
                  type="button"
                  className="address-card__edit"
                  onClick={() => openEditor(child)}
                  aria-label={`Sửa hồ sơ ${child.nickname}`}
                >
                  <Pencil aria-hidden />
                  Sửa
                </button>
                <Popconfirm
                  title={`Xoá hồ sơ ${child.nickname}?`}
                  description="Bạn có thể tạo lại hồ sơ mới bất cứ lúc nào."
                  okText="Xoá"
                  cancelText="Huỷ"
                  okButtonProps={{ danger: true, loading: deleteMutation.isPending }}
                  onConfirm={() => deleteMutation.mutate(child.id)}
                >
                  <button
                    type="button"
                    className="address-card__edit text-tf-error"
                    aria-label={`Xoá hồ sơ ${child.nickname}`}
                  >
                    <Trash2 aria-hidden />
                    Xoá
                  </button>
                </Popconfirm>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={editing !== null}
        title={editing === 'new' ? 'Thêm hồ sơ trẻ em' : `Chỉnh sửa hồ sơ ${editing?.nickname ?? ''}`}
        footer={null}
        centered
        destroyOnHidden
        width={600}
        className="tf-theme"
        styles={{ body: { maxHeight: '72vh', overflowY: 'auto', paddingRight: 4 } }}
        onCancel={() => {
          if (!saveMutation.isPending) setEditing(null)
        }}
      >
        {editing !== null && (
          <ChildProfileForm
            key={editing === 'new' ? 'new' : editing.id}
            initialValues={initialValues}
            categories={categories}
            isOnlyOrFirst={list.length === 0 || (editing !== 'new' && editing.isDefault)}
            isSaving={saveMutation.isPending}
            serverError={saveMutation.isError ? getApiErrorMessage(saveMutation.error) : null}
            onCancel={() => setEditing(null)}
            onSubmit={(values) => saveMutation.mutate(values)}
          />
        )}
      </Modal>
    </section>
  )
}

interface ChildProfileFormProps {
  initialValues: ChildProfileFormValues
  categories: Array<{ id: string; name: string }>
  isOnlyOrFirst: boolean
  isSaving: boolean
  serverError: string | null
  onCancel: () => void
  onSubmit: (values: ChildProfileFormValues) => void
}

function ChildProfileForm({
  initialValues,
  categories,
  isOnlyOrFirst,
  isSaving,
  serverError,
  onCancel,
  onSubmit,
}: ChildProfileFormProps) {
  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors },
  } = useForm<ChildProfileFormValues>({
    resolver: zodResolver(childProfileFormSchema),
    defaultValues: initialValues,
  })

  const selectedAvatar = useWatch({ control, name: 'avatarKey' })
  const selectedCategoryIds = useWatch({ control, name: 'favoriteCategoryIds' })
  const preferredListingType = useWatch({ control, name: 'preferredListingType' })
  const watchedYear = useWatch({ control, name: 'birthYear' })
  const watchedMonth = useWatch({ control, name: 'birthMonth' })
  const yearOptions = getBirthYearOptions()

  const previewAgeText = (() => {
    const nowDate = new Date()
    const months = (nowDate.getFullYear() - watchedYear) * 12 + (nowDate.getMonth() + 1 - watchedMonth)
    if (months < 0) return null
    const years = Math.floor(months / 12)
    const label = years === 0 ? (months === 0 ? 'Dưới 1 tháng' : `${months} tháng`) : `${years} tuổi`
    return years < 3
      ? `Tuổi hiện tại: ${label} · Gợi ý ưu tiên đồ chơi chi tiết lớn (bé dưới 3 tuổi)`
      : `Tuổi hiện tại: ${label}`
  })()

  const toggleCategory = (categoryId: string) => {
    const exists = selectedCategoryIds.includes(categoryId)
    if (exists) {
      setValue(
        'favoriteCategoryIds',
        selectedCategoryIds.filter((id) => id !== categoryId),
        { shouldValidate: true },
      )
      return
    }
    if (selectedCategoryIds.length >= MAX_FAVORITE_CATEGORIES) return
    setValue('favoriteCategoryIds', [...selectedCategoryIds, categoryId], { shouldValidate: true })
  }

  return (
    <form className="mt-3 flex flex-col gap-4" onSubmit={handleSubmit(onSubmit)} noValidate>
      {serverError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700" role="alert">
          {serverError}
        </div>
      )}

      <div>
        <span className="mb-1.5 block text-sm font-medium text-tf-ink">Biểu tượng đại diện</span>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Biểu tượng đại diện của bé">
          {AVATAR_OPTIONS.map((opt) => {
            const active = selectedAvatar === opt.key
            return (
              <button
                key={opt.key}
                type="button"
                role="radio"
                aria-checked={active}
                aria-label={opt.label}
                onClick={() => setValue('avatarKey', opt.key)}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-sm transition-colors ${
                  active
                    ? 'border-tf-primary bg-tf-primary/10 font-semibold text-tf-primary'
                    : 'border-tf-outline/30 bg-white text-tf-ink hover:border-tf-primary/50'
                }`}
              >
                <span aria-hidden="true">{opt.emoji}</span>
                <span>{opt.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-tf-ink">
            Tên gọi thân mật của bé <span className="text-rose-500">*</span>
          </span>
          <input
            type="text"
            placeholder="VD: Bé Bo, Cháu Na..."
            maxLength={40}
            className="tf-input"
            {...register('nickname')}
          />
          {errors.nickname && <span className="text-xs text-tf-error">{errors.nickname.message}</span>}
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-tf-ink">Mối quan hệ</span>
          <select className="tf-input" {...register('relationship')}>
            {(Object.keys(RELATIONSHIP_LABELS) as Array<keyof typeof RELATIONSHIP_LABELS>).map((key) => (
              <option key={key} value={key}>
                {RELATIONSHIP_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-tf-ink">
            Tháng sinh <span className="text-rose-500">*</span>
          </span>
          <select className="tf-input" {...register('birthMonth', { valueAsNumber: true })}>
            {BIRTH_MONTH_OPTIONS.map((m) => (
              <option key={m} value={m}>
                Tháng {m}
              </option>
            ))}
          </select>
          {errors.birthMonth && <span className="text-xs text-tf-error">{errors.birthMonth.message}</span>}
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-tf-ink">
            Năm sinh <span className="text-rose-500">*</span>
          </span>
          <select className="tf-input" {...register('birthYear', { valueAsNumber: true })}>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          {errors.birthYear && <span className="text-xs text-tf-error">{errors.birthYear.message}</span>}
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-tf-ink">Giới tính (tuỳ chọn)</span>
          <select className="tf-input" {...register('gender')}>
            {(Object.keys(GENDER_LABELS) as Array<keyof typeof GENDER_LABELS>).map((key) => (
              <option key={key} value={key}>
                {GENDER_LABELS[key]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {previewAgeText && (
        <p className="-mt-2 text-xs font-medium text-tf-primary" aria-live="polite">
          {previewAgeText}
        </p>
      )}

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-sm font-medium text-tf-ink">
            Danh mục đồ chơi yêu thích (tối đa {MAX_FAVORITE_CATEGORIES})
          </span>
          <span className="text-xs text-tf-ink-muted">
            Đã chọn {selectedCategoryIds.length}/{MAX_FAVORITE_CATEGORIES}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => {
            const active = selectedCategoryIds.includes(cat.id)
            const disabled = !active && selectedCategoryIds.length >= MAX_FAVORITE_CATEGORIES
            return (
              <button
                key={cat.id}
                type="button"
                aria-pressed={active}
                disabled={disabled}
                onClick={() => toggleCategory(cat.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-tf-primary bg-tf-primary text-white'
                    : 'border-tf-outline/35 bg-white text-tf-ink hover:border-tf-primary/60 disabled:opacity-45'
                }`}
              >
                {cat.name}
              </button>
            )
          })}
        </div>
        {errors.favoriteCategoryIds && (
          <span className="mt-1 block text-xs text-tf-error">{errors.favoriteCategoryIds.message}</span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-sm font-medium text-tf-ink">Hình thức ưu tiên</span>
          <select className="tf-input" {...register('preferredListingType')}>
            {(Object.keys(LISTING_TYPE_LABELS) as Array<keyof typeof LISTING_TYPE_LABELS>).map((key) => (
              <option key={key} value={key}>
                {LISTING_TYPE_LABELS[key]}
              </option>
            ))}
          </select>
        </label>

        {preferredListingType !== 'donate' && (
          <label className="flex flex-col gap-1">
            <span className="text-sm font-medium text-tf-ink">Ngân sách tối đa (VND, tuỳ chọn)</span>
            <Controller
              control={control}
              name="maxBudgetText"
              render={({ field }) => (
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder={preferredListingType === 'rent' ? 'VD: 50.000 (mỗi ngày)' : 'VD: 300.000'}
                  className="tf-input"
                  value={field.value}
                  onBlur={field.onBlur}
                  name={field.name}
                  ref={field.ref}
                  onChange={(e) => {
                    const input = e.target
                    const raw = input.value
                    const caret = input.selectionStart ?? raw.length
                    const digitsBeforeCaret = raw.slice(0, caret).replace(/\D/g, '').length
                    const inputType = (e.nativeEvent as InputEvent).inputType ?? ''
                    const pasted = inputType === 'insertFromPaste' || inputType === 'insertFromDrop'
                    const formatted = nextBudgetText(field.value, raw, pasted)
                    field.onChange(formatted)
                    if (caret < raw.length && formatted !== raw) {
                      queueMicrotask(() => {
                        let seen = 0
                        let nextPos = 0
                        while (nextPos < formatted.length && seen < digitsBeforeCaret) {
                          if (/\d/.test(formatted[nextPos]!)) seen += 1
                          nextPos += 1
                        }
                        input.setSelectionRange(nextPos, nextPos)
                      })
                    }
                  }}
                />
              )}
            />
            {errors.maxBudgetText && <span className="text-xs text-tf-error">{errors.maxBudgetText.message}</span>}
          </label>
        )}
      </div>

      <label className="flex flex-col gap-1">
        <span className="text-sm font-medium text-tf-ink">Ghi chú riêng (sở thích, lưu ý an toàn — tối đa 200 ký tự)</span>
        <textarea
          rows={2}
          maxLength={200}
          placeholder="VD: Thích xe cứu hỏa, cần tránh đồ chơi có pin nút nhỏ..."
          className="tf-input !h-auto py-2"
          {...register('notes')}
        />
        {errors.notes && <span className="text-xs text-tf-error">{errors.notes.message}</span>}
      </label>

      <label className="flex items-center gap-2 text-sm text-tf-ink">
        <input type="checkbox" disabled={isOnlyOrFirst} {...register('isDefault')} />
        <span>Đặt làm hồ sơ bé mặc định</span>
      </label>

      <div className="mt-1 flex justify-end gap-2">
        <button type="button" className="tf-btn tf-btn--soft tf-btn--inline" onClick={onCancel} disabled={isSaving}>
          Huỷ
        </button>
        <button type="submit" className="tf-btn tf-btn--primary tf-btn--inline" disabled={isSaving}>
          {isSaving ? 'Đang lưu...' : 'Lưu hồ sơ'}
        </button>
      </div>
    </form>
  )
}
