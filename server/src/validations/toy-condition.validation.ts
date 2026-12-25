import { z } from './zod.js';

import { TOY_CONDITION_LABELS } from '../interfaces/toy-condition.ports.js';

export const toyConditionStatusSchema = z.object({ enabled: z.boolean() });

export const toyConditionBodySchema = z.object({
  image: z.string().openapi({ format: 'binary', description: 'Một ảnh JPG, PNG hoặc WebP, tối đa 5 MB' }),
});

export const toyConditionSuggestionSchema = z.object({
  label: z.enum(TOY_CONDITION_LABELS),
  confidence: z.number().openapi({ example: 0.82 }),
  suggestedCondition: z.string().nullable().openapi({ example: 'Tốt (70–89%)' }),
  needsManualCheck: z.boolean(),
  imageProblem: z.enum(['dark', 'blurry']).nullable(),
});
