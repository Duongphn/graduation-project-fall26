import { createServer } from 'node:http';

import { createApp } from './app.js';
import { assertRequiredSecrets, env } from './config/env.js';
import {
  connectDatabase,
  disconnectDatabase,
} from './config/database.js';
import { createContainer } from './container.js';
import { cloudinaryConfigWarning } from './integrations/cloudinary/default-storages.js';
import { emailConfigWarning } from './integrations/email/notification-mailer.js';
import { registerEventHandlers } from './event-handlers.js';
import { startAccountUnlockJob } from './jobs/account-unlock.job.js';
import { startDonationExpiryJob } from './jobs/donation-expiry.job.js';
import { startKeepAwakeJob } from './jobs/keep-awake.job.js';
import { startOrderTimersJob } from './jobs/order-timers.job.js';
import { startPaymentExpiryJob } from './jobs/payment-expiry.job.js';
import { startPurchaseOrderTimerJob } from './jobs/purchase-order-timer.job.js';
import { startToyBoxReminderJob } from './jobs/toy-box-reminder.job.js';
import { setOpenConnectionCloser } from './services/account-lock.service.js';
import { setNotificationPusher } from './services/notification.service.js';
import { createSocketPusher, createSocketServer, disconnectUser } from './sockets/socket.js';
import { registerChatSocket } from './sockets/chat.socket.js';

const startServer = async (): Promise<void> => {
  assertRequiredSecrets();
  // DEF-ST-17: thiếu khóa Cloudinary thì báo ngay, không để tới lúc người dùng tải ảnh mới biết
  const cloudinaryWarning = cloudinaryConfigWarning();
  if (cloudinaryWarning) console.warn(cloudinaryWarning);
  // DEF-ST-17: thiếu cấu hình email thì báo ngay, không lặng lẽ chỉ ghi log khi gửi
  const emailWarning = emailConfigWarning();
  if (emailWarning) console.warn(emailWarning);
  await connectDatabase(env.mongoDbUri);
  registerEventHandlers();
  const donationExpiryJob = startDonationExpiryJob();
  const accountUnlockJob = startAccountUnlockJob();

  const container = createContainer();
  const orderTimersJob = startOrderTimersJob([container.rentalTimerService]);

  const paymentExpiryJob = startPaymentExpiryJob(container.payosTopupService);
  const purchaseOrderTimerJob = startPurchaseOrderTimerJob(container.purchaseOrderService);
  const toyBoxReminderJob = startToyBoxReminderJob(container.toyBoxService);
  const keepAwakeJob = startKeepAwakeJob();
  const httpServer = createServer(createApp(undefined, container));
  const socketServer = createSocketServer(httpServer, env.corsOrigin);
  setNotificationPusher(createSocketPusher(socketServer));
  setOpenConnectionCloser((userId) => disconnectUser(socketServer, userId));
  registerChatSocket(socketServer, container.chatService, container.chatRealtime);

  httpServer.listen(env.port, () => {
    console.info(`ToyFlow backend is listening on port ${env.port}.`);
    // Xử lý ngay các hạn đã qua trong lúc server ngủ hoặc khởi động lại, không chờ nhịp đầu tiên.
    void orderTimersJob?.runNow();
    void purchaseOrderTimerJob?.runNow();
    void paymentExpiryJob?.runNow();
    void donationExpiryJob?.runNow();
    void accountUnlockJob?.runNow();
    void toyBoxReminderJob?.runNow();
  });

  const shutdown = async (signal: string): Promise<void> => {
    console.info(`${signal} received. Shutting down ToyFlow backend.`);
    orderTimersJob?.stop();
    donationExpiryJob?.stop();
    paymentExpiryJob?.stop();
    purchaseOrderTimerJob?.stop();
    accountUnlockJob?.stop();
    toyBoxReminderJob?.stop();
    keepAwakeJob?.stop();
    socketServer.close();
    httpServer.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
};

startServer().catch((error: unknown) => {
  console.error('ToyFlow backend failed to start.', error);
  process.exit(1);
});
