import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCurrencyINR } from '../shared/rules';
import type {
  Booking,
  Hotel,
  HousekeepingTask,
  Room,
  RoomStatus,
  RoomType,
  TaskPriority,
  TaskType,
  User,
} from '../shared/types';
import { DashboardShell, type NavItem } from './Layout';
import { StatusText } from './StatusText';

const MANAGER_NAV: NavItem[] = [
  { id: 'overview', label: 'Operations Hub', icon: 'dashboard' },
  { id: 'room-types', label: 'Room Types', icon: 'room-types' },
  { id: 'rooms', label: 'Rooms & Status', icon: 'rooms' },
  { id: 'bookings', label: 'Bookings & Desk', icon: 'bookings' },
  { id: 'guests', label: 'Guest Directory', icon: 'guests' },
  { id: 'housekeeping', label: 'Housekeeping', icon: 'housekeeping' },
];

interface GuestSummary {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  total_bookings: number;
  latest_checkout: string;
  total_spent: number;
}

interface StaffSummary {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  is_active: number;
  open_tasks: number;
}

export function ManagerWorkspace({
  user,
  token,
  onViewPublic,
  onSignOut,
  notify,
}: {
  user: User;
  token: string;
  onViewPublic: () => void;
  onSignOut: () => void;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState('overview');
  const [hotel, setHotel] = useState<Hotel | null>(null);
  const [roomStats, setRoomStats] = useState<Record<string, number>>({});
  const [bookingStats, setBookingStats] = useState<Record<string, number>>({});
  const [recentBookings, setRecentBookings] = useState<Booking[]>([]);
  const [openTasks, setOpenTasks] = useState<HousekeepingTask[]>([]);

  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [roomFilter, setRoomFilter] = useState('');
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [bookingFilter, setBookingFilter] = useState('');
  const [guests, setGuests] = useState<GuestSummary[]>([]);
  const [hkStaff, setHkStaff] = useState<StaffSummary[]>([]);
  const [hkRooms, setHkRooms] = useState<Room[]>([]);
  const [hkTasks, setHkTasks] = useState<HousekeepingTask[]>([]);

  // Room Type Form
  const [showRtForm, setShowRtForm] = useState(false);
  const [rtName, setRtName] = useState('');
  const [rtPrice, setRtPrice] = useState('4999');
  const [rtCap, setRtCap] = useState('2');
  const [rtBed, setRtBed] = useState('King Bed');
  const [rtAmenities, setRtAmenities] = useState('Free Wi-Fi, AC, Smart TV, Breakfast Included');
  const [rtDesc, setRtDesc] = useState('');

  // Room Form
  const [showRoomForm, setShowRoomForm] = useState(false);
  const [newRoomTypeId, setNewRoomTypeId] = useState('');
  const [newRoomNumber, setNewRoomNumber] = useState('');
  const [newRoomFloor, setNewRoomFloor] = useState('1');

  // Task Assignment Form
  const [taskRoomId, setTaskRoomId] = useState('');
  const [taskStaffId, setTaskStaffId] = useState('');
  const [taskType, setTaskType] = useState<TaskType>('checkout_clean');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskNotes, setTaskNotes] = useState('');

  // New Staff Form
  const [showStaffForm, setShowStaffForm] = useState(false);
  const [sName, setSName] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sPass, setSPass] = useState('');

  async function loadAll() {
    try {
      const [dash, rtRes, rRes, bRes, gRes, hkRes] = await Promise.all([
        apiRequest<{
          hotel: Hotel;
          roomStats: Record<string, number>;
          bookingStats: Record<string, number>;
          recentBookings: Booking[];
          openTasks: HousekeepingTask[];
        }>('/api/manager/dashboard', { token }),
        apiRequest<{ roomTypes: RoomType[] }>('/api/manager/room-types', { token }),
        apiRequest<{ rooms: Room[] }>(`/api/manager/rooms?status=${encodeURIComponent(roomFilter)}`, { token }),
        apiRequest<{ bookings: Booking[] }>(`/api/manager/bookings?status=${encodeURIComponent(bookingFilter)}`, { token }),
        apiRequest<{ guests: GuestSummary[] }>('/api/manager/guests', { token }),
        apiRequest<{ staff: StaffSummary[]; rooms: Room[]; tasks: HousekeepingTask[] }>('/api/manager/housekeeping', { token }),
      ]);
      setHotel(dash.hotel);
      setRoomStats(dash.roomStats || {});
      setBookingStats(dash.bookingStats || {});
      setRecentBookings(dash.recentBookings);
      setOpenTasks(dash.openTasks);
      setRoomTypes(rtRes.roomTypes);
      setRooms(rRes.rooms);
      setBookings(bRes.bookings);
      setGuests(gRes.guests);
      setHkStaff(hkRes.staff);
      setHkRooms(hkRes.rooms);
      setHkTasks(hkRes.tasks);

      if (!newRoomTypeId && rtRes.roomTypes.length > 0) setNewRoomTypeId(String(rtRes.roomTypes[0].id));
      if (!taskRoomId && hkRes.rooms.length > 0) setTaskRoomId(String(hkRes.rooms[0].id));
      const firstActiveStaff = hkRes.staff.find((s) => s.is_active);
      if (!taskStaffId && firstActiveStaff) setTaskStaffId(String(firstActiveStaff.id));
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load hotel operations.');
    }
  }

  useEffect(() => {
    loadAll();
  }, [token, roomFilter, bookingFilter]);

  async function handleCreateRoomType(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/api/manager/room-types', {
        method: 'POST',
        token,
        body: {
          name: rtName,
          base_price: Number(rtPrice),
          capacity: Number(rtCap),
          bed_type: rtBed,
          amenities: rtAmenities,
          description: rtDesc || rtName,
        },
      });
      notify('success', 'Room category added.');
      setRtName('');
      setRtDesc('');
      setShowRtForm(false);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create room category.');
    }
  }

  async function handleDeleteRoomType(id: number) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/manager/room-types/${id}`, { method: 'DELETE', token });
      notify('success', res.message);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function handleCreateRoom(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/manager/rooms', {
        method: 'POST',
        token,
        body: {
          room_type_id: Number(newRoomTypeId),
          room_number: newRoomNumber,
          floor: Number(newRoomFloor),
        },
      });
      notify('success', res.message);
      setNewRoomNumber('');
      setShowRoomForm(false);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to add room.');
    }
  }

  async function handleUpdateRoomStatus(roomId: number, status: RoomStatus) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/manager/rooms/${roomId}/status`, {
        method: 'PATCH',
        token,
        body: { status },
      });
      notify('success', res.message);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Update failed.');
    }
  }

  async function handleBookingAction(bookingId: number, action: 'confirm' | 'check-in' | 'check-out' | 'cancel') {
    try {
      const res = await apiRequest<{ message: string }>(`/api/manager/bookings/${bookingId}/${action}`, {
        method: 'POST',
        token,
      });
      notify('success', res.message);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Booking update failed.');
    }
  }

  async function handleAssignTask(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/manager/housekeeping/tasks', {
        method: 'POST',
        token,
        body: {
          room_id: Number(taskRoomId),
          staff_id: Number(taskStaffId),
          task_type: taskType,
          priority: taskPriority,
          notes: taskNotes,
        },
      });
      notify('success', res.message);
      setTaskNotes('');
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Task assignment failed.');
    }
  }

  async function handleCreateStaff(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/manager/housekeeping/staff', {
        method: 'POST',
        token,
        body: { full_name: sName, email: sEmail, phone: sPhone, password: sPass },
      });
      notify('success', res.message);
      setSName('');
      setSEmail('');
      setSPhone('');
      setSPass('');
      setShowStaffForm(false);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to create staff account.');
    }
  }

  async function handleToggleStaff(staffId: number) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/manager/housekeeping/staff/${staffId}/toggle`, {
        method: 'PATCH',
        token,
      });
      notify('success', res.message);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update staff status.');
    }
  }

  return (
    <DashboardShell
      user={user}
      navItems={MANAGER_NAV}
      activeTab={tab}
      onSelectTab={setTab}
      onViewPublic={onViewPublic}
      onSignOut={onSignOut}
      heading={`${hotel?.name || 'Hotel'} — ${
        tab === 'overview'
          ? 'Operations Hub'
          : tab === 'room-types'
          ? 'Room Categories'
          : tab === 'rooms'
          ? 'Rooms & Live Status'
          : tab === 'bookings'
          ? 'Bookings & Desk'
          : tab === 'guests'
          ? 'Guest Directory'
          : 'Housekeeping Coordination'
      }`}
    >
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Available / Total Rooms</div>
              <div className="text-2xl font-bold text-slate-900 font-mono-num mt-1">
                {roomStats.available_rooms || 0} / {roomStats.total_rooms || 0}
              </div>
              <div className="text-xs text-slate-600 mt-1 font-mono-num">
                {roomStats.occupied_rooms || 0} Occupied · {roomStats.dirty_rooms || 0} Dirty
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Pending Approvals</div>
              <div className="text-2xl font-bold text-amber-700 font-mono-num mt-1">
                {bookingStats.pending_bookings || 0}
              </div>
              <div className="text-xs text-slate-600 mt-1">Awaiting front-desk review</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Today's Arrivals / Departures</div>
              <div className="text-2xl font-bold text-blue-700 font-mono-num mt-1">
                {bookingStats.todays_arrivals || 0} / {bookingStats.todays_departures || 0}
              </div>
              <div className="text-xs text-slate-600 mt-1">Scheduled for today</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Hotel Revenue</div>
              <div className="text-2xl font-bold text-slate-900 font-mono-num mt-1">
                {formatCurrencyINR(bookingStats.hotel_revenue)}
              </div>
              <div className="text-xs text-slate-600 mt-1">Confirmed & active stays</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-slate-900">Room Status Breakdown</h2>
                <button type="button" onClick={() => setTab('rooms')} className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer">
                  Open Room Board
                </button>
              </div>
              <div className="space-y-3 text-sm">
                {[
                  { label: 'Available', val: roomStats.available_rooms || 0, color: 'bg-emerald-600' },
                  { label: 'Occupied', val: roomStats.occupied_rooms || 0, color: 'bg-blue-600' },
                  { label: 'Dirty', val: roomStats.dirty_rooms || 0, color: 'bg-amber-500' },
                  { label: 'Cleaning', val: roomStats.cleaning_rooms || 0, color: 'bg-teal-600' },
                  { label: 'Maintenance', val: roomStats.maintenance_rooms || 0, color: 'bg-rose-600' },
                ].map((item) => {
                  const total = Math.max(1, roomStats.total_rooms || 1);
                  return (
                    <div key={item.label}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="font-medium text-slate-700">{item.label}</span>
                        <span className="font-mono-num font-semibold">{item.val}</span>
                      </div>
                      <div className="h-2 bg-slate-100 rounded overflow-hidden">
                        <div className={`h-full ${item.color}`} style={{ width: `${Math.round((item.val / total) * 100)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-slate-900">Active Housekeeping Queue</h2>
                <button type="button" onClick={() => setTab('housekeeping')} className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer">
                  Assign Tasks
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="pb-2">Room</th>
                      <th className="pb-2">Staff</th>
                      <th className="pb-2">Priority</th>
                      <th className="pb-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {openTasks.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-slate-500">No open housekeeping tasks.</td>
                      </tr>
                    ) : (
                      openTasks.map((t) => (
                        <tr key={t.id}>
                          <td className="py-2.5 font-semibold font-mono-num">Room {t.room_number}</td>
                          <td className="py-2.5 text-slate-700">{t.staff_name}</td>
                          <td className="py-2.5"><StatusText value={t.priority} /></td>
                          <td className="py-2.5"><StatusText value={t.status} /></td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-slate-900">Recent Hotel Bookings</h2>
              <button type="button" onClick={() => setTab('bookings')} className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer">
                Manage Desk
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="pb-2.5 pr-4">Code</th>
                    <th className="pb-2.5 px-3">Guest</th>
                    <th className="pb-2.5 px-3">Room</th>
                    <th className="pb-2.5 px-3">Dates</th>
                    <th className="pb-2.5 px-4 text-right">Amount</th>
                    <th className="pb-2.5 pl-6 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentBookings.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 pr-4 font-mono-num text-xs font-semibold text-blue-700 whitespace-nowrap">{b.booking_code}</td>
                      <td className="py-2.5 px-3 font-medium whitespace-nowrap">{b.guest_name}</td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">{b.room_type_name} · Rm {b.room_number}</td>
                      <td className="py-2.5 px-3 font-mono-num text-xs text-slate-600 whitespace-nowrap">{b.check_in_date} &rarr; {b.check_out_date}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num whitespace-nowrap">{formatCurrencyINR(b.total_amount)}</td>
                      <td className="py-2.5 pl-6 text-right whitespace-nowrap"><StatusText value={b.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'room-types' && (
        <div className="space-y-5">
          <div className="flex justify-between items-center">
            <p className="text-sm text-slate-600">Configure room categories, nightly rates, and capacity.</p>
            <button type="button" onClick={() => setShowRtForm(!showRtForm)} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg cursor-pointer">
              <Plus className="w-4 h-4" /> Add Room Type
            </button>
          </div>

          {showRtForm && (
            <form onSubmit={handleCreateRoomType} className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="rt-name" className="block text-xs font-semibold text-slate-700 mb-1">Category Name</label>
                <input id="rt-name" type="text" required value={rtName} onChange={(e) => setRtName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div>
                <label htmlFor="rt-price" className="block text-xs font-semibold text-slate-700 mb-1">Nightly Rate (₹)</label>
                <input id="rt-price" type="number" min="1" required value={rtPrice} onChange={(e) => setRtPrice(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <div>
                <label htmlFor="rt-cap" className="block text-xs font-semibold text-slate-700 mb-1">Max Guests</label>
                <input id="rt-cap" type="number" min="1" max="12" required value={rtCap} onChange={(e) => setRtCap(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <div>
                <label htmlFor="rt-bed" className="block text-xs font-semibold text-slate-700 mb-1">Bed Type</label>
                <input id="rt-bed" type="text" required value={rtBed} onChange={(e) => setRtBed(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div className="sm:col-span-3">
                <label htmlFor="rt-amen" className="block text-xs font-semibold text-slate-700 mb-1">Amenities</label>
                <input id="rt-amen" type="text" value={rtAmenities} onChange={(e) => setRtAmenities(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
              </div>
              <div className="sm:col-span-4 flex items-center justify-between gap-4">
                <input type="text" aria-label="Category description" placeholder="Brief room description..." value={rtDesc} onChange={(e) => setRtDesc(e.target.value)} className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg cursor-pointer">Save Category</button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {roomTypes.map((rt) => (
              <div key={rt.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                <img src={rt.image_url} alt={rt.name} referrerPolicy="no-referrer" className="w-full h-44 object-cover" />
                <div className="p-5 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-xs text-slate-500">
                      Max {rt.capacity} Guests · {rt.bed_type} · {rt.room_count ?? 0} Rooms
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-1">{rt.name}</h3>
                    <p className="text-xs text-slate-600 mt-1">{rt.description}</p>
                    <p className="text-xs text-teal-700 mt-2">{rt.amenities}</p>
                  </div>
                  <div className="pt-3 mt-4 border-t border-slate-200 flex items-center justify-between">
                    <span className="font-mono-num text-base font-bold text-slate-900">
                      {formatCurrencyINR(rt.base_price)}<span className="text-xs font-normal text-slate-500">/night</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDeleteRoomType(rt.id)}
                      aria-label={`Delete ${rt.name}`}
                      className="p-1.5 text-rose-600 border border-rose-200 hover:bg-rose-50 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'rooms' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
              {['', 'available', 'occupied', 'dirty', 'cleaning', 'maintenance'].map((st) => (
                <button
                  key={st || 'all'}
                  type="button"
                  onClick={() => setRoomFilter(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                    roomFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st || 'All'}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setShowRoomForm(!showRoomForm)} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg cursor-pointer">
              <Plus className="w-4 h-4" /> Add Room
            </button>
          </div>

          {showRoomForm && (
            <form onSubmit={handleCreateRoom} className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label htmlFor="rm-rt" className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                <select id="rm-rt" value={newRoomTypeId} onChange={(e) => setNewRoomTypeId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg">
                  {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="rm-num" className="block text-xs font-semibold text-slate-700 mb-1">Room Number</label>
                <input id="rm-num" type="text" required value={newRoomNumber} onChange={(e) => setNewRoomNumber(e.target.value)} placeholder="e.g. 205" className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <div>
                <label htmlFor="rm-fl" className="block text-xs font-semibold text-slate-700 mb-1">Floor</label>
                <input id="rm-fl" type="number" min="0" max="100" required value={newRoomFloor} onChange={(e) => setNewRoomFloor(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <button type="submit" className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg cursor-pointer">Save Room</button>
            </form>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Room</th>
                    <th className="px-4 py-3">Floor</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Current Guest</th>
                    <th className="px-4 py-3">Live Status</th>
                    <th className="px-4 py-3 text-right">Manual Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {rooms.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono-num font-bold text-slate-900">{r.room_number}</td>
                      <td className="px-4 py-3 font-mono-num text-xs text-slate-600">Floor {r.floor}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{r.room_type_name}</div>
                        <div className="text-xs text-slate-500 font-mono-num">{formatCurrencyINR(r.base_price)}/night</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">{r.current_guest || '—'}</td>
                      <td className="px-4 py-3"><StatusText value={r.status} /></td>
                      <td className="px-4 py-3 text-right">
                        {['available', 'dirty', 'maintenance'].includes(r.status) ? (
                          <select
                            aria-label={`Change status for Room ${r.room_number}`}
                            value={r.status}
                            onChange={(e) => handleUpdateRoomStatus(r.id, e.target.value as RoomStatus)}
                            className="px-2.5 py-1 text-xs border border-slate-300 rounded-lg"
                          >
                            <option value="available">Available</option>
                            <option value="dirty">Dirty</option>
                            <option value="maintenance">Maintenance</option>
                          </select>
                        ) : (
                          <span className="text-xs text-slate-400 italic">Synced by active workflow</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'bookings' && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="inline-flex flex-wrap gap-1 p-1 bg-slate-100 rounded-lg">
              {['', 'pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled'].map((st) => (
                <button
                  key={st || 'all'}
                  type="button"
                  onClick={() => setBookingFilter(st)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize cursor-pointer ${
                    bookingFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st ? st.replace('_', ' ') : 'All'}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Guest</th>
                    <th className="px-4 py-3">Room</th>
                    <th className="px-4 py-3">Dates</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Front Desk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {bookings.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono-num text-xs font-semibold text-blue-700">{b.booking_code}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{b.guest_name}</div>
                        <div className="text-xs text-slate-500">{b.guest_phone}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium">Room {b.room_number}</div>
                        <div className="text-xs text-slate-500">{b.room_type_name} ({b.room_status})</div>
                      </td>
                      <td className="px-4 py-3 font-mono-num text-xs text-slate-600">{b.check_in_date} &rarr; {b.check_out_date}</td>
                      <td className="px-4 py-3 text-right font-mono-num font-semibold">{formatCurrencyINR(b.total_amount)}</td>
                      <td className="px-4 py-3"><StatusText value={b.status} /></td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {b.status === 'pending' && (
                            <button
                              type="button"
                              onClick={() => handleBookingAction(b.id, 'confirm')}
                              aria-label={`Confirm booking ${b.booking_code}`}
                              className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded cursor-pointer"
                            >
                              Confirm
                            </button>
                          )}
                          {b.status === 'confirmed' && (
                            <button
                              type="button"
                              onClick={() => handleBookingAction(b.id, 'check-in')}
                              aria-label={`Check in booking ${b.booking_code}`}
                              className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer"
                            >
                              Check In
                            </button>
                          )}
                          {b.status === 'checked_in' && (
                            <button
                              type="button"
                              onClick={() => handleBookingAction(b.id, 'check-out')}
                              aria-label={`Check out booking ${b.booking_code}`}
                              className="px-2.5 py-1 text-xs font-semibold text-white bg-[#0F9D92] hover:bg-[#0D7E75] rounded cursor-pointer"
                            >
                              Check Out
                            </button>
                          )}
                          {['pending', 'confirmed'].includes(b.status) && (
                            <button
                              type="button"
                              onClick={() => handleBookingAction(b.id, 'cancel')}
                              aria-label={`Cancel booking ${b.booking_code}`}
                              className="px-2.5 py-1 text-xs font-semibold text-rose-700 border border-rose-200 hover:bg-rose-50 rounded cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'guests' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Guest Name</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Stays</th>
                  <th className="px-4 py-3">Latest Check-Out</th>
                  <th className="px-4 py-3 text-right">Total Spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {guests.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-semibold text-slate-900">{g.full_name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{g.email} · {g.phone}</td>
                    <td className="px-4 py-3 font-mono-num">{g.total_bookings}</td>
                    <td className="px-4 py-3 font-mono-num text-xs text-slate-600">{g.latest_checkout}</td>
                    <td className="px-4 py-3 text-right font-mono-num font-semibold">{formatCurrencyINR(g.total_spent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'housekeeping' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleAssignTask} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900">Assign Cleaning Task</h2>
              <div>
                <label htmlFor="hk-room" className="block text-xs font-semibold text-slate-700 mb-1">Room</label>
                <select id="hk-room" value={taskRoomId} onChange={(e) => setTaskRoomId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" required>
                  {hkRooms.map((r) => (
                    <option key={r.id} value={r.id}>Room {r.room_number} ({r.room_type_name} — {r.status})</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="hk-staff" className="block text-xs font-semibold text-slate-700 mb-1">Assign To Staff</label>
                <select id="hk-staff" value={taskStaffId} onChange={(e) => setTaskStaffId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" required>
                  {hkStaff.filter((s) => s.is_active).map((s) => (
                    <option key={s.id} value={s.id}>{s.full_name} ({s.open_tasks} open)</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="hk-type" className="block text-xs font-semibold text-slate-700 mb-1">Task Type</label>
                  <select id="hk-type" value={taskType} onChange={(e) => setTaskType(e.target.value as TaskType)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg">
                    <option value="checkout_clean">Checkout Clean</option>
                    <option value="daily_service">Daily Service</option>
                    <option value="deep_clean">Deep Clean</option>
                    <option value="maintenance_check">Maintenance Check</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="hk-prio" className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                  <select id="hk-prio" value={taskPriority} onChange={(e) => setTaskPriority(e.target.value as TaskPriority)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg">
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                    <option value="low">Low</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="hk-notes" className="block text-xs font-semibold text-slate-700 mb-1">Instructions</label>
                <textarea id="hk-notes" rows={2} value={taskNotes} onChange={(e) => setTaskNotes(e.target.value)} placeholder="Special instructions..." className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <button type="submit" className="w-full py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer">
                Dispatch Task
              </button>
            </form>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">Housekeeping Roster</h2>
                <button type="button" onClick={() => setShowStaffForm(!showStaffForm)} className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F9D92] rounded-lg cursor-pointer">
                  Add Staff
                </button>
              </div>

              {showStaffForm && (
                <form onSubmit={handleCreateStaff} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200">
                  <input type="text" required placeholder="Full name" value={sName} onChange={(e) => setSName(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg" />
                  <input type="email" required placeholder="Email" value={sEmail} onChange={(e) => setSEmail(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg" />
                  <input type="text" required placeholder="Phone" value={sPhone} onChange={(e) => setSPhone(e.target.value)} className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg" />
                  <div className="flex gap-1">
                    <input type="password" required minLength={8} placeholder="Password" value={sPass} onChange={(e) => setSPass(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg" />
                    <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg cursor-pointer">Add</button>
                  </div>
                </form>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-500">
                    <tr>
                      <th className="pb-2">Staff</th>
                      <th className="pb-2">Open</th>
                      <th className="pb-2">Status</th>
                      <th className="pb-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {hkStaff.map((s) => (
                      <tr key={s.id}>
                        <td className="py-2.5">
                          <div className="font-semibold text-slate-900">{s.full_name}</div>
                          <div className="text-slate-500">{s.email}</div>
                        </td>
                        <td className="py-2.5 font-mono-num">{s.open_tasks}</td>
                        <td className="py-2.5"><StatusText value={s.is_active ? 'active' : 'suspended'} /></td>
                        <td className="py-2.5 text-right">
                          <button type="button" onClick={() => handleToggleStaff(s.id)} className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer">
                            {s.is_active ? 'Deactivate' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h2 className="text-base font-bold text-slate-900">Property Housekeeping Tasks</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Room</th>
                    <th className="px-4 py-3">Staff</th>
                    <th className="px-4 py-3">Type & Priority</th>
                    <th className="px-4 py-3">Notes & Remarks</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {hkTasks.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold font-mono-num">Room {t.room_number}</div>
                        <div className="text-xs text-slate-500">Room: {t.room_status}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{t.staff_name}</td>
                      <td className="px-4 py-3">
                        <div className="text-xs capitalize">{t.task_type.replace(/_/g, ' ')}</div>
                        <StatusText value={t.priority} />
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div>{t.notes || '—'}</div>
                        {t.staff_remarks && <div className="text-teal-700 mt-0.5">Staff: {t.staff_remarks}</div>}
                      </td>
                      <td className="px-4 py-3"><StatusText value={t.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </DashboardShell>
  );
}
