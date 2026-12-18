import { Router } from 'express';

import { AdminDashboardController } from '../controllers/admin-dashboard.controller.js';
import { requireAdmin } from '../middlewares/require-admin.js';
import { validateRequest } from '../middlewares/validate.js';
import type { AdminDashboardService } from '../services/admin-dashboard.service.js';
import { emptyObjectSchema } from '../validations/common.validation.js';
import './admin-dashboard.openapi.js';

// Mounted at /api/v1/admin/dashboard behind `authenticate`; Admin only.
export function createAdminDashboardRouter(service: AdminDashboardService): Router {
  const router = Router();
  const controller = new AdminDashboardController(service);

  router.use(requireAdmin);
  router.get('/', validateRequest({ query: emptyObjectSchema }), controller.summary);

  return router;
}
