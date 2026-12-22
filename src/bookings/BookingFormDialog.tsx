import { LoaderCircleIcon } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { ApiRequestError, type BookingPatch } from '@/api/bookings';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import {
  RULE_MESSAGES,
  getEndOptions,
  validateBooking,
  type Booking,
  type BookingRule,
} from '@/domain/booking';
import { START_OPTIONS, getNow, toMinutes, toTime, withTime, type Now } from '@/domain/time';
import { getErrorMessage } from './error-message';
import { useDialogFocus } from './focus';
import { useCreateBooking, useUpdateBooking } from './queries';
import { useNow } from './use-now';

const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const isPast = (date: string, time: string, now: Now) => `${date} ${time}` < `${now.date} ${now.time}`;

/** Первый свободный интервал в 30 минут, иначе первое ещё не прошедшее начало. */
function initialSlot(date: string, bookings: Booking[], now: Now) {
  const slots = START_OPTIONS.map((start) => ({ start, end: toTime(toMinutes(start) + 30) }));
  const free = slots.find(
    (slot) => validateBooking({ candidate: { date, ...slot }, bookings, now }) === null,
  );
  return free ?? slots.find((slot) => !isPast(date, slot.start, now)) ?? slots[0]!;
}

export function BookingFormDialog({
  date,
  bookings,
  booking,
  onClose,
}: {
  date: string;
  bookings: Booking[];
  booking?: Booking;
  onClose: () => void;
}) {
  const now = useNow();
  const [initial] = useState(() => booking ?? initialSlot(date, bookings, getNow(new Date())));
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [title, setTitle] = useState(booking?.title ?? '');
  const [rule, setRule] = useState<BookingRule | null>(null);

  const createBooking = useCreateBooking();
  const updateBooking = useUpdateBooking(date);
  const mutation = booking ? updateBooking : createBooking;
  const pending = mutation.isPending;
  const status = mutation.error instanceof ApiRequestError ? mutation.error.status : undefined;
  // Брони больше нет: повторять сохранение бессмысленно.
  const gone = status === 404;
  // Второй submit может прийти раньше, чем React отключит кнопку.
  const submitting = useRef(false);
  // После неудачной попытки состояние сервера неизвестно (ответ мог потеряться),
  // поэтому уже отправленные поля уходят снова, даже если их вернули к исходным.
  const sent = useRef<BookingPatch>({});
  const { ref, onCloseAutoFocus } = useDialogFocus(mutation.error);

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting.current || gone) return;

    const violation = validateBooking({
      candidate: { date, start, end },
      bookings,
      now: getNow(new Date()),
      current: booking,
    });
    setRule(violation);
    if (violation) {
      mutation.reset();
      return;
    }

    submitting.current = true;
    const callbacks = {
      onSuccess: onClose,
      onSettled: () => {
        submitting.current = false;
      },
    };
    const name = title.trim();

    if (booking) {
      const patch: BookingPatch = {};
      if (start !== booking.start || 'start' in sent.current) patch.start = start;
      if (end !== booking.end || 'end' in sent.current) patch.end = end;
      if (name !== (booking.title ?? '') || 'title' in sent.current) patch.title = name;
      Object.assign(sent.current, patch);
      updateBooking.mutate({ id: booking.id, patch }, callbacks);
    } else {
      createBooking.mutate({ date, start, end, ...(name && { title: name }) }, callbacks);
    }
  }

  const endOptions = (from: string) =>
    getEndOptions({ date, start: from, bookings, now, current: booking });

  /** Окончание остаётся, если подходит к новому началу; иначе — ближайшее к прежней длительности. */
  function changeStart(next: string) {
    const options = endOptions(next);
    const target = toMinutes(next) + toMinutes(end) - toMinutes(start);
    const distance = (time: string) => Math.abs(toMinutes(time) - target);
    const [closest = end] = [...options].sort((a, b) => distance(a) - distance(b));
    setStart(next);
    setEnd(options.includes(end) ? end : closest);
    clearTimeError();
  }

  function changeEnd(next: string) {
    setEnd(next);
    clearTimeError();
  }

  function clearTimeError() {
    setRule(null);
    // Конфликт относился к прежнему времени.
    if (status === 409) mutation.reset();
  }

  const message = rule
    ? RULE_MESSAGES[rule]
    : mutation.error && getErrorMessage(mutation.error);
  const invalidProps =
    rule || status === 409
      ? { 'aria-invalid': true, 'aria-describedby': 'booking-error' }
      : undefined;
  const [year, month, day] = date.split('-').map(Number);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submitting.current) onClose();
      }}
    >
      <DialogContent
        ref={ref}
        showCloseButton={!pending}
        onCloseAutoFocus={onCloseAutoFocus}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <DialogHeader className="text-left">
          {/* Отступ справа — место под крестик. */}
          <DialogTitle className="pr-8 break-words">
            {booking ? 'Изменить бронь' : 'Новая бронь'}
          </DialogTitle>
          <DialogDescription>
            {dateFormat.format(new Date(year!, month! - 1, day))}
          </DialogDescription>
        </DialogHeader>

        <form className="grid gap-4" onSubmit={handleSubmit}>
          {/* Две колонки, пока на поле есть 6rem, иначе одна. */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,6rem),1fr))] gap-4">
            <div className="grid gap-2 *:data-[slot=native-select-wrapper]:w-full">
              <Label htmlFor="booking-start">Начало</Label>
              <NativeSelect
                id="booking-start"
                value={start}
                onChange={(event) => changeStart(event.target.value)}
                {...invalidProps}
              >
                {withTime(START_OPTIONS, booking?.start).map((time) => (
                  <NativeSelectOption
                    key={time}
                    value={time}
                    disabled={endOptions(time).length === 0}
                  >
                    {time}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
            <div className="grid gap-2 *:data-[slot=native-select-wrapper]:w-full">
              <Label htmlFor="booking-end">Окончание</Label>
              <NativeSelect
                id="booking-end"
                value={end}
                onChange={(event) => changeEnd(event.target.value)}
                {...invalidProps}
              >
                {/* Выбранное значение остаётся видимым, даже если время успели занять. */}
                {withTime(endOptions(start), end).map((time) => (
                  <NativeSelectOption key={time} value={time}>
                    {time}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </div>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="booking-title">Название (необязательное)</Label>
            <Input
              id="booking-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>

          {message && (
            <Alert variant="destructive">
              <AlertDescription id="booking-error">{message}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
              Отмена
            </Button>
            <Button type="submit" disabled={pending || gone}>
              {pending && <LoaderCircleIcon className="animate-spin" aria-hidden="true" />}
              {pending ? 'Сохранение…' : 'Сохранить'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
