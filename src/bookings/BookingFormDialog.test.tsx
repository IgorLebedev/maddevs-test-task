import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { Booking } from '@/domain/booking';
import { loadBookings, saveBookings } from '@/mocks/storage';
import { setNow } from '@/test/now';
import { renderWithClient } from '@/test/render';
import { server } from '@/test/server';
import { BookingFormDialog } from './BookingFormDialog';
import { useBookings } from './queries';

const TODAY = '2026-03-10';
const TOMORROW = '2026-03-11';

let requests: Request[] = [];

beforeEach(() => {
  setNow('2026-03-10T10:05');
  requests = [];
  server.events.on('request:start', ({ request }) => {
    requests.push(request.clone());
  });
});

afterEach(() => server.events.removeAllListeners());

function booking(start: string, end: string, extra: Partial<Booking> = {}): Booking {
  return { id: start, date: TOMORROW, start, end, ...extra };
}

function open({
  date = TOMORROW,
  bookings = [],
  edit,
}: { date?: string; bookings?: Booking[]; edit?: Booking } = {}) {
  const all = edit ? [edit, ...bookings] : bookings;
  saveBookings(all);
  const onClose = vi.fn();
  const view = renderWithClient(
    <BookingFormDialog date={date} bookings={all} booking={edit} onClose={onClose} />,
  );
  return { ...view, onClose, user: userEvent.setup() };
}

const startSelect = () => screen.getByRole('combobox', { name: 'Начало' });
const endSelect = () => screen.getByRole('combobox', { name: 'Окончание' });
const titleInput = () => screen.getByRole('textbox', { name: /Название/ });
const saveButton = () => screen.getByRole('button', { name: 'Сохранить' });
const options = (select: HTMLElement) => Array.from((select as HTMLSelectElement).options);

async function choose(user: ReturnType<typeof userEvent.setup>, start: string, end: string) {
  await user.selectOptions(startSelect(), start);
  await user.selectOptions(endSelect(), end);
}

/** Даёт возможному запросу время дойти до MSW, прежде чем проверять, что его нет. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));

async function expectViolation(message: string) {
  expect(screen.getByRole('alert')).toHaveTextContent(message);
  for (const select of [startSelect(), endSelect()]) {
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select).toHaveAccessibleDescription(message);
  }
  await settle();
  expect(requests).toHaveLength(0);
}

/** Обработчик, который отвечает только после release(). */
function holdCreate() {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.post('*/api/bookings', async () => {
      await gate;
      return HttpResponse.json(booking('09:00', '09:30'), { status: 201 });
    }),
  );
  return () => release();
}

describe('открытие формы', () => {
  test('AC-4: сегодня первое доступное начало — 10:15', () => {
    open({ date: TODAY });

    expect(screen.getByRole('dialog', { name: 'Новая бронь' })).toHaveAccessibleDescription(
      /10 марта 2026/,
    );
    expect(options(startSelect()).find((option) => !option.disabled)?.value).toBe('10:15');
    expect(within(startSelect()).getByRole('option', { name: '10:00' })).toBeDisabled();
    expect(startSelect()).toHaveValue('10:15');
    expect(endSelect()).toHaveValue('10:45');
    expect(options(endSelect()).some((option) => option.disabled)).toBe(false);
  });

  test('AC-4: начало, равное текущей минуте, доступно', () => {
    setNow('2026-03-10T10:15');
    open({ date: TODAY });

    expect(options(startSelect()).find((option) => !option.disabled)?.value).toBe('10:15');
  });

  test('AC-4: завтра доступны все варианты 09:00–17:30', () => {
    open();

    const starts = options(startSelect());
    expect(starts).toHaveLength(35);
    expect(starts[0]?.value).toBe('09:00');
    expect(starts[34]?.value).toBe('17:30');
    expect(starts.some((option) => option.disabled)).toBe(false);
    expect(startSelect()).toHaveValue('09:00');
    expect(endSelect()).toHaveValue('09:30');
  });

  test('FR-4: по умолчанию выбран первый свободный интервал в 30 минут', () => {
    open({ bookings: [booking('09:00', '10:00'), booking('10:15', '11:00')] });

    expect(startSelect()).toHaveValue('11:00');
    expect(endSelect()).toHaveValue('11:30');
  });

  test('FR-4: если свободного интервала нет, выбрано первое допустимое начало', () => {
    open({ bookings: [booking('09:00', '18:00')] });

    expect(startSelect()).toHaveValue('09:00');
    expect(endSelect()).toHaveValue('09:30');
  });

  test('FR-4: сегодня без свободного интервала выбрано первое не прошедшее начало', () => {
    open({ date: TODAY, bookings: [booking('09:00', '18:00', { date: TODAY })] });

    expect(startSelect()).toHaveValue('10:15');
    expect(endSelect()).toHaveValue('10:45');
  });
});

describe('доступное время окончания', () => {
  const ends = () => options(endSelect()).map((option) => option.value);
  const isStartDisabled = (time: string) =>
    options(startSelect()).find((option) => option.value === time)?.disabled;

  test('AC-7 а–в: от 30 минут до 2 часов после начала', async () => {
    const { user } = open();

    await user.selectOptions(startSelect(), '11:00');

    expect(ends()).toEqual(['11:30', '11:45', '12:00', '12:15', '12:30', '12:45', '13:00']);
  });

  test('BR-1: не позже конца рабочего дня', async () => {
    const { user } = open();

    await user.selectOptions(startSelect(), '17:00');
    expect(ends()).toEqual(['17:30', '17:45', '18:00']);

    await user.selectOptions(startSelect(), '17:30');
    expect(ends()).toEqual(['18:00']);
  });

  test('AC-7 г: не заходит на следующую бронь, касание разрешено', async () => {
    const { user } = open({ bookings: [booking('14:00', '15:00')] });

    await user.selectOptions(startSelect(), '13:00');

    expect(ends()).toEqual(['13:30', '13:45', '14:00']);
  });

  test('AC-7 г: начало, от которого нет ни одного окончания, недоступно', () => {
    open({ bookings: [booking('14:00', '15:00')] });

    expect(isStartDisabled('13:30')).toBe(false);
    expect(isStartDisabled('13:45')).toBe(true);
    expect(isStartDisabled('14:00')).toBe(true);
    expect(isStartDisabled('14:45')).toBe(true);
    expect(isStartDisabled('15:00')).toBe(false);
  });

  test('AC-10, BR-7: при редактировании мешает чужая бронь, но не своя', async () => {
    const { user } = open({
      edit: booking('10:00', '11:00'),
      bookings: [booking('12:00', '13:00')],
    });

    expect(ends()).toEqual(['10:30', '10:45', '11:00', '11:15', '11:30', '11:45', '12:00']);
    await user.selectOptions(startSelect(), '10:30');
    expect(ends()).toEqual(['11:00', '11:15', '11:30', '11:45', '12:00']);
    expect(isStartDisabled('11:45')).toBe(true);
  });

  test('FR-4: подходящее окончание не меняется вместе с началом', async () => {
    const { user } = open();

    await choose(user, '10:00', '11:30');
    await user.selectOptions(startSelect(), '10:30');

    expect(endSelect()).toHaveValue('11:30');
  });

  test.each([
    ['вперёд', '14:00', '15:30'],
    ['назад', '09:00', '10:30'],
  ])('FR-4: начало сдвинуто %s — сохраняется длительность', async (_, start, end) => {
    const { user, onClose } = open();

    await choose(user, '12:00', '13:30');
    await user.selectOptions(startSelect(), start);
    expect(endSelect()).toHaveValue(end);
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(await requests[0]?.json()).toEqual({ date: TOMORROW, start, end });
  });

  test('FR-4: два часа не помещаются в конце дня — самая длинная доступная', async () => {
    const { user } = open();

    await choose(user, '09:00', '11:00');
    await user.selectOptions(startSelect(), '17:00');

    expect(endSelect()).toHaveValue('18:00');
  });

  test('FR-4: прежняя длительность меньше минимума — самое раннее окончание', async () => {
    const { user } = open({ edit: booking('10:00', '10:15') });

    await user.selectOptions(startSelect(), '11:00');

    expect(endSelect()).toHaveValue('11:30');
  });

  test.each([
    ['перед чужой бронью', '13:15', '14:00'],
    ['в конце дня', '17:30', '18:00'],
  ])('FR-4: прежняя длительность не помещается %s — ближайшее окончание', async (_, start, end) => {
    const { user } = open({ bookings: [booking('14:00', '15:00')] });

    await choose(user, '09:00', '10:30');
    await user.selectOptions(startSelect(), start);

    expect(endSelect()).toHaveValue(end);
  });
});

describe('проверка правил', () => {
  // Форма такие значения выбрать не даёт, но бронь с ними может прийти с сервера.
  test.each([
    ['а', '11:00', '10:00', 'Начало должно быть раньше окончания.'],
    ['б', '10:00', '10:15', 'Минимальная длительность брони — 30 минут.'],
    ['в', '10:00', '12:15', 'Максимальная длительность брони — 2 часа.'],
    ['г', '14:30', '15:30', 'Это время уже занято другой бронью.'],
  ])('AC-7 %s: сообщение, ввод сохранён, запроса нет', async (_, start, end, message) => {
    const { user, onClose } = open({
      edit: booking(start, end),
      bookings: [booking('14:00', '15:00')],
    });

    await user.type(titleInput(), 'Созвон');
    await user.click(saveButton());

    await expectViolation(message);
    expect(startSelect()).toHaveValue(start);
    expect(endSelect()).toHaveValue(end);
    expect(titleInput()).toHaveValue('Созвон');
    expect(onClose).not.toHaveBeenCalled();
  });

  test('BR-5: на полностью занятый день сохранить нельзя', async () => {
    const { user } = open({ bookings: [booking('09:00', '18:00')] });

    expect(options(startSelect()).every((option) => option.disabled)).toBe(true);
    await user.click(saveButton());

    await expectViolation('Это время уже занято другой бронью.');
  });

  test('FR-8: изменение времени убирает прежнее сообщение', async () => {
    const { user } = open({ edit: booking('10:00', '10:15') });

    await user.click(saveButton());
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await user.selectOptions(endSelect(), '12:00');

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(startSelect()).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('EC-4: выбранное начало прошло, пока форма открыта', async () => {
    const { user } = open({ date: TODAY });

    setNow('2026-03-10T10:16');
    await user.click(saveButton());

    await expectViolation('Нельзя забронировать время в прошлом.');
    expect(startSelect()).toHaveValue('10:15');
    expect(endSelect()).toHaveValue('10:45');
  });

  test('EC-4: наступила полночь, пока форма открыта', async () => {
    const { user } = open({ date: TODAY });

    setNow('2026-03-11T00:00');
    await user.click(saveButton());

    await expectViolation('Нельзя забронировать время в прошлом.');
    expect(startSelect()).toHaveValue('10:15');
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(/10 марта 2026/);
  });

  test('EC-5: бронь началась, пока открыта форма редактирования', async () => {
    const { user } = open({ date: TODAY, edit: booking('10:15', '11:00', { date: TODAY }) });

    await user.type(titleInput(), 'Созвон');
    setNow('2026-03-10T10:15');
    await user.click(saveButton());

    await expectViolation('Эту бронь нельзя изменить: она уже началась или завершилась.');
    expect(titleInput()).toHaveValue('Созвон');
  });

  test('EC-6 б: выбрано 10:15–11:00, сохранение нажато в 10:16', async () => {
    const { user } = open({ date: TODAY, edit: booking('15:00', '16:00', { date: TODAY }) });

    await choose(user, '10:15', '11:00');
    setNow('2026-03-10T10:16');
    await user.click(saveButton());

    await expectViolation('Нельзя забронировать время в прошлом.');
    expect(startSelect()).toHaveValue('10:15');
    expect(endSelect()).toHaveValue('11:00');
  });
});

describe('отправка', () => {
  test('FR-5: создание отправляет дату, время и название без пробелов по краям', async () => {
    const { user, onClose } = open();

    await choose(user, '10:00', '11:00');
    await user.type(titleInput(), '  Планёрка {Enter}');

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe('POST');
    expect(await requests[0]?.json()).toEqual({
      date: TOMORROW,
      start: '10:00',
      end: '11:00',
      title: 'Планёрка',
    });
  });

  test('EC-12: название из пробелов при создании не отправляется', async () => {
    const { user, onClose } = open();

    await user.type(titleInput(), '   ');
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(await requests[0]?.json()).toEqual({ date: TOMORROW, start: '09:00', end: '09:30' });
  });

  test('AC-9: форма заполнена прежними значениями, изменение сохранено', async () => {
    const { user, onClose } = open({ edit: booking('10:00', '11:00', { title: 'Демо' }) });

    expect(screen.getByRole('dialog', { name: 'Изменить бронь' })).toBeInTheDocument();
    expect(startSelect()).toHaveValue('10:00');
    expect(endSelect()).toHaveValue('11:00');
    expect(titleInput()).toHaveValue('Демо');

    await choose(user, '10:30', '11:30');
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(requests[0]?.method).toBe('PATCH');
    expect(new URL(requests[0]?.url ?? '').pathname).toBe('/api/bookings/10%3A00');
    expect(await requests[0]?.json()).toEqual({ start: '10:30', end: '11:30' });
  });

  test('FR-6: в PATCH уходит только изменённое название', async () => {
    const { user, onClose } = open({ edit: booking('10:00', '11:00', { title: 'Демо' }) });

    await user.clear(titleInput());
    await user.type(titleInput(), 'Ретро');
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(await requests[0]?.json()).toEqual({ title: 'Ретро' });
  });

  test("EC-12: название из пробелов при редактировании уходит как ''", async () => {
    const { user, onClose } = open({ edit: booking('10:00', '11:00', { title: 'Демо' }) });

    await user.clear(titleInput());
    await user.type(titleInput(), '   ');
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(await requests[0]?.json()).toEqual({ title: '' });
  });

  test('EC-7: время не кратно шагу, сохранение без изменений успешно', async () => {
    const { user, onClose } = open({ edit: booking('10:10', '10:40') });

    expect(startSelect()).toHaveValue('10:10');
    expect(endSelect()).toHaveValue('10:40');
    const starts = options(startSelect()).map((option) => option.value);
    expect(starts.slice(4, 7)).toEqual(['10:00', '10:10', '10:15']);

    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(await requests[0]?.json()).toEqual({});
  });
});

describe('во время запроса', () => {
  test('AC-13: двойное нажатие даёт один запрос, виден индикатор', async () => {
    const release = holdCreate();
    const { user, onClose } = open();

    await user.dblClick(saveButton());

    expect(screen.getByRole('button', { name: 'Сохранение…' })).toBeDisabled();
    await settle();
    expect(requests).toHaveLength(1);

    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  test('AC-13: два submit до перерисовки дают один запрос', async () => {
    const release = holdCreate();
    const { onClose } = open();
    const form = saveButton().closest('form');

    act(() => {
      form?.requestSubmit();
      form?.requestSubmit();
    });
    await settle();

    expect(requests).toHaveLength(1);
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  test('FR-9: после ошибки отправка снова возможна', async () => {
    server.use(
      http.post('*/api/bookings', () => new HttpResponse(null, { status: 500 }), { once: true }),
    );
    const { user, onClose } = open();

    await user.click(saveButton());
    await waitFor(() => expect(saveButton()).toBeEnabled());
    expect(onClose).not.toHaveBeenCalled();
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(requests).toHaveLength(2);
  });

  test('ASM-6: диалог нельзя закрыть, пока идёт запрос', async () => {
    const release = holdCreate();
    const { user, onClose } = open();

    await user.click(saveButton());
    await user.keyboard('{Escape}');
    await user.click(document.querySelector('[data-slot="dialog-overlay"]') as Element);

    expect(screen.getByRole('button', { name: 'Отмена' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Закрыть' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });
});

describe('закрытие без сохранения', () => {
  test.each([
    ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    [
      'клик вне диалога',
      (user: ReturnType<typeof userEvent.setup>) =>
        user.click(document.querySelector('[data-slot="dialog-overlay"]') as Element),
    ],
    [
      'крестик',
      (user: ReturnType<typeof userEvent.setup>) =>
        user.click(screen.getByRole('button', { name: 'Закрыть' })),
    ],
    [
      '«Отмена»',
      (user: ReturnType<typeof userEvent.setup>) =>
        user.click(screen.getByRole('button', { name: 'Отмена' })),
    ],
  ])('ASM-6: %s закрывает диалог без запроса', async (_, close) => {
    const { user, onClose } = open();

    await close(user);

    expect(onClose).toHaveBeenCalledOnce();
    await settle();
    expect(requests).toHaveLength(0);
  });

  test('NFR-3: после закрытия фокус возвращается на открывший элемент', async () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const { unmount } = open();
    expect(opener).not.toHaveFocus();

    unmount();

    await waitFor(() => expect(opener).toHaveFocus());
    opener.remove();
  });
});

const CONFLICT_TEXT = 'Это время уже занято. Выберите другое и сохраните ещё раз.';
const NOT_FOUND_TEXT = 'Этой брони больше нет: возможно, её уже удалили.';
const NETWORK_TEXT = 'Не удалось выполнить запрос. Проверьте соединение и попробуйте ещё раз.';

const methods = () => requests.map((request) => request.method);

/** Как на странице: список — активный query, поэтому виден его повторный запрос. */
function FormWithList({ edit, onClose }: { edit?: Booking; onClose: () => void }) {
  const { data } = useBookings(TOMORROW);
  return (
    data && <BookingFormDialog date={TOMORROW} bookings={data} booking={edit} onClose={onClose} />
  );
}

async function openWithList(edit?: Booking) {
  saveBookings(edit ? [edit] : []);
  const onClose = vi.fn();
  renderWithClient(<FormWithList edit={edit} onClose={onClose} />);
  await screen.findByRole('dialog');
  return { onClose, user: userEvent.setup() };
}

/** Один раз отвечает 409: пока форма была открыта, это время занял другой. */
function rivalTakes(method: 'post' | 'patch', path: string, rival: Booking) {
  server.use(
    http[method](
      path,
      () => {
        saveBookings([...loadBookings(), rival]);
        return HttpResponse.json({ code: 'CONFLICT', message: 'Занято' }, { status: 409 });
      },
      { once: true },
    ),
  );
}

async function expectConflict() {
  expect(await screen.findByRole('alert')).toHaveTextContent(CONFLICT_TEXT);
  for (const select of [startSelect(), endSelect()]) {
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select).toHaveAccessibleDescription(CONFLICT_TEXT);
  }
  expect(saveButton()).toBeEnabled();
}

describe('ошибки сервера', () => {
  test('AC-14: 409 при создании — сообщение, ввод на месте, список запрошен заново', async () => {
    rivalTakes('post', '*/api/bookings', booking('10:00', '11:00'));
    const { user, onClose } = await openWithList();

    await choose(user, '10:00', '11:00');
    await user.type(titleInput(), 'Созвон');
    await user.click(saveButton());

    await expectConflict();
    await waitFor(() => expect(methods()).toEqual(['GET', 'POST', 'GET']));
    await settle();
    expect(methods()).toEqual(['GET', 'POST', 'GET']);
    expect(startSelect()).toHaveValue('10:00');
    expect(endSelect()).toHaveValue('11:00');
    expect(titleInput()).toHaveValue('Созвон');
    expect(onClose).not.toHaveBeenCalled();
  });

  test('AC-14: после 409 занятое время недоступно, другое сохраняется', async () => {
    rivalTakes('post', '*/api/bookings', booking('10:00', '11:00'));
    const { user, onClose } = await openWithList();
    await choose(user, '10:00', '11:00');
    await user.click(saveButton());
    await expectConflict();

    await waitFor(() =>
      expect(within(startSelect()).getByRole('option', { name: '10:00' })).toBeDisabled(),
    );
    expect(options(endSelect()).map((option) => option.value)).toEqual(['11:00']);
    await user.selectOptions(startSelect(), '11:00');
    expect(endSelect()).toHaveValue('12:00');
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(loadBookings()).toMatchObject([
      { start: '10:00', end: '11:00' },
      { start: '11:00', end: '12:00' },
    ]);
  });

  test('AC-14: 409 при редактировании — сообщение, ввод на месте, список запрошен заново', async () => {
    rivalTakes('patch', '*/api/bookings/:id', booking('12:00', '13:00'));
    const { user, onClose } = await openWithList(booking('10:00', '11:00'));

    await choose(user, '12:00', '13:00');
    await user.click(saveButton());

    await expectConflict();
    await waitFor(() => expect(methods()).toEqual(['GET', 'PATCH', 'GET']));
    await settle();
    expect(methods()).toEqual(['GET', 'PATCH', 'GET']);
    expect(startSelect()).toHaveValue('12:00');
    expect(endSelect()).toHaveValue('13:00');
    expect(onClose).not.toHaveBeenCalled();
  });

  test('EC-10: после 409 те же значения можно отправить снова', async () => {
    server.use(
      http.post(
        '*/api/bookings',
        () => HttpResponse.json({ code: 'CONFLICT', message: 'Занято' }, { status: 409 }),
        { once: true },
      ),
    );
    const { user, onClose } = await openWithList();

    await user.click(saveButton());
    await expectConflict();
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(loadBookings()).toMatchObject([{ start: '09:00', end: '09:30' }]);
  });

  test('FR-10: правка времени убирает сообщение о 409', async () => {
    rivalTakes('post', '*/api/bookings', booking('09:00', '09:30'));
    const { user } = open();

    await user.click(saveButton());
    await screen.findByRole('alert');
    await user.selectOptions(endSelect(), '10:00');

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(endSelect()).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('FR-8: локальное правило заменяет прежнюю ошибку сервера', async () => {
    server.use(
      http.post('*/api/bookings', () => new HttpResponse(null, { status: 500 }), { once: true }),
    );
    const { user } = open({ date: TODAY });

    await user.click(saveButton());
    await screen.findByRole('alert');
    setNow('2026-03-10T10:16');
    await user.click(saveButton());

    await waitFor(() =>
      expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
        'Нельзя забронировать время в прошлом.',
      ]),
    );

    // Прежняя ошибка сервера не возвращается, когда время исправлено.
    await user.selectOptions(startSelect(), '10:30');
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  test('FR-9: во время повторного запроса прежняя ошибка не видна', async () => {
    server.use(
      http.post('*/api/bookings', () => new HttpResponse(null, { status: 500 }), { once: true }),
    );
    const { user, onClose } = open();
    await user.click(saveButton());
    await screen.findByRole('alert');
    const release = holdCreate();

    await user.click(saveButton());

    expect(await screen.findByRole('button', { name: 'Сохранение…' })).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    release();
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  test.each([
    [
      '422 с текстом сервера',
      () =>
        HttpResponse.json(
          { code: 'VALIDATION_ERROR', message: 'Дату брони изменить нельзя.' },
          { status: 422 },
        ),
      'Дату брони изменить нельзя.',
    ],
    ['500', () => new HttpResponse(null, { status: 500 }), NETWORK_TEXT],
    ['обрыв сети', () => HttpResponse.error(), NETWORK_TEXT],
  ])('AC-15: %s — сообщение, ввод на месте, повтор успешен', async (_, response, message) => {
    server.use(http.post('*/api/bookings', response, { once: true }));
    const { user, onClose } = open();

    await choose(user, '10:00', '11:00');
    await user.type(titleInput(), 'Созвон');
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(startSelect()).toHaveValue('10:00');
    expect(endSelect()).toHaveValue('11:00');
    expect(titleInput()).toHaveValue('Созвон');
    expect(startSelect()).not.toHaveAttribute('aria-invalid', 'true');

    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(requests).toHaveLength(2);
  });

  test('AC-15: нет ответа до таймаута — сообщение, повтор успешен', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementationOnce(() => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('', 'TimeoutError')), 20);
      return controller.signal;
    });
    server.use(
      http.post('*/api/bookings', () => new Promise<never>(() => {}), { once: true }),
    );
    const { user, onClose } = open();

    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_TEXT);
    expect(timeout).toHaveBeenCalledWith(10_000);
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  test('AC-16: 404 — ввод на месте, сохранить нельзя, список запрошен заново', async () => {
    const { user, onClose } = await openWithList(booking('10:00', '11:00'));
    saveBookings([]);

    await user.type(titleInput(), 'Созвон');
    await user.click(saveButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(NOT_FOUND_TEXT);
    await waitFor(() => expect(methods()).toEqual(['GET', 'PATCH', 'GET']));
    expect(saveButton()).toBeDisabled();

    await user.selectOptions(endSelect(), '11:30');
    act(() => saveButton().closest('form')?.requestSubmit());
    await settle();

    expect(screen.getByRole('alert')).toHaveTextContent(NOT_FOUND_TEXT);
    expect(saveButton()).toBeDisabled();
    expect(titleInput()).toHaveValue('Созвон');
    expect(methods()).toEqual(['GET', 'PATCH', 'GET']);

    await user.click(screen.getByRole('button', { name: 'Отмена' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  test('EC-11: ответ потерян после сохранения, повтор не создаёт вторую бронь', async () => {
    server.use(
      http.post(
        '*/api/bookings',
        () => {
          saveBookings([booking('09:00', '09:30')]);
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    const { user, onClose } = await openWithList();

    await user.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_TEXT);
    await user.click(saveButton());

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(CONFLICT_TEXT));
    await waitFor(() => expect(methods()).toEqual(['GET', 'POST', 'POST', 'GET']));
    expect(loadBookings()).toHaveLength(1);
    expect(onClose).not.toHaveBeenCalled();
  });
});

/** Один раз сохраняет изменение на сервере, но ответ до клиента не доходит. */
function loseResponse() {
  server.use(
    http.patch(
      '*/api/bookings/:id',
      async ({ request }) => {
        const patch = (await request.json()) as Partial<Booking>;
        saveBookings(loadBookings().map((item) => ({ ...item, ...patch })));
        return HttpResponse.error();
      },
      { once: true },
    ),
  );
}

describe('повтор PATCH после потерянного ответа', () => {
  async function saveAndLose(user: ReturnType<typeof userEvent.setup>) {
    loseResponse();
    await user.click(saveButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(NETWORK_TEXT);
  }

  async function saveAgain(user: ReturnType<typeof userEvent.setup>, onClose: () => void) {
    await user.click(saveButton());
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    return requests[1]?.json();
  }

  test('AC-15: возвращённое прежнее время уходит на сервер', async () => {
    const { user, onClose } = open({ edit: booking('10:00', '11:00') });

    await choose(user, '10:30', '11:30');
    await saveAndLose(user);
    await choose(user, '10:00', '11:00');

    expect(await saveAgain(user, onClose)).toEqual({ start: '10:00', end: '11:00' });
    expect(loadBookings()).toMatchObject([{ start: '10:00', end: '11:00' }]);
  });

  test('AC-15: повтор без правок отправляет те же поля', async () => {
    const { user, onClose } = open({ edit: booking('10:00', '11:00') });

    await choose(user, '10:30', '11:30');
    await saveAndLose(user);

    expect(await saveAgain(user, onClose)).toEqual({ start: '10:30', end: '11:30' });
    expect(loadBookings()).toMatchObject([{ start: '10:30', end: '11:30' }]);
  });

  test('AC-15: возвращённое прежнее название уходит, нетронутое время — нет', async () => {
    const { user, onClose } = open({ edit: booking('10:00', '11:00', { title: 'Демо' }) });

    await user.clear(titleInput());
    await user.type(titleInput(), 'Ретро');
    await saveAndLose(user);
    await user.clear(titleInput());
    await user.type(titleInput(), 'Демо');

    expect(await saveAgain(user, onClose)).toEqual({ title: 'Демо' });
    expect(loadBookings()).toMatchObject([{ title: 'Демо' }]);
  });

  test("AC-15: удалённое после потерянного ответа название уходит как ''", async () => {
    const { user, onClose } = open({ edit: booking('10:00', '11:00') });

    await user.type(titleInput(), 'Ретро');
    await saveAndLose(user);
    await user.clear(titleInput());

    expect(await saveAgain(user, onClose)).toEqual({ title: '' });
  });

  test('AC-15: нарушение правила между попытками не стирает память об отправленном', async () => {
    const edit = booking('11:00', '12:00', { date: TODAY });
    const { user, onClose } = open({ date: TODAY, edit });

    await user.type(titleInput(), 'Ретро');
    await saveAndLose(user);
    await user.selectOptions(startSelect(), '10:15');
    setNow('2026-03-10T10:16');
    await user.click(saveButton());
    expect(screen.getByRole('alert')).toHaveTextContent('Нельзя забронировать время в прошлом.');
    await choose(user, '11:00', '12:00');
    await user.clear(titleInput());

    expect(await saveAgain(user, onClose)).toEqual({ title: '' });
  });
});
