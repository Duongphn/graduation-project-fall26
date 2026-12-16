import { describe, expect, it, vi } from 'vitest';

import { pingHealth } from '../../src/jobs/keep-awake.job.js';

const answer = (status: number) => vi.fn(async () => new Response('{}', { status }));

describe('keep-awake job', () => {
  it('gọi đúng /api/v1/health, kể cả khi địa chỉ có dấu / cuối', async () => {
    const fetcher = answer(200);
    await expect(pingHealth('https://api.example.com/', fetcher)).resolves.toEqual({ status: 200 });
    expect(fetcher).toHaveBeenCalledWith(
      'https://api.example.com/api/v1/health',
      expect.anything(),
    );
  });

  it('báo lỗi khi server không trả 2xx', async () => {
    await expect(pingHealth('https://api.example.com', answer(502))).rejects.toThrow('502');
  });
});
