import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { ToyConditionClient } from '../src/integrations/ai/toy-condition.client.js';
import {
  type ToyConditionPrediction,
  UnreadableToyImageError,
} from '../src/interfaces/toy-condition.ports.js';
import { newId, useTestDatabase } from './support/test-database.js';

useTestDatabase();

const URL = '/api/v1/ai/toy-condition';
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const bearer = `Bearer ${jwt.sign({ userId: newId().toString(), role: 'USER' }, env.jwtAccessSecret)}`;

const setup = (answer: Omit<ToyConditionPrediction, 'imageProblem'> & Partial<ToyConditionPrediction> | Error, enabled = true) => {
  const predict = vi.fn(async () => {
    if (answer instanceof Error) throw answer;
    return { imageProblem: null, ...answer };
  });
  const app = createApp({ toyConditionPredictor: { predict }, toyConditionSettings: { enabled } });
  return { app, predict };
};
const send = (app: ReturnType<typeof createApp>, data = JPEG, contentType = 'image/jpeg') =>
  request(app).post(URL).set('Authorization', bearer).attach('image', data, { filename: 'a.jpg', contentType });

afterEach(() => vi.restoreAllMocks());

describe('Gợi ý tình trạng đồ chơi từ ảnh', () => {
  it.each([
    ['moi', 'Mới'],
    ['tot', 'Tốt (70–89%)'],
    ['tray_xuoc', 'Cũ nhiều'],
  ] as const)('nhãn %s đổi thành "%s"', async (label, condition) => {
    const res = await send(setup({ label, confidence: 0.6 }).app);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({
      label,
      confidence: 0.6,
      suggestedCondition: condition,
      needsManualCheck: false,
      imageProblem: null,
    });
  });

  it.each([
    ['dưới ngưỡng 0,6', { label: 'tot', confidence: 0.599 }],
    ['đồ hỏng', { label: 'hong', confidence: 0.95 }],
    ['ảnh mờ dù tin cậy cao', { label: 'tot', confidence: 0.95, imageProblem: 'blurry' }],
    ['ảnh tối dù tin cậy cao', { label: 'moi', confidence: 0.95, imageProblem: 'dark' }],
  ] as const)('%s: không gợi ý, phải tự chọn', async (_name, answer) => {
    const res = await send(setup(answer).app);
    expect(res.body.data).toMatchObject({ suggestedCondition: null, needsManualCheck: true });
  });

  it('chưa đăng nhập thì trả 401 và không gọi model', async () => {
    const { app, predict } = setup({ label: 'tot', confidence: 0.9 });
    const res = await request(app).post(URL).attach('image', JPEG, 'a.jpg');
    expect(res.status).toBe(401);
    expect(predict).not.toHaveBeenCalled();
  });

  it('chặn tệp thiếu, nhiều ảnh, sai định dạng, giả đuôi và quá 5 MB', async () => {
    const { app, predict } = setup({ label: 'tot', confidence: 0.9 });
    expect((await request(app).post(URL).set('Authorization', bearer)).status).toBe(400);
    expect((await send(app).attach('image', JPEG, 'b.jpg')).status).toBe(400);
    expect((await send(app, Buffer.from('GIF89a..'), 'image/gif')).status).toBe(400);
    expect((await send(app, Buffer.from('not an image'))).status).toBe(400);
    expect((await send(app, Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]))).status).toBe(400);
    expect(predict).not.toHaveBeenCalled();
  });

  it('model không đọc được ảnh trả 400, dịch vụ lỗi trả 503 không lộ chi tiết', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const unreadable = await send(setup(new UnreadableToyImageError()).app);
    expect([unreadable.status, unreadable.body.error.code]).toEqual([400, 'INVALID_IMAGE_FORMAT']);
    const down = await send(setup(new Error('connect ECONNREFUSED 10.0.0.1')).app);
    expect([down.status, down.body.error.code]).toEqual([503, 'CONDITION_AI_UNAVAILABLE']);
    expect(JSON.stringify(down.body)).not.toContain('ECONNREFUSED');
  });

  it('khi tắt: trạng thái là false và POST trả 503', async () => {
    const { app, predict } = setup({ label: 'tot', confidence: 0.9 }, false);
    expect((await request(app).get(URL)).body.data).toEqual({ enabled: false });
    expect((await send(app)).status).toBe(503);
    expect(predict).not.toHaveBeenCalled();
  });

  it('quá 30 lượt một phút trả 429', async () => {
    const { app } = setup({ label: 'tot', confidence: 0.9 });
    for (let i = 0; i < 30; i += 1) expect((await send(app)).status).toBe(200);
    expect((await send(app)).status).toBe(429);
  });
});

describe('ToyConditionClient', () => {
  let server: Server;
  const serve = async (status: number, body: string, delayMs = 0) => {
    const seen: { url?: string; key?: string; type?: string } = {};
    server = createServer((req, res) => {
      Object.assign(seen, { url: req.url, key: req.headers['x-api-key'], type: req.headers['content-type'] });
      req.resume().on('end', () => setTimeout(() => res.writeHead(status).end(body), delayMs));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    return { seen, client: new ToyConditionClient({ baseUrl, apiKey: 'k1', timeoutMs: 300 }) };
  };
  const image = { buffer: JPEG, mimeType: 'image/jpeg' } as const;
  afterEach(() => {
    server.closeAllConnections();
    server.close();
  });

  it('gửi ảnh kèm khoá và đọc kết quả', async () => {
    const { client, seen } = await serve(200, '{"label":"tot","confidence":0.8,"needs_manual_check":false}');
    expect(await client.predict(image)).toEqual({ label: 'tot', confidence: 0.8, imageProblem: null });
    expect(seen).toMatchObject({ url: '/predict', key: 'k1' });
    expect(seen.type).toContain('multipart/form-data');
  });

  it('đọc cảnh báo ảnh mờ', async () => {
    const { client } = await serve(200, '{"label":"tot","confidence":0.8,"image_problem":"blurry"}');
    expect((await client.predict(image)).imageProblem).toBe('blurry');
  });

  it('phân biệt ảnh hỏng với dịch vụ lỗi', async () => {
    await expect((await serve(400, '{}')).client.predict(image)).rejects.toBeInstanceOf(UnreadableToyImageError);
    server.close();
    await expect((await serve(500, '{}')).client.predict(image)).rejects.toThrow('500');
  });

  it('từ chối nhãn lạ và dừng khi quá thời gian', async () => {
    await expect((await serve(200, '{"label":"x","confidence":1}')).client.predict(image)).rejects.toThrow();
    server.close();
    await expect((await serve(200, '{}', 1000)).client.predict(image)).rejects.toThrow(/timeout|aborted/i);
  });
});
