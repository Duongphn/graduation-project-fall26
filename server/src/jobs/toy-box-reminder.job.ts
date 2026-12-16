import { featureEnv } from '../config/feature-env.js';
import type { ToyBoxService } from '../services/toy-box.service.js';
import { startIntervalJob } from './interval-job.js';

// UC38 System Scheduler: đưa đồ vừa mua / được tặng vào Toy box rồi nhắc người dùng khi mọi hồ sơ
// trẻ đã quá tuổi của món đồ, mỗi TOY_BOX_REMINDER_JOB_INTERVAL_MINUTES (mặc định 360). Tuổi tính
// theo tháng nên không cần chạy dày. Tắt bằng TOY_BOX_REMINDER_JOB_ENABLED=false, không chạy khi
// NODE_ENV=test.
export const startToyBoxReminderJob = (service: ToyBoxService) => {
  if (!featureEnv.jobs.toyBoxReminder.enabled) return undefined;
  return startIntervalJob(
    'toy-box-reminder',
    featureEnv.jobs.toyBoxReminder.intervalMinutes * 60_000,
    () => service.remindOutgrown(),
  );
};
