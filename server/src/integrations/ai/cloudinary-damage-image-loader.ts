import { validateToyImage } from '../../utils/image-validation.js';
import type { DamageImageLoader } from '../../interfaces/damage-assessment.ports.js';

const MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const CLOUDINARY_AI_TRANSFORM = 'w_1600,c_limit,q_auto:good,f_jpg';

function withAiTransform(parsed: URL): URL {
  const marker = '/image/upload/';
  const index = parsed.pathname.indexOf(marker);
  if (index === -1) return parsed;
  const rest = parsed.pathname.slice(index + marker.length);
  const firstSegment = rest.split('/')[0] ?? '';
  // Skip if already transformed (e.g. w_1600,...)
  if (!firstSegment || firstSegment.includes(',')) return parsed;
  const transformed = new URL(parsed.toString());
  transformed.pathname = `${parsed.pathname.slice(0, index + marker.length)}${CLOUDINARY_AI_TRANSFORM}/${rest}`;
  return transformed;
}

export interface CloudinaryDamageImageLoaderOptions {
  cloudName: string;
  maxImageBytes: number;
  timeoutMs?: number;
}

/** Tải lại đúng ảnh Cloudinary của hệ thống rồi gửi bytes tới Gemini; không cho URL tùy ý để tránh SSRF. */
export class CloudinaryDamageImageLoader implements DamageImageLoader {
  public constructor(private readonly options: CloudinaryDamageImageLoaderOptions) {}

  public async load(url: string) {
    const parsed = new URL(url);
    const pathSegments = parsed.pathname.split('/').filter(Boolean);
    const [cloudName, resourceType, deliveryType] = pathSegments;
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname !== 'res.cloudinary.com' ||
      !this.options.cloudName ||
      cloudName !== this.options.cloudName ||
      resourceType !== 'image' ||
      deliveryType !== 'upload'
    ) {
      throw new Error('Ảnh đối soát không thuộc Cloudinary đã cấu hình.');
    }

    const fetchUrl = withAiTransform(parsed);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 5_000);
    try {
      const response = await fetch(fetchUrl, { signal: controller.signal, redirect: 'error' });
      if (!response.ok) throw new Error(`Không tải được ảnh đối soát (${response.status}).`);
      const rawMime = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
      const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
      if (!mimeType || !MIME_TYPES.has(mimeType)) throw new Error('MIME ảnh đối soát không hợp lệ.');
      const declaredLength = Number(response.headers.get('content-length') ?? 0);
      if (declaredLength > this.options.maxImageBytes) throw new Error('Ảnh đối soát vượt giới hạn dung lượng.');
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0 || buffer.length > this.options.maxImageBytes) {
        throw new Error('Ảnh đối soát rỗng hoặc vượt giới hạn dung lượng.');
      }
      validateToyImage(buffer, mimeType);
      return {
        data: buffer.toString('base64'),
        mimeType: mimeType as 'image/jpeg' | 'image/png' | 'image/webp',
        byteLength: buffer.length,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
