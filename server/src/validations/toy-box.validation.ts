import { z } from 'zod';

import { TOY_BOX_FILTERS } from '../constants/toy-box.js';

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;
const objectId = (message: string) => z.string().trim().regex(OBJECT_ID_REGEX, message);

export const toyBoxListQuerySchema = z.object({
  filter: z.enum(TOY_BOX_FILTERS).default('all'),
});

export const toyBoxItemParamsSchema = z.object({
  itemId: objectId('Mã món đồ không hợp lệ.'),
});

export const markRelistedSchema = z
  .object({
    toyId: objectId('Mã tin đăng không hợp lệ.'),
  })
  .strict();
