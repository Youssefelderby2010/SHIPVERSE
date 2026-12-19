import { useEffect, useState } from 'react';
import type { Locale } from '../../shared/types.ts';
import { AppIcon } from '../icons.tsx';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return online;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(display-mode: standalone)').matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true)
    ) {
      setIsInstalled(true);
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, []);

  const promptInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
    }
    setDeferredPrompt(null);
  };

  return {
    canInstall: Boolean(deferredPrompt) && !isInstalled,
    isInstalled,
    promptInstall,
  };
}

export function OfflineIndicator({ locale }: { locale: Locale }) {
  const online = useOnlineStatus();
  if (online) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-4 start-3 end-3 sm:start-auto sm:end-4 sm:max-w-sm z-50 flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl sm:rounded-xl bg-[var(--sv-danger)] text-white shadow-lg text-xs font-medium"
    >
      <AppIcon name="wifiOff" variant="action" />
      <span>
        {locale === 'ar'
          ? 'لا يوجد اتصال بالإنترنت — البيانات المعروضة للعرض فقط حتى عودة الاتصال.'
          : 'You are offline — API changes are paused until connection returns.'}
      </span>
    </div>
  );
}

export function PWAInstallButton({
  locale,
  compact = false,
}: {
  locale: Locale;
  compact?: boolean;
}) {
  const { canInstall, promptInstall } = usePWAInstall();
  if (!canInstall) return null;

  return (
    <button
      type="button"
      onClick={() => void promptInstall()}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl sm:rounded-lg border border-[var(--sv-accent-soft-border)] bg-[var(--sv-accent-soft)] text-[var(--sv-accent-text)] hover:bg-[var(--sv-accent)] hover:text-white transition-all active:scale-95 cursor-pointer font-medium whitespace-nowrap shrink-0 ${
        compact
          ? 'w-10 h-10 sm:w-auto sm:h-9 px-0 sm:px-2.5 text-xs'
          : 'min-h-[44px] sm:h-10 px-3.5 text-sm'
      }`}
      title={locale === 'ar' ? 'تثبيت تطبيق SHIPVERSE' : 'Install SHIPVERSE app'}
      aria-label={locale === 'ar' ? 'تثبيت تطبيق SHIPVERSE' : 'Install SHIPVERSE app'}
    >
      <AppIcon name="smartphone" variant="table" />
      <span className={compact ? 'hidden sm:inline' : ''}>
        {locale === 'ar' ? 'تثبيت التطبيق' : 'Install App'}
      </span>
    </button>
  );
}
