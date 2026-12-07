import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../lib/api';
import type { User } from '../shared/types';

export function AccountSettingsPanel({
  user,
  token,
  onUserRefresh,
  onTokenRefresh,
  notify,
}: {
  user: User;
  token: string;
  onUserRefresh: () => void;
  onTokenRefresh?: (newToken: string) => void;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [fullName, setFullName] = useState(user.full_name);
  const [phone, setPhone] = useState(user.phone);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    setFullName(user.full_name);
    setPhone(user.phone);
  }, [user]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/account/profile', {
        method: 'PATCH',
        token,
        body: { full_name: fullName, phone },
      });
      notify('success', res.message);
      onUserRefresh();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      notify('error', 'New passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      const res = await apiRequest<{ message: string; token?: string }>('/api/account/password', {
        method: 'PATCH',
        token,
        body: { current_password: currentPassword, new_password: newPassword },
      });
      if (res.token && onTokenRefresh) {
        onTokenRefresh(res.token);
      }
      notify('success', res.message);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Password update failed.');
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">Personal Information</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Role: <span className="font-semibold uppercase text-slate-700">{user.role}</span>
            {user.hotel_name ? ` · ${user.hotel_name}` : ''}
          </p>
        </div>
        <div>
          <label htmlFor="acc-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Full Name
          </label>
          <input
            id="acc-name"
            type="text"
            required
            minLength={2}
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label htmlFor="acc-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Email Address
          </label>
          <input
            id="acc-email"
            type="email"
            readOnly
            value={user.email}
            className="w-full px-3 py-2 text-sm border border-slate-200 bg-slate-50 text-slate-500 rounded-lg"
          />
        </div>
        <div>
          <label htmlFor="acc-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Phone Number
          </label>
          <input
            id="acc-phone"
            type="text"
            required
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <button
          type="submit"
          disabled={savingProfile}
          className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg cursor-pointer"
        >
          {savingProfile ? 'Saving...' : 'Save Profile'}
        </button>
      </form>

      <form onSubmit={handleChangePassword} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">Change Password</h2>
          <p className="text-xs text-slate-500 mt-0.5">Use at least 8 characters for account security.</p>
        </div>
        <div>
          <label htmlFor="acc-pw-current" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Current Password
          </label>
          <input
            id="acc-pw-current"
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label htmlFor="acc-pw-new" className="block text-xs font-semibold text-slate-700 mb-1.5">
            New Password (8+ chars)
          </label>
          <input
            id="acc-pw-new"
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label htmlFor="acc-pw-confirm" className="block text-xs font-semibold text-slate-700 mb-1.5">
            Confirm New Password
          </label>
          <input
            id="acc-pw-confirm"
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
          disabled={savingPassword}
          className="px-4 py-2 text-sm font-semibold text-white bg-[#0F9D92] hover:bg-[#0D7E75] disabled:opacity-60 rounded-lg cursor-pointer"
        >
          {savingPassword ? 'Updating...' : 'Update Password'}
        </button>
      </form>
    </div>
  );
}
