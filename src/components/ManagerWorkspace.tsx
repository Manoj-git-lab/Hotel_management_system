import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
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
import { AccountSettingsPanel } from './AccountSettingsPanel';
import { DashboardShell, type NavItem } from './Layout';
import { RoleCompliancePanel } from './RoleCompliancePanel';
import { SafeImage } from './SafeImage';
import { StatusText } from './StatusText';
import { ConfirmDialog } from './Toast';

const MANAGER_NAV: NavItem[] = [
  { id: 'overview', label: 'Operations Hub', icon: 'dashboard' },
  { id: 'room-types', label: 'Room Types', icon: 'room-types' },
  { id: 'rooms', label: 'Rooms & Status', icon: 'rooms' },
  { id: 'bookings', label: 'Bookings & Desk', icon: 'bookings' },
  { id: 'guests', label: 'Guest Directory', icon: 'guests' },
  { id: 'housekeeping', label: 'Housekeeping', icon: 'housekeeping' },
  { id: 'compliance', label: 'ISO Compliance', icon: 'shield' },
  { id: 'property', label: 'Property Profile', icon: 'hotels' },
  { id: 'account', label: 'My Account', icon: 'profile' },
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

  // Room Type Form (Create & Edit)
  const [showRtForm, setShowRtForm] = useState(false);
  const [editingRtId, setEditingRtId] = useState<number | null>(null);
  const [rtName, setRtName] = useState('');
  const [rtPrice, setRtPrice] = useState('4999');
  const [rtCap, setRtCap] = useState('2');
  const [rtBed, setRtBed] = useState('King Bed');
  const [rtAmenities, setRtAmenities] = useState('Free Wi-Fi, AC, Smart TV, Breakfast Included');
  const [rtDesc, setRtDesc] = useState('');
  const [rtImageUrl, setRtImageUrl] = useState('');
  const [deleteRtTarget, setDeleteRtTarget] = useState<RoomType | null>(null);

  // Room Form
  const [showRoomForm, setShowRoomForm] = useState(false);
  const [newRoomTypeId, setNewRoomTypeId] = useState('');
  const [newRoomNumber, setNewRoomNumber] = useState('');
  const [newRoomFloor, setNewRoomFloor] = useState('1');
  const [deleteRoomTarget, setDeleteRoomTarget] = useState<Room | null>(null);

  // Property Profile Form
  const [propPhone, setPropPhone] = useState('');
  const [propEmail, setPropEmail] = useState('');
  const [propDesc, setPropDesc] = useState('');
  const [savingProp, setSavingProp] = useState(false);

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

  const loadOverview = useCallback(async () => {
    try {
      const dash = await apiRequest<{
        hotel: Hotel;
        roomStats: Record<string, number>;
        bookingStats: Record<string, number>;
        recentBookings: Booking[];
        openTasks: HousekeepingTask[];
      }>('/api/manager/dashboard', { token });
      setHotel(dash.hotel);
      if (dash.hotel) {
        setPropPhone(dash.hotel.phone || '');
        setPropEmail(dash.hotel.email || '');
        setPropDesc(dash.hotel.description || '');
      }
      setRoomStats(dash.roomStats || {});
      setBookingStats(dash.bookingStats || {});
      setRecentBookings(dash.recentBookings || []);
      setOpenTasks(dash.openTasks || []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load hotel overview.');
    }
  }, [token, notify]);

  const loadRoomTypes = useCallback(async () => {
    try {
      const rtRes = await apiRequest<{ roomTypes: RoomType[] }>('/api/manager/room-types', { token });
      setRoomTypes(rtRes.roomTypes);
      if (rtRes.roomTypes.length === 0) {
        setNewRoomTypeId('');
      } else {
        setNewRoomTypeId((prev) =>
          rtRes.roomTypes.some((rt) => String(rt.id) === prev) ? prev : String(rtRes.roomTypes[0].id)
        );
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load room categories.');
    }
  }, [token, notify]);

  const loadRooms = useCallback(async () => {
    try {
      const rRes = await apiRequest<{ rooms: Room[] }>(`/api/manager/rooms?status=${encodeURIComponent(roomFilter)}`, { token });
      setRooms(rRes.rooms);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load rooms.');
    }
  }, [token, roomFilter, notify]);

  const loadBookings = useCallback(async () => {
    try {
      const bRes = await apiRequest<{ bookings: Booking[] }>(
        `/api/manager/bookings?status=${encodeURIComponent(bookingFilter)}`,
        { token }
      );
      setBookings(bRes.bookings);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load hotel bookings.');
    }
  }, [token, bookingFilter, notify]);

  const loadGuests = useCallback(async () => {
    try {
      const gRes = await apiRequest<{ guests: GuestSummary[] }>('/api/manager/guests', { token });
      setGuests(gRes.guests);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load guest directory.');
    }
  }, [token, notify]);

  const loadHousekeeping = useCallback(async () => {
    try {
      const hkRes = await apiRequest<{ staff: StaffSummary[]; rooms: Room[]; tasks: HousekeepingTask[] }>(
        '/api/manager/housekeeping',
        { token }
      );
      setHkStaff(hkRes.staff);
      setHkRooms(hkRes.rooms);
      setHkTasks(hkRes.tasks);

      if (hkRes.rooms.length === 0) {
        setTaskRoomId('');
      } else {
        setTaskRoomId((prev) =>
          hkRes.rooms.some((r) => String(r.id) === prev) ? prev : String(hkRes.rooms[0].id)
        );
      }

      const activeStaff = hkRes.staff.filter((s) => s.is_active);
      if (activeStaff.length === 0) {
        setTaskStaffId('');
      } else {
        setTaskStaffId((prev) =>
          activeStaff.some((s) => String(s.id) === prev) ? prev : String(activeStaff[0].id)
        );
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load housekeeping queue.');
    }
  }, [token, notify]);

  function loadAll() {
    loadOverview();
    loadRoomTypes();
    loadRooms();
    loadBookings();
    loadGuests();
    loadHousekeeping();
  }

  useEffect(() => {
    loadOverview();
    loadRoomTypes();
    loadGuests();
    loadHousekeeping();
  }, [token, loadOverview, loadRoomTypes, loadGuests, loadHousekeeping]);

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  function openCreateRtForm() {
    setEditingRtId(null);
    setRtName('');
    setRtPrice('4999');
    setRtCap('2');
    setRtBed('King Bed');
    setRtAmenities('Free Wi-Fi, AC, Smart TV, Breakfast Included');
    setRtDesc('');
    setRtImageUrl('');
    setShowRtForm(true);
  }

  function openEditRtForm(rt: RoomType) {
    setEditingRtId(rt.id);
    setRtName(rt.name);
    setRtPrice(String(rt.base_price));
    setRtCap(String(rt.capacity));
    setRtBed(rt.bed_type);
    setRtAmenities(rt.amenities);
    setRtDesc(rt.description);
    setRtImageUrl(rt.image_url || '');
    setShowRtForm(true);
  }

  async function handleSaveRoomType(e: FormEvent) {
    e.preventDefault();
    try {
      const payload = {
        name: rtName,
        base_price: Number(rtPrice),
        capacity: Number(rtCap),
        bed_type: rtBed,
        amenities: rtAmenities,
        description: rtDesc || rtName,
        image_url: rtImageUrl,
      };
      if (editingRtId) {
        const res = await apiRequest<{ message: string }>(`/api/manager/room-types/${editingRtId}`, {
          method: 'PUT',
          token,
          body: payload,
        });
        notify('success', res.message);
      } else {
        await apiRequest('/api/manager/room-types', {
          method: 'POST',
          token,
          body: payload,
        });
        notify('success', 'Room category added.');
      }
      setEditingRtId(null);
      setRtName('');
      setRtDesc('');
      setRtImageUrl('');
      setShowRtForm(false);
      loadRoomTypes();
      loadRooms();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save room category.');
    }
  }

  async function handleDeleteRoomType() {
    if (!deleteRtTarget) return;
    try {
      const res = await apiRequest<{ message: string }>(`/api/manager/room-types/${deleteRtTarget.id}`, {
        method: 'DELETE',
        token,
      });
      notify('success', res.message);
      setDeleteRtTarget(null);
      loadRoomTypes();
      loadRooms();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
      setDeleteRtTarget(null);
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

  async function handleDeleteRoom() {
    if (!deleteRoomTarget) return;
    try {
      const res = await apiRequest<{ message: string }>(`/api/manager/rooms/${deleteRoomTarget.id}`, {
        method: 'DELETE',
        token,
      });
      notify('success', res.message);
      setDeleteRoomTarget(null);
      loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Cannot delete room.');
      setDeleteRoomTarget(null);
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
      loadOverview();
      loadHousekeeping();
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
      loadHousekeeping();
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
      loadHousekeeping();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update staff status.');
    }
  }

  async function handleSaveProperty(e: FormEvent) {
    e.preventDefault();
    setSavingProp(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/manager/hotel', {
        method: 'PUT',
        token,
        body: {
          phone: propPhone,
          email: propEmail,
          description: propDesc,
        },
      });
      notify('success', res.message);
      loadOverview();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update property profile.');
    } finally {
      setSavingProp(false);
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
          : tab === 'housekeeping'
          ? 'Housekeeping Coordination'
          : tab === 'compliance'
          ? 'ISO Guidelines & Checklists'
          : tab === 'property'
          ? 'Property Profile'
          : 'Account Profile & Password'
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
                  {recentBookings.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-500">
                        No bookings for this property yet.
                      </td>
                    </tr>
                  ) : (
                    recentBookings.map((b) => (
                      <tr key={b.id}>
                        <td className="py-2.5 pr-4 font-mono-num text-xs font-semibold text-blue-700 whitespace-nowrap">{b.booking_code}</td>
                        <td className="py-2.5 px-3 font-medium whitespace-nowrap">{b.guest_name}</td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">{b.room_type_name} · Rm {b.room_number}</td>
                        <td className="py-2.5 px-3 font-mono-num text-xs text-slate-600 whitespace-nowrap">{b.check_in_date} &rarr; {b.check_out_date}</td>
                        <td className="py-2.5 px-4 text-right font-mono-num whitespace-nowrap">{formatCurrencyINR(b.total_amount)}</td>
                        <td className="py-2.5 pl-6 text-right whitespace-nowrap"><StatusText value={b.status} /></td>
                      </tr>
                    ))
                  )}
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
            <button
              type="button"
              onClick={() => (showRtForm && !editingRtId ? setShowRtForm(false) : openCreateRtForm())}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add Room Type
            </button>
          </div>

          {showRtForm && (
            <form onSubmit={handleSaveRoomType} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  {editingRtId ? 'Edit Room Category' : 'New Room Category'}
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setShowRtForm(false);
                    setEditingRtId(null);
                  }}
                  className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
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
                <div className="sm:col-span-3">
                  <label htmlFor="rt-desc" className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                  <input id="rt-desc" type="text" placeholder="Brief room description..." value={rtDesc} onChange={(e) => setRtDesc(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
                </div>
                <div className="flex items-end">
                  <button type="submit" className="w-full px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer">
                    {editingRtId ? 'Save Changes' : 'Save Category'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {roomTypes.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
              No room categories configured yet. Add your first room category above.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {roomTypes.map((rt) => (
                <div key={rt.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
                  <SafeImage
                    src={rt.image_url || '/src/assets/images/room_deluxe_ocean_1796315113610.jpg'}
                    alt={rt.name}
                    className="w-full h-44 object-cover"
                  />
                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="text-xs text-slate-500">
                        Max {rt.capacity} Guests · {rt.bed_type} · {rt.room_count ?? 0} Rooms
                      </div>
                      <h3 className="text-base font-bold text-slate-900 mt-1">{rt.name}</h3>
                      <p className="text-xs text-slate-600 mt-1">{rt.description}</p>
                      <p className="text-xs text-teal-700 mt-2">{rt.amenities}</p>
                    </div>
                    <div className="pt-3 mt-4 border-t border-slate-200 flex items-center justify-between gap-2">
                      <span className="font-mono-num text-base font-bold text-slate-900">
                        {formatCurrencyINR(rt.base_price)}<span className="text-xs font-normal text-slate-500">/night</span>
                      </span>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditRtForm(rt)}
                          aria-label={`Edit ${rt.name}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-blue-700 border border-blue-200 hover:bg-blue-50 rounded cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" aria-hidden="true" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteRtTarget(rt)}
                          aria-label={`Delete ${rt.name}`}
                          className="p-1.5 text-rose-600 border border-rose-200 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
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
            <button
              type="button"
              onClick={() => setShowRoomForm(!showRoomForm)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Add Room
            </button>
          </div>

          {showRoomForm && (
            <form onSubmit={handleCreateRoom} className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label htmlFor="rm-rt" className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
                <select id="rm-rt" value={newRoomTypeId} onChange={(e) => setNewRoomTypeId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" required>
                  {roomTypes.length === 0 && <option value="">Create a Room Type first</option>}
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
              <button
                type="submit"
                disabled={!newRoomTypeId}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 rounded-lg cursor-pointer"
              >
                Save Room
              </button>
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
                  {rooms.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No rooms match the selected status filter.
                      </td>
                    </tr>
                  ) : (
                    rooms.map((r) => (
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
                            <div className="inline-flex items-center gap-2">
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
                              <button
                                type="button"
                                onClick={() => setDeleteRoomTarget(r)}
                                aria-label={`Delete Room ${r.room_number}`}
                                className="p-1.5 text-rose-600 border border-rose-200 hover:bg-rose-50 rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 italic">Synced by active workflow</span>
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
                  {bookings.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                        No reservations match this status filter.
                      </td>
                    </tr>
                  ) : (
                    bookings.map((b) => (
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
                    ))
                  )}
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
                {guests.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No guest stay history recorded for this hotel yet.
                    </td>
                  </tr>
                ) : (
                  guests.map((g) => (
                    <tr key={g.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-semibold text-slate-900">{g.full_name}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{g.email} · {g.phone}</td>
                      <td className="px-4 py-3 font-mono-num">{g.total_bookings}</td>
                      <td className="px-4 py-3 font-mono-num text-xs text-slate-600">{g.latest_checkout}</td>
                      <td className="px-4 py-3 text-right font-mono-num font-semibold">{formatCurrencyINR(g.total_spent)}</td>
                    </tr>
                  ))
                )}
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
                  {hkRooms.length === 0 && <option value="">No rooms available for task dispatch</option>}
                  {hkRooms.map((r) => (
                    <option key={r.id} value={r.id}>Room {r.room_number} ({r.room_type_name} — {r.status})</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="hk-staff" className="block text-xs font-semibold text-slate-700 mb-1">Assign To Staff</label>
                <select id="hk-staff" value={taskStaffId} onChange={(e) => setTaskStaffId(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" required>
                  {hkStaff.filter((s) => s.is_active).length === 0 && <option value="">Add active staff in Roster first</option>}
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
              <button
                type="submit"
                disabled={!taskRoomId || !taskStaffId}
                className="w-full py-2.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 rounded-lg cursor-pointer"
              >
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
                  <div>
                    <label htmlFor="hk-new-name" className="sr-only">Staff full name</label>
                    <input id="hk-new-name" type="text" required placeholder="Full name" value={sName} onChange={(e) => setSName(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg" />
                  </div>
                  <div>
                    <label htmlFor="hk-new-email" className="sr-only">Staff email</label>
                    <input id="hk-new-email" type="email" required placeholder="Email" value={sEmail} onChange={(e) => setSEmail(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg" />
                  </div>
                  <div>
                    <label htmlFor="hk-new-phone" className="sr-only">Staff phone</label>
                    <input id="hk-new-phone" type="text" required placeholder="Phone" value={sPhone} onChange={(e) => setSPhone(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg" />
                  </div>
                  <div className="flex gap-1">
                    <label htmlFor="hk-new-pass" className="sr-only">Staff temporary password</label>
                    <input id="hk-new-pass" type="password" required minLength={8} placeholder="Password" value={sPass} onChange={(e) => setSPass(e.target.value)} className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg" />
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
                    {hkStaff.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-6 text-center text-slate-500">
                          No housekeeping staff assigned to this property yet.
                        </td>
                      </tr>
                    ) : (
                      hkStaff.map((s) => (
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
                      ))
                    )}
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
                  {hkTasks.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        No housekeeping tasks logged yet.
                      </td>
                    </tr>
                  ) : (
                    hkTasks.map((t) => (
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
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'property' && (
        <div className="max-w-2xl bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-bold text-slate-900">{hotel?.name || 'Property Details'}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {hotel?.city} · {hotel?.address} · <StatusText value={hotel?.status || 'active'} />
            </p>
          </div>
          <form onSubmit={handleSaveProperty} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="prop-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Front Desk Phone
                </label>
                <input
                  id="prop-phone"
                  type="text"
                  required
                  value={propPhone}
                  onChange={(e) => setPropPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label htmlFor="prop-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Official Property Email
                </label>
                <input
                  id="prop-email"
                  type="email"
                  required
                  value={propEmail}
                  onChange={(e) => setPropEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label htmlFor="prop-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Public Listing Description
              </label>
              <textarea
                id="prop-desc"
                rows={4}
                required
                minLength={10}
                value={propDesc}
                onChange={(e) => setPropDesc(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button
              type="submit"
              disabled={savingProp}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg cursor-pointer"
            >
              {savingProp ? 'Saving...' : 'Save Property Profile'}
            </button>
          </form>
        </div>
      )}

      {tab === 'compliance' && (
        <RoleCompliancePanel role="manager" token={token} userName={user.full_name} notify={notify} />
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
        open={Boolean(deleteRtTarget)}
        title="Delete Room Category"
        message={
          deleteRtTarget
            ? `Delete "${deleteRtTarget.name}"? Categories linked to existing rooms or bookings cannot be deleted.`
            : ''
        }
        confirmLabel="Delete Category"
        onConfirm={handleDeleteRoomType}
        onCancel={() => setDeleteRtTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteRoomTarget)}
        title="Delete Physical Room"
        message={
          deleteRoomTarget
            ? `Permanently remove Room ${deleteRoomTarget.room_number}? Rooms with booking or housekeeping history cannot be deleted.`
            : ''
        }
        confirmLabel="Delete Room"
        onConfirm={handleDeleteRoom}
        onCancel={() => setDeleteRoomTarget(null)}
      />
    </DashboardShell>
  );
}
