import { delay, http, HttpResponse, type PathParams } from 'msw';
import type { ApiError } from '@/api/bookings';
import { getBookingStatus, RULE_MESSAGES, validateBooking, type Booking } from '@/domain/booking';
import { getNow, toDateString } from '@/domain/time';
import { loadBookings, saveBookings } from './storage';

class Failure {
  constructor(
    readonly status: number,
    readonly body: ApiError,
  ) {}
}

const notFound = () =>
  new Failure(404, { code: 'NOT_FOUND', message: 'Бронь не найдена. Возможно, её уже удалили.' });
const invalid = (message: string) => new Failure(422, { code: 'VALIDATION_ERROR', message });
const badFormat = () => invalid('Неверный формат даты, времени или названия.');

type Fields = Partial<Pick<Booking, 'date' | 'start' | 'end' | 'title'>>;

function isDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  // Несуществующая дата «переезжает» на другой день: 30 февраля → 2 марта.
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return toDateString(date) === value;
}

const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/** Проверяет формат присланных полей; неизвестные поля отбрасывает. */
function parseFields(text: string): Fields {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw invalid('Не удалось прочитать запрос.');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw badFormat();

  const source = body as Record<string, unknown>;
  const fields: Fields = {};
  for (const key of ['date', 'start', 'end', 'title'] as const) {
    const value = source[key];
    if (value === undefined) continue;
    if (typeof value !== 'string') throw badFormat();
    fields[key] = value;
  }
  const { date, start, end } = fields;
  if (date !== undefined && !isDate(date)) throw badFormat();
  if (start !== undefined && !isTime(start)) throw badFormat();
  if (end !== undefined && !isTime(end)) throw badFormat();
  return fields;
}

/** Проверяет BR-1…BR-8 для итоговой брони и приводит название к виду для хранения. */
function check({ title, ...booking }: Booking, bookings: Booking[], current?: Booking): Booking {
  const rule = validateBooking({
    candidate: booking,
    bookings,
    now: getNow(new Date()),
    current,
  });
  if (rule === 'OVERLAP') {
    throw new Failure(409, { code: 'CONFLICT', message: RULE_MESSAGES[rule] });
  }
  if (rule) throw invalid(RULE_MESSAGES[rule]);

  const trimmed = title?.trim();
  return trimmed ? { ...booking, title: trimmed } : booking;
}

function findBooking(bookings: Booking[], id: PathParams[string]) {
  const booking = bookings.find((item) => item.id === id);
  if (!booking) throw notFound();
  return booking;
}

export function createHandlers({ delayMs = 0 }: { delayMs?: number } = {}) {
  /** Задержка и единый формат ошибок для всех маршрутов. */
  const route =
    (resolve: (request: Request, params: PathParams) => Response | Promise<Response>) =>
    async ({ request, params }: { request: Request; params: PathParams }) => {
      await delay(delayMs);
      try {
        return await resolve(request, params);
      } catch (error) {
        const failure =
          error instanceof Failure
            ? error
            : new Failure(500, {
                code: 'INTERNAL_ERROR',
                message: 'Ошибка на сервере. Попробуйте ещё раз.',
              });
        return HttpResponse.json(failure.body, { status: failure.status });
      }
    };

  // Между loadBookings и saveBookings нет await, чтобы параллельные запросы не затирали друг друга.
  return [
    http.get(
      '*/api/bookings',
      route((request) => {
        const date = new URL(request.url).searchParams.get('date');
        if (date === null || !isDate(date)) throw invalid('Укажите существующую дату.');
        return HttpResponse.json(loadBookings().filter((booking) => booking.date === date));
      }),
    ),

    http.post(
      '*/api/bookings',
      route(async (request) => {
        const text = await request.text();
        const bookings = loadBookings();
        const { date, start, end, title } = parseFields(text);
        if (date === undefined || start === undefined || end === undefined) throw badFormat();

        const created = check(
          { id: crypto.randomUUID(), date, start, end, title },
          bookings,
        );
        saveBookings([...bookings, created]);
        return HttpResponse.json(created, { status: 201 });
      }),
    ),

    http.patch(
      '*/api/bookings/:id',
      route(async (request, params) => {
        const text = await request.text();
        const bookings = loadBookings();
        const existing = findBooking(bookings, params.id);
        const { date, ...changes } = parseFields(text);
        if (date !== undefined && date !== existing.date) {
          throw invalid('Дату брони изменить нельзя.');
        }

        const updated = check({ ...existing, ...changes }, bookings, existing);
        saveBookings(bookings.map((item) => (item === existing ? updated : item)));
        return HttpResponse.json(updated);
      }),
    ),

    http.delete(
      '*/api/bookings/:id',
      route((_request, params) => {
        const bookings = loadBookings();
        const existing = findBooking(bookings, params.id);
        if (getBookingStatus(existing, getNow(new Date())) === 'finished') {
          throw invalid('Эту бронь нельзя удалить: она уже завершилась.');
        }

        saveBookings(bookings.filter((item) => item !== existing));
        return new HttpResponse(null, { status: 204 });
      }),
    ),
  ];
}
