import { Flag } from 'lucide-react'
import { useState } from 'react'
import type { ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { useIsSignedIn } from '../../../hooks/use-is-signed-in'
import { PATHS } from '../../../routes/paths'
import { ReportViolationModal } from './ReportViolationModal'
import type { ReportTarget } from './ReportViolationModal'

interface ReportButtonProps {
  target: ReportTarget
  className?: string
  /** Visible text; omit for an icon-only button (then `title` names it). */
  children?: ReactNode
  title?: string
}

/**
 * Opens the UC28 report form. A guest is sent to the login page and comes back here. The caller
 * hides the button for the user's own toy, account or message (the server refuses those too).
 */
export function ReportButton({ target, className, children, title = 'Báo cáo vi phạm' }: ReportButtonProps) {
  const isSignedIn = useIsSignedIn()
  const navigate = useNavigate()
  const location = useLocation()
  const [open, setOpen] = useState(false)

  const handleClick = () => {
    if (!isSignedIn) {
      navigate(PATHS.login, { state: { from: location.pathname + location.search } })
      return
    }
    setOpen(true)
  }

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={handleClick}
        title={title}
        aria-label={children ? undefined : title}
        aria-haspopup="dialog"
      >
        <Flag aria-hidden />
        {children}
      </button>
      {/* Mounted only while open: every report starts from an empty form */}
      {isSignedIn && open && <ReportViolationModal open target={target} onClose={() => setOpen(false)} />}
    </>
  )
}
