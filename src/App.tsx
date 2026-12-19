import { useCallback, useEffect, useState } from 'react';
import type { BootstrapStatus, Locale, SessionUserInfo } from './shared/types.ts';
import { apiRequest, setMemorySessionToken } from './client/api.ts';
import { AuthView } from './client/components/AuthView.tsx';
import { PlatformConsole } from './client/components/PlatformConsole.tsx';
import { TenantConsole } from './client/components/TenantConsole.tsx';
import { t } from './client/i18n.ts';
import { BrandLogo } from './client/icons.tsx';
import { ThemeProvider } from './client/theme.tsx';

function AppContent() {
  const [locale, setLocale] = useState<Locale>('ar');
  const [initializing, setInitializing] = useState(true);
  const [user, setUser] = useState<SessionUserInfo | null>(null);
  const [bootstrap, setBootstrap] = useState<BootstrapStatus>({
    ownerInitialized: true,
    passcodeRequired: false,
    setupAllowed: false,
  });

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dir = locale === 'ar' ? 'rtl' : 'ltr';
  }, [locale]);

  const hydrate = useCallback(async () => {
    try {
      const [boot, me] = await Promise.all([
        apiRequest<BootstrapStatus>('/api/auth/bootstrap-status'),
        apiRequest<{ authenticated: boolean; user: SessionUserInfo | null }>('/api/auth/me'),
      ]);
      setBootstrap(boot);
      setUser(me.authenticated ? me.user : null);
    } catch {
      setUser(null);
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

  if (!user) {
    return (
      <AuthView
        locale={locale}
        onToggleLocale={handleToggleLocale}
        bootstrap={bootstrap}
        onAuthenticated={(authenticatedUser) => {
          setUser(authenticatedUser);
          setBootstrap((prev) => ({
            ...prev,
            ownerInitialized:
              authenticatedUser.subjectType === 'platform' ? true : prev.ownerInitialized,
            setupAllowed: authenticatedUser.subjectType === 'platform' ? false : prev.setupAllowed,
          }));
        }}
      />
    );
  }

  if (user.subjectType === 'platform') {
    return (
      <PlatformConsole
        locale={locale}
        onToggleLocale={handleToggleLocale}
        user={user}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  return (
    <TenantConsole
      locale={locale}
      onToggleLocale={handleToggleLocale}
      user={user}
      onSignOut={() => void handleSignOut()}
    />
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}
