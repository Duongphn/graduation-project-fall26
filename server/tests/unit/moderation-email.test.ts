import { describe, expect, it } from 'vitest';

import { notificationTypeRules } from '../../src/constants/notification-types.js';
import { escapeHtml, renderEmail } from '../../src/services/notification.email.js';
import {
  renderIdentityReviewed,
  renderToyReviewed,
} from '../../src/services/notification.templates.js';
import type { IdentityReviewedEvent, ToyReviewedEvent } from '../../src/utils/domain-events.js';

// UC22 – Notify the user of the moderation result by email: the content of the four results
// (listing approved / rejected, identity verified / rejected). Pure functions: no database.

const context = { appPublicUrl: 'https://toyflow.test' };
const TOY_ID = '67098e1b34e12c001a123456';

const toyEvent = (overrides: Partial<ToyReviewedEvent> = {}): ToyReviewedEvent => ({
  type: 'TOY_REVIEWED',
  toyId: TOY_ID,
  ownerId: '67098e1b34e12c001a000001',
  toyTitle: 'Tàu hoả gỗ 3 toa',
  decision: 'approved',
  reviewedBy: '67098e1b34e12c001a000009',
  ...overrides,
});

const identityEvent = (overrides: Partial<IdentityReviewedEvent> = {}): IdentityReviewedEvent => ({
  type: 'IDENTITY_REVIEWED',
  userId: '67098e1b34e12c001a000001',
  decision: 'verified',
  ...overrides,
});

describe('UC22 – both moderation results always send an email', () => {
  it.each(['TOY_REVIEWED', 'IDENTITY_REVIEWED'] as const)(
    '%s is an important type: emailed and cannot be muted by the user',
    (type) => {
      expect(notificationTypeRules[type]).toEqual({ email: true, mutable: false });
    },
  );
});

describe('UC22 – listing approved', () => {
  const message = renderToyReviewed(toyEvent(), context);

  it('has the in-app title, body and a link to the public listing', () => {
    expect(message.type).toBe('TOY_REVIEWED');
    expect(message.title).toBe('Tin đăng "Tàu hoả gỗ 3 toa" đã được duyệt');
    expect(message.body).toContain('đang hiển thị trên ToyFlow');
    expect(message.link).toBe(`/toys/${TOY_ID}`);
  });

  it('emails the same title as subject, with a button to the listing and no reason box', () => {
    const email = message.email!;
    expect(email.subject).toBe('[ToyFlow] Tin đăng "Tàu hoả gỗ 3 toa" đã được duyệt');
    expect(email.text).toContain(`Xem tin đăng: https://toyflow.test/toys/${TOY_ID}`);
    expect(email.text).not.toContain('Lý do:');
    expect(email.html).toContain(`href="https://toyflow.test/toys/${TOY_ID}"`);
    expect(email.html).toContain('Xem tin đăng');
    expect(email.html).not.toContain('Lý do:');
  });

  it('greets, signs and says the email is automatic', () => {
    const { text } = message.email!;
    expect(text.startsWith('Chào bạn,')).toBe(true);
    expect(text).toContain('Đội ngũ ToyFlow');
    expect(text).toContain('Email này được gửi tự động từ ToyFlow, vui lòng không trả lời.');
  });
});

describe('UC22 – listing rejected', () => {
  const message = renderToyReviewed(
    toyEvent({ decision: 'rejected', reason: 'Ảnh chưa thấy rõ toàn bộ món đồ' }),
    context,
  );

  it('links to the edit form so the owner can fix and send it again', () => {
    expect(message.title).toBe('Tin đăng "Tàu hoả gỗ 3 toa" chưa được duyệt');
    expect(message.link).toBe(`/listings/${TOY_ID}/edit`);
    expect(message.email!.text).toContain(
      `Chỉnh sửa tin đăng: https://toyflow.test/listings/${TOY_ID}/edit`,
    );
  });

  it("states the Admin's reason as a sentence, in the app and in the email", () => {
    expect(message.body).toContain('Lý do: Ảnh chưa thấy rõ toàn bộ món đồ.');
    expect(message.email!.text).toContain('Lý do: Ảnh chưa thấy rõ toàn bộ món đồ.');
    expect(message.email!.html).toContain('<strong>Lý do:</strong> Ảnh chưa thấy rõ toàn bộ món đồ.');
  });

  it('keeps the punctuation the Admin already typed', () => {
    const asked = renderToyReviewed(toyEvent({ decision: 'rejected', reason: 'Ảnh có số điện thoại!' }), context);
    expect(asked.body).toContain('Lý do: Ảnh có số điện thoại!');
    expect(asked.body).not.toContain('!.');
  });

  it('leaves out the reason line when the reason is blank', () => {
    const blank = renderToyReviewed(toyEvent({ decision: 'rejected', reason: '   ' }), context);
    expect(blank.body).not.toContain('Lý do');
    expect(blank.email!.text).not.toContain('Lý do');
  });

  it('escapes HTML typed in the title or the reason (no injection in the email)', () => {
    const hostile = renderToyReviewed(
      toyEvent({ decision: 'rejected', toyTitle: 'Xe <script>x</script>', reason: 'Mô tả có <a href="x">link</a>' }),
      context,
    );
    const { html } = hostile.email!;
    expect(html).not.toContain('<script>');
    expect(html).toContain('Xe &lt;script&gt;x&lt;/script&gt;');
    expect(html).toContain('Mô tả có &lt;a href=&quot;x&quot;&gt;link&lt;/a&gt;');
  });

  it('shortens a very long title in the subject but keeps it whole in the body', () => {
    const longTitle = 'Bộ đồ chơi '.repeat(20).trim();
    const long = renderToyReviewed(toyEvent({ decision: 'rejected', toyTitle: longTitle, reason: 'Sai danh mục' }), context);
    expect(long.title).toContain('…');
    expect(long.title.length).toBeLessThanOrEqual(200);
    expect(long.body).toContain(longTitle);
  });
});

describe('UC22 – identity verified', () => {
  const message = renderIdentityReviewed(identityEvent(), context);

  it('tells the user they are verified and links to the verification page', () => {
    expect(message.type).toBe('IDENTITY_REVIEWED');
    expect(message.title).toBe('Danh tính của bạn đã được xác minh');
    expect(message.link).toBe('/profile/verification');
    expect(message.email!.subject).toBe('[ToyFlow] Danh tính của bạn đã được xác minh');
    expect(message.email!.text).toContain(
      'Xem trạng thái xác minh: https://toyflow.test/profile/verification',
    );
    expect(message.email!.text).not.toContain('Lý do:');
  });
});

describe('UC22 – identity rejected', () => {
  const message = renderIdentityReviewed(
    identityEvent({ decision: 'rejected', reason: 'Ảnh CCCD bị mờ' }),
    context,
  );

  it('gives the reason and asks for a new request with clear photos', () => {
    expect(message.title).toBe('Yêu cầu xác minh danh tính chưa được chấp nhận');
    expect(message.body).toContain('Lý do: Ảnh CCCD bị mờ.');
    expect(message.body).toContain('mặt trước, mặt sau CCCD và ảnh chân dung');
    expect(message.email!.text).toContain('Gửi yêu cầu xác minh mới: https://toyflow.test/profile/verification');
    expect(message.email!.html).toContain('<strong>Lý do:</strong> Ảnh CCCD bị mờ.');
  });

  it('never puts personal identity data (CCCD number, photos) in the email', () => {
    const { text, html } = message.email!;
    expect(text).not.toMatch(/\d{9,12}/);
    expect(html).not.toContain('cloudinary');
    expect(html).not.toContain('<img');
  });
});

describe('UC22 – email renderer', () => {
  it('escapes every HTML special character', () => {
    expect(escapeHtml(`<b>"Tom" & 'Jerry'</b>`)).toBe(
      '&lt;b&gt;&quot;Tom&quot; &amp; &#39;Jerry&#39;&lt;/b&gt;',
    );
  });

  it('builds the subject, a plain-text and an HTML body from one spec', () => {
    const email = renderEmail({
      title: 'Tiêu đề',
      summary: 'Tóm tắt.',
      nextStep: 'Bước tiếp theo.',
      action: { label: 'Mở', url: 'https://toyflow.test/a?b=1&c=2' },
    });
    expect(email.subject).toBe('[ToyFlow] Tiêu đề');
    expect(email.text.split('\n\n')).toEqual([
      'Chào bạn,',
      'Tóm tắt.',
      'Bước tiếp theo.',
      'Mở: https://toyflow.test/a?b=1&c=2',
      'Trân trọng,\nĐội ngũ ToyFlow',
      'Email này được gửi tự động từ ToyFlow, vui lòng không trả lời.',
    ]);
    // The link is escaped inside the HTML attribute
    expect(email.html).toContain('href="https://toyflow.test/a?b=1&amp;c=2"');
  });
});
