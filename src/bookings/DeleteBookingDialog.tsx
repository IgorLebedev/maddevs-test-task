import { useRef, useState } from 'react';
import { ApiRequestError } from '@/api/bookings';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { getBookingStatus, type Booking } from '@/domain/booking';
import { getNow } from '@/domain/time';
import { getErrorMessage } from './error-message';
import { useDialogFocus } from './focus';
import { useDeleteBooking } from './queries';

type Props = {
  booking: Booking;
  onClose: () => void;
  onNotFound: () => void;
};

export function DeleteBookingDialog({ booking, onClose, onNotFound }: Props) {
  const { mutate, isPending, error } = useDeleteBooking(booking.date);
  const [ruleMessage, setRuleMessage] = useState<string | null>(null);
  const message = ruleMessage ?? (error && getErrorMessage(error));
  // isPending обновляется не сразу: второе нажатие может прийти раньше.
  const sending = useRef(false);
  const { ref, markOpenerGone, onCloseAutoFocus } = useDialogFocus(error);

  function handleDelete() {
    if (sending.current) return;
    if (getBookingStatus(booking, getNow(new Date())) === 'finished') {
      setRuleMessage('Эту бронь нельзя удалить: она уже завершилась.');
      return;
    }

    setRuleMessage(null);
    sending.current = true;
    mutate(booking.id, {
      onSuccess: () => {
        markOpenerGone();
        onClose();
      },
      onError: (error) => {
        sending.current = false;
        if (error instanceof ApiRequestError && error.status === 404) {
          markOpenerGone();
          onNotFound();
        }
      },
    });
  }

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        // Не isPending: он обновляется не сразу после нажатия «Удалить».
        if (!open && !sending.current) onClose();
      }}
    >
      <AlertDialogContent
        ref={ref}
        onCloseAutoFocus={onCloseAutoFocus}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Удалить бронь?</AlertDialogTitle>
          <AlertDialogDescription className="wrap-anywhere">
            {booking.start}–{booking.end}, {booking.title || 'Без названия'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {message && (
          <Alert variant="destructive">
            <AlertDescription>{message}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>Отмена</AlertDialogCancel>
          {/* Не AlertDialogAction: он закрывает диалог по клику, не дожидаясь ответа. */}
          <Button variant="destructive" disabled={isPending} onClick={handleDelete}>
            {isPending ? 'Удаление…' : 'Удалить'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
