import { http, HttpResponse } from 'msw';
import { setupWorker } from 'msw/browser';

// Временный обработчик каркаса: в T-06 его заменит createHandlers.
const worker = setupWorker(http.get('*/api/bookings', () => HttpResponse.json([])));

export function startWorker() {
  return worker.start({ onUnhandledRequest: 'bypass' });
}
