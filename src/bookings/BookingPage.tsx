import { useState } from 'react';
import { ClockIcon, TimerIcon } from 'lucide-react';
import { ru } from 'react-day-picker/locale';
import { ApiRequestError } from '@/api/bookings';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { getCreationBlock, type Booking, type CreationBlock } from '@/domain/booking';
import { toDateString } from '@/domain/time';
import { BookingFormDialog } from './BookingFormDialog';
import { BookingList } from './BookingList';
import { DeleteBookingDialog } from './DeleteBookingDialog';
import { getErrorMessage } from './error-message';
import { DAY_HEADING_ID } from './focus';
import { useBookings } from './queries';
import { useNow } from './use-now';

type DialogState =
  | { type: 'create' }
  | { type: 'edit'; booking: Booking }
  | { type: 'delete'; booking: Booking }
  | null;

const BLOCK_MESSAGES: Record<CreationBlock, string> = {
  DATE_IN_PAST: 'Нельзя забронировать прошедшую дату.',
  NO_START_LEFT: 'На сегодня не осталось времени для брони.',
  NO_FREE_TIME: 'На эту дату не осталось свободного времени.',
};

const dayFormat = new Intl.DateTimeFormat('ru-RU', {
  weekday: 'short',
  day: 'numeric',
  month: 'long',
});

// Не new Date('YYYY-MM-DD'): такая строка читается как полночь по UTC.
function toLocalDate(date: string) {
  return new Date(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8)),
  );
}

function formatDay(date: Date) {
  const text = dayFormat.format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function BookingPage() {
  const now = useNow();
  const [date, setDate] = useState(() => toDateString(new Date()));
  const [dialog, setDialog] = useState<DialogState>(null);
  // Бронь для удаления не нашлась: подтверждение уже закрыто, сообщение показывает страница.
  const [gone, setGone] = useState(false);
  const query = useBookings(date);

  const selected = toLocalDate(date);
  const block = getCreationBlock(date, query.data ?? [], now);
  const openDialog = (next: DialogState) => {
    setGone(false);
    setDialog(next);
  };
  const closeDialog = () => setDialog(null);

  return (
    <main className="min-h-screen p-[min(1rem,5vw)] md:p-8">
      <div className="mx-auto grid max-w-3xl rounded-xl border bg-card md:grid-cols-[auto_1fr]">
        <section className="border-b p-[min(1rem,5vw)] md:border-r md:border-b-0 md:p-6">
          <h1 className="text-[length:min(1.25rem,9vw)] font-semibold wrap-anywhere">Переговорная</h1>
          <div className="mt-3 space-y-1.5 text-sm text-muted-foreground">
            <p className="flex items-center gap-2">
              <ClockIcon className="size-4" aria-hidden="true" />
              09:00–18:00
            </p>
            <p className="flex items-center gap-2">
              <TimerIcon className="size-4" aria-hidden="true" />
              30 мин – 2 ч
            </p>
          </div>
          <Calendar
            mode="single"
            required
            locale={ru}
            selected={selected}
            defaultMonth={selected}
            onSelect={(day) => {
              setGone(false);
              setDate(toDateString(day));
            }}
            // Сегодня подчёркнуто, выбранный день залит тёмным.
            modifiersClassNames={{
              today: '[&>button]:font-semibold [&>button]:underline [&>button]:underline-offset-4',
            }}
            className="mx-auto mt-4 border-t p-0 pt-4"
          />
        </section>

        <section className="min-w-0 p-[min(1rem,5vw)] md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id={DAY_HEADING_ID}
              tabIndex={-1}
              className="rounded-sm text-lg font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {formatDay(selected)}
            </h2>
            <Button
              disabled={query.data === undefined || block !== null}
              aria-describedby={block ? 'creation-block' : undefined}
              className="h-auto min-h-9 max-w-full px-[min(1rem,5vw)] wrap-anywhere whitespace-normal"
              onClick={() => openDialog({ type: 'create' })}
            >
              Забронировать
            </Button>
          </div>
          {block && (
            <p id="creation-block" className="mt-2 text-sm text-muted-foreground">
              {BLOCK_MESSAGES[block]}
            </p>
          )}
          <div className="mt-4 space-y-3">
            {gone && (
              <Alert variant="destructive">
                <AlertDescription>{getErrorMessage(new ApiRequestError(404))}</AlertDescription>
              </Alert>
            )}
            <BookingList
              query={query}
              now={now}
              onEdit={(booking) => openDialog({ type: 'edit', booking })}
              onDelete={(booking) => openDialog({ type: 'delete', booking })}
            />
          </div>
        </section>
      </div>

      {(dialog?.type === 'create' || dialog?.type === 'edit') && (
        <BookingFormDialog
          date={date}
          bookings={query.data ?? []}
          booking={dialog.type === 'edit' ? dialog.booking : undefined}
          onClose={closeDialog}
        />
      )}
      {dialog?.type === 'delete' && (
        <DeleteBookingDialog
          booking={dialog.booking}
          onClose={closeDialog}
          onNotFound={() => {
            setGone(true);
            closeDialog();
          }}
        />
      )}
    </main>
  );
}
