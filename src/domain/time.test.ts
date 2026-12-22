import { describe, expect, test } from 'vitest';
import { END_OPTIONS, START_OPTIONS, getNow, toDateString, toMinutes, toTime } from './time';

describe('перевод времени', () => {
  test('BR-1: HH:mm переводится в минуты от начала суток', () => {
    expect(toMinutes('00:00')).toBe(0);
    expect(toMinutes('09:05')).toBe(545);
    expect(toMinutes('18:00')).toBe(1080);
  });

  test('BR-1: минуты переводятся в HH:mm с ведущими нулями', () => {
    expect(toTime(0)).toBe('00:00');
    expect(toTime(545)).toBe('09:05');
    expect(toTime(1080)).toBe('18:00');
  });
});

describe('локальные дата и время', () => {
  test('ASM-1: дата около полуночи локальная, а не по UTC', () => {
    expect(toDateString(new Date(2026, 2, 10, 0, 30))).toBe('2026-03-10');
    expect(toDateString(new Date(2026, 2, 10, 23, 59))).toBe('2026-03-10');
  });

  test('ASM-1: getNow возвращает локальные дату и время с точностью до минуты', () => {
    expect(getNow(new Date(2026, 0, 5, 0, 7, 59))).toEqual({ date: '2026-01-05', time: '00:07' });
  });
});

describe('варианты времени', () => {
  test('FR-4: начало 09:00–17:30 с шагом 15 минут', () => {
    expect(START_OPTIONS).toHaveLength(35);
    expect(START_OPTIONS.slice(0, 3)).toEqual(['09:00', '09:15', '09:30']);
    expect(START_OPTIONS.at(-1)).toBe('17:30');
  });

  test('FR-4: окончание 09:30–18:00 с шагом 15 минут', () => {
    expect(END_OPTIONS).toHaveLength(35);
    expect(END_OPTIONS.slice(0, 3)).toEqual(['09:30', '09:45', '10:00']);
    expect(END_OPTIONS.at(-1)).toBe('18:00');
  });
});
