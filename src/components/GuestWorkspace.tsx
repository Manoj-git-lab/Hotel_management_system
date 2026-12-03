import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import { formatCurrencyINR } from '../shared/rules';
import type { Booking, User } from '../shared/types';
import { DashboardShell, type NavItem } from './Layout';
import { StatusText } from './StatusText';
import { ConfirmDialog } from './Toast';

const GUEST_NAV: NavItem[] = [
  { id: 'bookings', label: 'My Bookings', icon: 'bookings' },
  { id: 'explore', label: 'Book a Hotel', icon: 'search' },
  { id: 'profile', label: 'My Profile', icon: 'profile' },
];

export function GuestWorkspace({
  user,
  token,
  onViewPublic,
  onExploreHotels,
  onSignOut,
  onUserRefresh,
  notify,
}: {
  user: User;
  token: string;
  onViewPublic: () => void;
  onExploreHotels: () => void;
  onSignOut: () => void;
  onUserRefresh: () => void;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState('bookings');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);

  const [fullName, setFullName] = useState(user.full_name);
  const [phone, setPhone] = useState(user.phone);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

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
    setFullName(user.full_name);
    setPhone(user.phone);
  }, [user]);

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

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/guest/profile', {
        method: 'PATCH',
        token,
        body: { full_name: fullName, phone },
      });
      notify('success', res.message);
      onUserRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update profile.');
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      notify('error', 'New passwords do not match.');
      return;
    }
    try {
      const res = await apiRequest<{ message: string }>('/api/guest/password', {
        method: 'PATCH',
        token,
        body: { current_password: currentPassword, new_password: newPassword },
      });
      notify('success', res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Password update failed.');
    }
  }

  const activeCount = bookings.filter((b) => ['pending', 'confirmed', 'checked_in'].includes(b.status)).length;
  const completedCount = bookings.filter((b) => b.status === 'checked_out').length;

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
      heading={tab === 'profile' ? 'Account Profile & Password' : 'My Stays & Reservations'}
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
                  <img
                    src={b.hotel_image || '/src/assets/images/hero_resort_oceanfront_1796315111757.jpg'}
                    alt={b.hotel_name || 'Hotel'}
                    referrerPolicy="no-referrer"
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

                    <div className="pt-3 mt-4 border-t border-slate-200 flex items-center justify-between">
                      <span className="font-mono-num text-base font-bold text-slate-900">
                        {formatCurrencyINR(b.total_amount)}
                      </span>
                      {['pending', 'confirmed'].includes(b.status) && (
                        <button
                          type="button"
                          onClick={() => setCancelTarget(b)}
                          aria-label={`Cancel booking ${b.booking_code}`}
                          className="px-3 py-1.5 text-xs font-semibold text-rose-700 border border-rose-200 hover:bg-rose-50 rounded-lg cursor-pointer"
                        >
                          Cancel Booking
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Personal Information</h2>
            <div>
              <label htmlFor="prof-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Full Name
              </label>
              <input
                id="prof-name"
                type="text"
                required
                minLength={2}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="prof-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Email Address
              </label>
              <input
                id="prof-email"
                type="email"
                readOnly
                value={user.email}
                className="w-full px-3 py-2 text-sm border border-slate-200 bg-slate-50 text-slate-500 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="prof-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Phone Number
              </label>
              <input
                id="prof-phone"
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              Save Profile
            </button>
          </form>

          <form onSubmit={handleChangePassword} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-bold text-slate-900">Change Password</h2>
            <div>
              <label htmlFor="pw-current" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Current Password
              </label>
              <input
                id="pw-current"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="pw-new" className="block text-xs font-semibold text-slate-700 mb-1.5">
                New Password (8+ chars)
              </label>
              <input
                id="pw-new"
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="pw-confirm" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Confirm New Password
              </label>
              <input
                id="pw-confirm"
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-semibold text-white bg-[#0F9D92] hover:bg-[#0D7E75] rounded-lg cursor-pointer"
            >
              Update Password
            </button>
          </form>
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
