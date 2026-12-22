import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Booking } from '@/domain/booking';
import { loadBookings, saveBookings } from '@/mocks/storage';
import { setNow } from '@/test/now';
import { renderWithClient } from '@/test/render';
import { server } from '@/test/server';
import { BookingPage } from './BookingPage';

const TODAY = '2026-03-10';

function booking(id: string, start: string, end: string, title?: string, date = TODAY): Booking {
  return { id, date, start, end, title };
}

/** Ответ сервера задерживается, пока тест его не отпустит. */
function createGate() {
  let release = () => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

/** Считает реальные запросы, дошедшие до MSW. */
function trackRequests(method: string) {
  const urls: string[] = [];
  server.events.on('request:start', ({ request }) => {
    if (request.method === method) urls.push(request.url);
  });
  return urls;
}

const rows = () => screen.getAllByRole('listitem').map((row) => row.textContent);
const createButton = () => screen.getByRole('button', { name: 'Забронировать' });
const pickDay = (name: RegExp) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => setNow('2026-03-10T10:05'));
afterEach(() => server.events.removeAllListeners());

describe('Просмотр броней по дате', () => {
  it('AC-1: сначала брони на сегодня, затем на выбранную дату', async () => {
    saveBookings([
      booking('a', '11:00', '12:00', 'Сегодняшняя'),
      booking('b', '11:00', '12:00', 'Завтрашняя', '2026-03-11'),
    ]);
    renderWithClient(<BookingPage />);

    expect(screen.getByRole('heading', { level: 2, name: 'Вт, 10 марта' })).toBeInTheDocument();
    expect(await screen.findByText('Сегодняшняя')).toBeInTheDocument();

    await pickDay(/11 марта/);

    expect(screen.getByRole('heading', { level: 2, name: 'Ср, 11 марта' })).toBeInTheDocument();
    expect(await screen.findByText('Завтрашняя')).toBeInTheDocument();
    expect(screen.queryByText('Сегодняшняя')).not.toBeInTheDocument();
  });

  it('AC-2: порядок по началу, время у обеих, без названия — «Без названия»', async () => {
    saveBookings([booking('a', '11:00', '12:00'), booking('b', '09:00', '10:00', 'Планёрка')]);
    renderWithClient(<BookingPage />);

    await screen.findByText('Планёрка');

    expect(rows()).toEqual(['09:00–10:00Планёрка', '11:00–12:00Без названия']);
  });

  it('AC-3: загрузка, ошибка и «Повторить», пустой список', async () => {
    const gate = createGate();
    server.use(
      http.get(
        '*/api/bookings',
        async () => {
          await gate.wait;
          return HttpResponse.json(
            { code: 'INTERNAL_ERROR', message: 'Сбой' },
            { status: 500 },
          );
        },
        { once: true },
      ),
    );
    renderWithClient(<BookingPage />);

    // Подпись месяца в календаре тоже status, поэтому идём от текста.
    expect(screen.getByText('Загрузка…').parentElement).toHaveAttribute('role', 'status');
    expect(createButton()).toBeDisabled();
    expect(screen.queryByText(/Нет броней/)).not.toBeInTheDocument();

    gate.release();
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить брони.');
    expect(screen.queryByText('Загрузка…')).not.toBeInTheDocument();
    expect(createButton()).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }));

    expect(await screen.findByText('Нет броней на эту дату.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(createButton()).toBeEnabled();
  });

  it('AC-6: вчера брони видны, создание недоступно, причина указана', async () => {
    saveBookings([booking('a', '10:00', '11:00', 'Ретро', '2026-03-09')]);
    renderWithClient(<BookingPage />);

    await pickDay(/ 9 марта/);

    expect(await screen.findByText('Ретро')).toBeInTheDocument();
    expect(createButton()).toBeDisabled();
    expect(createButton()).toHaveAccessibleDescription('Нельзя забронировать прошедшую дату.');
    expect(screen.getByText('Нельзя забронировать прошедшую дату.')).toBeVisible();
  });

  it('AC-11: действия зависят от статуса брони', async () => {
    saveBookings([
      booking('a', '09:00', '10:00', 'Завершённая'),
      booking('b', '10:00', '11:00', 'Идущая'),
      booking('c', '11:00', '12:00', 'Планёрка'),
    ]);
    renderWithClient(<BookingPage />);
    await screen.findByText('Планёрка');

    const actions = screen.getAllByRole('listitem').map((row) =>
      within(row)
        .queryAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    );

    expect(actions).toEqual([
      [],
      ['Удалить бронь 10:00–11:00, Идущая'],
      ['Изменить бронь 11:00–12:00, Планёрка', 'Удалить бронь 11:00–12:00, Планёрка'],
    ]);
  });

  it('EC-3: в 17:30 создание доступно', async () => {
    setNow('2026-03-10T17:30');
    renderWithClient(<BookingPage />);
    await screen.findByText('Нет броней на эту дату.');

    expect(createButton()).toBeEnabled();
    expect(createButton()).not.toHaveAccessibleDescription();
  });

  it('EC-3: в 17:31 создание недоступно, причина указана', async () => {
    setNow('2026-03-10T17:31');
    renderWithClient(<BookingPage />);
    await screen.findByText('Нет броней на эту дату.');

    expect(createButton()).toBeDisabled();
    expect(createButton()).toHaveAccessibleDescription('На сегодня не осталось времени для брони.');
  });

  it('EC-8: поздний ответ для прежней даты не заменяет брони новой', async () => {
    saveBookings([
      booking('a', '11:00', '12:00', 'Сегодняшняя'),
      booking('b', '11:00', '12:00', 'Завтрашняя', '2026-03-11'),
    ]);
    const gate = createGate();
    server.use(
      http.get(
        '*/api/bookings',
        async () => {
          await gate.wait;
        },
        { once: true },
      ),
    );
    const { client } = renderWithClient(<BookingPage />);

    await pickDay(/11 марта/);
    expect(await screen.findByText('Завтрашняя')).toBeInTheDocument();

    gate.release();
    await waitFor(() => expect(client.getQueryData(['bookings', TODAY])).toHaveLength(1));

    expect(rows()).toEqual(['11:00–12:00Завтрашняя']);
  });
});

describe('Подтверждение удаления', () => {
  const openDialog = async () => {
    await userEvent.click(await screen.findByRole('button', { name: /^Удалить бронь/ }));
    return screen.getByRole('alertdialog');
  };
  const confirm = () => screen.getByRole('button', { name: 'Удалить' });
  const cancel = () => screen.getByRole('button', { name: 'Отмена' });

  it('AC-12: отмена оставляет бронь, подтверждение удаляет', async () => {
    saveBookings([booking('a', '11:00', '12:00', 'Планёрка')]);
    const deletes = trackRequests('DELETE');
    renderWithClient(<BookingPage />);

    expect(await openDialog()).toHaveTextContent('11:00–12:00, Планёрка');
    await userEvent.click(cancel());

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByText('Планёрка')).toBeInTheDocument();
    expect(deletes).toHaveLength(0);

    await openDialog();
    await userEvent.click(confirm());

    expect(await screen.findByText('Нет броней на эту дату.')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(deletes).toHaveLength(1);
  });

  it('EC-5: бронь завершилась при открытом подтверждении — сообщение, запроса нет', async () => {
    saveBookings([booking('a', '09:30', '10:30', 'Планёрка')]);
    const deletes = trackRequests('DELETE');
    renderWithClient(<BookingPage />);
    await openDialog();

    vi.setSystemTime(new Date('2026-03-10T10:30'));
    await userEvent.click(confirm());

    expect(within(screen.getByRole('alertdialog')).getByRole('alert')).toHaveTextContent(
      'Эту бронь нельзя удалить: она уже завершилась.',
    );
    expect(deletes).toHaveLength(0);
  });

  it('FR-9: во время запроса диалог не закрыть, повторное нажатие не отправляет запрос', async () => {
    saveBookings([booking('a', '11:00', '12:00', 'Планёрка')]);
    const gate = createGate();
    server.use(
      http.delete('*/api/bookings/:id', async () => {
        await gate.wait;
      }),
    );
    const deletes = trackRequests('DELETE');
    renderWithClient(<BookingPage />);
    await openDialog();

    const button = confirm();
    fireEvent.click(button);
    fireEvent.click(button);

    expect(await screen.findByRole('button', { name: 'Удаление…' })).toBeDisabled();
    expect(cancel()).toBeDisabled();
    await userEvent.keyboard('{Escape}');
    fireEvent.pointerDown(document.body);
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    gate.release();

    expect(await screen.findByText('Нет броней на эту дату.')).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(deletes).toHaveLength(1);
  });
});

describe('Сквозные сценарии', () => {
  const TOMORROW = '2026-03-11';
  const field = (name: string) => screen.getByLabelText(name);
  const click = (name: string | RegExp) =>
    userEvent.click(screen.getByRole('button', { name }));

  // Иначе mock API при первом обращении запишет начальные брони.
  beforeEach(() => saveBookings([]));

  async function openTomorrow() {
    renderWithClient(<BookingPage />);
    await pickDay(/11 марта/);
    await waitFor(() => expect(createButton()).toBeEnabled());
  }

  it('AC-5: созданная на завтра бронь появляется в списке, форма закрыта', async () => {
    const posts = trackRequests('POST');
    await openTomorrow();

    await click('Забронировать');
    await userEvent.selectOptions(field('Начало'), '10:00');
    await userEvent.selectOptions(field('Окончание'), '11:00');
    await userEvent.type(field('Название (необязательное)'), 'Планёрка');
    await click('Сохранить');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(rows()).toEqual(['10:00–11:00Планёрка']);
    expect(posts).toHaveLength(1);
  });

  it('AC-9: форма заполнена прежними значениями, изменение сохранено, дата прежняя', async () => {
    saveBookings([booking('a', '10:00', '11:00', 'Планёрка', TOMORROW)]);
    await openTomorrow();

    await click('Изменить бронь 10:00–11:00, Планёрка');
    expect(field('Начало')).toHaveValue('10:00');
    expect(field('Окончание')).toHaveValue('11:00');
    expect(field('Название (необязательное)')).toHaveValue('Планёрка');

    await userEvent.selectOptions(field('Начало'), '10:30');
    await userEvent.selectOptions(field('Окончание'), '11:30');
    await click('Сохранить');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(rows()).toEqual(['10:30–11:30Планёрка']);
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Ср, 11 марта');
    expect(loadBookings()).toEqual([booking('a', '10:30', '11:30', 'Планёрка', TOMORROW)]);
  });

  it('EC-14: после закрытия без сохранения ввод сброшен, запроса не было', async () => {
    const posts = trackRequests('POST');
    await openTomorrow();

    await click('Забронировать');
    await userEvent.selectOptions(field('Начало'), '14:00');
    await userEvent.selectOptions(field('Окончание'), '15:00');
    await userEvent.type(field('Название (необязательное)'), 'Черновик');
    await click('Отмена');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await click('Забронировать');

    expect(field('Начало')).toHaveValue('09:00');
    expect(field('Окончание')).toHaveValue('09:30');
    expect(field('Название (необязательное)')).toHaveValue('');
    expect(posts).toHaveLength(0);
  });

  it('FR-3: сбой обновления списка не закрывает форму и не стирает ввод', async () => {
    const { client } = renderWithClient(<BookingPage />);
    await screen.findByText('Нет броней на эту дату.');
    await click('Забронировать');
    await userEvent.type(field('Название (необязательное)'), 'Черновик');

    server.use(http.get('*/api/bookings', () => new HttpResponse(null, { status: 500 })));
    await act(() => client.invalidateQueries());

    expect(await screen.findByText('Не удалось обновить список броней.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(field('Название (необязательное)')).toHaveValue('Черновик');
  });
});

describe('Ошибки списка и удаления', () => {
  const CONFLICT = 'Это время уже занято. Выберите другое и сохраните ещё раз.';
  const GONE = 'Этой брони больше нет: возможно, её уже удалили.';
  const REFRESH_FAILED = 'Не удалось обновить список броней.';
  const NETWORK = 'Не удалось выполнить запрос. Проверьте соединение и попробуйте ещё раз.';

  const own = booking('a', '11:00', '12:00', 'Планёрка');
  const click = (name: string | RegExp) =>
    userEvent.click(screen.getByRole('button', { name }));
  const fail = (status: number, code: string, message: string) =>
    HttpResponse.json({ code, message }, { status });
  /** Следующий запрос списка вернёт 500, последующие — обычный ответ. */
  const failNextList = () =>
    server.use(
      http.get('*/api/bookings', () => fail(500, 'INTERNAL_ERROR', 'Сбой'), { once: true }),
    );

  beforeEach(() => saveBookings([own]));

  async function openPage() {
    const view = renderWithClient(<BookingPage />);
    await screen.findByText('Планёрка');
    return view;
  }

  async function openCreate(start: string, end: string) {
    await click('Забронировать');
    await userEvent.selectOptions(screen.getByLabelText('Начало'), start);
    await userEvent.selectOptions(screen.getByLabelText('Окончание'), end);
    await userEvent.type(screen.getByLabelText('Название (необязательное)'), 'Моя');
  }

  /** Чужая бронь появляется в хранилище, пока страница о ней не знает. */
  const addStranger = () =>
    saveBookings([own, booking('s', '14:00', '15:00', 'Чужая')]);

  function expectFormKept() {
    expect(screen.getByRole('dialog')).toHaveTextContent(CONFLICT);
    expect(screen.getByLabelText('Начало')).toHaveValue('14:00');
    expect(screen.getByLabelText('Окончание')).toHaveValue('15:00');
    expect(screen.getByLabelText('Название (необязательное)')).toHaveValue('Моя');
  }

  it('AC-14: после 409 список запрошен заново, чужая бронь видна, форма открыта', async () => {
    await openPage();
    await openCreate('14:00', '15:00');
    addStranger();
    const gets = trackRequests('GET');
    const posts = trackRequests('POST');

    await click('Сохранить');

    expect(await screen.findByText('Чужая')).toBeInTheDocument();
    expectFormKept();
    expect(gets).toHaveLength(1);
    expect(posts).toHaveLength(1);
  });

  it.each([
    {
      name: '422',
      message: 'Эту бронь нельзя удалить: она уже завершилась.',
      respond: () =>
        fail(422, 'VALIDATION_ERROR', 'Эту бронь нельзя удалить: она уже завершилась.'),
    },
    { name: '500', message: NETWORK, respond: () => fail(500, 'INTERNAL_ERROR', 'Сбой') },
    { name: 'обрыв сети', message: NETWORK, respond: () => HttpResponse.error() },
  ])('AC-15: удаление, $name — сообщение и успешный повтор', async ({ message, respond }) => {
    server.use(http.delete('*/api/bookings/:id', respond, { once: true }));
    await openPage();
    await click(/^Удалить бронь/);

    await click('Удалить');

    await expectFailureThenRetry(message);
  });

  it('AC-15: удаление, нет ответа 10 секунд — сообщение и успешный повтор', async () => {
    server.use(http.delete('*/api/bookings/:id', () => delay('infinite'), { once: true }));
    await openPage();
    await click(/^Удалить бронь/);
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const timeout = vi
      .spyOn(AbortSignal, 'timeout')
      .mockImplementationOnce(() => realTimeout(50));

    await click('Удалить');

    await expectFailureThenRetry(NETWORK);
    expect(timeout).toHaveBeenCalledWith(10_000);
  });

  async function expectFailureThenRetry(message: string) {
    const dialog = screen.getByRole('alertdialog');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByText('Планёрка')).toBeInTheDocument();

    const gate = createGate();
    server.use(
      http.delete('*/api/bookings/:id', async () => {
        await gate.wait;
      }),
    );
    await click('Удалить');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();

    gate.release();
    expect(await screen.findByText('Нет броней на эту дату.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  }

  it('AC-16: 404 при удалении — подтверждение закрыто, сообщение, список обновлён', async () => {
    const other = booking('b', '14:00', '15:00', 'Демо');
    saveBookings([own, other]);
    await openPage();
    await click('Удалить бронь 11:00–12:00, Планёрка');
    saveBookings([other]);

    await click('Удалить');

    await waitFor(() => expect(screen.queryByText('Планёрка')).not.toBeInTheDocument());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(GONE);

    // Открытие любого диалога убирает сообщение.
    await click(/^Удалить бронь/);
    await click('Отмена');
    expect(screen.queryByText(GONE)).not.toBeInTheDocument();
  });

  it('AC-16: сообщение о пропавшей брони исчезает при смене даты', async () => {
    await openPage();
    await click(/^Удалить бронь/);
    saveBookings([]);
    await click('Удалить');
    expect(await screen.findByText('Нет броней на эту дату.')).toBeInTheDocument();
    expect(screen.getByText(GONE)).toBeInTheDocument();

    await pickDay(/11 марта/);

    expect(screen.queryByText(GONE)).not.toBeInTheDocument();
  });

  it('EC-9: сбой обновления после 409 — конфликт, ввод и прежний список на месте', async () => {
    await openPage();
    await openCreate('14:00', '15:00');
    addStranger();
    failNextList();

    await click('Сохранить');

    expect(await screen.findByText(REFRESH_FAILED)).toBeInTheDocument();
    expectFormKept();
    expect(screen.getByText('Планёрка')).toBeInTheDocument();

    await click('Отмена');
    expect(createButton()).toBeEnabled();
    await click('Повторить');

    expect(await screen.findByText('Чужая')).toBeInTheDocument();
    expect(screen.queryByText(REFRESH_FAILED)).not.toBeInTheDocument();
  });

  it('EC-10: конфликтующей брони уже нет — те же значения отправляются снова', async () => {
    // Конфликт был, но к обновлению списка чужую бронь уже удалили.
    server.use(
      http.post('*/api/bookings', () => fail(409, 'CONFLICT', 'Конфликт'), { once: true }),
    );
    await openPage();
    await openCreate('14:00', '15:00');
    const gets = trackRequests('GET');
    await click('Сохранить');
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent(
      CONFLICT,
    );
    expect(gets).toHaveLength(1);
    expectFormKept();

    await click('Сохранить');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(rows()).toEqual(['11:00–12:00Планёрка', '14:00–15:00Моя']);
  });

  it('EC-15: сохранено, но список не обновился — форма закрыта, ошибки сохранения нет', async () => {
    await openPage();
    await openCreate('14:00', '15:00');
    failNextList();

    await click('Сохранить');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent(REFRESH_FAILED);
    expect(rows()).toEqual(['11:00–12:00Планёрка']);
    expect(createButton()).toBeEnabled();

    await click('Повторить');

    expect(await screen.findByText('Моя')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('EC-15: удалено, но список не обновился — подтверждение закрыто, ошибки удаления нет', async () => {
    await openPage();
    await click(/^Удалить бронь/);
    failNextList();

    await click('Удалить');

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent(REFRESH_FAILED);
    expect(screen.getByText('Планёрка')).toBeInTheDocument();
    expect(createButton()).toBeEnabled();

    await click('Повторить');

    expect(await screen.findByText('Нет броней на эту дату.')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Клавиатура и фокус', () => {
  const user = () => userEvent.setup();
  const button = (name: string | RegExp) => screen.getByRole('button', { name });
  const heading = () => screen.getByRole('heading', { level: 2 });
  const field = (name: string) => screen.getByLabelText(name);

  /** Переходит к элементу клавишей Tab; падает, если он недостижим. */
  async function tabTo(keyboard: ReturnType<typeof userEvent.setup>, element: HTMLElement) {
    for (let step = 0; step < 80 && document.activeElement !== element; step += 1) {
      await keyboard.tab();
    }
    expect(element).toHaveFocus();
  }

  async function openPage() {
    renderWithClient(<BookingPage />);
    await screen.findByText('Планёрка');
    return user();
  }

  beforeEach(() => saveBookings([booking('a', '11:00', '12:00', 'Планёрка')]));

  it('AC-22: создание только с клавиатуры, фокус возвращается на «Забронировать»', async () => {
    const keyboard = await openPage();
    await tabTo(keyboard, button('Забронировать'));
    await keyboard.keyboard('{Enter}');

    await tabTo(keyboard, field('Начало'));
    await keyboard.selectOptions(field('Начало'), '14:00');
    await tabTo(keyboard, field('Окончание'));
    await keyboard.selectOptions(field('Окончание'), '15:00');
    await tabTo(keyboard, field('Название (необязательное)'));
    await keyboard.keyboard('Демо{Enter}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(rows()).toEqual(['11:00–12:00Планёрка', '14:00–15:00Демо']);
    await waitFor(() => expect(button('Забронировать')).toHaveFocus());
  });

  it('AC-22: изменение только с клавиатуры, фокус возвращается на кнопку строки', async () => {
    const keyboard = await openPage();
    const edit = button(/^Изменить бронь/);
    await tabTo(keyboard, edit);
    await keyboard.keyboard('{Enter}');

    await tabTo(keyboard, field('Название (необязательное)'));
    await keyboard.keyboard('{End} 2');
    await tabTo(keyboard, button('Сохранить'));
    await keyboard.keyboard('{Enter}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(rows()).toEqual(['11:00–12:00Планёрка 2']);
    await waitFor(() => expect(button(/^Изменить бронь/)).toHaveFocus());
  });

  it('AC-22: удаление только с клавиатуры: отмена, Escape, подтверждение', async () => {
    const keyboard = await openPage();
    const remove = button(/^Удалить бронь/);
    await tabTo(keyboard, remove);

    await keyboard.keyboard('{Enter}');
    expect(button('Отмена')).toHaveFocus();
    await keyboard.keyboard('{Enter}');
    await waitFor(() => expect(remove).toHaveFocus());

    await keyboard.keyboard('{Enter}');
    await keyboard.keyboard('{Escape}');
    await waitFor(() => expect(remove).toHaveFocus());

    await keyboard.keyboard('{Enter}');
    await tabTo(keyboard, button('Удалить'));
    await keyboard.keyboard('{Enter}');

    expect(await screen.findByText('Нет броней на эту дату.')).toBeInTheDocument();
    await waitFor(() => expect(heading()).toHaveFocus());
  });

  it('NFR-3: после 404 при удалении фокус на заголовке дня', async () => {
    const keyboard = await openPage();
    await tabTo(keyboard, button(/^Удалить бронь/));
    await keyboard.keyboard('{Enter}');
    saveBookings([]);
    await tabTo(keyboard, button('Удалить'));
    await keyboard.keyboard('{Enter}');

    expect(await screen.findByText('Нет броней на эту дату.')).toBeInTheDocument();
    await waitFor(() => expect(heading()).toHaveFocus());
  });

  it('NFR-3: открывшая форму кнопка исчезла — фокус на заголовке дня', async () => {
    const keyboard = await openPage();
    await tabTo(keyboard, button(/^Изменить бронь/));
    await keyboard.keyboard('{Enter}');
    saveBookings([]);
    await tabTo(keyboard, button('Сохранить'));
    await keyboard.keyboard('{Enter}');
    expect(await screen.findByText('Нет броней на эту дату.')).toBeInTheDocument();

    await keyboard.keyboard('{Escape}');

    await waitFor(() => expect(heading()).toHaveFocus());
  });

  it.each([
    { dialog: 'форма', open: /^Изменить бронь/, send: 'Сохранить', method: http.patch },
    { dialog: 'удаление', open: /^Удалить бронь/, send: 'Удалить', method: http.delete },
  ])(
    'NFR-3: $dialog — после ошибки сервера фокус возвращается в диалог',
    async ({ open, send, method }) => {
      server.use(method('*/api/bookings/:id', () => new HttpResponse(null, { status: 500 })));
      await openPage();
      await userEvent.click(button(open));
      const submit = button(send);
      submit.focus();
      fireEvent.click(submit);
      // Браузер снимает фокус с кнопки, ставшей disabled; jsdom сам этого не делает.
      submit.blur();
      expect(document.body).toHaveFocus();

      const dialog = screen.getByRole(send === 'Удалить' ? 'alertdialog' : 'dialog');
      expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
      await waitFor(() => expect(dialog).toHaveFocus());
    },
  );

  it.each([
    { kind: 'первой загрузки', failFirst: true },
    { kind: 'обновления', failFirst: false },
  ])('NFR-3: после «Повторить» ($kind) фокус на заголовке дня', async ({ failFirst }) => {
    const failOnce = () =>
      server.use(
        http.get('*/api/bookings', () => new HttpResponse(null, { status: 500 }), { once: true }),
      );
    if (failFirst) failOnce();
    const { client } = renderWithClient(<BookingPage />);
    if (!failFirst) {
      await screen.findByText('Планёрка');
      failOnce();
      await act(() => client.invalidateQueries());
    }
    const keyboard = user();
    const retry = await screen.findByRole('button', { name: 'Повторить' });

    await tabTo(keyboard, retry);
    await keyboard.keyboard('{Enter}');

    await waitFor(() => expect(retry).not.toBeInTheDocument());
    expect(heading()).toHaveFocus();
  });

  it('NFR-3: после обновления списка кнопка дня — тот же DOM-узел', async () => {
    const { client } = renderWithClient(<BookingPage />);
    await screen.findByText('Планёрка');
    const day = button(/11 марта/);

    saveBookings([booking('b', '14:00', '15:00', 'Демо')]);
    await act(() => client.invalidateQueries());
    expect(await screen.findByText('Демо')).toBeInTheDocument();

    expect(button(/11 марта/)).toBe(day);
  });
});

describe('Ход времени и гонки', () => {
  /** Экран должен отразить смену минуты примерно за секунду. */
  const soon = { timeout: 2000 };

  it('EC-3: на открытой странице в 17:31 создание становится недоступным', async () => {
    setNow('2026-03-10T17:30');
    saveBookings([]);
    renderWithClient(<BookingPage />);
    await screen.findByText('Нет броней на эту дату.');
    expect(createButton()).toBeEnabled();

    vi.setSystemTime(new Date('2026-03-10T17:31'));

    await waitFor(() => expect(createButton()).toBeDisabled(), soon);
    expect(createButton()).toHaveAccessibleDescription('На сегодня не осталось времени для брони.');
  });

  it('BR-8: начавшуюся на открытой странице бронь нельзя изменить', async () => {
    saveBookings([booking('a', '10:06', '11:00', 'Планёрка')]);
    renderWithClient(<BookingPage />);
    expect(await screen.findByRole('button', { name: /^Изменить бронь/ })).toBeInTheDocument();

    vi.setSystemTime(new Date('2026-03-10T10:06'));

    await waitFor(
      () =>
        expect(screen.queryByRole('button', { name: /^Изменить бронь/ })).not.toBeInTheDocument(),
      soon,
    );
    expect(screen.getByRole('button', { name: /^Удалить бронь/ })).toBeInTheDocument();
  });

  it('ASM-6: Escape в том же такте, что и «Удалить», не закрывает подтверждение', async () => {
    saveBookings([booking('a', '11:00', '12:00', 'Планёрка')]);
    const gate = createGate();
    server.use(
      http.delete('*/api/bookings/:id', async () => {
        await gate.wait;
      }),
    );
    renderWithClient(<BookingPage />);
    await userEvent.click(await screen.findByRole('button', { name: /^Удалить бронь/ }));
    const confirm = screen.getByRole('button', { name: 'Удалить' });

    act(() => {
      fireEvent.click(confirm);
      fireEvent.keyDown(confirm, { key: 'Escape' });
    });

    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    gate.release();
    expect(await screen.findByText('Нет броней на эту дату.')).toBeInTheDocument();
  });

  it('EC-7: бронь 10:10–10:40, не кратная шагу, показана верно', async () => {
    saveBookings([booking('a', '10:10', '10:40', 'Созвон', '2026-03-11')]);
    renderWithClient(<BookingPage />);

    await pickDay(/11 марта/);

    expect(await screen.findByText('Созвон')).toBeInTheDocument();
    expect(rows()).toEqual(['10:10–10:40Созвон']);
  });
});

describe('Занятый день', () => {
  /** Весь рабочий день 11 марта. */
  const fullDay = ['09:00', '11:00', '13:00', '15:00', '17:00', '18:00'];

  it('EC-16: на занятый день создание недоступно с причиной, после удаления снова доступно', async () => {
    saveBookings(
      fullDay
        .slice(0, -1)
        .map((start, index) =>
          booking(`f${index}`, start, fullDay[index + 1]!, `Встреча ${index}`, '2026-03-11'),
        ),
    );
    renderWithClient(<BookingPage />);
    await pickDay(/11 марта/);
    await screen.findByText('Встреча 0');

    expect(createButton()).toBeDisabled();
    expect(createButton()).toHaveAccessibleDescription(
      'На эту дату не осталось свободного времени.',
    );

    await userEvent.click(screen.getByRole('button', { name: /^Удалить бронь 09:00/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Удалить' }));

    await waitFor(() => expect(createButton()).toBeEnabled());
    expect(createButton()).not.toHaveAccessibleDescription();
  });
});
