# UC28 Report Violation — frontend

Status: done (uncommitted; tsc + eslint pass, report/chat/page tests 99/99, code review fixes applied) | Branch: `Report-violation-FE` | Backend: done (`POST /api/v1/violation-reports`)

## Scope
- Shared report modal for `toy | user | message`: reason, unsafe issues (toy + `unsafe_toy` only),
  description 10–1000 chars, up to 5 private evidence photos (`REPORT_EVIDENCE`).
- Server errors kept inside the modal: 409 `REPORT_ALREADY_PENDING`, 429 `REPORT_RATE_LIMITED`,
  422 `CANNOT_REPORT_SELF`/`EVIDENCE_NOT_OWNED`, 404 `REPORT_TARGET_NOT_FOUND`.
- Entry points: toy detail header button, OwnerCard (user), chat room header (counterpart),
  the other party's chat messages.
- Guests are sent to login and back; own toy / own messages show no report button.

Out of scope: "my reports" page, backend changes.

## Files
- `frontend/src/features/violation-reports/report-form-schema.ts` (new)
- `frontend/src/features/violation-reports/components/ReportViolationModal.tsx` (new)
- `frontend/src/features/violation-reports/components/ReportButton.tsx` (new)
- `frontend/src/features/violation-reports/hooks.ts` (`useCreateReport`)
- `frontend/src/pages/toy-detail-page.tsx`, `frontend/src/features/chat/components/chat-room.tsx`,
  `frontend/src/features/chat/components/message-bubble.tsx`, `frontend/src/features/chat/chat.css`

## Acceptance
- Valid form sends `{ targetKind, targetId, reason, unsafeIssues?, description, evidence? }`.
- `unsafe_toy` only offered for toys and requires ≥1 issue.
- 409/429 message shown in the modal, modal stays open; success closes it with a toast.
- Tests, lint and build pass.
