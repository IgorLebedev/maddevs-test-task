import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Booking } from '@/domain/booking';
import { saveBookings } from '@/mocks/storage';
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
