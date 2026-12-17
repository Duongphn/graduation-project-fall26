import { Router } from 'express';
import { requireActor } from '../middlewares/require-actor.js';
import { identityVerificationUpload } from '../middlewares/upload.middleware.js';
import { IdentityVerificationController } from '../controllers/identity-verification.controller.js';
import type { IdentityVerificationService } from '../services/identity-verification.service.js';

/**
 * The user's own identity verification flow only (submit, read the latest request).
 * Admin review lives at /api/v1/admin/identity-verifications (identity-review.routes.ts), which
 * writes the audit log. The older unaudited Admin routes here (GET /, GET /:id,
 * PATCH /:id/review) were removed (DEF-IT-18), so they now answer 404.
 */
export function createIdentityVerificationRouter(
  service: IdentityVerificationService,
  controller: IdentityVerificationController = new IdentityVerificationController(service),
): Router {
  const router = Router();

  router.post('/', requireActor, identityVerificationUpload, controller.submit);
  router.get('/my-latest', requireActor, controller.getLatest);

  return router;
}
