import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, PackageCheck, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'

import { useConfirmAction } from '../../../components/common'
import { getErrorMessage } from '../../../services/api-error'
import { uploadImage, UploadTooLargeError } from '../../../services/upload'
import { formatDateTime } from '../../rentals/rental-display'
import { formatVnd } from '../../toy-listings/format-vnd'
import { WalletDialog } from '../../wallet/components/wallet-dialog'
import { walletKeys } from '../../wallet/wallet-queries'
import { purchaseApi, type PurchaseOrder } from '../purchase-api'
import { purchaseKeys } from '../purchase-queries'

const MAX_PHOTOS = 5
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp']

interface PickedPhoto {
  key: string
  file: File
  preview: string
}

/**
 * UC14 người mua:
 * 1) Đơn SHIPPING: người mua tải ít nhất 1 ảnh nhận hàng rồi xác nhận Đã giao (GB-20, POST /:id/deliver).
 * 2) Đơn DELIVERED: kiểm tra món đồ rồi bấm "Đã nhận & hài lòng" → POST /purchase-orders/:id/receive.
 */
export function ReceiveOrderPanel({ order }: { order: PurchaseOrder }) {
  const queryClient = useQueryClient()
  const checkId = useId()
  const photoInputId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const [checked, setChecked] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [photos, setPhotos] = useState<PickedPhoto[]>([])
  const [photoError, setPhotoError] = useState<string>()
  const confirmAction = useConfirmAction()

  const photosRef = useRef(photos)
  useEffect(() => {
    photosRef.current = photos
  }, [photos])
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.preview)), [])

  const pickFiles = (files: FileList | null) => {
    if (!files) return
    const next: PickedPhoto[] = []
    for (const file of files) {
      if (!ACCEPTED.includes(file.type)) {
        setPhotoError('Chỉ nhận ảnh JPG, PNG hoặc WebP.')
        continue
      }
      if (photos.length + next.length >= MAX_PHOTOS) break
      next.push({ key: `${file.name}-${file.size}-${crypto.randomUUID()}`, file, preview: URL.createObjectURL(file) })
    }
    if (next.length > 0) {
      setPhotoError(undefined)
      setPhotos((current) => [...current, ...next])
    }
  }

  const removePhoto = (key: string) => {
    setPhotos((current) => {
      const target = current.find((p) => p.key === key)
      if (target) URL.revokeObjectURL(target.preview)
      return current.filter((p) => p.key !== key)
    })
  }

  const deliver = useMutation({
    mutationFn: async () => {
      try {
        const uploaded = await Promise.all(photos.map((p) => uploadImage(p.file, 'TOY_PHOTO')))
        return await purchaseApi.deliver(order.id, {
          photos: uploaded.map((u) => ({ url: u.url, publicId: u.publicId })),
        })
      } catch (err) {
        if (err instanceof UploadTooLargeError) {
          throw new Error('Ảnh quá lớn, vui lòng chọn ảnh nhỏ hơn.', { cause: err })
        }
        throw err
      }
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(purchaseKeys.detail(order.id), updated)
      void queryClient.invalidateQueries({ queryKey: purchaseKeys.all })
    },
  })

  const receive = useMutation({
    mutationFn: () => purchaseApi.receive(order.id),
    onSuccess: (updated) => {
      setConfirming(false)
      queryClient.setQueryData(purchaseKeys.detail(order.id), updated)
      void queryClient.invalidateQueries({ queryKey: purchaseKeys.all })
      void queryClient.invalidateQueries({ queryKey: walletKeys.me })
    },
    onError: () => setConfirming(false),
  })

  return (
    <section aria-labelledby="receive-title" className="flex flex-col gap-4">
      <h2 id="receive-title" className="flex items-center gap-2 text-base font-bold text-tf-ink">
        <PackageCheck className="size-5 text-tf-primary" aria-hidden /> Bạn đã nhận được hàng?
      </h2>
      <p className="text-sm text-tf-ink-muted">
        Mở hàng và đối chiếu với ảnh, mô tả của tin đăng. Khi bạn xác nhận, ToyFlow chuyển tiền cho người bán và đơn hoàn
        tất. Nếu món đồ có vấn đề, <strong className="text-tf-ink">đừng xác nhận</strong> và liên hệ ToyFlow.
      </p>
      {order.timer?.dueAt && (
        <p className="-mt-2 text-sm text-amber-800 dark:text-amber-200">
          Nếu bạn không xác nhận hay khiếu nại, đơn tự hoàn tất lúc {formatDateTime(order.timer.dueAt)}.
        </p>
      )}

      {order.status === 'SHIPPING' && (
        <div className="flex flex-col gap-3 rounded-xl border border-tf-surface bg-tf-surface/30 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor={photoInputId} className="text-sm font-semibold text-tf-ink">
              Ảnh nhận hàng (ít nhất 1, tối đa {MAX_PHOTOS} ảnh)
            </label>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={photos.length >= MAX_PHOTOS || deliver.isPending}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-tf-outline bg-white px-3 text-xs font-semibold text-tf-ink hover:border-tf-primary disabled:opacity-50"
            >
              <ImagePlus className="size-3.5" aria-hidden /> Thêm ảnh
            </button>
            <input
              ref={fileInput}
              id={photoInputId}
              type="file"
              accept={ACCEPTED.join(',')}
              multiple
              className="sr-only"
              onChange={(e) => {
                pickFiles(e.target.files)
                e.target.value = ''
              }}
            />
          </div>
          {photos.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {photos.map((photo) => (
                <li key={photo.key} className="relative size-16 overflow-hidden rounded-lg border border-tf-surface">
                  <img src={photo.preview} alt="" className="size-full object-cover" />
                  <button
                    type="button"
                    aria-label="Xoá ảnh"
                    onClick={() => removePhoto(photo.key)}
                    className="absolute right-0.5 top-0.5 grid size-5 place-items-center rounded-full bg-black/60 text-[#fff]"
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {photoError && <p role="alert" className="text-xs text-red-700 dark:text-red-300">{photoError}</p>}
          {deliver.isError && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-300">
              {getErrorMessage(deliver.error, 'Không xác nhận được đã giao. Vui lòng thử lại.')}
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              if (photos.length === 0) {
                setPhotoError('Thêm ít nhất 1 ảnh nhận hàng.')
                return
              }
              confirmAction({
                title: 'Xác nhận đã giao hàng?',
                content: `Đơn ${order.code} được ghi nhận đã giao tới bạn; không hoàn tác được.`,
                onOk: () => deliver.mutate(),
              })
            }}
            disabled={deliver.isPending}
            className="inline-flex h-9 items-center justify-center self-start rounded-full border border-tf-primary px-4 text-xs font-semibold text-tf-primary hover:bg-tf-primary/5 disabled:opacity-50"
          >
            {deliver.isPending ? 'Đang tải...' : 'Xác nhận đã giao hàng'}
          </button>
        </div>
      )}

      {order.status === 'DELIVERED' && (
        <>
          <label htmlFor={checkId} className="flex cursor-pointer items-start gap-3 rounded-xl border border-tf-surface p-3">
            <input
              id={checkId}
              type="checkbox"
              checked={checked}
              onChange={(event) => setChecked(event.target.checked)}
              className="mt-0.5 size-4 accent-[var(--color-tf-primary)]"
            />
            <span className="text-sm text-tf-ink">Tôi đã nhận và kiểm tra món đồ, đúng như mô tả.</span>
          </label>

          {receive.isError && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
              {getErrorMessage(receive.error, 'Không xác nhận được. Vui lòng thử lại.')}
            </p>
          )}

          <button
            type="button"
            onClick={() => {
              receive.reset()
              setConfirming(true)
            }}
            disabled={!checked || receive.isPending}
            className="inline-flex h-11 items-center justify-center self-start rounded-full bg-tf-primary px-6 text-sm font-bold text-white hover:bg-tf-primary-container disabled:cursor-not-allowed disabled:opacity-50"
          >
            Đã nhận &amp; hài lòng
          </button>
        </>
      )}

      {confirming && (
        <WalletDialog
          title="Xác nhận đã nhận hàng?"
          // DEF-ST-123: số chuyển đi là tổng đơn đã giữ ký quỹ (giá món + phí giao), không chỉ giá món
          subtitle={`Chuyển ${formatVnd(order.pricing.totalPayable)} đang giữ ký quỹ cho người bán`}
          busy={receive.isPending}
          onClose={() => setConfirming(false)}
        >
          <div className="mt-4 flex flex-col gap-4 text-sm">
            <dl className="flex flex-col gap-1 rounded-xl border border-tf-surface p-3" aria-label="Số tiền của đơn">
              <div className="flex justify-between gap-3">
                <dt className="text-tf-ink-muted">Giá món</dt>
                <dd className="tabular-nums">{formatVnd(order.pricing.itemPrice)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-tf-ink-muted">Phí giao hàng</dt>
                <dd className="tabular-nums">
                  {order.pricing.shippingFee ? formatVnd(order.pricing.shippingFee) : 'Miễn phí'}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-tf-surface pt-1 font-bold text-tf-ink">
                <dt>Tổng đơn đã thanh toán</dt>
                <dd className="tabular-nums">{formatVnd(order.pricing.totalPayable)}</dd>
              </div>
            </dl>
            <p className="text-tf-ink-muted">
              Sau bước này đơn <strong className="text-tf-ink">{order.code}</strong> hoàn tất và không thể khiếu nại về
              tình trạng món đồ nữa.
            </p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={receive.isPending}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-full border border-tf-surface px-5 font-semibold text-tf-ink hover:border-tf-primary disabled:opacity-60"
              >
                Chưa, để kiểm tra lại
              </button>
              <button
                type="button"
                onClick={() => receive.mutate()}
                disabled={receive.isPending}
                className="inline-flex h-11 flex-1 items-center justify-center rounded-full bg-tf-primary px-5 font-bold text-white hover:bg-tf-primary-container disabled:opacity-60"
              >
                {receive.isPending ? 'Đang xác nhận…' : 'Xác nhận'}
              </button>
            </div>
          </div>
        </WalletDialog>
      )}
    </section>
  )
}
