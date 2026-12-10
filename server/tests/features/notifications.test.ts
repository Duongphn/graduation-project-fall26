import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Notification } from '../../src/models/notification.model.js';
import { notificationsRouter } from '../../src/routes/notification.routes.js';
import { subscribeNotifications } from '../../src/services/notification.subscriptions.js';
import {
  createTransportMailer,
  maskEmail,
  type Mailer,
  type MailMessage,
} from '../../src/integrations/email/notification-mailer.js';
import {
  donationNeedsAdmins,
  donationRecipients,
  renderDonationStatusChanged,
  renderIdentityReviewed,
  renderNotify,
  renderToyReviewed,
} from '../../src/services/notification.templates.js';
import { Organization } from '../../src/models/organization.model.js';
import { User } from '../../src/models/user.model.js';
import type { DonationStatusChangedEvent } from '../../src/utils/domain-events.js';
import { domainEvents } from '../../src/utils/domain-events.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { testAuth } from '../support/test-auth.js';
import { newId, useTestDatabase } from '../support/test-database.js';

useTestDatabase();

const context = { appPublicUrl: 'https://toyflow.test/' };

let phoneSeq = 0;
const createUser = (email = `user${phoneSeq}@example.com`) =>
  User.create({
    phone: `+8491${String(++phoneSeq).padStart(7, '0')}`,
    email,
    passwordHash: 'x',
    fullName: 'Nguyen Van A',
  });

// Signed-in user from a test header (request.auth is what the real auth middleware sets).
const app = express();
app.use(express.json());
app.use(testAuth);
app.use('/api/v1/notifications', notificationsRouter);
app.use(errorHandler);

const waitFor = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 50; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('Timed out');
};

const donationEvent = (
  overrides: Partial<DonationStatusChangedEvent> = {},
): DonationStatusChangedEvent => ({
  type: 'DONATION_STATUS_CHANGED',
  donationRequestId: String(newId()),
  toyId: String(newId()),
  toyTitle: 'Bộ xếp hình <gỗ>',
  donorId: String(newId()),
  requestedBy: String(newId()),
  receiverType: 'USER',
  from: 'shipping',
  to: 'completed',
  ...overrides,
});

describe('notification templates', () => {
  it('renders a rejected toy with the reason and an escaped email', () => {
    const message = renderToyReviewed(
      {
        type: 'TOY_REVIEWED',
        toyId: '67098e1b34e12c001a123456',
        ownerId: String(newId()),
        toyTitle: 'Xe <b>',
        decision: 'rejected',
        reason: 'Ảnh bị mờ',
        reviewedBy: String(newId()),
      },
      context,
    );
    expect(message.type).toBe('TOY_REVIEWED');
    // A rejected listing opens its editor, where the Admin's reason is shown.
    expect(message.link).toBe('/listings/67098e1b34e12c001a123456/edit');
    expect(message.body).toContain('Lý do: Ảnh bị mờ.');
    expect(message.email?.html).toContain('Xe &lt;b&gt;');
    expect(message.email?.text).toContain(
      'https://toyflow.test/listings/67098e1b34e12c001a123456/edit',
    );
  });

  it('thanks the donor on COMPLETED', () => {
    const message = renderDonationStatusChanged(donationEvent(), 'DONOR', {
      ...context,
      organizationName: 'Mái ấm Hoa Mai',
    });
    expect(message.title).toContain('Cảm ơn bạn đã quyên góp');
    expect(message.body).toContain('cho Mái ấm Hoa Mai');
    expect(message.link).toMatch(/^\/donations\/[0-9a-f]{24}$/);
  });

  // MSG54 (R03 V.2): "Your donation {code} was accepted by {organization}. Please hand over the
  // toy by {date}."
  it('tells the donor the handover deadline when an organization accepts (MSG54)', () => {
    const message = renderDonationStatusChanged(
      donationEvent({
        code: 'DN1234ABCD',
        receiverType: 'ORGANIZATION',
        from: 'pending',
        to: 'accepted',
        handoverDueAt: '2026-11-25T18:30:00.000Z',
      }),
      'DONOR',
      { ...context, organizationName: 'Mái ấm Hoa Mai' },
    );
    expect(message.body).toContain('DN1234ABCD');
    expect(message.body).toContain('đã được Mái ấm Hoa Mai chấp nhận');
    // 01:30 on 26/11 in Viet Nam.
    expect(message.body).toContain('trước ngày 26/11/2026');
  });

  // MSG55 (R03 V.2): "{organization} received "{toy_name}" on {date}. Thank you for your donation."
  it('tells the donor the received date and where the receipt photos are (MSG55)', () => {
    const message = renderDonationStatusChanged(
      donationEvent({
        receiverType: 'ORGANIZATION',
        receivedAt: '2026-11-14T17:00:00.000Z',
        hasReceiptPhotos: true,
      }),
      'DONOR',
      { ...context, organizationName: 'Mái ấm Hoa Mai' },
    );
    expect(message.body).toContain('Mái ấm Hoa Mai đã nhận đồ chơi "Bộ xếp hình <gỗ>" ngày 15/11/2026.');
    expect(message.body).toContain('ảnh nhận hàng');
    expect(message.link).toMatch(/^\/donations\/[0-9a-f]{24}$/);
  });

  // PR #58: the receipt photos are optional, so MSG55 does not point to photos that do not exist.
  it('does not mention receipt photos when the receipt has none (MSG55)', () => {
    const message = renderDonationStatusChanged(
      donationEvent({ receiverType: 'ORGANIZATION', receivedAt: '2026-11-14T17:00:00.000Z' }),
      'DONOR',
      { ...context, organizationName: 'Mái ấm Hoa Mai' },
    );
    expect(message.body).toContain('Mái ấm Hoa Mai đã nhận đồ chơi "Bộ xếp hình <gỗ>" ngày 15/11/2026.');
    expect(message.body).not.toContain('ảnh nhận hàng');
    expect(message.body).toContain('Xem chi tiết quyên góp');
  });

  // GB-59: the Admin records who confirmed, how and when; photos are optional (PR #58).
  it('asks the Admin to record the organization receipt without requiring photos', () => {
    const message = renderDonationStatusChanged(
      donationEvent({ receiverType: 'ORGANIZATION', from: 'accepted', to: 'shipping' }),
      'REQUESTER',
      { ...context, organizationName: 'Mái ấm Hoa Mai' },
    );
    expect(message.body).toContain('ghi nhận người xác nhận, kênh và ngày nhận');
    expect(message.body).not.toContain('ảnh nhận hàng');
  });

  it('links the requester side to the user page, or the Admin page for an organization', () => {
    const event = donationEvent({ to: 'shipping', from: 'accepted' });
    const id = event.donationRequestId;
    expect(renderDonationStatusChanged(event, 'REQUESTER', context).link).toBe(
      `/donation-requests/${id}`,
    );
    expect(
      renderDonationStatusChanged({ ...event, receiverType: 'ORGANIZATION' }, 'REQUESTER', context)
        .link,
    ).toBe(`/admin/donation-requests/${id}`);
  });

  it('links an approved toy to its public page and the identity result to the profile', () => {
    const toyId = String(newId());
    const approved = renderToyReviewed(
      {
        type: 'TOY_REVIEWED',
        toyId,
        ownerId: String(newId()),
        toyTitle: 'Xe',
        decision: 'approved',
        reviewedBy: String(newId()),
      },
      context,
    );
    expect(approved.link).toBe(`/toys/${toyId}`);
    const identity = renderIdentityReviewed(
      { type: 'IDENTITY_REVIEWED', userId: String(newId()), decision: 'verified' },
      context,
    );
    expect(identity.link).toBe('/profile/verification');
    expect(identity.email?.text).toContain('https://toyflow.test/profile/verification');
  });

  it('emails a notify() message only for important types or when asked', () => {
    const base = {
      title: 'Yêu cầu thuê mới',
      body: 'Bạn có yêu cầu thuê mới.',
      link: '/rentals/requests/1',
    };
    expect(
      renderNotify({ ...base, notificationType: 'RENTAL_ORDER' }, context).email,
    ).toBeUndefined();
    expect(renderNotify({ ...base, notificationType: 'DISPUTE' }, context).email?.subject).toBe(
      '[ToyFlow] Yêu cầu thuê mới',
    );
    expect(
      renderNotify({ ...base, notificationType: 'RENTAL_ORDER', email: true }, context).email?.text,
    ).toContain('https://toyflow.test/rentals/requests/1');
  });

  it('keeps only app paths as links', () => {
    const message = (link: string) =>
      renderNotify({ notificationType: 'SYSTEM', title: 'T', body: 'B', link }, context);
    expect(message('https://evil.test/x').link).toBeUndefined();
    expect(message('//evil.test/x').link).toBeUndefined();
    expect(message('/wallet').link).toBe('/wallet');
    expect(message('https://evil.test/x').email?.text).toContain(
      'Mở ToyFlow: https://toyflow.test/',
    );
  });

  it('notifies the right parties and never the actor', () => {
    const event = donationEvent();
    const parties = (overrides: Partial<DonationStatusChangedEvent>) =>
      donationRecipients({ ...event, ...overrides }).map((r) => r.party);
    expect(parties({ to: 'pending', changedBy: event.requestedBy })).toEqual(['DONOR']);
    expect(parties({ to: 'accepted', changedBy: event.donorId })).toEqual(['REQUESTER']);
    expect(parties({ to: 'accepted', changedBy: String(newId()) })).toEqual(['REQUESTER', 'DONOR']);
    expect(parties({ to: 'shipping', changedBy: event.donorId })).toEqual(['REQUESTER']);
    expect(parties({ to: 'completed', changedBy: event.requestedBy })).toEqual(['DONOR']);
    expect(parties({ to: 'cancelled', changedBy: event.requestedBy })).toEqual(['DONOR']);
    expect(parties({ to: 'cancelled' })).toEqual(['DONOR', 'REQUESTER']);
    // JOB-10 has no actor: both sides hear about an expiry (MSG56).
    expect(parties({ to: 'expired' })).toEqual(['DONOR', 'REQUESTER']);
  });

  it('words an expiry as MSG56 with the request code and the reason', () => {
    const event = donationEvent({
      code: 'DN0A1B2C3D4E',
      from: 'accepted',
      to: 'expired',
      reason: 'Yêu cầu đã hết hạn vì người quyên góp chưa gửi đồ chơi kịp thời.',
    });
    const forDonor = renderDonationStatusChanged(event, 'DONOR', context);
    expect(forDonor.title).toBe('Yêu cầu quyên góp DN0A1B2C3D4E đã hết hạn');
    expect(forDonor.body).toContain(
      'Yêu cầu quyên góp DN0A1B2C3D4E (đồ chơi "Bộ xếp hình <gỗ>") đã hết hạn.',
    );
    expect(forDonor.body).toContain(
      'Lý do: Yêu cầu đã hết hạn vì người quyên góp chưa gửi đồ chơi kịp thời.',
    );
    expect(forDonor.body).toContain('Đồ chơi đã trở lại danh sách');
    expect(forDonor.link).toBe(`/donations/${event.donationRequestId}`);

    const forRequester = renderDonationStatusChanged(event, 'REQUESTER', context);
    expect(forRequester.title).toBe('Yêu cầu quyên góp DN0A1B2C3D4E đã hết hạn');
    expect(forRequester.body).not.toContain('Đồ chơi đã trở lại danh sách');
  });

  it('sends the requester side of an ORGANIZATION request to every Admin but the actor', () => {
    const [adminA, adminB] = [String(newId()), String(newId())];
    const event = donationEvent({
      receiverType: 'ORGANIZATION',
      organizationId: String(newId()),
      requestedBy: adminA,
      to: 'accepted',
      changedBy: adminA,
    });
    expect(donationRecipients(event, [adminA, adminB])).toEqual([
      { party: 'REQUESTER', userId: adminB },
      { party: 'DONOR', userId: event.donorId },
    ]);
  });

  it('sends a request the Donor sent to an organization to the Admins, not back to the Donor', () => {
    const [adminA, adminB] = [String(newId()), String(newId())];
    const donorId = String(newId());
    const event = donationEvent({
      receiverType: 'ORGANIZATION',
      organizationId: String(newId()),
      donorId,
      requestedBy: donorId,
      to: 'pending',
      changedBy: donorId,
    });
    expect(donationNeedsAdmins(event)).toBe(true);
    expect(donationRecipients(event, [adminA, adminB])).toEqual([
      { party: 'REQUESTER', userId: adminA },
      { party: 'REQUESTER', userId: adminB },
    ]);
    // The Admin decides it (GB-56): the Donor hears about the decision.
    expect(
      donationRecipients({ ...event, to: 'accepted', changedBy: adminA }, [adminA, adminB]),
    ).toEqual([
      { party: 'REQUESTER', userId: adminB },
      { party: 'DONOR', userId: donorId },
    ]);
  });

  // GB-61: a request the Donor sent to an organization (UC33) is a donation, not a request to
  // receive the toy.
  it('words a request the Donor sent to an organization as a donation', () => {
    const donorId = String(newId());
    const sent = (overrides: Partial<DonationStatusChangedEvent>) =>
      donationEvent({
        code: 'DN0A1B2C3D4E',
        receiverType: 'ORGANIZATION',
        organizationId: String(newId()),
        donorId,
        requestedBy: donorId,
        ...overrides,
      });
    const withOrg = { ...context, organizationName: 'Mái ấm Hoa Mai' };

    const pending = renderDonationStatusChanged(sent({ to: 'pending' }), 'REQUESTER', withOrg);
    expect(pending.title).toBe('Có phiếu quyên góp mới "Bộ xếp hình <gỗ>"');
    expect(pending.body).toContain(
      'Người quyên góp muốn tặng đồ chơi "Bộ xếp hình <gỗ>" cho Mái ấm Hoa Mai.',
    );
    expect(pending.body).toContain('chấp nhận hoặc từ chối thay tổ chức');
    expect(pending.link).toMatch(/^\/admin\/donation-requests\//);

    // MSG54 keeps the code, the organization and the deadline.
    const accepted = renderDonationStatusChanged(
      sent({ from: 'pending', to: 'accepted', handoverDueAt: '2026-11-25T18:30:00.000Z' }),
      'DONOR',
      withOrg,
    );
    expect(accepted.title).toBe('Phiếu quyên góp "Bộ xếp hình <gỗ>" đã được chấp nhận');
    expect(accepted.body).toContain('đã được Mái ấm Hoa Mai chấp nhận');
    expect(accepted.body).toContain('trước ngày 26/11/2026');
    expect(accepted.link).toMatch(/^\/donations\//);

    const rejected = renderDonationStatusChanged(
      sent({ from: 'pending', to: 'rejected', reason: 'Tổ chức đã đủ đồ chơi loại này' }),
      'DONOR',
      withOrg,
    );
    expect(rejected.title).toBe('Phiếu quyên góp "Bộ xếp hình <gỗ>" không được chấp nhận');
    expect(rejected.body).toContain('Lý do: Tổ chức đã đủ đồ chơi loại này');
    expect(rejected.body).toContain('bạn có thể gửi đồ chơi tới tổ chức khác');
    expect(rejected.body).not.toContain('Yêu cầu nhận');
    // Rejected because the toy went to another request: the post is no longer open.
    const sibling = renderDonationStatusChanged(
      sent({ from: 'pending', to: 'rejected', reason: 'Đồ chơi đã được tặng cho người khác.' }),
      'DONOR',
      withOrg,
    );
    expect(sibling.body).not.toContain('tổ chức khác');

    const cancelled = renderDonationStatusChanged(
      sent({ from: 'shipping', to: 'cancelled', reason: 'Đồ chơi thất lạc' }),
      'DONOR',
      withOrg,
    );
    expect(cancelled.title).toBe('Phiếu quyên góp "Bộ xếp hình <gỗ>" đã bị hủy');
    // GB-60: a cancelled handover keeps the toy hidden.
    expect(cancelled.body).toContain(
      'Đồ chơi vẫn được ẩn cho tới khi bạn sửa hoặc xoá tin quyên góp.',
    );

    // The Admins record the organization's receipt (GB-59).
    const shipping = renderDonationStatusChanged(
      sent({ from: 'accepted', to: 'shipping' }),
      'REQUESTER',
      withOrg,
    );
    expect(shipping.body).toContain('Khi tổ chức báo đã nhận');
  });

  it("keeps the receiving wording for a Receiver's request and the Admin's request", () => {
    const fromReceiver = renderDonationStatusChanged(
      donationEvent({ to: 'pending' }),
      'DONOR',
      context,
    );
    expect(fromReceiver.title).toBe('Có yêu cầu nhận đồ chơi "Bộ xếp hình <gỗ>"');
    const fromAdmin = renderDonationStatusChanged(
      donationEvent({ to: 'pending', receiverType: 'ORGANIZATION' }),
      'DONOR',
      { ...context, organizationName: 'Mái ấm Hoa Mai' },
    );
    expect(fromAdmin.title).toBe('Có yêu cầu nhận đồ chơi "Bộ xếp hình <gỗ>"');
    expect(fromAdmin.body).toContain('cho Mái ấm Hoa Mai');
    // GB-60: the Donor learns the toy is listed again after an accepted request is cancelled.
    const cancelled = renderDonationStatusChanged(
      donationEvent({ from: 'accepted', to: 'cancelled' }),
      'DONOR',
      context,
    );
    expect(cancelled.body).toContain('Đồ chơi đã trở lại danh sách quyên góp.');
    expect(
      renderDonationStatusChanged(
        donationEvent({ from: 'accepted', to: 'cancelled' }),
        'REQUESTER',
        context,
      ).body,
    ).not.toContain('trở lại danh sách');
  });

  it('masks email addresses in logs', () => {
    expect(maskEmail('another@example.com')).toBe('an***@example.com');
  });
});

describe('event subscriptions', () => {
  let sent: MailMessage[];
  let off: () => void;

  beforeEach(async () => {
    await Notification.deleteMany({});
    sent = [];
    const mailer = createTransportMailer(
      {
        sendMail: (options) => {
          sent.push(options as MailMessage);
          return Promise.resolve({});
        },
      },
      'ToyFlow <no-reply@toyflow.test>',
    );
    off = subscribeNotifications({ mailer, appPublicUrl: context.appPublicUrl });
  });

  afterEach(() => off());

  it('creates the in-app notification and sends the email for TOY_REVIEWED', async () => {
    const owner = await createUser('owner@example.com');
    domainEvents.publish({
      type: 'TOY_REVIEWED',
      toyId: String(newId()),
      ownerId: String(owner._id),
      toyTitle: 'Tàu hỏa gỗ',
      decision: 'approved',
      reviewedBy: String(newId()),
    });
    await waitFor(async () => (await Notification.countDocuments()) === 1);
    const saved = await Notification.findOne().lean();
    expect(saved).toMatchObject({ type: 'TOY_REVIEWED', isRead: false });
    await waitFor(() => Promise.resolve(sent.length === 1));
    expect(sent[0]).toMatchObject({ to: 'owner@example.com' });
  });

  it('subscribing twice still handles each event once', async () => {
    const user = await createUser();
    off = subscribeNotifications({ mailer: { send: () => Promise.resolve({ delivered: false }) } });
    domainEvents.publish({
      type: 'IDENTITY_REVIEWED',
      verificationId: String(newId()),
      userId: String(user._id),
      decision: 'verified',
      reviewedBy: String(newId()),
    });
    await waitFor(async () => (await Notification.countDocuments()) === 1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await Notification.countDocuments()).toBe(1);
  });

  it('keeps the in-app notification when the email fails', async () => {
    const user = await createUser();
    const failing: Mailer = { send: () => Promise.reject(new Error('SMTP down')) };
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    off = subscribeNotifications({ mailer: failing });
    domainEvents.publish({
      type: 'IDENTITY_REVIEWED',
      verificationId: String(newId()),
      userId: String(user._id),
      decision: 'rejected',
      reason: 'Ảnh mờ',
      reviewedBy: String(newId()),
    });
    await waitFor(async () => (await Notification.countDocuments()) === 1);
    await waitFor(() => Promise.resolve(error.mock.calls.length > 0));
    error.mockRestore();
  });

  it('thanks the donor with the organization name and skips the actor on COMPLETED', async () => {
    const donor = await createUser();
    const requester = await createUser();
    const organization = await Organization.create({
      name: 'Mái ấm Hoa Mai',
      address: '1 Lê Lợi',
      contact_info: '0900000000',
      support_criteria: 'Trẻ 3-6 tuổi',
    });
    domainEvents.publish(
      donationEvent({
        donorId: String(donor._id),
        requestedBy: String(requester._id),
        receiverType: 'ORGANIZATION',
        organizationId: String(organization._id),
        changedBy: String(requester._id),
      }),
    );
    await waitFor(async () => (await Notification.countDocuments()) === 1);
    const saved = await Notification.findOne().lean();
    expect(String(saved?.userId)).toBe(String(donor._id));
    expect(saved?.title).toContain('Cảm ơn');
    expect(saved?.body).toContain('Mái ấm Hoa Mai');
  });

  it('skips unknown users without throwing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    domainEvents.publish(donationEvent({ to: 'shipping', from: 'accepted' }));
    await waitFor(() => Promise.resolve(warn.mock.calls.length > 0));
    expect(await Notification.countDocuments()).toBe(0);
    warn.mockRestore();
  });
});

describe('notifications API', () => {
  const userId = String(newId());
  const otherId = String(newId());
  const seed = (owner: string, isRead = false) =>
    Notification.create({
      userId: owner,
      type: 'TOY_REVIEWED',
      title: 'Tin đăng đã được duyệt',
      body: 'Nội dung',
      isRead,
    });

  beforeEach(async () => {
    await Notification.deleteMany({});
  });

  it('requires a signed-in user', async () => {
    await request(app).get('/api/v1/notifications').expect(401);
    await request(app).patch('/api/v1/notifications/read-all').expect(401);
  });

  it('lists only my notifications, newest first, with unreadOnly', async () => {
    await seed(userId, true);
    await seed(userId);
    await seed(otherId);
    const all = await request(app)
      .get('/api/v1/notifications')
      .set('x-test-user', userId)
      .expect(200);
    expect(all.body.data).toHaveLength(2);
    expect(all.body.pagination.totalItems).toBe(2);
    expect(all.body.data[0]).not.toHaveProperty('userId');
    expect(all.body.data[0]).not.toHaveProperty('target');
    const unread = await request(app)
      .get('/api/v1/notifications?unreadOnly=true')
      .set('x-test-user', userId)
      .expect(200);
    expect(unread.body.data).toHaveLength(1);
  });

  it('validates the query and the id', async () => {
    await request(app).get('/api/v1/notifications?limit=0').set('x-test-user', userId).expect(400);
    await request(app).get('/api/v1/notifications?foo=1').set('x-test-user', userId).expect(400);
    await request(app)
      .patch('/api/v1/notifications/abc/read')
      .set('x-test-user', userId)
      .expect(400);
  });

  it('counts unread, marks one read (idempotent) and all read', async () => {
    const mine = await seed(userId);
    await seed(userId);
    const count = await request(app)
      .get('/api/v1/notifications/unread-count')
      .set('x-test-user', userId)
      .expect(200);
    expect(count.body.data).toEqual({ count: 2 });

    for (let i = 0; i < 2; i += 1) {
      const read = await request(app)
        .patch(`/api/v1/notifications/${String(mine._id)}/read`)
        .set('x-test-user', userId)
        .expect(200);
      expect(read.body.data.isRead).toBe(true);
    }

    const all = await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('x-test-user', userId)
      .expect(200);
    expect(all.body.data).toEqual({ updatedCount: 1 });
  });

  it("answers 404 for another user's or a missing notification", async () => {
    const theirs = await seed(otherId);
    await request(app)
      .patch(`/api/v1/notifications/${String(theirs._id)}/read`)
      .set('x-test-user', userId)
      .expect(404);
    await request(app)
      .patch(`/api/v1/notifications/${String(newId())}/read`)
      .set('x-test-user', userId)
      .expect(404);
    expect((await Notification.findById(theirs._id).lean())?.isRead).toBe(false);
  });
});
