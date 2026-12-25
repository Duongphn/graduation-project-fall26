import { describe, expect, it } from 'vitest';

import { getOpenApiDocument } from '../src/config/openapi.js';
import { IDENTITY_LINK_TTL_SECONDS } from '../src/integrations/cloudinary/cloudinary-identity-storage.js';
import '../src/routes/identity-review.openapi.js';

// DEF-ST-90 (R03 IV.2.3): the API document names the same link lifetime as the code.
describe('OpenAPI: identity photo links', () => {
  it('states the lifetime the storage signs with', () => {
    const paths = getOpenApiDocument().paths as unknown as Record<
      string,
      { get?: { summary?: string; description?: string } }
    >;
    const detail = paths['/api/v1/admin/identity-verifications/{id}']?.get;
    const minutes = IDENTITY_LINK_TTL_SECONDS / 60;

    expect(minutes).toBe(10);
    expect(detail?.summary).toContain(`${minutes}-minute document links while PENDING`);
    expect(detail?.description).toContain(`expires ${minutes} minutes after it is issued`);
  });
});
