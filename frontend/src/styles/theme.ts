import type { ThemeConfig } from 'antd'

import { palette } from './palette'

// Ant Design theme built from the shared palette.
export const antdTheme: ThemeConfig = {
  token: {
    colorPrimary: palette.primary,
    colorSuccess: palette.success,
    colorWarning: palette.warning,
    colorError: palette.danger,
    colorInfo: palette.info,
    colorLink: palette.info,
    colorLinkHover: palette.info,
    // antd derives grey tints from dark status colours: keep its own light backgrounds and borders.
    colorSuccessBg: '#f0faf3',
    colorSuccessBorder: '#b5dfc5',
    colorWarningBg: '#fffbe6',
    colorWarningBorder: '#f3d98b',
    // Text of the preset tags color="green" and color="orange".
    // Both spellings are needed: antd writes green7 and green-7 to the same CSS variable, the last one wins.
    green7: '#237804',
    'green-7': '#237804',
    orange7: '#ad4e00',
    'orange-7': '#ad4e00',
    colorText: palette.text,
    colorTextSecondary: palette.textMuted,
    colorTextTertiary: palette.textMuted,
    colorTextDescription: palette.textMuted,
    colorTextPlaceholder: '#6b7280',
    colorBorder: palette.border,
    colorBgLayout: palette.background,
    colorBgContainer: palette.surface,
    borderRadius: 8,
    fontFamily: "'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
  },
  components: {
    // Text of an empty table; a light tint for selected rows, so muted text on them stays readable.
    Table: {
      colorTextDisabled: palette.textMuted,
      rowSelectedBg: '#f0faf3',
      rowSelectedHoverBg: '#e3f4e9',
    },
    Layout: {
      siderBg: palette.sidebar,
      headerBg: palette.surface,
      bodyBg: palette.background,
    },
    Menu: {
      darkItemBg: palette.sidebar,
      darkSubMenuItemBg: palette.sidebar,
      darkItemColor: palette.sidebarText,
      darkItemSelectedBg: palette.primary,
    },
  },
}

// Writes the palette as CSS variables (--tf-primary, --tf-text-muted, ...) on <html>, so the
// Tailwind colours declared in src/index.css always match the antd theme.
export const applyCssVariables = (root: HTMLElement = document.documentElement): void => {
  for (const [name, value] of Object.entries(palette)) {
    const cssName = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
    root.style.setProperty(`--tf-${cssName}`, value)
  }
}
