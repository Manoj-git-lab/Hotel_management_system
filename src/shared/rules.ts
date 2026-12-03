import type { BookingStatus, RoomStatus, TaskStatus } from './types';

export function calculateNights(checkInStr: string, checkOutStr: string): number {
  const inDate = new Date(`${checkInStr}T00:00:00Z`);
  const outDate = new Date(`${checkOutStr}T00:00:00Z`);
  if (Number.isNaN(inDate.getTime()) || Number.isNaN(outDate.getTime())) {
    return 0;
  }
  const diffMs = outDate.getTime() - inDate.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export function validateBookingDateRange(
  checkInStr: string,
  checkOutStr: string,
  todayStr: string
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkInStr) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOutStr)) {
    return 'Enter valid check-in and check-out dates (YYYY-MM-DD).';
  }
  if (checkInStr < todayStr) {
    return 'Check-in date cannot be in the past.';
  }
  const nights = calculateNights(checkInStr, checkOutStr);
  if (nights < 1) {
    return 'Check-out date must be at least one night after check-in.';
  }
  if (nights > 60) {
    return 'Single bookings cannot exceed 60 nights.';
  }
  return null;
}

export function calculateBookingTotal(basePrice: number, nights: number): number {
  if (basePrice <= 0 || nights < 1) return 0;
  return Math.round(basePrice * nights * 100) / 100;
}

export function datesOverlap(
  aStart: string,
  aEnd: string,
  bStart: string,
  bEnd: string
): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export function canCheckIn(bookingStatus: BookingStatus, roomStatus: RoomStatus): boolean {
  return bookingStatus === 'confirmed' && roomStatus === 'available';
}

export function canCheckOut(bookingStatus: BookingStatus): boolean {
  return bookingStatus === 'checked_in';
}

export function nextRoomStatusOnTaskTransition(taskStatus: TaskStatus): RoomStatus | null {
  if (taskStatus === 'in_progress') return 'cleaning';
  if (taskStatus === 'completed') return 'available';
  return null;
}

export function formatCurrencyINR(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (Number.isNaN(num)) return '₹0.00';
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
