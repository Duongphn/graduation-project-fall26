// ToyFlow colour palette — the ONLY place colours are defined.
// Ant Design reads it through src/styles/theme.ts; Tailwind reads the same values through the
// CSS variables written by applyCssVariables() and mapped in src/index.css (@theme inline).
// The status colours are also text (tags, messages) and the background of white text (badges,
// buttons): keep each one at 4.5:1 or more on white and on its own light tint (contrast.test.ts).
// Use Tailwind classes such as `bg-primary`, `text-muted` or antd tokens; never hard-code hex.
export const palette = {
  primary: '#2f7d6d',
  primaryHover: '#256558',
  primarySoft: '#e3f2ee',
  secondary: '#99590b',
  secondarySoft: '#fdf1df',
  success: '#1f7a45',
  warning: '#8a5a00',
  danger: '#c23434',
  info: '#2760c0',
  text: '#1f2933',
  textMuted: '#616e7c',
  border: '#d9e2ec',
  surface: '#ffffff',
  background: '#f5f7fa',
  sidebar: '#16302b',
  sidebarText: '#d7e8e3',
} as const

export type PaletteColor = keyof typeof palette
