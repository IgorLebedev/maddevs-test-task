import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { BookingPage } from '@/bookings/BookingPage';
import { createQueryClient } from '@/bookings/queries';

export function App() {
  const [queryClient] = useState(createQueryClient);

  return (
    <QueryClientProvider client={queryClient}>
      <BookingPage />
    </QueryClientProvider>
  );
}
