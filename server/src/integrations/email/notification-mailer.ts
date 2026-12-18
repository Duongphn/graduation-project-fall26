import nodemailer from 'nodemailer';

import { env } from '../../config/env.js';
import { createBrevoTransport } from './brevo-transport.js';
import type { SendMailOptions } from 'nodemailer';
import type { Mailer } from '../../interfaces/notification.ports.js';

export type { Mailer, MailMessage, MailSendResult } from '../../interfaces/notification.ports.js';

// Mail port (TD-12: email is optional). The notifications feature depends on `Mailer` only.
// develop's infrastructure/email/mailer.ts only sends OTP / reset emails, so this port sends the
// notification emails with the same EMAIL_* settings (config/env.ts). Without EMAIL_USER the
// mail is logged (subject + masked address), never sent.

/** Anything with nodemailer's sendMail: an SMTP transporter, or a fake in tests. */
export interface MailTransport {
  sendMail(options: SendMailOptions): Promise<unknown>;
}

export interface SmtpSettings {
  host: string | undefined;
  port: number;
  secure: boolean;
  user: string | undefined;
  password: string | undefined;
  from: string;
}

const optional = (value: string | undefined): string | undefined =>
  value && value.trim() ? value.trim() : undefined;

export const readSmtpSettings = (): SmtpSettings => ({
  host: env.emailUser ? env.emailHost : undefined,
  port: env.emailPort,
  secure: env.emailPort === 465,
  user: optional(env.emailUser),
  password: optional(env.emailAppPassword),
  from: env.emailUser ? `"ToyFlow Platform" <${env.emailUser}>` : 'ToyFlow <no-reply@toyflow.vn>',
});

/** "an***@example.com": enough to recognise the address in a log without exposing it. */
export const maskEmail = (address: string): string => {
  const [local = '', domain = ''] = address.split('@');
  return domain ? `${local.slice(0, 2)}***@${domain}` : '***';
};

export const createLoggingMailer = (log: (line: string) => void = console.info): Mailer => ({
  send(message) {
    log(
      `[mail] SMTP is not configured; "${message.subject}" to ${maskEmail(message.to)} not sent.`,
    );
    return Promise.resolve({ delivered: false });
  },
});

const SMTP_TIMEOUT_MS = 10_000;

export const createTransportMailer = (transport: MailTransport, from: string): Mailer => ({
  async send({ to, subject, text, html }) {
    await transport.sendMail({ from, to, subject, text, ...(html ? { html } : {}) });
    return { delivered: true };
  },
});

/** Brevo HTTPS API when BREVO_API_KEY is set (Render free blocks SMTP). */
export const createBrevoMailer = (apiKey: string, from: string, fetchImpl?: typeof fetch): Mailer =>
  createTransportMailer(
    createBrevoTransport({ apiKey, defaultFrom: from, timeoutMs: SMTP_TIMEOUT_MS, ...(fetchImpl ? { fetchImpl } : {}) }),
    from,
  );

export const createMailer = (settings: SmtpSettings = readSmtpSettings()): Mailer => {
  if (env.brevoApiKey && env.emailFrom) {
    return createBrevoMailer(env.brevoApiKey, `"ToyFlow Platform" <${env.emailFrom}>`);
  }
  const { host } = settings;
  if (!host) return createLoggingMailer();
  let mailer: Mailer | undefined;
  // The SMTP connection is created on the first email.
  return {
    send(message) {
      mailer ??= createTransportMailer(
        nodemailer.createTransport({
          host,
          port: settings.port,
          secure: settings.secure,
          // A slow SMTP server must not hold the other recipients of an event for long.
          connectionTimeout: SMTP_TIMEOUT_MS,
          greetingTimeout: SMTP_TIMEOUT_MS,
          socketTimeout: SMTP_TIMEOUT_MS,
          ...(settings.user
            ? { auth: { user: settings.user, pass: settings.password ?? '' } }
            : {}),
        }),
        settings.from,
      );
      return mailer.send(message);
    },
  };
};

export interface EmailConfig {
  brevoApiKey: string;
  emailFrom: string;
  emailUser: string;
  emailAppPassword: string;
}

const readEmailConfig = (): EmailConfig => ({
  brevoApiKey: env.brevoApiKey,
  emailFrom: env.emailFrom,
  emailUser: env.emailUser,
  emailAppPassword: env.emailAppPassword,
});

/**
 * DEF-ST-17 (UC01, UC26): câu cảnh báo cho server.ts khi thiếu cấu hình gửi email, để không lặng lẽ
 * chỉ ghi log. undefined: đủ cấu hình (Brevo: BREVO_API_KEY + EMAIL_FROM; SMTP: EMAIL_USER + EMAIL_APP_PASSWORD).
 */
export const emailConfigWarning = (config: EmailConfig = readEmailConfig()): string | undefined => {
  const has = (value: string) => value.trim().length > 0;
  if (has(config.brevoApiKey)) {
    if (has(config.emailFrom)) return undefined;
    return '[mail] Có BREVO_API_KEY nhưng thiếu EMAIL_FROM (địa chỉ gửi đã xác minh trên Brevo). Email OTP và email thông báo sẽ không gửi được.';
  }
  if (has(config.emailUser) && has(config.emailAppPassword)) return undefined;
  return (
    '[mail] Thiếu cấu hình gửi email: cần BREVO_API_KEY + EMAIL_FROM, hoặc EMAIL_USER + EMAIL_APP_PASSWORD. ' +
    'Email OTP sẽ báo lỗi MAIL_SEND_FAILED, email thông báo chỉ ghi log, không gửi.'
  );
};

let defaultMailer: Mailer | undefined;

export const getDefaultMailer = (): Mailer => (defaultMailer ??= createMailer());
