import { defineConfig } from 'vitest/config';

// Unit tests only: pure business logic, no MongoDB (no globalSetup), so they run in seconds.
// Run with: npx vitest run --config vitest.unit.config.ts
export default defineConfig({
  test: {
    environment: 'node',
    clearMocks: true,
    include: ['tests/unit/**/*.test.ts'],
    env: {
      JWT_ACCESS_SECRET: 'test_access_secret_not_for_production',
      JWT_REFRESH_SECRET: 'test_refresh_secret_not_for_production',
    },
    testTimeout: 10_000,
  },
});
