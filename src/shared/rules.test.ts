import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBookingTotal,
  calculateNights,
  canCheckIn,
  canCheckOut,
  datesOverlap,
  nextRoomStatusOnTaskTransition,
  validateBookingDateRange,
} from './rules';

test('calculates nights and server-side total accurately', () => {
  assert.equal(calculateNights('2026-12-10', '2026-12-13'), 3);
  assert.equal(calculateBookingTotal(5499, 3), 16497);
});

test('validates booking date constraints', () => {
  assert.equal(validateBookingDateRange('2026-12-10', '2026-12-12', '2026-12-03'), null);
  assert.match(validateBookingDateRange('2026-12-01', '2026-12-05', '2026-12-03') || '', /past/);
  assert.match(validateBookingDateRange('2026-12-10', '2026-12-10', '2026-12-03') || '', /after/);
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
  assert.equal(nextRoomStatusOnTaskTransition('in_progress'), 'cleaning');
  assert.equal(nextRoomStatusOnTaskTransition('completed'), 'available');
});
