import { zodResolver } from '@hookform/resolvers/zod'
import { Alert, Checkbox, Input, Radio } from 'antd'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'

import { FormField, FormModal, ImageUploader, useConfirmAction } from '../../../components/common'
import { unsafeIssues } from '../../../constants/domain'
import type { ReportTargetKind } from '../../../constants/domain'
import { reportReasonLabels, unsafeIssueLabels } from '../../../constants/labels'
import { ApiError } from '../../../services/api-error'
import { useCreateReport } from '../hooks'
import {
  DESCRIPTION_MAX,
  emptyReportForm,
  MAX_EVIDENCE,
  reasonsFor,
  reportFormSchema,
  toCreateReportInput,
  UNSAFE_REASON,
} from '../report-form-schema'
import type { ReportFormInput, ReportFormValues } from '../report-form-schema'

export interface ReportTarget {
  kind: ReportTargetKind
  id: string
  /** Toy title, user name or the start of the message, shown under the title. */
  label?: string
  /** The chat room the report is sent from: the Admin reads it as evidence. */
  conversationId?: string
}

const TITLES: Record<ReportTargetKind, string> = {
  toy: 'Báo cáo tin đăng',
  user: 'Báo cáo người dùng',
  message: 'Báo cáo tin nhắn',
}

// Refusals the user can only read, not fix in a field: already reported and still pending (409),
// too many reports in 24 hours (429), own item or photo not theirs (422), item gone (404).
const INLINE_ERROR_STATUSES = [404, 409, 422, 429]

const FORM_FIELDS = ['reason', 'unsafeIssues', 'description', 'evidence'] as const

interface ReportViolationModalProps {
  open: boolean
  target: ReportTarget
  onClose: () => void
}

/**
 * UC28: report a toy post, a user or a chat message with a reason, a description and up to 5
 * private photos. "Đồ chơi không an toàn" is only offered for a toy post and needs at least one
 * issue. A refusal from the server stays inside the modal so the user sees why. Mount it only
 * while open (see ReportButton), so each report starts from an empty form.
 */
export function ReportViolationModal({ open, target, onClose }: ReportViolationModalProps) {
  const [uploading, setUploading] = useState(false)
  const [serverError, setServerError] = useState<string | null>(null)
  const { control, handleSubmit, setError } = useForm<ReportFormInput, unknown, ReportFormValues>({
    resolver: zodResolver(reportFormSchema),
    defaultValues: emptyReportForm,
  })
  const reason = useWatch({ control, name: 'reason' })

  const create = useCreateReport({
    onSuccess: onClose,
    onError: (error) => {
      if (!(error instanceof ApiError)) return false
      // Field errors land on the form's own fields ("evidence.0.publicId" -> evidence); anything
      // else (targetId…) or a refusal is shown in the Alert, so an error is never silent.
      let applied = false
      for (const detail of error.fieldErrors) {
        const field = FORM_FIELDS.find((name) => detail.field === name || detail.field.startsWith(`${name}.`))
        if (field) {
          setError(field, { type: 'server', message: detail.message })
          applied = true
        }
      }
      if (applied) return true
      if (error.fieldErrors.length > 0 || INLINE_ERROR_STATUSES.includes(error.status)) {
        setServerError(error.message)
        return true
      }
      return false
    },
  })

  const confirmAction = useConfirmAction()
  const submit = handleSubmit((values) => {
    setServerError(null)
    confirmAction({
      title: 'Xác nhận gửi báo cáo vi phạm?',
      content: 'Báo cáo được gửi tới Quản trị viên xem xét và không rút lại được.',
      danger: true,
      onOk: () => create.mutate(toCreateReportInput(target, values)),
    })
  })

  return (
    <FormModal
      open={open}
      title={TITLES[target.kind]}
      okText="Gửi báo cáo"
      danger
      loading={create.isPending}
      okDisabled={uploading}
      onCancel={onClose}
      onSubmit={submit}
    >
      {target.label && (
        <p className="mb-3 line-clamp-2 text-sm text-tf-ink-muted dark:text-slate-400">{target.label}</p>
      )}
      {serverError && <Alert type="error" showIcon className="mb-4" title={serverError} />}

      <FormField control={control} name="reason" label="Lý do" required>
        {(field) => (
          <Radio.Group
            value={field.value}
            onChange={(event) => field.onChange(event.target.value)}
            className="flex flex-col gap-1.5"
            disabled={create.isPending}
          >
            {reasonsFor(target.kind).map((value) => (
              <Radio key={value} value={value}>
                {reportReasonLabels[value]}
              </Radio>
            ))}
          </Radio.Group>
        )}
      </FormField>

      {reason === UNSAFE_REASON && (
        <FormField control={control} name="unsafeIssues" label="Vấn đề an toàn" required>
          {(field) => (
            <Checkbox.Group
              value={field.value}
              onChange={field.onChange}
              className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
              disabled={create.isPending}
              options={unsafeIssues.map((value) => ({ value, label: unsafeIssueLabels[value] }))}
            />
          )}
        </FormField>
      )}

      <FormField control={control} name="description" label="Mô tả" required>
        {(field) => (
          <Input.TextArea
            {...field}
            rows={4}
            maxLength={DESCRIPTION_MAX}
            showCount
            disabled={create.isPending}
            placeholder="Mô tả cụ thể điều bạn thấy sai phạm để Admin xử lý nhanh hơn."
          />
        )}
      </FormField>

      <FormField
        control={control}
        name="evidence"
        label={`Ảnh bằng chứng (không bắt buộc, tối đa ${MAX_EVIDENCE} ảnh)`}
        extra="Ảnh chỉ Admin xem được."
      >
        {(field) => (
          <ImageUploader
            purpose="REPORT_EVIDENCE"
            value={field.value}
            onChange={field.onChange}
            maxCount={MAX_EVIDENCE}
            disabled={create.isPending}
            onUploadingChange={setUploading}
          />
        )}
      </FormField>
    </FormModal>
  )
}
