import { useState, type FormEvent } from 'react';
import { ArrowLeft, KeyRound, UserPlus } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { User } from '../shared/types';

const DEMO_ACCOUNTS = [
  { role: 'Admin', email: 'admin@stayease.com', desc: 'Platform governance & approvals' },
  { role: 'Manager', email: 'manager.azure@stayease.com', desc: 'Grand Azure Resort & Spa' },
  { role: 'Guest', email: 'arjun.mehta@example.com', desc: 'Search, book & manage stays' },
  { role: 'Housekeeping', email: 'hk.ravi@stayease.com', desc: 'Grand Azure cleaning queue' },
];

export function AuthView({
  onAuthSuccess,
  onBackHome,
  notify,
}: {
  onAuthSuccess: (token: string, user: User) => void;
  onBackHome: () => void;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      notify('success', `Welcome back, ${res.user.full_name}.`);
      onAuthSuccess(res.token, res.user);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    if (password !== confirmPassword) {
      notify('error', 'Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/register', {
        method: 'POST',
        body: { full_name: fullName, email, phone, password },
      });
      notify('success', 'Guest account created successfully.');
      onAuthSuccess(res.token, res.user);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-12">
      <button
        type="button"
        onClick={onBackHome}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900 mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Properties
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
        {/* Left Demo Panel */}
        <div className="lg:col-span-5 bg-[#14213D] text-white p-8 flex flex-col justify-between">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">StayEase Unified Portal</h2>
            <p className="text-sm text-slate-300 mt-2 leading-relaxed">
              Sign in as a Guest, Hotel Manager, Housekeeping Staff member, or Platform Administrator from one portal.
            </p>
          </div>

          <div className="mt-8">
            <div className="text-xs font-semibold text-amber-300 mb-3">
              Quick-Fill Demo Accounts (Password: StayEase@123)
            </div>
            <div className="flex flex-col gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setEmail(acc.email);
                    setPassword('StayEase@123');
                  }}
                  className="text-left px-3.5 py-2.5 rounded-lg border border-white/15 hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <div className="text-xs font-semibold text-white">
                    {acc.role} — {acc.email}
                  </div>
                  <div className="text-xs text-slate-300 mt-0.5">{acc.desc}</div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Form */}
        <div className="lg:col-span-7 p-8">
          <div className="inline-flex p-1 bg-slate-100 rounded-lg mb-6">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Guest Account
            </button>
          </div>

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                {busy ? 'Signing in...' : 'Sign In'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Full Name
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="reg-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Phone Number
                  </label>
                  <input
                    id="reg-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91-9876543210"
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="reg-email" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Email Address
                </label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="reg-pass" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Password (8+ characters)
                  </label>
                  <input
                    id="reg-pass"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="reg-confirm" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Confirm Password
                  </label>
                  <input
                    id="reg-confirm"
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                {busy ? 'Creating Account...' : 'Create Guest Account'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
