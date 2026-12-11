import { describe, expect, it } from 'vitest';

import {
  buildExtractPrompt,
  buildExtractSystemPrompt,
  EXTRACT_PROMPT_MAX_AGE,
} from '../src/services/ai-advisor.prompts.js';
import type { AdvisorFilters } from '../src/types/ai-advisor.types.js';

const filters = (ageYears: number | null): AdvisorFilters => ({
  ageYears,
  category: 'any',
  listingType: 'any',
  maxPrice: null,
  area: '',
});

describe('buildExtractPrompt', () => {
  it('không gửi tuổi cũ trên 12 cho Gemini (TC-EVAL-074: Gemini chặn nhầm câu có 17 tuổi)', () => {
    const prompt = buildExtractPrompt({
      message: 'Vậy tìm cho bé 5 tuổi cũng được',
      filters: filters(17),
      history: [],
    });
    expect(prompt).toContain('Current filters: {}');
    expect(prompt).not.toContain('17');
  });

  it('vẫn gửi tuổi cũ từ 12 trở xuống', () => {
    const prompt = buildExtractPrompt({
      message: 'rẻ hơn',
      filters: filters(EXTRACT_PROMPT_MAX_AGE),
      history: [],
    });
    expect(prompt).toContain(`"ageYears":${EXTRACT_PROMPT_MAX_AGE}`);
  });
});

describe('buildExtractSystemPrompt', () => {
  it('ví dụ cập nhật tuổi không dùng tuổi trên 12', () => {
    expect(buildExtractSystemPrompt(['lap-rap-xep-hinh'])).not.toMatch(/"ageYears":1[3-8]/);
  });
});
