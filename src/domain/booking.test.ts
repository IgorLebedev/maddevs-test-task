import { describe, expect, test } from 'vitest';
import {
  RULE_MESSAGES,
  getBookingStatus,
  getCreationBlock,
  getEndOptions,
  validateBooking,
} from './booking';
import type { Booking } from './booking';

const now = { date: '2026-03-10', time: '10:05' };
const today = '2026-03-10';
const tomorrow = '2026-03-11';

function booking(id: string, start: string, end: string, date = tomorrow): Booking {
  return { id, date, start, end };
}

function check(
  start: string,
  end: string,
  options: { date?: string; bookings?: Booking[]; current?: Booking; time?: string } = {},
) {
  const { date = tomorrow, bookings = [], current, time = now.time } = options;
  return validateBooking({
    candidate: { date, start, end },
    bookings,
    now: { date: today, time },
    current,
  });
}

describe('BR-1: рабочий день', () => {
  test('BR-1: начало раньше 09:00 нарушает правило', () => {
    expect(check('08:45', '09:30')).toBe('OUTSIDE_WORKDAY');
  });

  test('BR-1: окончание позже 18:00 нарушает правило', () => {
    expect(check('17:30', '18:15')).toBe('OUTSIDE_WORKDAY');
  });

  test('EC-1: 09:00–09:30 и 17:30–18:00 допустимы', () => {
    expect(check('09:00', '09:30')).toBeNull();
    expect(check('17:30', '18:00')).toBeNull();
  });
});

describe('BR-2…BR-4: длительность', () => {
  test('AC-7 а: окончание раньше начала', () => {
    expect(check('11:00', '10:00')).toBe('START_NOT_BEFORE_END');
  });

  test('BR-2: начало равно окончанию', () => {
    expect(check('11:00', '11:00')).toBe('START_NOT_BEFORE_END');
  });

  test('BR-2: начало на минуту раньше окончания проходит правило и попадает под BR-3', () => {
    expect(check('11:00', '11:01')).toBe('TOO_SHORT');
  });

  test('AC-7 б: 15 минут меньше минимума', () => {
    expect(check('10:00', '10:15')).toBe('TOO_SHORT');
  });

  test('BR-3: 29 минут мало, ровно 30 минут допустимо', () => {
    expect(check('10:00', '10:29')).toBe('TOO_SHORT');
    expect(check('10:00', '10:30')).toBeNull();
  });

  test('AC-7 в: 2 часа 15 минут больше максимума', () => {
    expect(check('10:00', '12:15')).toBe('TOO_LONG');
  });

  test('BR-4: 121 минута много', () => {
    expect(check('10:00', '12:01')).toBe('TOO_LONG');
  });

  test('EC-1: 10:00–12:00, ровно 120 минут, допустимо', () => {
    expect(check('10:00', '12:00')).toBeNull();
  });
});

describe('BR-5: пересечения', () => {
  const busy = [booking('a', '14:00', '15:00')];

  test('AC-7 г: частичное пересечение с занятым временем', () => {
    expect(check('14:30', '15:30', { bookings: busy })).toBe('OVERLAP');
    expect(check('13:30', '14:15', { bookings: busy })).toBe('OVERLAP');
  });

  test('AC-8: касание границ не конфликт', () => {
    const bookings = [booking('a', '10:00', '11:00')];
    expect(check('11:00', '12:00', { bookings })).toBeNull();
    expect(check('09:00', '10:00', { bookings })).toBeNull();
  });

  test('EC-2: новая бронь внутри существующей', () => {
    expect(check('14:15', '14:45', { bookings: busy })).toBe('OVERLAP');
  });

  test('EC-2: новая бронь охватывает существующую', () => {
    expect(check('13:30', '15:30', { bookings: busy })).toBe('OVERLAP');
  });

  test('EC-2: новая бронь совпадает с существующей', () => {
    expect(check('14:00', '15:00', { bookings: busy })).toBe('OVERLAP');
  });

  test('BR-5: брони другой даты не конфликтуют', () => {
    expect(check('14:00', '15:00', { date: '2026-03-12', bookings: busy })).toBeNull();
  });
});

describe('BR-6: прошедшее время', () => {
  test('BR-6: прошедшая дата', () => {
    expect(check('11:00', '12:00', { date: '2026-03-09' })).toBe('IN_PAST');
  });

  test('BR-6: сегодня начало на минуту раньше текущего', () => {
    expect(check('10:04', '11:00', { date: today })).toBe('IN_PAST');
  });

  test('BR-6: начало, равное текущей минуте, допустимо', () => {
    expect(check('10:05', '11:00', { date: today })).toBeNull();
  });

  test('BR-6: будущая дата допускает время раньше текущего', () => {
    expect(check('09:00', '10:00')).toBeNull();
  });

  test('EC-6 а: изменение сегодняшней предстоящей брони на прошедшее начало', () => {
    const current = booking('a', '15:00', '16:00', today);
    expect(check('09:30', '10:30', { date: today, current, bookings: [current] })).toBe('IN_PAST');
  });

  test('EC-6 б: выбрано 10:15–11:00, а сохранение нажато в 10:16', () => {
    const current = booking('a', '15:00', '16:00', today);
    const options = { date: today, current, bookings: [current] };
    expect(check('10:15', '11:00', { ...options, time: '10:16' })).toBe('IN_PAST');
    expect(check('10:15', '11:00', { ...options, time: '10:15' })).toBeNull();
  });
});

describe('BR-7 и BR-8: редактирование', () => {
  const current = booking('a', '10:00', '11:00');

  test('BR-7: бронь не сравнивается сама с собой', () => {
    expect(check('10:30', '11:30', { current, bookings: [current] })).toBeNull();
  });

  test('AC-10: изменённая бронь пересекает другую', () => {
    const bookings = [current, booking('b', '12:00', '13:00')];
    expect(check('11:30', '12:30', { current, bookings })).toBe('OVERLAP');
  });

  test('BR-8: идущую бронь изменить нельзя, даже на будущее время', () => {
    const ongoing = booking('a', '10:00', '11:00', today);
    expect(check('12:00', '13:00', { current: ongoing })).toBe('NOT_EDITABLE');
  });

  test('BR-8: бронь, начинающуюся в текущую минуту, изменить нельзя', () => {
    const started = booking('a', '10:05', '11:00', today);
    expect(check('12:00', '13:00', { current: started })).toBe('NOT_EDITABLE');
  });

  test('BR-8: завершённую бронь изменить нельзя', () => {
    const finished = booking('a', '10:00', '11:00', '2026-03-09');
    expect(check('12:00', '13:00', { current: finished })).toBe('NOT_EDITABLE');
  });

  test('BR-8: бронь, начинающуюся через минуту, изменить можно', () => {
    const next = booking('a', '10:06', '11:00', today);
    expect(check('12:00', '13:00', { date: today, current: next })).toBeNull();
  });
});

describe('U-9: порядок при нескольких нарушениях', () => {
  const busy = [booking('b', '07:00', '23:00'), booking('p', '07:00', '23:00', '2026-03-09')];
  const past = '2026-03-09';

  test('BR-8 раньше BR-6', () => {
    const current = booking('a', '10:00', '11:00', past);
    expect(check('08:00', '07:00', { date: past, bookings: busy, current })).toBe('NOT_EDITABLE');
  });

  test('BR-6 раньше BR-1', () => {
    expect(check('08:00', '07:00', { date: past, bookings: busy })).toBe('IN_PAST');
  });

  test('BR-1 раньше BR-2', () => {
    expect(check('08:00', '07:00', { bookings: busy })).toBe('OUTSIDE_WORKDAY');
  });

  test('BR-1 раньше BR-4 и BR-5', () => {
    expect(check('08:00', '12:00', { bookings: busy })).toBe('OUTSIDE_WORKDAY');
  });

  test('BR-2 раньше BR-5', () => {
    expect(check('12:00', '11:00', { bookings: busy })).toBe('START_NOT_BEFORE_END');
  });

  test('BR-3 раньше BR-5', () => {
    expect(check('12:00', '12:15', { bookings: busy })).toBe('TOO_SHORT');
  });

  test('BR-4 раньше BR-5', () => {
    expect(check('12:00', '15:00', { bookings: busy })).toBe('TOO_LONG');
  });
});

describe('BR-8: статусы', () => {
  const status = (start: string, end: string, date = today) =>
    getBookingStatus({ date, start, end }, now);

  test('AC-11: завершённая, идущая и предстоящая брони сегодня', () => {
    expect(status('09:00', '10:00')).toBe('finished');
    expect(status('10:00', '11:00')).toBe('ongoing');
    expect(status('11:00', '12:00')).toBe('upcoming');
  });

  test('BR-8: границы статусов по текущей минуте', () => {
    expect(status('09:00', '10:05')).toBe('finished');
    expect(status('09:00', '10:06')).toBe('ongoing');
    expect(status('10:05', '11:00')).toBe('ongoing');
    expect(status('10:06', '11:00')).toBe('upcoming');
  });

  test('BR-8: прошедшая и будущая даты', () => {
    expect(status('17:00', '18:00', '2026-03-09')).toBe('finished');
    expect(status('09:00', '10:00', tomorrow)).toBe('upcoming');
  });
});

describe('FR-5: доступность создания', () => {
  const block = (date: string, time: string) => getCreationBlock(date, [], { date: today, time });

  test('EC-3: сегодня в 17:30 создание доступно', () => {
    expect(block(today, '17:30')).toBeNull();
  });

  test('EC-3: сегодня в 17:31 не осталось допустимого начала', () => {
    expect(block(today, '17:31')).toBe('NO_START_LEFT');
  });

  test('FR-5: прошедшая дата', () => {
    expect(block('2026-03-09', '10:05')).toBe('DATE_IN_PAST');
  });

  test('FR-5: будущая дата доступна и поздно вечером', () => {
    expect(block(tomorrow, '23:59')).toBeNull();
  });
});

describe('FR-4: доступные окончания', () => {
  const booking = (id: string, start: string, end: string) => ({ id, date: tomorrow, start, end });

  test('EC-7: окончание брони, не кратное шагу, доступно, пока подходит к началу', () => {
    const current = booking('a', '10:10', '10:40');
    const ends = (start: string) =>
      getEndOptions({ date: tomorrow, start, bookings: [current], now, current });

    expect(ends('10:10').slice(0, 3)).toEqual(['10:40', '10:45', '11:00']);
    expect(ends('10:15')[0]).toBe('10:45');
  });

  test('BR-5: бронь на другую дату не ограничивает окончание', () => {
    const bookings = [{ ...booking('a', '10:30', '11:30'), date: '2026-03-12' }];
    const ends = getEndOptions({ date: tomorrow, start: '10:00', bookings, now });

    expect(ends.at(-1)).toBe('12:00');
  });

  test('BR-6: от прошедшего начала окончаний нет, от текущей минуты есть', () => {
    const ends = (time: string) =>
      getEndOptions({ date: today, start: '10:15', bookings: [], now: { date: today, time } });

    expect(ends('10:15')).toHaveLength(7);
    expect(ends('10:16')).toEqual([]);
  });

  test('BR-8: у начавшейся брони окончаний нет', () => {
    const current = { ...booking('a', '10:00', '11:00'), date: today };

    expect(
      getEndOptions({ date: today, start: '12:00', bookings: [current], now, current }),
    ).toEqual([]);
  });
});

describe('FR-5, EC-16: на дату не осталось свободного времени', () => {
  const block = (date: string, bookings: Booking[], time = '10:05') =>
    getCreationBlock(date, bookings, { date: today, time });
  /** Брони, закрывающие всё с 09:00 до 18:00, кроме заданных промежутков. */
  const busyExcept = (date: string, ...gaps: [string, string][]) => {
    const edges = ['09:00', ...gaps.flat(), '18:00'];
    const result: Booking[] = [];
    for (let i = 0; i < edges.length; i += 2) {
      const [start = '', end = ''] = edges.slice(i, i + 2);
      if (start < end) result.push(booking(start, start, end, date));
    }
    return result;
  };

  test('EC-16: сегодня занято целиком', () => {
    expect(block(today, busyExcept(today))).toBe('NO_FREE_TIME');
  });

  test('EC-16: будущая дата занята целиком', () => {
    expect(block(tomorrow, busyExcept(tomorrow))).toBe('NO_FREE_TIME');
  });

  test('EC-16: промежутки короче 30 минут не считаются', () => {
    const bookings = busyExcept(tomorrow, ['09:00', '09:15'], ['12:00', '12:15'], ['17:45', '18:00']);

    expect(block(tomorrow, bookings)).toBe('NO_FREE_TIME');
  });

  test('EC-16: сегодня свободно только прошедшее время', () => {
    const bookings = busyExcept(today, ['09:00', '10:00']);

    expect(block(today, bookings)).toBe('NO_FREE_TIME');
    expect(block(today, bookings, '09:00')).toBeNull();
  });

  test('FR-5: один свободный промежуток ровно 30 минут — создание доступно', () => {
    expect(block(tomorrow, busyExcept(tomorrow, ['12:00', '12:30']))).toBeNull();
  });

  test('FR-5: брони другой даты не влияют', () => {
    expect(block(tomorrow, busyExcept('2026-03-12'))).toBeNull();
  });

  test('FR-5: прошедшая дата и конец дня называются раньше занятости', () => {
    expect(block('2026-03-09', busyExcept('2026-03-09'))).toBe('DATE_IN_PAST');
    expect(block(today, busyExcept(today), '17:31')).toBe('NO_START_LEFT');
  });
});

describe('FR-8: тексты правил', () => {
  test('FR-8: у каждого правила свой непустой текст', () => {
    const messages = Object.values(RULE_MESSAGES);
    expect(messages).toHaveLength(7);
    expect(new Set(messages).size).toBe(7);
    expect(messages.every((message) => message.length > 0)).toBe(true);
  });
});
