import type { Booking } from '@/domain/booking';

export type BookingInput = Omit<Booking, 'id'>;
export type BookingPatch = Partial<Pick<Booking, 'start' | 'end' | 'title'>>;

export type ApiError = {
  code: 'NOT_FOUND' | 'VALIDATION_ERROR' | 'CONFLICT' | 'INTERNAL_ERROR';
  message: string;
};

export class ApiRequestError extends Error {
  /** HTTP-статус; 0 — ответа нет (обрыв сети, таймаут) или тело успешного ответа не разобрано. */
  status: number;
  code?: ApiError['code'];

  constructor(status: number, code?: ApiError['code'], message = 'Запрос не выполнен') {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
  }
}

const TIMEOUT_MS = 10_000;

const ERROR_CODES: readonly string[] = [
  'NOT_FOUND',
  'VALIDATION_ERROR',
  'CONFLICT',
  'INTERNAL_ERROR',
] satisfies ApiError['code'][];

function isApiError(body: unknown): body is ApiError {
  return (
    typeof body === 'object' &&
    body !== null &&
    'code' in body &&
    'message' in body &&
    typeof body.code === 'string' &&
    ERROR_CODES.includes(body.code) &&
    typeof body.message === 'string'
  );
}

async function toRequestError(response: Response) {
  const body: unknown = await response.json().catch((error: unknown) => {
    // Тело не в JSON. Таймаут и обрыв при чтении обрабатывает вызывающий код.
    if (error instanceof SyntaxError) return null;
    throw error;
  });
  return isApiError(body)
    ? new ApiRequestError(response.status, body.code, body.message)
    : new ApiRequestError(response.status);
}

async function request<T>(method: string, path: string, body?: object): Promise<T> {
  try {
    const response = await fetch(`${import.meta.env.VITE_API_BASE_URL ?? ''}${path}`, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(body && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
    if (!response.ok) throw await toRequestError(response);
    // У 204 тела нет.
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof ApiRequestError) throw error;
    throw new ApiRequestError(0);
  }
}

export async function listBookings(date: string): Promise<Booking[]> {
  const body = await request<unknown>('GET', `/api/bookings?date=${encodeURIComponent(date)}`);
  // Не массив уронил бы список при рендере: считаем это неразобранным телом.
  if (!Array.isArray(body)) throw new ApiRequestError(0);
  return body as Booking[];
}

export function createBooking(input: BookingInput) {
  return request<Booking>('POST', '/api/bookings', input);
}

export function updateBooking(id: string, patch: BookingPatch) {
  return request<Booking>('PATCH', `/api/bookings/${encodeURIComponent(id)}`, patch);
}

export function deleteBooking(id: string) {
  return request<void>('DELETE', `/api/bookings/${encodeURIComponent(id)}`);
}
