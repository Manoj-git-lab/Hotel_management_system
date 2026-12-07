import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus, Search, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCurrencyINR } from '../shared/rules';
import type { Booking, Hotel, HotelStatus, User } from '../shared/types';
import { AccountSettingsPanel } from './AccountSettingsPanel';
import { DashboardShell, type NavItem } from './Layout';
import { RoleCompliancePanel } from './RoleCompliancePanel';
import { StatusText } from './StatusText';
import { ConfirmDialog } from './Toast';

const ADMIN_NAV: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: 'dashboard' },
  { id: 'hotels', label: 'Manage Hotels', icon: 'hotels' },
  { id: 'users', label: 'Users & Managers', icon: 'users' },
  { id: 'bookings', label: 'All Bookings', icon: 'bookings' },
  { id: 'compliance', label: 'ISO Compliance', icon: 'shield' },
  { id: 'account', label: 'My Account', icon: 'profile' },
];

interface AdminDashboardStats {
  total_hotels: number;
  active_hotels: number;
  pending_hotels: number;
  total_users: number;
  total_guests: number;
  total_managers: number;
  total_housekeeping: number;
  total_rooms: number;
  occupied_rooms: number;
  total_bookings: number;
  total_revenue: number;
  occupancy_rate: number;
}

interface HotelPerf {
  id: number;
  name: string;
  city: string;
  status: HotelStatus;
  star_rating: number;
  room_count: number;
  booking_count: number;
  paid_booking_count: number;
  revenue: number;
}

export function AdminWorkspace({
  user,
  token,
  onViewPublic,
  onSignOut,
  onUserRefresh,
  onTokenRefresh,
  notify,
}: {
  user: User;
  token: string;
  onViewPublic: () => void;
  onSignOut: () => void;
  onUserRefresh: () => void;
  onTokenRefresh?: (newToken: string) => void;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState('overview');
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [hotelPerf, setHotelPerf] = useState<HotelPerf[]>([]);
  const [recentBookings, setRecentBookings] = useState<Booking[]>([]);
  const [hotels, setHotels] = useState<Hotel[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);

  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [bookingHotelFilter, setBookingHotelFilter] = useState('');
  const [bookingStatusFilter, setBookingStatusFilter] = useState('');
  const [bookingSearch, setBookingSearch] = useState('');
  const [revStatusFilter, setRevStatusFilter] = useState<'all' | 'active'>('all');
  const [revSort, setRevSort] = useState<'revenue' | 'bookings' | 'name'>('revenue');

  // Create / Edit Hotel Form State
  const [showHotelForm, setShowHotelForm] = useState(false);
  const [editingHotelId, setEditingHotelId] = useState<number | null>(null);
  const [hName, setHName] = useState('');
  const [hCity, setHCity] = useState('');
  const [hAddress, setHAddress] = useState('');
  const [hStar, setHStar] = useState(4);
  const [hPhone, setHPhone] = useState('');
  const [hEmail, setHEmail] = useState('');
  const [hImageUrl, setHImageUrl] = useState('');
  const [hStatus, setHStatus] = useState<HotelStatus>('active');
  const [hDesc, setHDesc] = useState('');
  const [deleteHotelTarget, setDeleteHotelTarget] = useState<Hotel | null>(null);

  // Create Manager Form State
  const [showMgrForm, setShowMgrForm] = useState(false);
  const [mName, setMName] = useState('');
  const [mEmail, setMEmail] = useState('');
  const [mPhone, setMPhone] = useState('');
  const [mPassword, setMPassword] = useState('');
  const [mHotelId, setMHotelId] = useState('');

  const loadOverviewAndHotels = useCallback(async () => {
    try {
      const [dash, hRes] = await Promise.all([
        apiRequest<{ stats: AdminDashboardStats; hotelPerformance: HotelPerf[]; recentBookings: Booking[] }>(
          '/api/admin/dashboard',
          { token }
        ),
        apiRequest<{ hotels: Hotel[] }>('/api/admin/hotels', { token }),
      ]);
      setStats(dash.stats);
      setHotelPerf(dash.hotelPerformance);
      setRecentBookings(dash.recentBookings);
      setHotels(hRes.hotels);
      if (hRes.hotels.length > 0) {
        setMHotelId((prev) =>
          prev && hRes.hotels.some((h) => String(h.id) === prev) ? prev : String(hRes.hotels[0].id)
        );
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load admin overview.');
    }
  }, [token, notify]);

  const loadUsers = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        role: roleFilter,
        status: statusFilter,
        q: userSearch.trim(),
      });
      const uRes = await apiRequest<{ users: User[] }>(`/api/admin/users?${params.toString()}`, { token });
      setUsers(uRes.users);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load users.');
    }
  }, [token, roleFilter, statusFilter, userSearch, notify]);

  const loadBookings = useCallback(async () => {
    try {
      const params = new URLSearchParams({
        hotel_id: bookingHotelFilter,
        status: bookingStatusFilter,
        q: bookingSearch.trim(),
      });
      const bRes = await apiRequest<{ bookings: Booking[] }>(`/api/admin/bookings?${params.toString()}`, { token });
      setBookings(bRes.bookings);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load bookings.');
    }
  }, [token, bookingHotelFilter, bookingStatusFilter, bookingSearch, notify]);

  function loadAll() {
    loadOverviewAndHotels();
    loadUsers();
    loadBookings();
  }

  useEffect(() => {
    loadOverviewAndHotels();
  }, [token]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  function openNewHotelForm() {
    setEditingHotelId(null);
    setHName('');
    setHCity('');
    setHAddress('');
    setHStar(4);
    setHPhone('');
    setHEmail('');
    setHImageUrl('');
    setHStatus('active');
    setHDesc('');
    setShowHotelForm(true);
  }

  function openEditHotelForm(h: Hotel) {
    setEditingHotelId(h.id);
    setHName(h.name);
    setHCity(h.city);
    setHAddress(h.address);
    setHStar(h.star_rating);
    setHPhone(h.phone);
    setHEmail(h.email);
    setHImageUrl(h.image_url || '');
    setHStatus(h.status);
    setHDesc(h.description);
    setShowHotelForm(true);
  }

  async function handleSaveHotel(e: FormEvent) {
    e.preventDefault();
    try {
      const payload = {
        name: hName,
        city: hCity,
        address: hAddress,
        star_rating: Number(hStar),
        phone: hPhone,
        email: hEmail,
        image_url: hImageUrl,
        status: hStatus,
        description: hDesc || hName,
      };
      if (editingHotelId) {
        await apiRequest(`/api/admin/hotels/${editingHotelId}`, { method: 'PUT', token, body: payload });
        notify('success', 'Hotel updated successfully.');
      } else {
        await apiRequest('/api/admin/hotels', { method: 'POST', token, body: payload });
        notify('success', 'Hotel registered successfully.');
      }
      setShowHotelForm(false);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save hotel.');
    }
  }

  async function handleChangeHotelStatus(hotelId: number, status: HotelStatus) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/hotels/${hotelId}/status`, {
        method: 'PATCH',
        token,
        body: { status },
      });
      notify('success', res.message);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Status update failed.');
    }
  }

  async function handleDeleteHotel() {
    if (!deleteHotelTarget) return;
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/hotels/${deleteHotelTarget.id}`, {
        method: 'DELETE',
        token,
      });
      notify('success', res.message);
      setDeleteHotelTarget(null);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Cannot delete hotel.');
      setDeleteHotelTarget(null);
    }
  }

  async function handleCreateManager(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/users/manager', {
        method: 'POST',
        token,
        body: {
          full_name: mName,
          email: mEmail,
          phone: mPhone,
          password: mPassword,
          hotel_id: Number(mHotelId),
        },
      });
      notify('success', res.message);
      setMName('');
      setMEmail('');
      setMPhone('');
      setMPassword('');
      setShowMgrForm(false);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create manager.');
    }
  }

  async function handleAssignHotel(userId: number, hotelId: number) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/users/${userId}/hotel`, {
        method: 'PATCH',
        token,
        body: { hotel_id: hotelId },
      });
      notify('success', res.message);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Assignment failed.');
    }
  }

  async function handleToggleUser(userId: number) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/users/${userId}/toggle`, {
        method: 'PATCH',
        token,
      });
      notify('success', res.message);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Action failed.');
    }
  }

  const filteredHotelPerf = hotelPerf
    .filter((h) => (revStatusFilter === 'active' ? h.status === 'active' : true))
    .slice()
    .sort((a, b) => {
      if (revSort === 'bookings') {
        return (b.booking_count - a.booking_count) || (b.revenue - a.revenue);
      }
      if (revSort === 'name') {
        return a.name.localeCompare(b.name);
      }
      return (b.revenue - a.revenue) || (b.booking_count - a.booking_count) || (a.id - b.id);
    });

  const maxRev = Math.max(1, ...filteredHotelPerf.map((h) => h.revenue || 0));
  const totalPerfRevenue = filteredHotelPerf.reduce((sum, h) => sum + (h.revenue || 0), 0);
  const totalPaidBookings = filteredHotelPerf.reduce((sum, h) => sum + (h.paid_booking_count || 0), 0);
  const avgPerProperty = filteredHotelPerf.length ? totalPerfRevenue / filteredHotelPerf.length : 0;
  const avgPerBooking = totalPaidBookings ? totalPerfRevenue / totalPaidBookings : 0;
  const topProperty = hotelPerf.slice().sort((a, b) => (b.revenue - a.revenue) || (a.id - b.id))[0];

  return (
    <DashboardShell
      user={user}
      navItems={ADMIN_NAV}
      activeTab={tab}
      onSelectTab={setTab}
      onViewPublic={onViewPublic}
      onSignOut={onSignOut}
      heading={
        tab === 'overview'
          ? 'Platform Administration Overview'
          : tab === 'hotels'
          ? 'Hotel Properties & Approvals'
          : tab === 'users'
          ? 'User Control & Manager Provisioning'
          : tab === 'bookings'
          ? 'Global Booking & Revenue Monitor'
          : tab === 'compliance'
          ? 'ISO Standards & Quality Compliance'
          : 'Account Profile & Password'
      }
    >
      {tab === 'overview' && stats && (
        <div className="space-y-6">
          {stats.pending_hotels > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-amber-900">
                  {stats.pending_hotels} Pending {stats.pending_hotels === 1 ? 'Property' : 'Properties'} Awaiting Approval
                </div>
                <p className="text-xs text-amber-800 mt-0.5">
                  Review partner applications and activate verified hotels so guests can book rooms.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab('hotels')}
                className="px-4 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer"
              >
                Review Pending Hotels
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Total Hotels</div>
              <div className="text-2xl font-bold text-slate-900 font-mono-num mt-1">{stats.total_hotels}</div>
              <div className="text-xs text-slate-600 mt-1">
                {stats.active_hotels} Active · {stats.pending_hotels} Pending
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Platform Revenue</div>
              <div className="text-2xl font-bold text-slate-900 font-mono-num mt-1">
                {formatCurrencyINR(stats.total_revenue)}
              </div>
              <div className="text-xs text-slate-600 mt-1 font-mono-num">{stats.total_bookings} Reservations</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Live Occupancy</div>
              <div className="text-2xl font-bold text-blue-700 font-mono-num mt-1">{stats.occupancy_rate}%</div>
              <div className="text-xs text-slate-600 mt-1 font-mono-num">
                {stats.occupied_rooms} / {stats.total_rooms} Rooms Occupied
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Registered Users</div>
              <div className="text-2xl font-bold text-slate-900 font-mono-num mt-1">{stats.total_users}</div>
              <div className="text-xs text-slate-600 mt-1 font-mono-num">
                {stats.total_managers} Mgrs · {stats.total_guests} Guests · {stats.total_housekeeping} HK
              </div>
            </div>
          </div>

          <section aria-labelledby="rev-by-property-heading" className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 id="rev-by-property-heading" className="text-lg font-bold text-slate-900">
                  Revenue by Hotel Property
                </h2>
                <p className="text-sm text-slate-600 mt-1">
                  Confirmed, checked-in, and checked-out stay revenue compared across {filteredHotelPerf.length}{' '}
                  {filteredHotelPerf.length === 1 ? 'property' : 'properties'}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Filter revenue properties">
                  <button
                    type="button"
                    onClick={() => setRevStatusFilter('all')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      revStatusFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All Properties
                  </button>
                  <button
                    type="button"
                    onClick={() => setRevStatusFilter('active')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      revStatusFilter === 'active' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Active Only
                  </button>
                </div>
                <select
                  aria-label="Sort property revenue"
                  value={revSort}
                  onChange={(e) => setRevSort(e.target.value as 'revenue' | 'bookings' | 'name')}
                  className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
                >
                  <option value="revenue">Sort: Highest Revenue</option>
                  <option value="bookings">Sort: Most Reservations</option>
                  <option value="name">Sort: Property Name</option>
                </select>
                <button
                  type="button"
                  onClick={() => setTab('hotels')}
                  className="px-3.5 py-2 text-xs font-semibold text-blue-700 border border-blue-200 hover:bg-blue-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Manage Hotels
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pt-5 border-t border-slate-200">
              <div>
                <div className="text-xs font-medium text-slate-500">Top Earning Property</div>
                <div className="text-sm font-bold text-slate-900 mt-1 truncate">
                  {topProperty ? topProperty.name : 'No properties'}
                </div>
                <div className="text-xs text-slate-600 font-mono-num mt-0.5">
                  {topProperty ? `${topProperty.city} · ${formatCurrencyINR(topProperty.revenue)}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500">Filtered Gross Revenue</div>
                <div className="text-lg font-bold text-slate-900 font-mono-num mt-1">
                  {formatCurrencyINR(totalPerfRevenue)}
                </div>
                <div className="text-xs text-slate-600 font-mono-num mt-0.5">
                  {totalPaidBookings} Paid {totalPaidBookings === 1 ? 'Stay' : 'Stays'}
                </div>
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500">Average per Property</div>
                <div className="text-lg font-bold text-slate-900 font-mono-num mt-1">
                  {formatCurrencyINR(avgPerProperty)}
                </div>
                <div className="text-xs text-slate-600 mt-0.5">Across {filteredHotelPerf.length} listed</div>
              </div>
              <div>
                <div className="text-xs font-medium text-slate-500">Average Stay Value</div>
                <div className="text-lg font-bold text-blue-700 font-mono-num mt-1">
                  {formatCurrencyINR(avgPerBooking)}
                </div>
                <div className="text-xs text-slate-600 mt-0.5">Per confirmed / stayed booking</div>
              </div>
            </div>

            {filteredHotelPerf.length === 0 ? (
              <div className="py-10 text-center border-t border-slate-200">
                <p className="text-sm font-semibold text-slate-900">No properties match this filter</p>
                <p className="text-xs text-slate-500 mt-1">Switch back to All Properties to inspect full platform revenue.</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border-t border-slate-200">
                {filteredHotelPerf.map((hp, index) => {
                  const pctOfMax = Math.round(((hp.revenue || 0) / maxRev) * 100);
                  const sharePct = totalPerfRevenue > 0 ? ((hp.revenue || 0) / totalPerfRevenue) * 100 : 0;
                  const avgStay = hp.paid_booking_count > 0 ? hp.revenue / hp.paid_booking_count : 0;

                  return (
                    <div key={hp.id} className="py-4 first:pt-5 last:pb-1 space-y-2.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-4">
                        <div className="flex items-baseline gap-3 min-w-0">
                          <span className="text-xs font-semibold text-slate-400 font-mono-num shrink-0">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <span className="text-sm font-bold text-slate-900">{hp.name}</span>
                              <span className="text-xs text-slate-500">
                                {hp.city} · {hp.star_rating}.0 Star · {hp.room_count} Rooms · {hp.booking_count}{' '}
                                {hp.booking_count === 1 ? 'Booking' : 'Bookings'} · <StatusText value={hp.status} />
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 shrink-0">
                          <div className="text-right">
                            <div className="text-base font-bold text-slate-900 font-mono-num">
                              {formatCurrencyINR(hp.revenue)}
                            </div>
                            <div className="text-xs text-slate-500 font-mono-num">
                              {sharePct.toFixed(1)}% share ·{' '}
                              {hp.paid_booking_count > 0 ? `Avg ${formatCurrencyINR(avgStay)}` : 'No paid stays'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setBookingHotelFilter(String(hp.id));
                              setBookingStatusFilter('');
                              setTab('bookings');
                            }}
                            className="px-3 py-1.5 text-xs font-semibold text-slate-700 hover:text-blue-700 border border-slate-200 hover:border-blue-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            View Bookings
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 pl-7">
                        <div className="flex-1 h-3.5 bg-slate-100 rounded-md overflow-hidden">
                          <div
                            className={`h-full rounded-md transition-all duration-200 ${
                              hp.revenue > 0 ? 'bg-blue-600' : 'bg-slate-300'
                            }`}
                            style={{ width: `${hp.revenue > 0 ? Math.max(pctOfMax, 2) : 0}%` }}
                          />
                        </div>
                        <span className="w-12 text-right text-xs font-medium text-slate-500 font-mono-num shrink-0">
                          {pctOfMax}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Recent Platform Bookings</h2>
                <p className="text-xs text-slate-500 mt-0.5">Latest reservations across all properties</p>
              </div>
              <button
                type="button"
                onClick={() => setTab('bookings')}
                className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                View All Bookings
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="pb-2.5">Code</th>
                    <th className="pb-2.5">Guest</th>
                    <th className="pb-2.5">Hotel Property</th>
                    <th className="pb-2.5">Stay Dates</th>
                    <th className="pb-2.5 text-right">Amount</th>
                    <th className="pb-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentBookings.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">
                        No reservations recorded on the platform yet.
                      </td>
                    </tr>
                  ) : (
                    recentBookings.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50">
                        <td className="py-3 font-mono-num font-semibold text-blue-700">{b.booking_code}</td>
                        <td className="py-3 font-medium text-slate-900">{b.guest_name}</td>
                        <td className="py-3 text-slate-600">{b.hotel_name}</td>
                        <td className="py-3 font-mono-num text-slate-500">
                          {b.check_in_date} &rarr; {b.check_out_date}
                        </td>
                        <td className="py-3 text-right font-mono-num font-semibold text-slate-900">
                          {formatCurrencyINR(b.total_amount)}
                        </td>
                        <td className="py-3 text-right">
                          <StatusText value={b.status} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {tab === 'hotels' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Approve pending listings, edit property metadata, or suspend inactive hotels.
            </p>
            <button
              type="button"
              onClick={openNewHotelForm}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add New Hotel
            </button>
          </div>

          {showHotelForm && (
            <form onSubmit={handleSaveHotel} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900">
                {editingHotelId ? 'Edit Hotel Details' : 'Register New Hotel'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div className="sm:col-span-2">
                  <label htmlFor="h-name" className="block text-xs font-semibold text-slate-700 mb-1">Hotel Name</label>
                  <input id="h-name" type="text" required value={hName} onChange={(e) => setHName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label htmlFor="h-city" className="block text-xs font-semibold text-slate-700 mb-1">City</label>
                  <input id="h-city" type="text" required value={hCity} onChange={(e) => setHCity(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label htmlFor="h-star" className="block text-xs font-semibold text-slate-700 mb-1">Stars (1–5)</label>
                  <select id="h-star" value={hStar} onChange={(e) => setHStar(Number(e.target.value))} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg">
                    {[5, 4, 3, 2, 1].map((s) => (
                      <option key={s} value={s}>{s} Star</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="h-addr" className="block text-xs font-semibold text-slate-700 mb-1">Street Address</label>
                  <input id="h-addr" type="text" required value={hAddress} onChange={(e) => setHAddress(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label htmlFor="h-phone" className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
                  <input id="h-phone" type="text" required value={hPhone} onChange={(e) => setHPhone(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label htmlFor="h-email" className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                  <input id="h-email" type="email" required value={hEmail} onChange={(e) => setHEmail(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="h-desc" className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                  <input id="h-desc" type="text" value={hDesc} onChange={(e) => setHDesc(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label htmlFor="h-image" className="block text-xs font-semibold text-slate-700 mb-1">Image URL (Optional)</label>
                  <input id="h-image" type="text" value={hImageUrl} onChange={(e) => setHImageUrl(e.target.value)} placeholder="/src/assets/images/..." className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div>
                  <label htmlFor="h-status" className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                  <select id="h-status" value={hStatus} onChange={(e) => setHStatus(e.target.value as HotelStatus)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg">
                    <option value="active">Active</option>
                    <option value="pending">Pending</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowHotelForm(false)} className="px-4 py-2 text-xs font-medium bg-slate-100 rounded-lg cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer">
                  {editingHotelId ? 'Save Changes' : 'Create Hotel'}
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Property</th>
                    <th className="px-4 py-3">City</th>
                    <th className="px-4 py-3">Managers</th>
                    <th className="px-4 py-3">Rooms</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {hotels.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No hotels registered yet. Add a property above to get started.
                      </td>
                    </tr>
                  ) : (
                    hotels.map((h) => (
                      <tr key={h.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{h.name}</div>
                          <div className="text-xs text-slate-500">{h.star_rating} Star · {h.email}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{h.city}</td>
                        <td className="px-4 py-3 text-xs text-slate-600">{h.managers || 'Unassigned'}</td>
                        <td className="px-4 py-3 font-mono-num">{h.total_rooms ?? 0}</td>
                        <td className="px-4 py-3">
                          <StatusText value={h.status} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            {h.status !== 'active' && (
                              <button
                                type="button"
                                onClick={() => handleChangeHotelStatus(h.id, 'active')}
                                aria-label={`Activate ${h.name}`}
                                className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded cursor-pointer"
                              >
                                Activate
                              </button>
                            )}
                            {h.status !== 'suspended' && (
                              <button
                                type="button"
                                onClick={() => handleChangeHotelStatus(h.id, 'suspended')}
                                aria-label={`Suspend ${h.name}`}
                                className="px-2.5 py-1 text-xs font-semibold text-amber-700 border border-amber-200 hover:bg-amber-50 rounded cursor-pointer"
                              >
                                Suspend
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditHotelForm(h)}
                              aria-label={`Edit ${h.name}`}
                              className="px-2.5 py-1 text-xs font-semibold text-blue-700 border border-blue-200 hover:bg-blue-50 rounded cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteHotelTarget(h)}
                              aria-label={`Delete ${h.name}`}
                              className="p-1.5 text-rose-600 border border-rose-200 hover:bg-rose-50 rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Search users by name, email, or phone"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search name or email..."
                  className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-56"
                />
              </div>
              <select
                aria-label="Filter users by role"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              >
                <option value="">All Roles</option>
                <option value="admin">Admin</option>
                <option value="manager">Manager</option>
                <option value="guest">Guest</option>
                <option value="housekeeping">Housekeeping</option>
              </select>
              <select
                aria-label="Filter users by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              >
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Suspended</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setShowMgrForm(!showMgrForm)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Provision Manager
            </button>
          </div>

          {showMgrForm && (
            <form onSubmit={handleCreateManager} className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
              <div>
                <label htmlFor="mgr-name" className="block text-xs font-semibold text-slate-700 mb-1">Full Name</label>
                <input id="mgr-name" type="text" required value={mName} onChange={(e) => setMName(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="mgr-email" className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                <input id="mgr-email" type="email" required value={mEmail} onChange={(e) => setMEmail(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="mgr-phone" className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
                <input id="mgr-phone" type="text" required value={mPhone} onChange={(e) => setMPhone(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="mgr-pass" className="block text-xs font-semibold text-slate-700 mb-1">Password (8+ chars)</label>
                <input id="mgr-pass" type="password" required minLength={8} value={mPassword} onChange={(e) => setMPassword(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <div className="flex gap-2">
                <select
                  aria-label="Assign Manager Hotel"
                  value={mHotelId}
                  onChange={(e) => setMHotelId(e.target.value)}
                  className="flex-1 px-2 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  {hotels.map((h) => (
                    <option key={h.id} value={h.id}>{h.name}</option>
                  ))}
                </select>
                <button type="submit" className="px-3 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg cursor-pointer">
                  Save
                </button>
              </div>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Assigned Property</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Access</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {users.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        No users match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{u.full_name}</div>
                          <div className="text-xs text-slate-500">{u.email} · {u.phone}</div>
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold uppercase text-slate-700">{u.role}</td>
                        <td className="px-4 py-3">
                          {u.role === 'manager' || u.role === 'housekeeping' ? (
                            <select
                              aria-label={`Assign hotel for ${u.full_name}`}
                              value={u.hotel_id || ''}
                              onChange={(e) => handleAssignHotel(u.id, Number(e.target.value))}
                              className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg"
                            >
                              <option value="" disabled>
                                Unassigned — Select Hotel
                              </option>
                              {hotels.map((h) => (
                                <option key={h.id} value={h.id}>{h.name}</option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-xs text-slate-500">Platform-wide</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText value={u.is_active ? 'active' : 'suspended'} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          {u.id !== user.id ? (
                            <button
                              type="button"
                              onClick={() => handleToggleUser(u.id)}
                              aria-label={`${u.is_active ? 'Suspend' : 'Activate'} ${u.full_name}`}
                              className={`px-3 py-1 text-xs font-semibold rounded border cursor-pointer ${
                                u.is_active
                                  ? 'text-rose-700 border-rose-200 hover:bg-rose-50'
                                  : 'text-emerald-700 border-emerald-200 hover:bg-emerald-50'
                              }`}
                            >
                              {u.is_active ? 'Suspend' : 'Activate'}
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">Current Session</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'bookings' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="search"
                aria-label="Search bookings by code, guest, or hotel"
                value={bookingSearch}
                onChange={(e) => setBookingSearch(e.target.value)}
                placeholder="Search code, guest, hotel..."
                className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-60"
              />
            </div>
            <select
              aria-label="Filter bookings by hotel"
              value={bookingHotelFilter}
              onChange={(e) => setBookingHotelFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            >
              <option value="">All Hotels</option>
              {hotels.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
            <select
              aria-label="Filter bookings by status"
              value={bookingStatusFilter}
              onChange={(e) => setBookingStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            >
              <option value="">All Statuses</option>
              <option value="pending">Pending</option>
              <option value="confirmed">Confirmed</option>
              <option value="checked_in">Checked In</option>
              <option value="checked_out">Checked Out</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Guest</th>
                    <th className="px-4 py-3">Hotel & Room</th>
                    <th className="px-4 py-3">Stay Dates</th>
                    <th className="px-4 py-3 text-right">Amount</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {bookings.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No reservations match the selected filters.
                      </td>
                    </tr>
                  ) : (
                    bookings.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono-num font-semibold text-blue-700">{b.booking_code}</td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{b.guest_name}</div>
                          <div className="text-xs text-slate-500">{b.guest_email}</div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900">{b.hotel_name}</div>
                          <div className="text-xs text-slate-500">{b.room_type_name} · Room {b.room_number}</div>
                        </td>
                        <td className="px-4 py-3 font-mono-num text-xs text-slate-600">
                          {b.check_in_date} &rarr; {b.check_out_date}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-num font-semibold">
                          {formatCurrencyINR(b.total_amount)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusText value={b.status} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'compliance' && (
        <RoleCompliancePanel role="admin" token={token} userName={user.full_name} notify={notify} />
      )}

      {tab === 'account' && (
        <AccountSettingsPanel
          user={user}
          token={token}
          onUserRefresh={onUserRefresh}
          onTokenRefresh={onTokenRefresh}
          notify={notify}
        />
      )}

      <ConfirmDialog
        open={Boolean(deleteHotelTarget)}
        title="Delete Hotel Property"
        message={deleteHotelTarget ? `Permanently delete "${deleteHotelTarget.name}"? Hotels with existing bookings cannot be deleted and should be suspended instead.` : ''}
        confirmLabel="Delete Hotel"
        onConfirm={handleDeleteHotel}
        onCancel={() => setDeleteHotelTarget(null)}
      />
    </DashboardShell>
  );
}
