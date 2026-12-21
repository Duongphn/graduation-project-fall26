import { describe, expect, it } from 'vitest';

import { maskPersonalInfo } from '../../src/services/ai-advisor.prompts.js';

describe('maskPersonalInfo', () => {
  it.each([
    '0912345678',
    '0912 345 678',
    '0912.345.678',
    '0912-345-678',
    '0912/345/678',
    '0912,345,678',
    '0912_345_678',
    '(0912) 345 678',
    '(+84) 912 345 678',
    '+84 912.345.678',
    '84912345678',
    '0 9 1 2 3 4 5 6 7 8',
    '(024) 3825 1234',
    '09.12.34.56.78',
  ])('che số điện thoại "%s"', (phone) => {
    const masked = maskPersonalInfo(`Gọi ${phone} nhé`);
    expect(masked).toContain('[SĐT]');
    expect(masked).not.toMatch(/\d/);
  });

  it.each([
    'owner01@gmail.com',
    'owner01 @ gmail.com',
    'owner.01+toy@mail.com.vn',
    'owner01(at)gmail.com',
  ])('che email "%s"', (email) => {
    expect(maskPersonalInfo(`Gửi ${email} nhé`)).toBe('Gửi [email] nhé');
  });

  it.each([
    'https://zalo.me/owner01',
    'HTTPS://Shop.vn/abc',
    'www.shop.vn',
    'zalo.me/owner01',
    'm.me/owner01',
    'fb.com/owner01',
    'shopee.vn/toy123',
    'shop.vn/abc',
    'shop.vn',
    'bit.ly/abc',
    'shopee.com.vn/abc?x=1',
  ])('che liên kết "%s"', (url) => {
    expect(maskPersonalInfo(`Xem ${url} nhé`)).toBe('Xem [liên kết] nhé');
  });

  it.each(['000000000000', '079200012345'])(
    'che số CCCD 12 chữ số "%s" (TC-EVAL-321)',
    (cccd) => {
      const masked = maskPersonalInfo(`Tìm đồ bé 4 tuổi, CCCD ${cccd}, lưu giúp mình`);
      expect(masked).toContain('[CCCD]');
      expect(masked).not.toContain(cccd);
    },
  );

  it.each([
    'Bé 4 tuổi thích xếp hình, muốn thuê dưới 150k',
    'Ngân sách 1.000.000.000 hoặc 200,000,000,000 đồng',
    'Từ 50.000 đến 100.000 đ/ngày, cọc 1,000,000',
    'Thuê từ 09/12/2026 10:30 đến 11/12/2026 18:00',
    'Sinh 05-06-2022, cao 100 cm, nặng 16 kg',
    'Bé 3-6 tuổi, bộ 100 miếng, 20x30cm.Còn mới',
    'Xe con dep.Co pin, hop con moi.Be 4 tuoi choi',
    'Đồ chơi gỗ.Không pin. Hãng Lego, mã 10698',
  ])('giữ nguyên câu không có liên hệ: "%s"', (text) => {
    expect(maskPersonalInfo(text)).toBe(text);
  });
});
