import { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import type { HousekeepingTask, User } from '../shared/types';
import { AccountSettingsPanel } from './AccountSettingsPanel';
import { DashboardShell, type NavItem } from './Layout';
import { RoleCompliancePanel } from './RoleCompliancePanel';
import { StatusText } from './StatusText';

const HK_NAV: NavItem[] = [
  { id: 'active', label: 'Assigned Tasks', icon: 'housekeeping' },
  { id: 'history', label: 'Completed History', icon: 'history' },
  { id: 'compliance', label: 'Safety & ISO', icon: 'shield' },
  { id: 'account', label: 'My Account', icon: 'profile' },
];

export function HousekeepingWorkspace({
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
  const [tab, setTab] = useState('active');
  const [stats, setStats] = useState({ pending_count: 0, in_progress_count: 0, completed_today: 0 });
  const [activeTasks, setActiveTasks] = useState<HousekeepingTask[]>([]);
  const [completedTasks, setCompletedTasks] = useState<HousekeepingTask[]>([]);
  const [remarksMap, setRemarksMap] = useState<Record<number, string>>({});
  const [outcomeMap, setOutcomeMap] = useState<Record<number, 'available' | 'maintenance'>>({});
  const [loading, setLoading] = useState(true);

  async function loadTasks() {
    setLoading(true);
    try {
      const res = await apiRequest<{
        stats: { pending_count: number; in_progress_count: number; completed_today: number };
        activeTasks: HousekeepingTask[];
        completedTasks: HousekeepingTask[];
      }>('/api/housekeeping/dashboard', { token });
      setStats(res.stats || { pending_count: 0, in_progress_count: 0, completed_today: 0 });
      setActiveTasks(res.activeTasks || []);
      setCompletedTasks(res.completedTasks || []);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load housekeeping queue.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTasks();
  }, [token]);

  async function handleStart(taskId: number) {
    try {
      const res = await apiRequest<{ message: string }>(`/api/housekeeping/tasks/${taskId}/start`, {
        method: 'POST',
        token,
      });
      notify('success', res.message);
      loadTasks();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to start task.');
    }
  }

  async function handleComplete(taskId: number) {
    const outcome = outcomeMap[taskId] || 'available';
    const remarks = (remarksMap[taskId] || '').trim();
    if (outcome === 'maintenance' && remarks.length < 4) {
      notify('error', 'Describe the maintenance issue (at least 4 characters) before flagging.');
      return;
    }
    try {
      const res = await apiRequest<{ message: string }>(`/api/housekeeping/tasks/${taskId}/complete`, {
        method: 'POST',
        token,
        body: { staff_remarks: remarks, outcome },
      });
      notify('success', res.message);
      loadTasks();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to complete task.');
    }
  }

  return (
    <DashboardShell
      user={user}
      navItems={HK_NAV}
      activeTab={tab}
      onSelectTab={setTab}
      onViewPublic={onViewPublic}
      onSignOut={onSignOut}
      heading={
        tab === 'active'
          ? `Cleaning Queue — ${user.hotel_name || ''}`
          : tab === 'history'
          ? 'Completed Cleaning Log'
          : tab === 'compliance'
          ? 'Hygiene, Eco & Safety Guidelines'
          : 'Account Profile & Password'
      }
    >
      {tab === 'active' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Pending Tasks</div>
              <div className="text-2xl font-bold text-amber-700 font-mono-num mt-1">{stats.pending_count || 0}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">In Progress</div>
              <div className="text-2xl font-bold text-blue-700 font-mono-num mt-1">{stats.in_progress_count || 0}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="text-xs font-medium text-slate-500">Completed Today</div>
              <div className="text-2xl font-bold text-emerald-700 font-mono-num mt-1">{stats.completed_today || 0}</div>
            </div>
          </div>

          {loading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
              Loading assigned rooms...
            </div>
          ) : activeTasks.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-sm font-semibold text-slate-800">All assigned rooms are clean</p>
              <p className="text-xs text-slate-500 mt-1">New tasks assigned by your Hotel Manager will appear here.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {activeTasks.map((t) => {
                const outcome = outcomeMap[t.id] || 'available';
                return (
                  <article key={t.id} className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span>
                          Floor <span className="font-mono-num">{t.floor}</span> · Priority:{' '}
                          <StatusText value={t.priority} />
                        </span>
                        <StatusText value={t.status} />
                      </div>
                      <h2 className="text-xl font-bold text-slate-900 mt-2">
                        Room <span className="font-mono-num">{t.room_number}</span> — {t.room_type_name}
                      </h2>
                      <div className="text-xs text-slate-600 mt-1 flex items-center gap-2">
                        <span className="capitalize">Type: {t.task_type.replace(/_/g, ' ')}</span>
                        <span>·</span>
                        <span>Room Status:</span>
                        <StatusText value={t.room_status || 'dirty'} />
                      </div>
                      <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-600">
                        <div className="font-semibold text-slate-800">Manager Notes ({t.assigned_by_name}):</div>
                        <p className="mt-1">{t.notes || 'Standard turnover inspection and sanitization.'}</p>
                      </div>
                    </div>

                    <div className="pt-4 mt-4 border-t border-slate-200">
                      {t.status === 'pending' ? (
                        <button
                          type="button"
                          onClick={() => handleStart(t.id)}
                          className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                        >
                          Start Cleaning (Sets Room to Cleaning)
                        </button>
                      ) : (
                        <div className="space-y-3">
                          <div>
                            <label htmlFor={`hk-outcome-${t.id}`} className="block text-xs font-semibold text-slate-700 mb-1">
                              Completion Outcome
                            </label>
                            <select
                              id={`hk-outcome-${t.id}`}
                              value={outcome}
                              onChange={(e) =>
                                setOutcomeMap((prev) => ({
                                  ...prev,
                                  [t.id]: e.target.value as 'available' | 'maintenance',
                                }))
                              }
                              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                            >
                              <option value="available">Room Clean — Restore to Available</option>
                              <option value="maintenance">Issue Found — Flag for Maintenance</option>
                            </select>
                          </div>

                          <div>
                            <label htmlFor={`hk-remarks-${t.id}`} className="block text-xs font-semibold text-slate-700 mb-1">
                              {outcome === 'maintenance' ? 'Maintenance Details (Required)' : 'Completion Remarks (Optional)'}
                            </label>
                            <input
                              id={`hk-remarks-${t.id}`}
                              type="text"
                              value={remarksMap[t.id] || ''}
                              onChange={(e) => setRemarksMap((prev) => ({ ...prev, [t.id]: e.target.value }))}
                              placeholder={
                                outcome === 'maintenance'
                                  ? 'e.g. AC thermostat fault or leaking faucet...'
                                  : 'Optional inspection notes...'
                              }
                              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                            />
                          </div>

                          <button
                            type="button"
                            onClick={() => handleComplete(t.id)}
                            className={`w-full py-2.5 px-4 text-sm font-semibold text-white rounded-lg cursor-pointer ${
                              outcome === 'maintenance'
                                ? 'bg-amber-700 hover:bg-amber-800'
                                : 'bg-[#0F9D92] hover:bg-[#0D7E75]'
                            }`}
                          >
                            {outcome === 'maintenance'
                              ? 'Complete & Flag Room Maintenance'
                              : 'Mark Completed (Sets Room to Available)'}
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">Room</th>
                  <th className="px-4 py-3">Task</th>
                  <th className="px-4 py-3">Assigned By</th>
                  <th className="px-4 py-3">Remarks</th>
                  <th className="px-4 py-3">Completed</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {completedTasks.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      No completed cleaning tasks logged yet.
                    </td>
                  </tr>
                ) : (
                  completedTasks.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-semibold">
                        Room <span className="font-mono-num">{t.room_number}</span>
                        <div className="text-xs font-normal text-slate-500">{t.room_type_name}</div>
                      </td>
                      <td className="px-4 py-3 capitalize">{t.task_type.replace(/_/g, ' ')}</td>
                      <td className="px-4 py-3 text-slate-600">{t.assigned_by_name}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{t.staff_remarks || '—'}</td>
                      <td className="px-4 py-3 font-mono-num text-xs text-slate-600">{t.completed_at}</td>
                      <td className="px-4 py-3">
                        <StatusText value="completed" />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'compliance' && (
        <RoleCompliancePanel role="housekeeping" token={token} userName={user.full_name} notify={notify} />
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
    </DashboardShell>
  );
}
