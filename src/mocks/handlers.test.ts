import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { Booking } from '@/domain/booking';
import { setNow } from '@/test/now';
import { server } from '@/test/server';
import { createHandlers, parseScenario, type DemoScenario } from './handlers';
import { loadBookings, saveBookings } from './storage';

const TODAY = '2026-03-10';
const TOMORROW = '2026-03-11';

const target: Booking = { id: 'target', date: TOMORROW, start: '10:00', end: '11:00', title: 'Планёрка' };
const other: Booking = { id: 'other', date: TOMORROW, start: '14:00', end: '15:00' };
const later: Booking = { id: 'later', date: TODAY, start: '15:00', end: '16:00' };
const ongoing: Booking = { id: 'ongoing', date: TODAY, start: '09:30', end: '10:30' };
const finished: Booking = { id: 'finished', date: '2026-03-09', start: '10:00', end: '11:00' };

beforeEach(() => {
  setNow('2026-03-10T10:05');
  saveBookings([target, other, later, ongoing, finished]);
});

function send(method: string, path: string, body?: unknown) {
  return fetch(path, {
    method,
    ...(body !== undefined && { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
}

const post = (body: unknown) => send('POST', '/api/bookings', body);
const patch = (id: string, body: unknown) => send('PATCH', `/api/bookings/${id}`, body);
const remove = (id: string) => send('DELETE', `/api/bookings/${id}`);
const slot = (start: string, end: string, date = TOMORROW) => ({ date, start, end });
const stored = (id: string) => loadBookings().find((booking) => booking.id === id);

/** Отклонённый запрос: статус, code, понятное сообщение и нетронутое хранилище. */
async function expectRejected(request: () => Promise<Response>, status: number, code: string) {
  const before = JSON.stringify(loadBookings());
  const response = await request();
  const body = (await response.json()) as { code: string; message: string };
  expect({ status: response.status, code: body.code }).toEqual({ status, code });
  expect(body.message).toMatch(/[а-яё]/i);
  expect(JSON.stringify(loadBookings())).toBe(before);
  return body.message;
}

describe('успешные запросы', () => {
  test('FR-12: GET возвращает брони только запрошенной даты', async () => {
    const response = await send('GET', `/api/bookings?date=${TOMORROW}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([target, other]);
  });

  test('AC-8: брони вплотную до и после занятого времени создаются', async () => {
    for (const [start, end] of [['11:00', '12:00'], ['09:00', '10:00']] as const) {
      const response = await post(slot(start, end));
      expect(response.status).toBe(201);
      const created = (await response.json()) as Booking;
      expect(created).toEqual({ id: expect.any(String), date: TOMORROW, start, end });
      expect(stored(created.id)).toEqual(created);
    }
  });

  test('ASM-4: название обрезается, пустое не сохраняется, чужие поля не попадают в бронь', async () => {
    const named = await post({ ...slot('12:00', '13:00'), title: '  Демо  ', id: 'target', extra: 1 });
    const created = (await named.json()) as Booking;
    expect(created).toEqual({ id: created.id, ...slot('12:00', '13:00'), title: 'Демо' });
    expect(created.id).not.toBe('target');

    const blank = await post({ ...slot('13:00', '14:00'), title: '   ' });
    expect(await blank.json()).not.toHaveProperty('title');
  });

  test('EC-13: бронь на субботу через год создаётся', async () => {
    expect((await post(slot('10:00', '11:00', '2027-03-13'))).status).toBe(201);
  });

  test('AC-17: б) частичный PATCH: end меняется, затем start 09:00 даёт 422 по BR-4', async () => {
    const first = await patch('target', { end: '11:30' });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ...target, end: '11:30' });

    await expectRejected(() => patch('target', { start: '09:00' }), 422, 'VALIDATION_ERROR');
  });

  test('AC-17: г) пересечение только с прежним временем той же брони — 200', async () => {
    const response = await patch('target', slot('10:30', '11:30'));
    expect(response.status).toBe(200);
    expect(stored('target')).toEqual({ ...target, start: '10:30', end: '11:30' });
  });

  test('FR-12: PATCH не меняет id и не принимает чужие поля; {} ничего не меняет', async () => {
    const extra = await patch('target', { id: 'hacked', extra: 1 });
    expect(extra.status).toBe(200);
    expect(await extra.json()).toEqual(target);

    const empty = await patch('target', {});
    expect(empty.status).toBe(200);
    expect(stored('target')).toEqual(target);
    expect(loadBookings()).toHaveLength(5);
  });

  test('ASM-4: PATCH с пустым title удаляет название, с пробелами по краям — обрезает', async () => {
    await patch('target', { title: '  Ретро ' });
    expect(stored('target')?.title).toBe('Ретро');
    const response = await patch('target', { title: ' ' });
    expect(await response.json()).not.toHaveProperty('title');
    expect(stored('target')).not.toHaveProperty('title');
  });

  test.each(['later', 'ongoing'])('BR-8: бронь «%s» можно удалить', async (id) => {
    const response = await remove(id);
    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
    expect(stored(id)).toBeUndefined();
  });
});

describe('AC-17: а) отклонённые запросы', () => {
  test.each([
    ['BR-1: раньше 09:00', slot('08:45', '09:45')],
    ['BR-1: позже 18:00', slot('17:30', '18:15')],
    ['BR-2: начало не раньше окончания', slot('12:00', '12:00')],
    ['BR-3: короче 30 минут', slot('12:00', '12:15')],
    ['BR-4: дольше 120 минут', slot('11:00', '13:15')],
    ['BR-6: сегодня раньше текущего времени', slot('10:00', '11:00', TODAY)],
    ['BR-6: прошедшая дата', slot('12:00', '13:00', '2026-03-09')],
  ])('AC-17: POST, %s', async (_name, body) => {
    await expectRejected(() => post(body), 422, 'VALIDATION_ERROR');
  });

  test.each([
    ['BR-1', 'target', { start: '08:45', end: '09:45' }],
    ['BR-2', 'target', { start: '11:00' }],
    ['BR-3', 'target', { end: '10:15' }],
    ['BR-4', 'target', { end: '12:15' }],
    ['BR-6', 'later', { start: '10:00', end: '11:00' }],
    ['BR-8 (идущая)', 'ongoing', { title: 'x' }],
    ['BR-8 (завершённая)', 'finished', { title: 'x' }],
    ['BR-9', 'target', { date: '2026-03-12' }],
  ])('AC-17: PATCH, %s', async (_rule, id, body) => {
    await expectRejected(() => patch(id, body), 422, 'VALIDATION_ERROR');
  });

  test('EC-6: а) PATCH предстоящей сегодняшней брони со start в прошлом — 422', async () => {
    await expectRejected(() => patch('later', { start: '10:00' }), 422, 'VALIDATION_ERROR');
  });

  test('BR-9: та же дата в PATCH допустима', async () => {
    expect((await patch('target', { date: TOMORROW })).status).toBe(200);
  });

  test('AC-17: BR-5, POST на занятое время — 409', async () => {
    await expectRejected(() => post(slot('10:30', '11:30')), 409, 'CONFLICT');
  });

  test('AC-17: BR-5, PATCH на занятое время — 409', async () => {
    await expectRejected(() => patch('target', slot('14:30', '15:30')), 409, 'CONFLICT');
  });

  test('AC-17: BR-8, DELETE завершённой брони — 422 с текстом про удаление', async () => {
    const message = await expectRejected(() => remove('finished'), 422, 'VALIDATION_ERROR');
    expect(message).toMatch(/удалить/);
  });

  test.each([
    ['PATCH', { end: '12:00' }],
    ['PATCH', 'не JSON'],
    ['DELETE', undefined],
  ])('AC-17: в) %s с неизвестным id — 404 (тело %j)', async (method, body) => {
    await expectRejected(() => send(method, '/api/bookings/nope', body), 404, 'NOT_FOUND');
  });

  test('FR-12: 422 проверяется раньше 409', async () => {
    await expectRejected(() => post(slot('10:00', '12:15')), 422, 'VALIDATION_ERROR');
    await expectRejected(
      () => patch('target', { date: TODAY, start: '14:00', end: '15:00' }),
      422,
      'VALIDATION_ERROR',
    );
  });

  test.each([
    ['битый JSON', '{'],
    ['массив', []],
    ['null', 'null'],
    ['нет date', { start: '12:00', end: '13:00' }],
    ['нет start', { date: TOMORROW, end: '13:00' }],
    ['нет end', { date: TOMORROW, start: '12:00' }],
    ['число вместо времени', { date: TOMORROW, start: 12, end: '13:00' }],
    ['время 24:00', slot('12:00', '24:00')],
    ['время 9:00', slot('9:00', '10:00')],
    ['минуты 60', slot('11:60', '13:00')],
    ['дата 2027-02-30', slot('12:00', '13:00', '2027-02-30')],
    ['дата не по формату', slot('12:00', '13:00', '11.03.2026')],
    ['title не строка', { ...slot('12:00', '13:00'), title: 5 }],
  ])('FR-12: POST с неверным форматом (%s) — 422', async (_name, body) => {
    await expectRejected(() => post(body), 422, 'VALIDATION_ERROR');
  });

  test.each([
    ['битый JSON', '{'],
    ['не объект', '"x"'],
    ['start null', { start: null }],
    ['end не HH:mm', { end: '11.30' }],
    ['title null', { title: null }],
    ['date не строка', { date: 1 }],
  ])('FR-12: PATCH с неверным форматом (%s) — 422', async (_name, body) => {
    await expectRejected(() => patch('target', body), 422, 'VALIDATION_ERROR');
  });

  test.each(['', '?date=', '?date=2026-02-30', '?date=tomorrow'])(
    'FR-12: GET с неверной датой «%s» — 422',
    async (query) => {
      await expectRejected(() => send('GET', `/api/bookings${query}`), 422, 'VALIDATION_ERROR');
    },
  );

  test('FR-12: непредвиденный сбой — 500 INTERNAL_ERROR', async () => {
    localStorage.setItem('meeting-room-bookings', '{испорчено');
    const response = await send('GET', `/api/bookings?date=${TOMORROW}`);
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: 'INTERNAL_ERROR' });
  });
});

describe('хранилище', () => {
  test('AC-18: при первом запуске есть бронь на вчера и две соприкасающиеся на завтра', () => {
    localStorage.clear();
    const [yesterday, first, second, ...rest] = loadBookings();
    expect(rest).toEqual([]);
    expect(yesterday?.date).toBe('2026-03-09');
    expect([first?.date, second?.date]).toEqual([TOMORROW, TOMORROW]);
    expect(first?.end).toBe(second?.start);
    // Повторное чтение не создаёт новые данные.
    expect(loadBookings()).toEqual([yesterday, first, second]);
  });

  test('AC-18: созданная бронь остаётся после «перезагрузки»', async () => {
    localStorage.clear();
    const created = (await (await post(slot('15:00', '16:00'))).json()) as Booking;

    server.resetHandlers(...createHandlers());
    const response = await send('GET', `/api/bookings?date=${TOMORROW}`);
    expect(await response.json()).toContainEqual(created);
  });

  test('FR-13: после удаления всех броней начальные данные не возвращаются', async () => {
    saveBookings([target]);
    await remove('target');
    expect(loadBookings()).toEqual([]);
  });

  test('FR-13: ответ приходит не раньше заданной задержки', async () => {
    server.use(...createHandlers({ delayMs: 60 }));
    const startedAt = performance.now();
    await send('GET', `/api/bookings?date=${TOMORROW}`);
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(60);
  });

  test('FR-13: задержка выдерживается, даже если таймер сработал раньше', async () => {
    const original = globalThis.setTimeout;
    const early = (callback: () => void, ms = 0) => original(callback, Math.max(ms - 10, 0));
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(early as unknown as typeof setTimeout);
    server.use(...createHandlers({ delayMs: 60 }));
    const startedAt = performance.now();
    await send('GET', `/api/bookings?date=${TOMORROW}`);
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(60);
  });
});

describe('AC-19: демо-сценарии', () => {
  const demo = (scenario: DemoScenario) => server.use(...createHandlers({ scenario }));
  const list = () => send('GET', `/api/bookings?date=${TOMORROW}`);
  const free = slot('12:00', '13:00');

  function expectNoOverlaps() {
    const bookings = loadBookings();
    for (const a of bookings) {
      for (const b of bookings) {
        if (a.id >= b.id || a.date !== b.date) continue;
        expect(a.start < b.end && b.start < a.end).toBe(false);
      }
    }
  }

  async function expectInternalError(response: Response) {
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: 'INTERNAL_ERROR' });
  }

  test('AC-19: conflict — чужая бронь занимает время, первое создание получает 409', async () => {
    demo('conflict');
    const first = await post(free);
    expect(first.status).toBe(409);
    expect(await first.json()).toMatchObject({ code: 'CONFLICT' });
    const added = loadBookings().filter((booking) => booking.start === '12:00');
    expect(added).toEqual([{ id: expect.any(String), ...free, title: 'Чужая бронь' }]);
    expect(await (await list()).json()).toContainEqual(added[0]);

    // Повтор отклоняется уже из-за настоящей брони, другое время свободно.
    await expectRejected(() => post(free), 409, 'CONFLICT');
    expect((await post(slot('16:00', '17:00'))).status).toBe(201);
    expectNoOverlaps();
  });

  test('AC-19: conflict не расходуется на неуспешные и другие запросы', async () => {
    demo('conflict');
    await expectRejected(() => post(slot('12:00', '12:15')), 422, 'VALIDATION_ERROR');
    await expectRejected(() => post('{'), 422, 'VALIDATION_ERROR');
    await expectRejected(() => post(slot('10:30', '11:30')), 409, 'CONFLICT');
    expect((await patch('target', { end: '11:30' })).status).toBe(200);
    expect((await post(free)).status).toBe(409);
    expect((await post(slot('16:00', '17:00'))).status).toBe(201);
    expectNoOverlaps();
  });

  test('AC-19: load-error — только первая загрузка списка получает 500', async () => {
    demo('load-error');
    expect((await post(free)).status).toBe(201);
    await expectInternalError(await list());
    const retry = await list();
    expect(retry.status).toBe(200);
    expect(await retry.json()).toHaveLength(3);
    expect((await list()).status).toBe(200);
  });

  test.each([
    ['создание', () => post(free), 201],
    ['изменение', () => patch('target', { end: '11:30' }), 200],
    ['удаление', () => remove('target'), 204],
  ])('AC-19: save-error — первое %s получает 500, повтор успешен', async (_name, request, ok) => {
    demo('save-error');
    expect((await list()).status).toBe(200);
    const before = JSON.stringify(loadBookings());
    await expectInternalError(await request());
    expect(JSON.stringify(loadBookings())).toBe(before);
    expect((await request()).status).toBe(ok);
  });

  test('AC-19: save-error срабатывает один раз на все виды изменений', async () => {
    demo('save-error');
    await expectInternalError(await remove('target'));
    expect((await post(free)).status).toBe(201);
    expect((await patch('target', { end: '11:30' })).status).toBe(200);
  });

  test.each([
    ['?demo=conflict', 'conflict'],
    ['?demo=load-error', 'load-error'],
    ['?x=1&demo=save-error', 'save-error'],
    ['?demo=unknown', null],
    ['?demo=', null],
    ['', null],
  ])('FR-14: сценарий из строки запроса «%s»', (search, expected) => {
    expect(parseScenario(search)).toBe(expected);
  });
});
