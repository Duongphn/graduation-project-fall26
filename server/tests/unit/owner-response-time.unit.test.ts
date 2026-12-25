import { describe, expect, it } from 'vitest';
import { averageResponseMinutes } from '../../src/services/owner-response-time.js';
import { formatHours } from '../../src/services/rental-time.js';
import { validateHandoverMethodInput } from '../../src/validations/rental-order.validation.js';

const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 0, minute));
const msg = (conversationId: string, senderId: string, minute: number) => ({
  conversationId,
  senderId,
  createdAt: at(minute),
});

describe('averageResponseMinutes', () => {
  it('đo từ tin đầu tiên chưa trả lời tới tin trả lời kế tiếp, lấy trung bình', () => {
    const messages = [
      msg('a', 'guest', 0),
      msg('a', 'guest', 5),
      msg('a', 'owner', 10),
      msg('a', 'owner', 40),
      msg('b', 'guest', 0),
      msg('b', 'owner', 30),
    ];
    expect(averageResponseMinutes(messages, 'owner')).toBe(20);
  });

  it('bỏ qua tin chủ đồ nhắn trước, tin chưa trả lời, và không nối hai cuộc trò chuyện', () => {
    expect(averageResponseMinutes([], 'owner')).toBeNull();
    expect(
      averageResponseMinutes([msg('a', 'owner', 0), msg('a', 'guest', 1), msg('b', 'owner', 9)], 'owner'),
    ).toBeNull();
  });

  it('trả lời ngay thì tính 1 phút, không hiện 0', () => {
    expect(averageResponseMinutes([msg('a', 'guest', 3), msg('a', 'owner', 3)], 'owner')).toBe(1);
  });
});

describe('formatHours', () => {
  it('dùng dấu phẩy thập phân', () => {
    expect([formatHours(24), formatHours(0.1), formatHours(12.5)]).toEqual(['24 giờ', '0,1 giờ', '12,5 giờ']);
  });
});

describe('validateHandoverMethodInput', () => {
  it('bỏ trống thì không ghi; tự đến lấy thì bỏ đơn vị vận chuyển', () => {
    expect(validateHandoverMethodInput(undefined)).toBeUndefined();
    expect(validateHandoverMethodInput({ method: '' })).toBeUndefined();
    expect(validateHandoverMethodInput({ method: 'LOCAL_PICKUP', carrierName: 'GHN' })).toEqual({
      method: 'LOCAL_PICKUP',
    });
    expect(validateHandoverMethodInput({ method: 'DELIVERY', carrierName: '  ' })).toEqual({ method: 'DELIVERY' });
  });

  it('chặn quá 100 ký tự đơn vị vận chuyển và 50 ký tự mã vận đơn', () => {
    const base = { method: 'DELIVERY' };
    expect(validateHandoverMethodInput({ ...base, carrierName: 'a'.repeat(100), trackingCode: 'b'.repeat(50) })).toBeDefined();
    expect(() => validateHandoverMethodInput({ ...base, carrierName: 'a'.repeat(101) })).toThrow(/100 ký tự/);
    expect(() => validateHandoverMethodInput({ ...base, trackingCode: 'b'.repeat(51) })).toThrow(/50 ký tự/);
    expect(() => validateHandoverMethodInput({ ...base, trackingCode: ['x', 'y'] })).toThrow(/50 ký tự/);
    expect(() => validateHandoverMethodInput({ method: 'delivery' })).toThrow(/cách giao/);
  });
});
