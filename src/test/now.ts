import { vi } from 'vitest';

/** Подменяет только Date, таймеры остаются настоящими. Формат: '2026-03-10T10:05' по местному времени. */
export function setNow(localDateTime: string) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(localDateTime) });
}
