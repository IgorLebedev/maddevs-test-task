import type { UseQueryResult } from '@tanstack/react-query';
import { PencilIcon, Trash2Icon } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { getBookingStatus, type Booking } from '@/domain/booking';
import type { Now } from '@/domain/time';
import { focusDayHeading } from './focus';

type Props = {
  query: UseQueryResult<Booking[]>;
  now: Now;
  onEdit: (booking: Booking) => void;
  onDelete: (booking: Booking) => void;
};

export function BookingList({ query, now, onEdit, onDelete }: Props) {
  if (query.isPending) {
    return (
      <div role="status" className="space-y-2">
        <span className="sr-only">Загрузка…</span>
        <Skeleton className="h-12" />
        <Skeleton className="h-12" />
      </div>
    );
  }

  const retry = (message: string) => (
    <Alert variant="destructive">
      <AlertDescription>
        {message}
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            // Кнопка исчезнет вместе с ошибкой: переносим фокус заранее.
            focusDayHeading();
            void query.refetch();
          }}
        >
          Повторить
        </Button>
      </AlertDescription>
    </Alert>
  );

  if (query.isLoadingError) return retry('Не удалось загрузить брони.');

  // Сервер порядок не гарантирует.
  const bookings = [...query.data].sort((a, b) => a.start.localeCompare(b.start));

  return (
    <div className="space-y-3">
      {query.isRefetchError && retry('Не удалось обновить список броней.')}
      {bookings.length === 0 ? (
        <p className="text-sm text-muted-foreground">Нет броней на эту дату.</p>
      ) : (
        <ul className="space-y-2">
          {bookings.map((booking) => {
            const status = getBookingStatus(booking, now);
            const time = `${booking.start}–${booking.end}`;
            const title = booking.title || 'Без названия';

            return (
              <li
                key={booking.id}
                className={`flex flex-wrap items-start justify-end gap-1 rounded-lg border py-1.5 pr-1.5 pl-3 ${
                  status === 'finished' ? 'bg-muted text-muted-foreground' : ''
                }`}
              >
                <div className="flex min-w-0 flex-1 basis-32 flex-col py-1.5 text-sm sm:flex-row sm:gap-3">
                  <span className="shrink-0 font-medium tabular-nums">{time}</span>
                  <span className="min-w-0 wrap-anywhere">{title}</span>
                </div>
                {status === 'upcoming' && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Изменить бронь ${time}, ${title}`}
                    onClick={() => onEdit(booking)}
                  >
                    <PencilIcon aria-hidden="true" />
                  </Button>
                )}
                {status !== 'finished' && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Удалить бронь ${time}, ${title}`}
                    onClick={() => onDelete(booking)}
                  >
                    <Trash2Icon aria-hidden="true" />
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
