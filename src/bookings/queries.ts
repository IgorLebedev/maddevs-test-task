import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ApiRequestError,
  createBooking,
  deleteBooking,
  listBookings,
  updateBooking,
  type BookingPatch,
} from '@/api/bookings';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, networkMode: 'always', refetchOnWindowFocus: false },
      mutations: { retry: false, networkMode: 'always' },
    },
  });
}

const bookingsKey = (date: string) => ['bookings', date];

export function useBookings(date: string) {
  return useQuery({ queryKey: bookingsKey(date), queryFn: () => listBookings(date) });
}

/** Mutation, после которой список на дату запрашивается заново. */
function useBookingMutation<TData, TVariables>(
  mutationFn: (variables: TVariables) => Promise<TData>,
  getDate: (variables: TVariables) => string,
) {
  const queryClient = useQueryClient();
  // invalidateQueries не отклоняется при сбое запроса: ошибка остаётся в состоянии списка.
  const refresh = (variables: TVariables) =>
    queryClient.invalidateQueries({ queryKey: bookingsKey(getDate(variables)) });

  return useMutation({
    mutationFn,
    // Promise возвращается: mutation завершается после обновления списка.
    onSuccess: (_data, variables) => refresh(variables),
    // Promise не возвращается: ошибка показывается, не дожидаясь обновления.
    onError: (error, variables) => {
      if (error instanceof ApiRequestError && (error.status === 404 || error.status === 409)) {
        void refresh(variables);
      }
    },
  });
}

export function useCreateBooking() {
  return useBookingMutation(createBooking, (input) => input.date);
}

export function useUpdateBooking(date: string) {
  return useBookingMutation(
    ({ id, patch }: { id: string; patch: BookingPatch }) => updateBooking(id, patch),
    () => date,
  );
}

export function useDeleteBooking(date: string) {
  return useBookingMutation(deleteBooking, () => date);
}
