import { Router } from 'express';

import { AiAssistanceController } from '../controllers/ai-assistance.controller.js';
import { ToyConditionController } from '../controllers/toy-condition.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { createRateLimiter } from '../middlewares/rate-limit.js';
import { imageArrayUpload } from '../middlewares/upload.middleware.js';
import { validateRequest } from '../middlewares/validate.js';
import type { AiAssistanceService } from '../services/ai-assistance.service.js';
import type { ToyConditionService } from '../services/toy-condition.service.js';
import { advisorAskBodySchema } from '../validations/ai-advisor.validation.js';
import './ai.openapi.js';

/** Mounted at /api/v1/ai. Thứ tự: cờ tính năng → xác thực → validate đầu vào. */
export function createAiRouter(service: AiAssistanceService, conditionService: ToyConditionService): Router {
  const router = Router();
  const controller = new AiAssistanceController(service);

  router.post(
    '/toy-advice',
    controller.ensureEnabled,
    authenticate,
    validateRequest({ body: advisorAskBodySchema }),
    controller.getToyAdvice,
  );

  // Gợi ý tình trạng đồ chơi trên form đăng tin; form hỏi trạng thái trước để không tải ảnh lên vô ích.
  const condition = new ToyConditionController(conditionService);
  router.get('/toy-condition', condition.getStatus);
  router.post(
    '/toy-condition',
    authenticate,
    createRateLimiter({ windowMs: 60_000, max: 30 }),
    imageArrayUpload('image'),
    condition.suggest,
  );

  return router;
}
