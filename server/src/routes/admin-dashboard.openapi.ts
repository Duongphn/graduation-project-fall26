import {
  bearerAuthSecurity,
  errorResponses,
  jsonContent,
  openApiRegistry,
} from '../config/openapi.js';
import { adminDashboardSummarySchema } from '../validations/admin-dashboard.validation.js';
import { successResponseSchema } from '../validations/common.validation.js';

openApiRegistry.registerPath({
  method: 'get',
  path: '/api/v1/admin/dashboard',
  tags: ['Admin - Dashboard'],
  summary: 'Workload tiles of the Admin Dashboard (UC27)',
  description:
    'Each count equals the total of the list its tile opens (same filter), read on every call.',
  security: bearerAuthSecurity,
  responses: {
    200: {
      description: 'Counts',
      content: jsonContent(successResponseSchema(adminDashboardSummarySchema)),
    },
    ...errorResponses(401, 403),
  },
});
