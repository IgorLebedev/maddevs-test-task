import { screen } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { expect, test } from 'vitest';
import { BookingPage } from '@/bookings/BookingPage';
import { renderWithClient } from './render';
import { server } from './server';

test('каркас: MSW отвечает на fetch с относительным адресом и AbortSignal.timeout', async () => {
  server.use(http.get('*/api/bookings', () => HttpResponse.json([])));
  const response = await fetch('/api/bookings?date=2026-03-10', {
    signal: AbortSignal.timeout(1000),
  });
  expect(await response.json()).toEqual([]);
});

test('каркас: AbortSignal.timeout прерывает запрос', async () => {
  server.use(
    http.get('*/api/bookings', async () => {
      await delay(300);
      return HttpResponse.json([]);
    }),
  );
  await expect(
    fetch('/api/bookings', { signal: AbortSignal.timeout(20) }),
  ).rejects.toMatchObject({ name: 'TimeoutError' });
});

test('каркас: React рендерится в jsdom', () => {
  renderWithClient(<BookingPage />);
  expect(screen.getByRole('heading', { name: 'Переговорная' })).toBeInTheDocument();
});
