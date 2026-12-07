import type { BookingStatus, ComplianceStatus, IsoComplianceRecord, RoomStatus, TaskStatus } from './types';

function parseIsoDateStrict(dateStr: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const dt = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== dateStr) {
    return null;
  }
  return dt;
}

export function isValidIsoDate(dateStr: string): boolean {
  return parseIsoDateStrict(dateStr) !== null;
}

export function addDaysIsoSafe(baseStr: string, days: number, fallbackStr?: string): string {
  const safeBase = parseIsoDateStrict(baseStr)
    ? baseStr
    : fallbackStr && parseIsoDateStrict(fallbackStr)
    ? fallbackStr
    : new Date().toISOString().slice(0, 10);
  const dt = new Date(`${safeBase}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function parsePositiveInt(value: unknown): number | null {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) return null;
  return num;
}

export function calculateNights(checkInStr: string, checkOutStr: string): number {
  const inDate = parseIsoDateStrict(checkInStr);
  const outDate = parseIsoDateStrict(checkOutStr);
  if (!inDate || !outDate) {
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
  const inDate = parseIsoDateStrict(checkInStr);
  const outDate = parseIsoDateStrict(checkOutStr);
  if (!inDate || !outDate) {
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
  if (!Number.isFinite(basePrice) || basePrice <= 0 || !Number.isInteger(nights) || nights < 1) return 0;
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

export function nextRoomStatusOnTaskTransition(
  taskStatus: TaskStatus,
  outcome: 'available' | 'maintenance' = 'available'
): RoomStatus | null {
  if (taskStatus === 'in_progress') return 'cleaning';
  if (taskStatus === 'completed') return outcome === 'maintenance' ? 'maintenance' : 'available';
  return null;
}

export function validateComplianceTransition(input: {
  status: ComplianceStatus;
  checklistCompleted: number;
  checklistTotal: number;
  evidenceReference: string;
  reviewedBy: string;
  lastReviewDate: string | null;
}): string | null {
  if (!['compliant', 'in_progress', 'pending_review'].includes(input.status)) {
    return 'Invalid compliance status.';
  }
  if (
    !Number.isInteger(input.checklistCompleted) ||
    !Number.isInteger(input.checklistTotal) ||
    input.checklistTotal < 1 ||
    input.checklistCompleted < 0 ||
    input.checklistCompleted > input.checklistTotal
  ) {
    return 'Checklist completed count must be between 0 and the total checklist items.';
  }
  if (input.lastReviewDate && !isValidIsoDate(input.lastReviewDate)) {
    return 'Last review date must be a valid YYYY-MM-DD date.';
  }
  if (input.status === 'compliant') {
    if (input.checklistCompleted < input.checklistTotal) {
      return 'All checklist items must be completed before marking a standard Compliant.';
    }
    if (input.evidenceReference.trim().length < 8) {
      return 'Verified evidence documentation reference (at least 8 characters) is required before marking Compliant.';
    }
    if (input.reviewedBy.trim().length < 2 || !input.lastReviewDate) {
      return 'Reviewer name and valid review date are required before marking Compliant.';
    }
  }
  return null;
}

export function summarizeComplianceRecords(records: Pick<IsoComplianceRecord, 'status' | 'pending_documentation' | 'last_review_date'>[]): {
  total: number;
  compliant: number;
  in_progress: number;
  pending_review: number;
  pending_docs_count: number;
  last_review_date: string | null;
} {
  let compliant = 0;
  let in_progress = 0;
  let pending_review = 0;
  let pending_docs_count = 0;
  let latestReview: string | null = null;

  for (const r of records) {
    if (r.status === 'compliant') compliant += 1;
    else if (r.status === 'in_progress') in_progress += 1;
    else pending_review += 1;

    if (r.pending_documentation && r.pending_documentation.trim().length > 0 && r.pending_documentation.trim().toLowerCase() !== 'none') {
      pending_docs_count += 1;
    }
    if (r.last_review_date && (!latestReview || r.last_review_date > latestReview)) {
      latestReview = r.last_review_date;
    }
  }

  return {
    total: records.length,
    compliant,
    in_progress,
    pending_review,
    pending_docs_count,
    last_review_date: latestReview,
  };
}

export function formatCurrencyINR(amount: number | string | null | undefined): string {
  const num = Number(amount ?? 0);
  if (Number.isNaN(num)) return '₹0.00';
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

