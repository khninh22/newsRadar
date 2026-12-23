import { defineConfig } from 'vitest/config';

// Keeps the tests away from vite.config.ts, which belongs to the browser app in `web`.
export default defineConfig({ test: { include: ['test/**/*.test.ts'] } });
