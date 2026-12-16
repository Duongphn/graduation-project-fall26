import { featureEnv } from '../config/feature-env.js';
import { startIntervalJob } from './interval-job.js';

const REQUEST_TIMEOUT_MS = 30_000;

export const pingHealth = async (
  baseUrl: string,
  fetcher: typeof fetch = fetch,
): Promise<{ status: number }> => {
  const response = await fetcher(`${baseUrl.replace(/\/+$/, '')}/api/v1/health`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await response.body?.cancel();
  if (!response.ok) throw new Error(`Health check answered ${response.status}.`);
  return { status: response.status };
};

/**
 * Render gói free cho server ngủ sau 15 phút không có request, nên các job hạn đơn (JOB-02 đến
 * JOB-08) cũng dừng theo. Job này tự gọi địa chỉ công khai của server để nó không ngủ.
 * Chỉ chạy khi có RENDER_EXTERNAL_URL (Render tự đặt) hoặc KEEP_AWAKE_URL.
 */
export const startKeepAwakeJob = () => {
  const { enabled, url, intervalMinutes } = featureEnv.jobs.keepAwake;
  if (!enabled || !url) return undefined;
  return startIntervalJob('keep-awake', intervalMinutes * 60_000, () => pingHealth(url));
};
