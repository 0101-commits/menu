import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // SEED 레시피(.mjs)가 자기 .css 를 import 한다. Node 가 직접 읽지 않고 Vite 가 처리하게 한다.
    server: { deps: { inline: [/@seed-design/] } },
    clearMocks: true,
    restoreMocks: true,
  },
});
