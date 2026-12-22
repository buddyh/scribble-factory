import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // jsdom for localStorage and React rendering; the API client tests would run
    // fine on plain node but there is no reason to split environments.
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    restoreMocks: true,
    // Without this, call counts on module mocks accumulate across tests and any
    // "called exactly once" assertion silently measures the whole file.
    clearMocks: true,
  },
});
