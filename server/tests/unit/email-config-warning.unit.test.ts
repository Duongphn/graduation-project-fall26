import { describe, expect, it } from 'vitest';
import { emailConfigWarning, type EmailConfig } from '../../src/integrations/email/notification-mailer.js';

const none: EmailConfig = { brevoApiKey: '', emailFrom: '', emailUser: '', emailAppPassword: '' };

// DEF-ST-17 (UC01, UC26): thiếu cấu hình email thì server báo ngay lúc khởi động
describe('Cảnh báo cấu hình email lúc khởi động (DEF-ST-17)', () => {
  it('UT-MAIL-01 không có Brevo lẫn SMTP thì cảnh báo, nêu rõ các biến cần đặt', () => {
    const warning = emailConfigWarning(none);
    expect(warning).toContain('BREVO_API_KEY + EMAIL_FROM');
    expect(warning).toContain('EMAIL_USER + EMAIL_APP_PASSWORD');
  });

  it('UT-MAIL-02 có BREVO_API_KEY nhưng thiếu EMAIL_FROM thì cảnh báo', () => {
    expect(emailConfigWarning({ ...none, brevoApiKey: 'key' })).toContain('thiếu EMAIL_FROM');
    expect(emailConfigWarning({ ...none, brevoApiKey: 'key', emailFrom: '   ' })).toContain('thiếu EMAIL_FROM');
  });

  it('UT-MAIL-03 SMTP thiếu mật khẩu ứng dụng thì cảnh báo', () => {
    expect(emailConfigWarning({ ...none, emailUser: 'toyflow@example.com' })).toBeDefined();
  });

  it('UT-MAIL-04 đủ Brevo hoặc đủ SMTP thì không cảnh báo', () => {
    expect(emailConfigWarning({ ...none, brevoApiKey: 'key', emailFrom: 'no-reply@example.com' })).toBeUndefined();
    expect(emailConfigWarning({ ...none, emailUser: 'toyflow@example.com', emailAppPassword: 'app-pass' })).toBeUndefined();
  });
});
