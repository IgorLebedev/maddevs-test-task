import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { createQueryClient } from '@/bookings/queries';

/** Рендер с новым QueryClient, чтобы кеш не переходил между тестами. */
export function renderWithClient(ui: ReactElement) {
  const client = createQueryClient();
  return {
    client,
    ...render(ui, {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    }),
  };
}
