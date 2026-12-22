import { delay, http, HttpResponse } from 'msw';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { server } from '@/test/server';
import {
  ApiRequestError,
  createBooking,
  deleteBooking,
  listBookings,
  updateBooking,
} from './bookings';

const booking = { id: 'a1', date: '2026-03-11', start: '10:00', end: '11:00', title: 'Планёрка' };
const input = { date: '2026-03-11', start: '10:00', end: '11:00', title: 'Планёрка' };

/** Перехватывает один запрос и запоминает, что ушло на сервер. */
function capture(respond: () => Response) {
  const sent = { method: '', url: '', body: '' };
  server.use(
    http.all('*', async ({ request }) => {
      sent.method = request.method;
      sent.url = request.url;
      sent.body = await request.text();
      return respond();
    }),
  );
  return sent;
}

async function failure(promise: Promise<unknown>): Promise<ApiRequestError> {
  const error = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ApiRequestError);
  return error as ApiRequestError;
}

/** Таймаут наступает быстро, ждать 10 секунд не нужно. */
function shortenTimeout() {
  const original = AbortSignal.timeout.bind(AbortSignal);
  return vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => original(20));
}

const calls: [string, () => Promise<unknown>][] = [
  ['GET', () => listBookings('2026-03-11')],
  ['POST', () => createBooking(input)],
  ['PATCH', () => updateBooking('a1', { end: '11:30' })],
  ['DELETE', () => deleteBooking('a1')],
];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('запросы', () => {
  test('FR-12: список запрашивается по дате в строке запроса', async () => {
    const sent = capture(() => HttpResponse.json([booking]));
    await expect(listBookings('2026-03-11')).resolves.toEqual([booking]);
    expect(sent).toEqual({
      method: 'GET',
      url: 'http://localhost:3000/api/bookings?date=2026-03-11',
      body: '',
    });
  });

  test('FR-12: создание отправляет POST с телом брони', async () => {
    const sent = capture(() => HttpResponse.json(booking, { status: 201 }));
    await expect(createBooking(input)).resolves.toEqual(booking);
    expect(sent.method).toBe('POST');
    expect(sent.url).toBe('http://localhost:3000/api/bookings');
    expect(JSON.parse(sent.body)).toEqual(input);
  });

  test('FR-12: изменение отправляет PATCH только с переданными полями, id закодирован', async () => {
    const sent = capture(() => HttpResponse.json(booking));
    await expect(updateBooking('a/1 ?', { title: '' })).resolves.toEqual(booking);
    expect(sent.method).toBe('PATCH');
    expect(sent.url).toBe('http://localhost:3000/api/bookings/a%2F1%20%3F');
    expect(JSON.parse(sent.body)).toEqual({ title: '' });
  });

  test('FR-12: удаление отправляет DELETE и не разбирает пустой ответ 204', async () => {
    const sent = capture(() => new HttpResponse(null, { status: 204 }));
    await expect(deleteBooking('a1')).resolves.toBeUndefined();
    expect(sent).toEqual({
      method: 'DELETE',
      url: 'http://localhost:3000/api/bookings/a1',
      body: '',
    });
  });

  test.each(calls)('AC-20: %s уходит на внешний базовый адрес', async (method, call) => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com');
    const sent = capture(() =>
      method === 'DELETE'
        ? new HttpResponse(null, { status: 204 })
        : HttpResponse.json(method === 'GET' ? [booking] : booking),
    );
    await call();
    expect(sent.method).toBe(method);
    expect(sent.url).toMatch(/^https:\/\/api\.example\.com\/api\/bookings/);
  });
});

describe('ошибки', () => {
  test.each(calls)('FR-11: %s сохраняет status, code и message сервера', async (_method, call) => {
    capture(() =>
      HttpResponse.json({ code: 'CONFLICT', message: 'Время занято' }, { status: 409 }),
    );
    await expect(failure(call())).resolves.toMatchObject({
      status: 409,
      code: 'CONFLICT',
      message: 'Время занято',
    });
  });

  test.each([
    ['не JSON', () => new HttpResponse('<html>Bad gateway</html>', { status: 502 })],
    ['пустое тело', () => new HttpResponse(null, { status: 502 })],
    ['чужой JSON', () => HttpResponse.json({ error: 'oops' }, { status: 502 })],
    ['неизвестный code', () => HttpResponse.json({ code: 'X', message: 'y' }, { status: 502 })],
    ['null', () => HttpResponse.json(null, { status: 502 })],
  ])('AC-15: ответ с ошибкой (%s) даёт status ответа без code', async (_name, respond) => {
    capture(respond);
    const error = await failure(listBookings('2026-03-11'));
    expect(error.status).toBe(502);
    expect(error.code).toBeUndefined();
  });

  test('AC-15: успешный статус с телом не в JSON считается сбоем', async () => {
    capture(() => new HttpResponse('<html></html>'));
    const error = await failure(listBookings('2026-03-11'));
    expect(error.status).toBe(0);
    expect(error.code).toBeUndefined();
  });

  test.each(['{}', 'null', '"ab"', '{"items":[]}'])(
    'FR-3: список с телом %s вместо массива считается сбоем',
    async (body) => {
      capture(() => new HttpResponse(body, { headers: { 'Content-Type': 'application/json' } }));
      const error = await failure(listBookings('2026-03-11'));
      expect(error.status).toBe(0);
      expect(error.code).toBeUndefined();
    },
  );

  test('FR-3: пустой массив остаётся успешным ответом', async () => {
    capture(() => HttpResponse.json([]));
    await expect(listBookings('2026-03-11')).resolves.toEqual([]);
  });

  test.each(calls)('AC-15: %s при обрыве сети даёт status 0', async (_method, call) => {
    capture(() => HttpResponse.error());
    const error = await failure(call());
    expect(error.status).toBe(0);
    expect(error.code).toBeUndefined();
  });

  test.each(calls)('AC-15: %s прерывается по таймауту 10 секунд', async (_method, call) => {
    const timeout = shortenTimeout();
    server.use(
      http.all('*', async () => {
        await delay(300);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const error = await failure(call());
    expect(timeout).toHaveBeenCalledWith(10_000);
    expect(error.status).toBe(0);
    expect(error.code).toBeUndefined();
  });

  test.each([200, 500])('AC-15: таймаут во время чтения тела (статус %i)', async (status) => {
    // Заголовки приходят, а чтение тела обрывается. Заглушка MSW сама поток по сигналу не прерывает.
    capture(() => {
      const body = new ReadableStream({
        pull(controller) {
          controller.error(new DOMException('timeout', 'TimeoutError'));
        },
      });
      return new HttpResponse(body, { status });
    });
    const error = await failure(listBookings('2026-03-11'));
    expect(error.status).toBe(0);
    expect(error.code).toBeUndefined();
  });
});
