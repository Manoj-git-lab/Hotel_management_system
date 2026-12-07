import { useEffect, useState } from 'react';
import { Printer, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { calculateNights, formatCurrencyINR } from '../shared/rules';
import type { Booking, User } from '../shared/types';
import { AccountSettingsPanel } from './AccountSettingsPanel';
import { DashboardShell, type NavItem } from './Layout';
import { RoleCompliancePanel } from './RoleCompliancePanel';
import { SafeImage } from './SafeImage';
import { StatusText } from './StatusText';
import { ConfirmDialog } from './Toast';

const GUEST_NAV: NavItem[] = [
  { id: 'bookings', label: 'My Bookings', icon: 'bookings' },
  { id: 'explore', label: 'Book a Hotel', icon: 'search' },
  { id: 'compliance', label: 'Quality & Safety', icon: 'shield' },
  { id: 'profile', label: 'My Profile', icon: 'profile' },
];

export function GuestWorkspace({
  user,
  token,
  onViewPublic,
  onExploreHotels,
  onSignOut,
  onUserRefresh,
  onTokenRefresh,
  notify,
}: {
  user: User;
  token: string;
  onViewPublic: () => void;
  onExploreHotels: () => void;
  onSignOut: () => void;
  onUserRefresh: () => void;
  onTokenRefresh?: (newToken: string) => void;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState('bookings');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [receiptBooking, setReceiptBooking] = useState<Booking | null>(null);

  async function loadBookings() {
    setLoading(true);
    try {
      const res = await apiRequest<{ bookings: Booking[] }>('/api/guest/bookings', { token });
      setBookings(res.bookings);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load bookings.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBookings();
  }, [token]);

  useEffect(() => {
    if (!receiptBooking) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setReceiptBooking(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [receiptBooking]);

  async function handleCancelBooking() {
    if (!cancelTarget) return;
    try {
      const res = await apiRequest<{ message: string }>(`/api/guest/bookings/${cancelTarget.id}/cancel`, {
        method: 'POST',
        token,
      });
      notify('success', res.message);
      setCancelTarget(null);
      loadBookings();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Cancellation failed.');
    }
  }

  const activeCount = bookings.filter((b) => ['pending', 'confirmed', 'checked_in'].includes(b.status)).length;
  const completedCount = bookings.filter((b) => b.status === 'checked_out').length;
  const receiptNights = receiptBooking ? Math.max(1, calculateNights(receiptBooking.check_in_date, receiptBooking.check_out_date)) : 1;

  return (
    <DashboardShell
      user={user}
      navItems={GUEST_NAV}
      activeTab={tab}
      onSelectTab={(id) => {
        if (id === 'explore') {
          onExploreHotels();
          return;
        }
        setTab(id);
      }}
      onViewPublic={onViewPublic}
      onSignOut={onSignOut}
      heading={
        tab === 'profile'
          ? 'Account Profile & Password'
          : tab === 'compliance'
          ? 'Quality, Safety & Data Protection'
          : 'My Stays & Reservations'
      }
    >
      {tab === 'bookings' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Total Reservations</div>
              <div className="text-2xl font-bold text-slate-900 font-mono-num mt-1">{bookings.length}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Upcoming & Active</div>
              <div className="text-2xl font-bold text-blue-700 font-mono-num mt-1">{activeCount}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Completed Stays</div>
              <div className="text-2xl font-bold text-emerald-700 font-mono-num mt-1">{completedCount}</div>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Reservation History</h2>
            <button
              type="button"
              onClick={onExploreHotels}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              Book Another Stay
            </button>
          </div>

          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Loading your bookings...
            </div>
          ) : bookings.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-sm font-semibold text-slate-800">You have no reservations yet</p>
              <p className="text-xs text-slate-500 mt-1">Search active hotels to book your first stay.</p>
              <button
                type="button"
                onClick={onExploreHotels}
                className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg cursor-pointer"
              >
                Explore Hotels
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {bookings.map((b) => (
                <article key={b.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col sm:flex-row">
                  <SafeImage
                    src={b.hotel_image || '/src/assets/images/hero_resort_oceanfront_1796315111757.jpg'}
                    alt={b.hotel_name || 'Hotel'}
                    className="w-full sm:w-44 h-44 sm:h-auto object-cover shrink-0"
                  />
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono-num text-xs font-semibold text-blue-700">{b.booking_code}</span>
                        <StatusText value={b.status} />
                      </div>
                      <h3 className="text-base font-bold text-slate-900 mt-1">{b.hotel_name}</h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {b.hotel_city} · {b.room_type_name} · Room {b.room_number}
                      </p>
                      <p className="text-xs text-slate-700 font-mono-num mt-2">
                        {b.check_in_date} to {b.check_out_date} · {b.num_guests} Guest{b.num_guests !== 1 ? 's' : ''}
                      </p>
                      {b.special_requests && (
                        <p className="text-xs text-slate-500 italic mt-2">"{b.special_requests}"</p>
                      )}
                    </div>

                    <div className="pt-3 mt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono-num text-base font-bold text-slate-900">
                        {formatCurrencyINR(b.total_amount)}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setReceiptBooking(b)}
                          aria-label={`View receipt for ${b.booking_code}`}
                          className="px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                        >
                          Receipt
                        </button>
                        {['pending', 'confirmed'].includes(b.status) && (
                          <button
                            type="button"
                            onClick={() => setCancelTarget(b)}
                            aria-label={`Cancel booking ${b.booking_code}`}
                            className="px-3 py-1.5 text-xs font-semibold text-rose-700 border border-rose-200 hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : tab === 'compliance' ? (
        <RoleCompliancePanel role="guest" token={token} userName={user.full_name} notify={notify} />
      ) : (
        <AccountSettingsPanel
          user={user}
          token={token}
          onUserRefresh={onUserRefresh}
          onTokenRefresh={onTokenRefresh}
          notify={notify}
        />
      )}

      {receiptBooking && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs font-mono-num font-semibold text-blue-700">{receiptBooking.booking_code}</div>
                <h2 id="receipt-dialog-title" className="text-lg font-bold text-slate-900 mt-0.5">
                  Reservation Summary
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setReceiptBooking(null)}
                aria-label="Close reservation summary"
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Property</span>
                <span className="font-semibold text-slate-900 text-right">
                  {receiptBooking.hotel_name} ({receiptBooking.hotel_city})
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Accommodation</span>
                <span className="font-medium text-slate-900 text-right">
                  {receiptBooking.room_type_name} · Room {receiptBooking.room_number}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Guest</span>
                <span className="font-medium text-slate-900 text-right">
                  {user.full_name} · {receiptBooking.num_guests} Guest{receiptBooking.num_guests !== 1 ? 's' : ''}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Stay Dates</span>
                <span className="font-mono-num text-slate-900 text-right">
                  {receiptBooking.check_in_date} &rarr; {receiptBooking.check_out_date} ({receiptNights} Night
                  {receiptNights !== 1 ? 's' : ''})
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-500">Status</span>
                <StatusText value={receiptBooking.status} />
              </div>
              {receiptBooking.special_requests && (
                <div className="pt-2 border-t border-slate-100">
                  <div className="text-xs font-semibold text-slate-500 mb-1">Special Requests</div>
                  <p className="text-xs text-slate-700">{receiptBooking.special_requests}</p>
                </div>
              )}
              <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
                <span className="font-semibold text-slate-900">Total Stay Amount</span>
                <span className="text-xl font-bold text-blue-700 font-mono-num">
                  {formatCurrencyINR(receiptBooking.total_amount)}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Print Summary
              </button>
              <button
                type="button"
                onClick={() => setReceiptBooking(null)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#14213D] hover:bg-[#1E2F54] rounded-lg cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancel Reservation"
        message={
          cancelTarget
            ? `Cancel booking ${cancelTarget.booking_code} at ${cancelTarget.hotel_name}? The reserved dates will be released immediately.`
            : ''
        }
        confirmLabel="Yes, Cancel Booking"
        onConfirm={handleCancelBooking}
        onCancel={() => setCancelTarget(null)}
      />
    </DashboardShell>
  );
}
