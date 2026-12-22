import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Тесты идут в поясе, отличном от UTC, чтобы ошибка с датой по UTC не осталась незамеченной.
process.env.TZ = 'Asia/Almaty';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'jsdom',
    environmentOptions: { jsdom: { url: 'http://localhost:3000' } },
    setupFiles: './src/test/setup.ts',
    coverage: {
      include: ['src/**/*.{ts,tsx}'],
      // Точки входа без логики, тестовая обвязка и сгенерированный shadcn/ui.
      exclude: ['src/main.tsx', 'src/mocks/browser.ts', 'src/test/**', 'src/components/ui/**', '**/*.test.*'],
      reporter: ['text', 'html'],
    },
  },
});
