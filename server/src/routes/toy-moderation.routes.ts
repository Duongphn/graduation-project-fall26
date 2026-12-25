import { Router } from 'express';

import { idParamsSchema } from '../validations/common.validation.js';
import { requireAdmin } from '../middlewares/require-admin.js';
import { validateRequest } from '../middlewares/validate.js';
import * as controller from '../controllers/toy-moderation.controller.js';
import './toy-moderation.openapi.js';
import {
  approveToyBodySchema,
  bulkRejectToysBodySchema,
  rejectToyBodySchema,
  toyModerationCountsQuerySchema,
  toyModerationQueueQuerySchema,
} from '../validations/toy-moderation.validation.js';

// Admin moderation of toy posts (UC27). Mounted at /api/v1/admin/toys after develop's
// `authenticate`; Admin only.
export const adminToyModerationRouter = Router();

adminToyModerationRouter.use(requireAdmin);

adminToyModerationRouter.get(
  '/',
  validateRequest({ query: toyModerationQueueQuerySchema }),
  controller.listQueue,
);
// Declared before "/:id", so "counts" is not read as an id.
adminToyModerationRouter.get(
  '/counts',
  validateRequest({ query: toyModerationCountsQuerySchema }),
  controller.countByStatus,
);
adminToyModerationRouter.get(
  '/:id',
  validateRequest({ params: idParamsSchema }),
  controller.getDetail,
);
adminToyModerationRouter.post(
  '/reject',
  validateRequest({ body: bulkRejectToysBodySchema }),
  controller.rejectMany,
);
adminToyModerationRouter.post(
  '/:id/approve',
  validateRequest({ params: idParamsSchema, body: approveToyBodySchema }),
  controller.approve,
);
adminToyModerationRouter.post(
  '/:id/reject',
  validateRequest({ params: idParamsSchema, body: rejectToyBodySchema }),
  controller.reject,
);
