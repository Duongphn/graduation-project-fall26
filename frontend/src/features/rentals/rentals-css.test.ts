import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Read from disk (Vitest runs in frontend/): it does not process CSS, so a ?raw import is empty.
const css = readFileSync(resolve(process.cwd(), 'src/features/rentals/rentals.css'), 'utf8')
const accountCss = readFileSync(resolve(process.cwd(), 'src/layouts/account/account-layout.css'), 'utf8')

/** The declarations of the first rule for `selector`. */
const rule = (source: string, selector: string) => {
  const start = source.indexOf(`${selector} {`)
  return start < 0 ? '' : source.slice(start, source.indexOf('}', start))
}

// Self-test 05/12 T-06/T-07: in dark mode the empty state on /rentals/requests was a white box with
// near-white text, because --rp-paper was a fixed #ffffff. jsdom has no theme, so the rules are checked.
describe('rental pages in dark mode', () => {
  it('takes the card background from the theme variable that dark mode switches', () => {
    expect(rule(css, '.rental-page')).toMatch(/--rp-paper:\s*var\(--color-white\)/)
    // The selector may share its rule with others, in any order.
    expect(accountCss).toMatch(/\.dark \.catalog-page[^{}]*\{[^}]*--color-white:\s*#1c1d27/)
  })

  it('writes text on the accent colours in the card colour, so it turns dark when the accents turn light', () => {
    for (const selector of ['.rental-btn--primary', '.rental-btn--danger', '.rental-handover__steps .is-current span']) {
      expect(rule(css, selector)).toMatch(/color:\s*var\(--rp-paper\)/)
    }
  })
})
