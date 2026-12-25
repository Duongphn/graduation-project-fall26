import { theme, type ThemeConfig } from 'antd'

/*
 * Theme antd của trang người dùng (sáng / tối), dùng trong ThemeProvider; khu quản trị có theme.ts.
 * Màu chữ và màu trạng thái được đặt rõ vì mặc định của antd quá nhạt (chữ gợi ý chỉ khoảng 1.8:1);
 * contrast.test.ts giữ mọi cặp chữ/nền ở mức ≥ 4.5:1.
 */
const baseToken: ThemeConfig['token'] = {
  fontFamily: "'Be Vietnam Pro', ui-sans-serif, system-ui, sans-serif",
  borderRadius: 12,
  controlHeightLG: 48,
  fontSizeLG: 15,
  // Thay đường cong nảy mặc định (overshoot 1.46) bằng ease-out-quint của site
  motionEaseOutBack: 'cubic-bezier(0.22, 1, 0.36, 1)',
}

const formComponentToken = { verticalLabelPadding: '0 0 6px', itemMarginBottom: 20 }

export const lightTheme: ThemeConfig = {
  algorithm: theme.defaultAlgorithm,
  token: {
    ...baseToken,
    colorPrimary: '#24338a',
    colorLink: '#24338a',
    colorLinkHover: '#1c2870',
    colorTextTertiary: '#565c68',
    colorTextDescription: '#565c68',
    colorTextPlaceholder: '#6b7280',
    colorError: '#b3261e',
    colorSuccess: '#2c6a52',
    colorSuccessBg: '#f0faf3',
    colorSuccessBorder: '#b5dfc5',
    colorWarning: '#7d5f2a',
    colorWarningBg: '#fffbe6',
    colorWarningBorder: '#f3d98b',
    colorInfo: '#1d5fc4',
    colorBorder: '#e2e8f0',
  },
  components: {
    Form: formComponentToken,
    Button: { fontWeight: 700, primaryShadow: '0 4px 12px rgb(36 51 138 / 0.2)' },
  },
}

export const darkTheme: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    ...baseToken,
    colorPrimary: '#a5b4fc',
    colorLink: '#a5b4fc',
    colorLinkHover: '#c7d2fe',
    colorTextTertiary: '#a9aebb',
    colorTextDescription: '#a9aebb',
    colorTextPlaceholder: '#a9aebb',
    colorError: '#f49b93',
    colorErrorBg: '#45201d',
    colorErrorBorder: '#7a3a35',
    colorSuccess: '#7dd3a8',
    colorSuccessBg: '#1f3a2f',
    colorSuccessBorder: '#35604e',
    colorWarning: '#e0bd84',
    colorWarningBg: '#3b3122',
    colorWarningBorder: '#6b5836',
    colorInfo: '#8ab4f8',
    colorInfoBg: '#1f2c47',
    colorInfoBorder: '#38507d',
    colorTextLightSolid: '#15161e', // chữ trên nút primary màu sáng phải tối để đủ tương phản
    colorBgContainer: '#1c1d27',
    colorBgElevated: '#262733',
    colorBorder: '#3a3b47',
  },
  components: {
    Form: formComponentToken,
    Button: { fontWeight: 700, primaryShadow: 'none' },
  },
}
