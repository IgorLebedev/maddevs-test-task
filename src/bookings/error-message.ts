import { ApiRequestError } from '@/api/bookings';

/** Текст для ошибки сохранения или удаления (plan §6). */
export function getErrorMessage(error: Error) {
  const status = error instanceof ApiRequestError ? error.status : 0;
  if (status === 404) return 'Этой брони больше нет: возможно, её уже удалили.';
  if (status === 409) return 'Это время уже занято. Выберите другое и сохраните ещё раз.';
  // Сервер объясняет, какое правило нарушено.
  if (status === 422) return error.message;
  return 'Не удалось выполнить запрос. Проверьте соединение и попробуйте ещё раз.';
}
