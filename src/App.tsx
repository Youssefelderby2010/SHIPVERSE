import { useCallback, useEffect, useState } from 'react';
import type { BootstrapStatus, Locale, SessionUserInfo } from './shared/types.ts';
import { isBootstrapStatus } from './client/bootstrap.ts';
import { apiRequest, setMemorySessionToken } from './client/api.ts';
import { AuthView } from './client/components/AuthView.tsx';
import { CourierPwaView } from './client/components/CourierPwaView.tsx';
import { PlatformConsole } from './client/components/PlatformConsole.tsx';
import { PublicTrackingView } from './client/components/PublicTrackingView.tsx';
import { OfflineIndicator } from './client/components/PwaComponents.tsx';
import { TenantConsole } from './client/components/TenantConsole.tsx';
import { t } from './client/i18n.ts';
import { BrandLogo } from './client/icons.tsx';
import { ThemeProvider, useTheme } from './client/theme.tsx';

function getInitialTrackParam(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  return (params.get('track') ?? '').trim();
}

function AppContent() {
  const { theme, toggleTheme } = useTheme();
  const [locale, setLocale] = useState<Locale>('ar');
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState<SessionUserInfo | null>(null);
  const [initialTrackCode] = useState<string>(getInitialTrackParam);
  const [showPublicTrack, setShowPublicTrack] = useState<boolean>(() =>
    Boolean(getInitialTrackParam()),
  );
  const [bootstrap, setBootstrap] = useState<BootstrapStatus>({
    ownerInitialized: true,
    passcodeRequired: false,
    setupAllowed: false,
  });
  const [apiUnavailable, setApiUnavailable] = useState(false);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }, [locale]);

  const hydrate = useCallback(async () => {
    try {
      // Independent requests: a failing /me must not hide a valid bootstrap status (and vice versa).
      const [bootResult, meResult] = await Promise.allSettled([
        apiRequest<BootstrapStatus>('/api/auth/bootstrap-status'),
        apiRequest<{ authenticated: boolean; user: SessionUserInfo | null }>('/api/auth/me'),
      ]);

      if (bootResult.status === 'fulfilled' && isBootstrapStatus(bootResult.value)) {
        setBootstrap(bootResult.value);
        setApiUnavailable(false);
      } else {
        // Never fall back to the default "passcode not configured" state: that would blame the
        // secret for what is really an unreachable/misrouted API.
        setApiUnavailable(true);
      }

      if (meResult.status === 'fulfilled') {
        const me = meResult.value;
        setUser(me.authenticated === true ? me.user : null);
      } else {
        setUser(null);
      }
    } finally {
      setInitializing(false);
    }
  }, []);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  async function handleSignOut() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local in-memory session regardless
    }
    setMemorySessionToken(null);
    setUser(null);
    void hydrate();
  }

  function handleToggleLocale() {
    setLocale((prev) => (prev === 'ar' ? 'en' : 'ar'));
  }

  if (initializing) {
    return (
      <div
        className="min-h-screen bg-[var(--sv-canvas)] flex flex-col items-center justify-center gap-4"
        role="status"
        aria-live="polite"
      >
        <div className="flex items-center gap-3">
          <BrandLogo size={36} />
          <span className="text-lg font-bold tracking-tight text-[var(--sv-text)]">
            {t(locale, 'brand')}
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs text-[var(--sv-text-subtle)]">
          <span className="w-3.5 h-3.5 rounded-full border-2 border-[var(--sv-border-strong)] border-t-[var(--sv-accent)] animate-spin" />
          <span>{t(locale, 'loading')}</span>
        </div>
      </div>
    );
  }

  if (!user && showPublicTrack) {
    return (
      <>
        <OfflineIndicator locale={locale} />
        <PublicTrackingView
          locale={locale}
          theme={theme}
          initialTrackingNumber={initialTrackCode}
          onToggleLocale={handleToggleLocale}
          onToggleTheme={toggleTheme}
          onBackToLogin={() => setShowPublicTrack(false)}
        />
      </>
    );
  }

  if (!user) {
    return (
      <>
        <OfflineIndicator locale={locale} />
        <AuthView
          locale={locale}
          onToggleLocale={handleToggleLocale}
          onOpenTracking={() => setShowPublicTrack(true)}
          bootstrap={bootstrap}
          serviceUnavailable={apiUnavailable}
          onAuthenticated={(authenticatedUser) => {
            setShowPublicTrack(false);
            setUser(authenticatedUser);
            setBootstrap((prev) => ({
              ...prev,
              ownerInitialized:
                authenticatedUser.subjectType === 'platform' ? true : prev.ownerInitialized,
              setupAllowed:
                authenticatedUser.subjectType === 'platform' ? false : prev.setupAllowed,
            }));
          }}
        />
      </>
    );
  }

  if (user.subjectType === 'platform') {
    return (
      <>
        <OfflineIndicator locale={locale} />
        <PlatformConsole
          locale={locale}
          onToggleLocale={handleToggleLocale}
          user={user}
          onSignOut={() => void handleSignOut()}
        />
      </>
    );
  }

  if (user.subjectType === 'tenant' && user.role === 'courier') {
    return (
      <>
        <OfflineIndicator locale={locale} />
        <CourierPwaView
          locale={locale}
          theme={theme}
          user={user}
          onToggleLocale={handleToggleLocale}
          onToggleTheme={toggleTheme}
          onLogout={handleSignOut}
        />
      </>
    );
  }

  return (
    <>
      <OfflineIndicator locale={locale} />
      <TenantConsole
        locale={locale}
        onToggleLocale={handleToggleLocale}
        user={user}
        onSignOut={() => void handleSignOut()}
      />
    </>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}
