import { defineConfig } from 'vitest/config';

// The long ones read whole songs. GitHub's machines take several times as long as a laptop.
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], testTimeout: process.env.CI ? 180_000 : 30_000 } });
