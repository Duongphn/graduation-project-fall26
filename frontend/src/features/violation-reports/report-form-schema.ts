import { z } from 'zod'

import { reportReasons, unsafeIssues } from '../../constants/domain'
import type { ReportReason, ReportTargetKind } from '../../constants/domain'
import type { UploadedImage } from '../../services/upload'
import type { CreateReportInput } from './types'

// The user report form (UC28). Mirrors server/src/validations/violation-report.validation.ts:
// a description of 10 to 1000 characters, at most 5 private evidence photos, and "unsafe_toy"
// only for a toy post, where it needs at least one unsafe issue.

export const DESCRIPTION_MIN = 10
export const DESCRIPTION_MAX = 1000
export const MAX_EVIDENCE = 5
export const UNSAFE_REASON: ReportReason = 'unsafe_toy'

/** Reasons offered for a target: "unsafe_toy" is for toy posts only. */
export const reasonsFor = (kind: ReportTargetKind): ReportReason[] =>
  kind === 'toy' ? [...reportReasons] : reportReasons.filter((reason) => reason !== UNSAFE_REASON)

export const reportFormSchema = z
  .object({
    reason: z.enum(reportReasons, { error: 'Vui lòng chọn lý do báo cáo.' }),
    unsafeIssues: z.array(z.enum(unsafeIssues)),
    description: z
      .string()
      .trim()
      .min(DESCRIPTION_MIN, `Mô tả cần ít nhất ${DESCRIPTION_MIN} ký tự.`)
      .max(DESCRIPTION_MAX, `Mô tả tối đa ${DESCRIPTION_MAX} ký tự.`),
    evidence: z.array(z.custom<UploadedImage>()).max(MAX_EVIDENCE, `Tối đa ${MAX_EVIDENCE} ảnh.`),
  })
  .superRefine((values, context) => {
    if (values.reason === UNSAFE_REASON && values.unsafeIssues.length === 0) {
      context.addIssue({
        code: 'custom',
        path: ['unsafeIssues'],
        message: 'Vui lòng chọn ít nhất một vấn đề an toàn.',
      })
    }
  })

export type ReportFormInput = z.input<typeof reportFormSchema>
export type ReportFormValues = z.output<typeof reportFormSchema>

// No reason is picked up front: the user has to choose one.
export const emptyReportForm: Partial<ReportFormInput> = {
  unsafeIssues: [],
  description: '',
  evidence: [],
}

/** The request body: unsafe issues only with "unsafe_toy", photos as { publicId, format }. */
export const toCreateReportInput = (
  target: { kind: ReportTargetKind; id: string; conversationId?: string },
  values: ReportFormValues,
): CreateReportInput => ({
  targetKind: target.kind,
  targetId: target.id,
  ...(target.conversationId ? { conversationId: target.conversationId } : {}),
  reason: values.reason,
  ...(values.reason === UNSAFE_REASON ? { unsafeIssues: values.unsafeIssues } : {}),
  description: values.description,
  ...(values.evidence.length > 0
    ? { evidence: values.evidence.map(({ publicId, format }) => ({ publicId, format })) }
    : {}),
})
