import { useCallback, useState } from 'react';
import { AdminWorkspace } from './components/AdminWorkspace';
import { AuthView } from './components/AuthView';
import { GuestWorkspace } from './components/GuestWorkspace';
import { HousekeepingWorkspace } from './components/HousekeepingWorkspace';
import { PublicShell, type PublicSection } from './components/Layout';
import { ManagerWorkspace } from './components/ManagerWorkspace';
import { PublicSite } from './components/PublicLanding';
import { ToastList, type ToastItem } from './components/Toast';
import { apiRequest } from './lib/api';
import type { Hotel, RoomType, User } from './shared/types';

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [viewMode, setViewMode] = useState<'public' | 'dashboard'>('public');
  const [publicSection, setPublicSection] = useState<PublicSection>('landing');
  const [returnToBook, setReturnToBook] = useState(false);
  const [selectedHotel, setSelectedHotel] = useState<Hotel | null>(null);
  const [selectedRoomType, setSelectedRoomType] = useState<RoomType | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback((kind: 'success' | 'error' | 'info', message: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, kind, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  function handleAuthSuccess(newToken: string, user: User) {
    setToken(newToken);
    setCurrentUser(user);
    if (returnToBook && user.role === 'guest' && selectedHotel && selectedRoomType) {
      setReturnToBook(false);
      setViewMode('public');
      setPublicSection('book');
    } else {
      setReturnToBook(false);
      setViewMode('dashboard');
    }
  }

  function handleSignOut() {
    if (token) {
      apiRequest('/api/auth/logout', { method: 'POST', token }).catch(() => {
        // Ignore network errors while clearing local session
      });
    }
    setToken(null);
    setCurrentUser(null);
    setReturnToBook(false);
    setViewMode('public');
    setPublicSection('auth');
    notify('info', 'Signed out securely.');
  }

  async function refreshCurrentUser() {
    if (!token) return;
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/me', { token });
      setCurrentUser(res.user);
    } catch {
      handleSignOut();
    }
  }

  function renderContent() {
    if (viewMode === 'dashboard' && currentUser && token) {
      if (currentUser.role === 'admin') {
        return (
          <AdminWorkspace
            user={currentUser}
            token={token}
            onViewPublic={() => {
              setViewMode('public');
              setPublicSection('landing');
            }}
            onSignOut={handleSignOut}
            onUserRefresh={refreshCurrentUser}
            onTokenRefresh={setToken}
            notify={notify}
          />
        );
      }
      if (currentUser.role === 'manager') {
        return (
          <ManagerWorkspace
            user={currentUser}
            token={token}
            onViewPublic={() => {
              setViewMode('public');
              setPublicSection('landing');
            }}
            onSignOut={handleSignOut}
            onUserRefresh={refreshCurrentUser}
            onTokenRefresh={setToken}
            notify={notify}
          />
        );
      }
      if (currentUser.role === 'guest') {
        return (
          <GuestWorkspace
            user={currentUser}
            token={token}
            onViewPublic={() => {
              setViewMode('public');
              setPublicSection('landing');
            }}
            onExploreHotels={() => {
              setViewMode('public');
              setPublicSection('hotels');
            }}
            onSignOut={handleSignOut}
            onUserRefresh={refreshCurrentUser}
            onTokenRefresh={setToken}
            notify={notify}
          />
        );
      }
      if (currentUser.role === 'housekeeping') {
        return (
          <HousekeepingWorkspace
            user={currentUser}
            token={token}
            onViewPublic={() => {
              setViewMode('public');
              setPublicSection('landing');
            }}
            onSignOut={handleSignOut}
            onUserRefresh={refreshCurrentUser}
            onTokenRefresh={setToken}
            notify={notify}
          />
        );
      }
    }

    return (
      <PublicShell
        currentUser={currentUser}
        onNavigate={(sec) => {
          setReturnToBook(false);
          setPublicSection(sec);
        }}
        onOpenDashboard={() => setViewMode('dashboard')}
      >
        {publicSection === 'auth' ? (
          <AuthView
            onAuthSuccess={handleAuthSuccess}
            onBackHome={() => {
              setReturnToBook(false);
              setPublicSection('landing');
            }}
            notify={notify}
          />
        ) : (
          <PublicSite
            section={publicSection}
            setSection={setPublicSection}
            selectedHotel={selectedHotel}
            setSelectedHotel={setSelectedHotel}
            selectedRoomType={selectedRoomType}
            setSelectedRoomType={setSelectedRoomType}
            currentUser={currentUser}
            token={token}
            notify={notify}
            onRequireAuth={() => {
              setReturnToBook(publicSection === 'book');
              setPublicSection('auth');
            }}
            onBookingComplete={() => setViewMode('dashboard')}
          />
        )}
      </PublicShell>
    );
  }

  return (
    <>
      <ToastList toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
      {renderContent()}
    </>
  );
}
