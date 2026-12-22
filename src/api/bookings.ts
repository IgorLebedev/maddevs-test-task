import type { Booking } from '@/domain/booking';

export type BookingInput = Omit<Booking, 'id'>;
export type BookingPatch = Partial<Pick<Booking, 'start' | 'end' | 'title'>>;

export type ApiError = {
  code: 'NOT_FOUND' | 'VALIDATION_ERROR' | 'CONFLICT' | 'INTERNAL_ERROR';
  message: string;
};
