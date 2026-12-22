import type { Booking } from '@/domain/booking';
import { toDateString } from '@/domain/time';

const STORAGE_KEY = 'meeting-room-bookings';

// Начальные даты считаются от текущей локальной даты (ASM-1).
function initialBookings(today: Date): Booking[] {
  const day = (offset: number) =>
    toDateString(new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset));

  return [
    { id: 'seed-1', date: day(-1), start: '10:00', end: '11:00', title: 'Ретроспектива' },
    { id: 'seed-2', date: day(1), start: '10:00', end: '11:00', title: 'Планёрка' },
    { id: 'seed-3', date: day(1), start: '11:00', end: '12:00', title: 'Демо заказчику' },
  ];
}

export function loadBookings(): Booking[] {
  const raw = localStorage.getItem(STORAGE_KEY);
  // Пустой массив — это сохранённые данные, а не первый запуск.
  if (raw !== null) return JSON.parse(raw) as Booking[];

  const bookings = initialBookings(new Date());
  saveBookings(bookings);
  return bookings;
}

export function saveBookings(bookings: Booking[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(bookings));
}
