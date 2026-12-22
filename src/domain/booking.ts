import { END_OPTIONS, START_OPTIONS, toMinutes, withTime } from './time';
import type { Now } from './time';

export type Booking = {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:mm */
  start: string;
  /** HH:mm */
  end: string;
  title?: string;
};

export type BookingRule =
  | 'NOT_EDITABLE' // BR-8
  | 'IN_PAST' // BR-6
  | 'OUTSIDE_WORKDAY' // BR-1
  | 'START_NOT_BEFORE_END' // BR-2
  | 'TOO_SHORT' // BR-3
  | 'TOO_LONG' // BR-4
  | 'OVERLAP'; // BR-5, BR-7

export type BookingStatus = 'upcoming' | 'ongoing' | 'finished';

export type CreationBlock = 'DATE_IN_PAST' | 'NO_START_LEFT' | 'NO_FREE_TIME';

export const RULE_MESSAGES: Record<BookingRule, string> = {
  NOT_EDITABLE: 'Эту бронь нельзя изменить: она уже началась или завершилась.',
  IN_PAST: 'Нельзя забронировать время в прошлом.',
  OUTSIDE_WORKDAY: 'Бронировать можно только с 09:00 до 18:00.',
  START_NOT_BEFORE_END: 'Начало должно быть раньше окончания.',
  TOO_SHORT: 'Минимальная длительность брони — 30 минут.',
  TOO_LONG: 'Максимальная длительность брони — 2 часа.',
  OVERLAP: 'Это время уже занято другой бронью.',
};

type Slot = Pick<Booking, 'date' | 'start' | 'end'>;

const WORKDAY_START = '09:00';
const WORKDAY_END = '18:00';
const LAST_START = '17:30'; // позже не уместить минимальные 30 минут

// Строки YYYY-MM-DD и HH:mm с ведущими нулями сравниваются как время.
export function getBookingStatus(booking: Slot, now: Now): BookingStatus {
  const current = `${now.date} ${now.time}`;
  if (`${booking.date} ${booking.end}` <= current) return 'finished';
  if (`${booking.date} ${booking.start}` <= current) return 'ongoing';
  return 'upcoming';
}

export function validateBooking({
  candidate,
  bookings,
  now,
  current,
}: {
  candidate: Slot;
  bookings: Booking[];
  now: Now;
  current?: Booking;
}): BookingRule | null {
  const { date, start, end } = candidate;

  if (current && getBookingStatus(current, now) !== 'upcoming') return 'NOT_EDITABLE';
  if (`${date} ${start}` < `${now.date} ${now.time}`) return 'IN_PAST';
  if (start < WORKDAY_START || end > WORKDAY_END) return 'OUTSIDE_WORKDAY';
  if (start >= end) return 'START_NOT_BEFORE_END';

  const duration = toMinutes(end) - toMinutes(start);
  if (duration < 30) return 'TOO_SHORT';
  if (duration > 120) return 'TOO_LONG';

  const overlaps = bookings.some(
    (other) =>
      other.id !== current?.id && other.date === date && start < other.end && other.start < end,
  );
  return overlaps ? 'OVERLAP' : null;
}

/** Окончания, с которыми бронь от этого начала не нарушит ни одного правила. */
export function getEndOptions({
  date,
  start,
  bookings,
  now,
  current,
}: {
  date: string;
  start: string;
  bookings: Booking[];
  now: Now;
  current?: Booking;
}): string[] {
  return withTime(END_OPTIONS, current?.end).filter(
    (end) => validateBooking({ candidate: { date, start, end }, bookings, now, current }) === null,
  );
}

export function getCreationBlock(
  date: string,
  bookings: Booking[],
  now: Now,
): CreationBlock | null {
  if (date < now.date) return 'DATE_IN_PAST';
  if (date === now.date && now.time > LAST_START) return 'NO_START_LEFT';
  const full = START_OPTIONS.every(
    (start) => getEndOptions({ date, start, bookings, now }).length === 0,
  );
  return full ? 'NO_FREE_TIME' : null;
}
