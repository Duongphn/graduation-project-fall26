import {
  bearerAuthSecurity,
  errorResponses,
  jsonContent,
  openApiRegistry,
} from '../config/openapi.js';
import {
  idParamsSchema,
  paginatedResponseSchema,
  successResponseSchema,
} from '../validations/common.validation.js';
import {
  approveToyBodySchema,
  bulkRejectToysBodySchema,
  bulkRejectToysResultSchema,
  rejectToyBodySchema,
  toyModerationCountsQuerySchema,
  toyModerationDecisionSchema,
  toyModerationDetailSchema,
  toyModerationListItemSchema,
  toyModerationQueueQuerySchema,
  toyStatusCountsSchema,
} from '../validations/toy-moderation.validation.js';

const BASE = '/api/v1/admin/toys';
const tags = ['Admin - Toy moderation'];

openApiRegistry.registerPath({
  method: 'get',
  path: BASE,
  tags,
  summary: 'Moderation queue of toy posts (UC27)',
  description:
    'Default status pending, oldest submission first. `rejected` = hidden with a reject reason. ' +
    'Phones are masked (GB-35).',
  security: bearerAuthSecurity,
  request: { query: toyModerationQueueQuerySchema },
  responses: {
    200: {
      description: 'One page of posts',
      content: jsonContent(paginatedResponseSchema(toyModerationListItemSchema)),
    },
    ...errorResponses(400, 401, 403),
  },
});

openApiRegistry.registerPath({
  method: 'get',
  path: `${BASE}/counts`,
  tags,
  summary: 'Number of posts in every status, for the queue tabs',
  security: bearerAuthSecurity,
  request: { query: toyModerationCountsQuerySchema },
  responses: {
    200: {
      description: 'Counts',
      content: jsonContent(successResponseSchema(toyStatusCountsSchema)),
    },
    ...errorResponses(400, 401, 403),
  },
});

openApiRegistry.registerPath({
  method: 'get',
  path: `${BASE}/{id}`,
  tags,
  summary: 'A post with its owner, settings and rule-based warnings (GB-07, GB-11)',
  security: bearerAuthSecurity,
  request: { params: idParamsSchema },
  responses: {
    200: {
      description: 'The post',
      content: jsonContent(successResponseSchema(toyModerationDetailSchema)),
    },
    ...errorResponses(400, 401, 403, 404),
  },
});

const decisionResponses = {
  200: {
    description: 'Decision saved',
    content: jsonContent(successResponseSchema(toyModerationDecisionSchema)),
  },
  ...errorResponses(400, 401, 403, 404, 409, 422),
};

openApiRegistry.registerPath({
  method: 'post',
  path: `${BASE}/{id}/approve`,
  tags,
  summary: 'Approve a pending post (pending -> active)',
  description:
    '400 VALIDATION_ERROR unless every item of safetyChecklist is true (GB-48). ' +
    '409 TOY_CHANGED when updatedAt differs from expectedUpdatedAt (the Owner edited the post), ' +
    '409 TOY_ALREADY_DECIDED when it is no longer pending, 409 CATEGORY_NOT_AVAILABLE when the ' +
    'category is hidden or deleted, 422 OWNER_NOT_ELIGIBLE when the owner is not identity ' +
    'VERIFIED or is locked (BF-01).',
  security: bearerAuthSecurity,
  request: { params: idParamsSchema, body: { content: jsonContent(approveToyBodySchema) } },
  responses: decisionResponses,
});

openApiRegistry.registerPath({
  method: 'post',
  path: `${BASE}/{id}/reject`,
  tags,
  summary: 'Reject a pending post with a reason shown to the Owner',
  security: bearerAuthSecurity,
  request: { params: idParamsSchema, body: { content: jsonContent(rejectToyBodySchema) } },
  responses: decisionResponses,
});

openApiRegistry.registerPath({
  method: 'post',
  path: `${BASE}/reject`,
  tags,
  summary: 'Reject several pending posts with one shared reason',
  description:
    'Each post is decided on its own: one that was edited (TOY_CHANGED), already decided ' +
    '(TOY_ALREADY_DECIDED) or deleted (TOY_NOT_FOUND) is listed in `failed` and the others are ' +
    'still rejected. There is no bulk approve (GB-48).',
  security: bearerAuthSecurity,
  request: { body: { content: jsonContent(bulkRejectToysBodySchema) } },
  responses: {
    200: {
      description: 'Result for each post',
      content: jsonContent(successResponseSchema(bulkRejectToysResultSchema)),
    },
    ...errorResponses(400, 401, 403),
  },
});
