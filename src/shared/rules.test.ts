import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysIsoSafe,
  calculateBookingTotal,
  calculateNights,
  canCheckIn,
  canCheckOut,
  datesOverlap,
  isValidIsoDate,
  nextRoomStatusOnTaskTransition,
  parsePositiveInt,
  summarizeComplianceRecords,
  validateBookingDateRange,
  validateComplianceTransition,
} from './rules';

test('validates ISO calendar dates and adds days safely', () => {
  assert.equal(isValidIsoDate('2026-12-10'), true);
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(isValidIsoDate('not-a-date'), false);
  assert.equal(addDaysIsoSafe('2026-12-30', 3), '2027-01-02');
  assert.equal(addDaysIsoSafe('bad-date', 2, '2026-12-10'), '2026-12-12');
});

test('parses strictly positive integer IDs', () => {
  assert.equal(parsePositiveInt('42'), 42);
  assert.equal(parsePositiveInt(7), 7);
  assert.equal(parsePositiveInt('0'), null);
  assert.equal(parsePositiveInt('-3'), null);
  assert.equal(parsePositiveInt('abc'), null);
  assert.equal(parsePositiveInt('12.5'), null);
});

test('calculates nights and server-side total accurately and guards invalid inputs', () => {
  assert.equal(calculateNights('2026-12-10', '2026-12-13'), 3);
  assert.equal(calculateNights('2026-02-30', '2026-03-02'), 0);
  assert.equal(calculateBookingTotal(5499, 3), 16497);
  assert.equal(calculateBookingTotal(Number.NaN, 2), 0);
  assert.equal(calculateBookingTotal(-500, 2), 0);
  assert.equal(calculateBookingTotal(5000, 0), 0);
});

test('validates booking date constraints', () => {
  assert.equal(validateBookingDateRange('2026-12-10', '2026-12-12', '2026-12-03'), null);
  assert.match(validateBookingDateRange('2026-12-01', '2026-12-05', '2026-12-03') || '', /past/);
  assert.match(validateBookingDateRange('2026-12-10', '2026-12-10', '2026-12-03') || '', /after/);
  assert.match(validateBookingDateRange('2026-02-30', '2026-03-02', '2026-02-01') || '', /valid/);
  assert.match(validateBookingDateRange('2026-12-01', '2027-03-01', '2026-12-01') || '', /60 nights/);
});

test('detects overlapping date intervals while allowing back-to-back checkout/checkin', () => {
  assert.equal(datesOverlap('2026-12-10', '2026-12-13', '2026-12-12', '2026-12-15'), true);
  assert.equal(datesOverlap('2026-12-10', '2026-12-13', '2026-12-13', '2026-12-15'), false);
});

test('enforces check-in/out and housekeeping room status state machine', () => {
  assert.equal(canCheckIn('confirmed', 'available'), true);
  assert.equal(canCheckIn('confirmed', 'dirty'), false);
  assert.equal(canCheckIn('pending', 'available'), false);
  assert.equal(canCheckOut('checked_in'), true);
  assert.equal(canCheckOut('confirmed'), false);
  assert.equal(nextRoomStatusOnTaskTransition('pending'), null);
  assert.equal(nextRoomStatusOnTaskTransition('in_progress'), 'cleaning');
  assert.equal(nextRoomStatusOnTaskTransition('completed'), 'available');
  assert.equal(nextRoomStatusOnTaskTransition('completed', 'maintenance'), 'maintenance');
});

test('requires verified evidence and completed checklist before marking ISO compliance compliant', () => {
  assert.match(
    validateComplianceTransition({
      status: 'compliant',
      checklistCompleted: 3,
      checklistTotal: 4,
      evidenceReference: 'Internal Ops Review Log',
      reviewedBy: 'Vikramaditya Rao',
      lastReviewDate: '2026-12-01',
    }) || '',
    /checklist/i
  );

  assert.match(
    validateComplianceTransition({
      status: 'compliant',
      checklistCompleted: 4,
      checklistTotal: 4,
      evidenceReference: '',
      reviewedBy: 'Vikramaditya Rao',
      lastReviewDate: '2026-12-01',
    }) || '',
    /evidence/i
  );

  assert.equal(
    validateComplianceTransition({
      status: 'compliant',
      checklistCompleted: 4,
      checklistTotal: 4,
      evidenceReference: 'SOP-9001 Service Audit Log #2026-Q4',
      reviewedBy: 'Vikramaditya Rao',
      lastReviewDate: '2026-12-01',
    }),
    null
  );

  assert.equal(
    validateComplianceTransition({
      status: 'in_progress',
      checklistCompleted: 2,
      checklistTotal: 4,
      evidenceReference: '',
      reviewedBy: '',
      lastReviewDate: '2026-12-01',
    }),
    null
  );
});

test('summarizes ISO compliance counts, pending docs, and latest review date', () => {
  const summary = summarizeComplianceRecords([
    { status: 'compliant', pending_documentation: 'None', last_review_date: '2026-11-10' },
    { status: 'in_progress', pending_documentation: 'Waste disposal log', last_review_date: '2026-12-04' },
    { status: 'pending_review', pending_documentation: 'SDS chemical binder', last_review_date: '2026-11-28' },
  ]);
  assert.deepEqual(summary, {
    total: 3,
    compliant: 1,
    in_progress: 1,
    pending_review: 1,
    pending_docs_count: 2,
    last_review_date: '2026-12-04',
  });
});

