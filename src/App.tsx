import React, { useEffect, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  Activity,
  AlertTriangle,
  ShieldAlert,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthView } from './components/AuthView';
import { PatientDashboard } from './components/PatientDashboard';
import { apiRequest, setAuthToken } from './lib/api';
import type { UserProfile } from './types';

export default function App() {
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    () => (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || ''
  );
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [routeNotice, setRouteNotice] = useState<string | null>(null);
  const [authInitialTab, setAuthInitialTab] = useState<'patient-login' | 'register' | 'admin-login'>(
    () => (window.location.pathname === '/admin' ? 'admin-login' : 'patient-login')
  );

  // Listen for Google Maps Platform Demo Key quota exhaustion events
  useEffect(() => {
    const onQuotaExceeded = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Resolve Maps API key from server config if not baked into VITE_ env
  useEffect(() => {
    if (mapsApiKey) return;
    apiRequest<{ mapsApiKey: string }>('/api/config/maps')
      .then((res) => {
        if (res.mapsApiKey) setMapsApiKey(res.mapsApiKey);
      })
      .catch(() => {});
  }, [mapsApiKey]);

  // Restore verified server session from HttpOnly cookie on initial load
  useEffect(() => {
    let cancelled = false;
    const requestedPath = window.location.pathname;

    apiRequest<{ user: UserProfile }>('/api/auth/me')
      .then((res) => {
        if (cancelled) return;
        setUser(res.user);
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
        setAuthToken(null);
        if (requestedPath === '/admin' || requestedPath === '/patient') {
          setRouteNotice(
            requestedPath === '/admin'
              ? 'Administrator authentication is required before accessing /admin.'
              : 'Please sign in as a patient before accessing /patient.'
          );
          if (requestedPath === '/admin') {
            setAuthInitialTab('admin-login');
          }
          window.history.replaceState({}, '', '/login');
        }
      })
      .finally(() => {
        if (!cancelled) setAuthChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Enforce protected route URLs and block unauthorized direct URL navigation
  useEffect(() => {
    if (authChecking) return;

    const enforceRoute = () => {
      const path = window.location.pathname;

      if (!user) {
        if (path === '/admin' || path === '/patient') {
          setRouteNotice(
            path === '/admin'
              ? 'Unauthorized access blocked: Administrator login is required for /admin.'
              : 'Authentication required: Please sign in to open /patient.'
          );
          if (path === '/admin') {
            setAuthInitialTab('admin-login');
          }
          window.history.replaceState({}, '', '/login');
        }
        return;
      }

      if (user.role === 'patient') {
        if (path === '/admin') {
          setRouteNotice('Access denied: Administrator privileges are required to view /admin.');
          window.history.replaceState({}, '', '/patient');
        } else if (path !== '/patient') {
          window.history.replaceState({}, '', '/patient');
        }
      } else if (user.role === 'admin') {
        if (path === '/patient') {
          setRouteNotice('Signed in as Administrator — routed to Admin Command Dashboard.');
          window.history.replaceState({}, '', '/admin');
        } else if (path !== '/admin') {
          window.history.replaceState({}, '', '/admin');
        }
      }
    };

    enforceRoute();
    window.addEventListener('popstate', enforceRoute);
    return () => window.removeEventListener('popstate', enforceRoute);
  }, [authChecking, user]);

  const handleAuthenticated = (authedUser: UserProfile) => {
    setRouteNotice(null);
    setUser(authedUser);
    window.history.replaceState({}, '', authedUser.role === 'admin' ? '/admin' : '/patient');
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setUser(null);
    setRouteNotice(null);
    setAuthInitialTab('patient-login');
    window.history.replaceState({}, '', '/login');
  };

  const mapsAvailable = Boolean(mapsApiKey);

  const renderMainContent = () => {
    if (authChecking) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="bg-white border border-slate-200 rounded-xl px-6 py-5 shadow-sm flex items-center gap-3">
            <div className="w-5 h-5 border-2 border-teal-700 border-t-transparent rounded-full animate-spin" />
            <span className="text-sm font-medium text-slate-700">Verifying authenticated session...</span>
          </div>
        </div>
      );
    }

    if (user?.role === 'patient') {
      return (
        <PatientDashboard
          user={user}
          mapsAvailable={mapsAvailable}
          onLogout={handleLogout}
          onUserUpdated={setUser}
        />
      );
    }

    if (user?.role === 'admin') {
      return (
        <AdminDashboard
          user={user}
          mapsAvailable={mapsAvailable}
          onLogout={handleLogout}
        />
      );
    }

    // Mandatory Module 1: Clean Login Page First (Title + Patient & Admin Login only)
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col items-center justify-center px-4 py-8">
        <div className="w-full max-w-lg space-y-6">
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-11 h-11 rounded-xl bg-teal-700 text-white shadow-sm">
              <Activity className="w-5 h-5" />
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight leading-snug">
              AI-Based Nearby Hospitals and Doctor Recommendation System
            </h1>
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
              KarnatakaCare AI
            </p>
          </div>

          <AuthView
            initialTab={authInitialTab}
            onAuthenticated={handleAuthenticated}
          />
        </div>
      </div>
    );
  };

  const content = (
    <div className="min-h-screen flex flex-col">
      {quotaExceeded && (
        <div className="sticky top-0 z-50 bg-amber-50 border-b border-amber-200 px-4 py-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            Google Maps Platform demo quota reached. To continue using live maps, places, and routing, add your own Google Cloud API key in Settings.
          </span>
          <a
            href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline text-amber-950"
          >
            Learn more
          </a>
        </div>
      )}

      {routeNotice && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2.5 text-xs text-red-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 mx-auto">
            <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" />
            <span className="font-medium">{routeNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setRouteNotice(null)}
            className="text-red-700 hover:text-red-900 p-0.5 rounded"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {renderMainContent()}
    </div>
  );

  if (mapsApiKey) {
    return (
      <APIProvider
        apiKey={mapsApiKey}
        region="IN"
        language="en"
        libraries={['places', 'routes', 'marker', 'core']}
      >
        {content}
      </APIProvider>
    );
  }

  return content;
}
