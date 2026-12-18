import { describe, expect, it } from 'vitest';
import {
  findPartAlreadyReportedMissing,
  mentionsPart,
  partAlreadyReportedMessage,
} from '../../src/services/handover-check.rules.js';

describe('GB-42: mentionsPart', () => {
  it('UT-HC-01 khớp không phân biệt dấu, hoa thường và dấu câu', () => {
    expect(mentionsPart('Thiếu 1 BÁNH XE trước!', 'bánh xe')).toBe(true);
    expect(mentionsPart('thieu banh xe', 'Bánh  Xe')).toBe(true);
    expect(mentionsPart('Mất nắp pin, (điều khiển) từ xa.', 'Điều khiển')).toBe(true);
    expect(mentionsPart('Đ', 'd')).toBe(true);
  });

  it('UT-HC-02 chỉ khớp nguyên từ và đúng thứ tự liền nhau', () => {
    expect(mentionsPart('Thiếu cái xẻng', 'xe')).toBe(false);
    expect(mentionsPart('Thiếu xe bánh', 'bánh xe')).toBe(false);
    expect(mentionsPart('Thiếu bánh của xe', 'bánh xe')).toBe(false);
    expect(mentionsPart('Thiếu bánh xe', 'bánh xe tải')).toBe(false);
  });

  it('UT-HC-03 bộ phận rỗng hoặc chỉ có dấu câu không khớp gì', () => {
    expect(mentionsPart('Thiếu bánh xe', '')).toBe(false);
    expect(mentionsPart('Thiếu bánh xe', ' - ')).toBe(false);
  });
});

describe('GB-42: findPartAlreadyReportedMissing', () => {
  const receipt = { step: 'lúc người thuê nhận', check: { complete: false, missingNote: 'Thiếu 1 bánh xe trước.' } };

  it('UT-HC-04 trả về bộ phận và lần bàn giao đã ghi thiếu nó', () => {
    expect(findPartAlreadyReportedMissing(['Điều khiển', 'Bánh xe'], [receipt])).toEqual({
      part: 'Bánh xe',
      step: 'lúc người thuê nhận',
    });
  });

  it('UT-HC-05 không chặn khi lần trước "Đủ như mô tả", chưa trả lời hoặc ghi chú không nhắc tới', () => {
    expect(
      findPartAlreadyReportedMissing(
        ['Bánh xe'],
        [
          { step: 'lúc chủ đồ giao', check: { complete: true } },
          { step: 'lúc người thuê nhận', check: undefined },
          { step: 'lúc người thuê trả', check: { complete: false, missingNote: 'Thiếu pin sạc.' } },
        ],
      ),
    ).toBeNull();
  });

  it('UT-HC-06 xét cả danh sách bộ phận đã khai ở lần trước', () => {
    expect(
      findPartAlreadyReportedMissing(
        ['pin sac'],
        [{ step: 'lúc chủ đồ nhận lại', check: { complete: false, missingNote: 'Xem danh sách', missingParts: ['Pin sạc'] } }],
      ),
    ).toEqual({ part: 'pin sac', step: 'lúc chủ đồ nhận lại' });
  });

  it('UT-HC-07 lời từ chối nêu tên bộ phận và lần bàn giao', () => {
    expect(partAlreadyReportedMessage({ part: 'Bánh xe', step: 'lúc người thuê nhận' })).toBe(
      'Không thể báo thiếu "Bánh xe": bộ phận này đã được ghi thiếu lúc người thuê nhận. Chỉ báo thiếu được bộ phận chưa được ghi thiếu ở lần bàn giao trước.',
    );
  });
});
