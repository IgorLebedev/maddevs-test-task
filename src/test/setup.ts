import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { createHandlers } from '@/mocks/handlers';
import { server } from './server';

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));

// Новые обработчики на каждый тест: у демо-сценариев есть состояние «уже сработал».
beforeEach(() => server.use(...createHandlers()));

afterEach(() => {
  cleanup();
  server.resetHandlers();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

afterAll(() => server.close());
