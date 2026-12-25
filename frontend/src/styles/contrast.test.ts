import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { theme } from 'antd'
import { describe, expect, it } from 'vitest'

import { palette } from './palette'
import { darkTheme, lightTheme } from './site-theme'
import { antdTheme } from './theme'

// DEF-ST-20 (R03 IV.2.1): normal text needs a contrast of 4.5:1 or more on its background, in light
// and dark mode. jsdom does not render colours, so the tokens themselves are checked.
const MIN_RATIO = 4.5

type Rgba = [r: number, g: number, b: number, a: number]

/** Reads #rgb, #rrggbb, rgb() and rgba(). */
const parse = (color: string): Rgba => {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(color)
  const hex = short ? `#${short.slice(1).map((digit) => digit + digit).join('')}` : color
  const parts = hex.startsWith('#')
    ? [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16))
    : (hex.match(/[\d.]+/g) ?? []).map(Number)
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1]
}

const luminance = (color: readonly number[]) => {
  const [r = 0, g = 0, b = 0] = color.slice(0, 3).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** `background` is opaque; `text` may be translucent. */
const contrast = (text: string, background: string) => {
  const base = parse(background)
  const color = parse(text)
  const shown = [0, 1, 2].map((i) => (color[i] ?? 0) * color[3] + (base[i] ?? 0) * (1 - color[3]))
  const [light = 0, dark = 0] = [luminance(shown), luminance(base)].sort((a, b) => b - a)
  return (light + 0.05) / (dark + 0.05)
}

/** Background antd gives <Tag color="#hex">: the same hue and saturation at 95% lightness. */
const tagTint = (color: string) => {
  const rgb = parse(color).slice(0, 3).map((channel) => channel / 255)
  const max = Math.max(...rgb)
  const min = Math.min(...rgb)
  const saturation = (max - min) / (1 - Math.abs(max + min - 1))
  const chroma = (1 - Math.abs(2 * 0.95 - 1)) * saturation
  const channels = rgb.map((channel) => (0.95 - chroma / 2 + (chroma * (channel - min)) / (max - min)) * 255)
  return `rgb(${channels.map((channel) => Math.round(channel)).join(', ')})`
}

const read = (file: string) => readFileSync(resolve(process.cwd(), 'src', file), 'utf8').replace(/\r\n/g, '\n')

const tokensOf = (css: string) =>
  Object.fromEntries([...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})/g)].map((match) => [match[1], match[2]]))

const block = (css: string, selector: string) => {
  const start = css.indexOf(selector)
  return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
}

const indexCss = read('index.css')
const accountCss = read('layouts/account/account-layout.css')
const light: Record<string, string | undefined> = {
  white: '#ffffff',
  ...tokensOf(indexCss.slice(indexCss.indexOf('@theme {'), indexCss.indexOf('@theme inline'))),
}
const dark: Record<string, string | undefined> = { ...light, ...tokensOf(block(accountCss, '.dark .tf-theme {')) }

const expectReadable = (text: string | undefined, background: string | undefined) => {
  expect(text).toBeDefined()
  expect(background).toBeDefined()
  expect(contrast(text ?? '', background ?? '')).toBeGreaterThanOrEqual(MIN_RATIO)
}

const TF_PAIRS = [
  ['tf-ink', 'white'],
  ['tf-ink', 'tf-page'],
  ['tf-ink-muted', 'white'],
  ['tf-ink-muted', 'tf-page'],
  ['tf-ink-muted', 'tf-surface'],
  ['tf-primary', 'tf-primary-fixed'],
  ['tf-secondary', 'tf-secondary-container'],
  ['tf-tertiary', 'tf-tertiary-fixed'],
  ['tf-error', 'tf-error-container'],
  ['white', 'tf-primary'],
  ['white', 'tf-secondary'],
  ['white', 'tf-tertiary'],
  ['white', 'tf-error'],
] as const

describe('text contrast of the colour tokens', () => {
  it.each(TF_PAIRS)('tf-* tokens: %s on %s, light and dark', (text, background) => {
    expectReadable(light[text], light[background])
    expectReadable(dark[text], dark[background])
  })

  it.each([
    ['site-highlight', 'white'],
    ['site-highlight', 'site-page'],
    ['site-sale', 'site-page'],
    ['site-muted', 'site-page'],
    ['site-highlight-bright', 'site-hero'],
    ['site-highlight-bright', 'site-hero-deep'],
    ['site-ink', 'site-highlight-bright'],
  ])('public site: %s on %s', (text, background) => {
    expectReadable(light[text], light[background])
  })

  it.each(['night-950', 'night-900', 'night-800'])('secondary text of the site frame in dark mode on %s', (surface) => {
    expectReadable(tokensOf(block(indexCss, '\n.dark {'))['site-muted'], light[surface])
    expectReadable(tokensOf(block(indexCss, '.dark .site-layout'))['tf-ink-muted'], light[surface])
  })

  // Status and listing type tags, count badges (white text) and danger buttons of the admin area.
  it.each(['primary', 'secondary', 'success', 'warning', 'danger', 'info', 'textMuted'] as const)(
    'admin palette: %s as text on white, on its tag tint and under white text',
    (name) => {
      expectReadable(palette[name], palette.surface)
      expectReadable(palette[name], tagTint(palette[name]))
    },
  )
})

describe('text contrast of the Ant Design themes', () => {
  it.each([
    ['admin', antdTheme],
    ['site, light', lightTheme],
    ['site, dark', darkTheme],
  ])('%s: secondary, placeholder, link and status texts', (_name, config) => {
    const token = theme.getDesignToken(config)
    for (const text of [
      token.colorTextSecondary,
      token.colorTextTertiary,
      token.colorTextDescription,
      token.colorTextPlaceholder,
      token.colorLink,
      token.colorLinkHover,
      token.colorError,
      token.colorSuccess,
      token.colorWarning,
    ]) {
      expectReadable(text, token.colorBgContainer)
    }
    expectReadable(token.colorError, token.colorErrorBg)
    expectReadable(token.colorSuccess, token.colorSuccessBg)
    expectReadable(token.colorWarning, token.colorWarningBg)
    expectReadable(token.colorInfo, token.colorInfoBg)
    expectReadable(token.colorTextLightSolid, token.colorError)
  })
})
