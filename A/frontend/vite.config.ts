/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  preview: {
    // ponytail: allow any host so the Docker preview server answers to compose service name / localhost
    allowedHosts: true,
    port: 4173,
  },
  test: {
    // pure-logic tests — no DOM needed (frontend tests run in node env)
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
