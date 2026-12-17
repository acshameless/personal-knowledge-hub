import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@pkh/domain': path.resolve(__dirname, 'packages/domain/src/index.ts'),
      '@pkh/policy-engine': path.resolve(__dirname, 'packages/policy-engine/src/index.ts'),
      '@pkh/connector-sdk': path.resolve(__dirname, 'packages/connector-sdk/src/index.ts'),
      '@pkh/connectors': path.resolve(__dirname, 'packages/connectors/src/index.ts'),
      '@pkh/database': path.resolve(__dirname, 'packages/database/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    globals: true,
    include: ['tests/**/*.test.ts', 'packages/**/*.test.ts', 'apps/**/*.test.ts'],
  },
});
