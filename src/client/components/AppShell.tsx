import { useEffect, useState, type ReactNode } from 'react';
import type { Locale, SessionUserInfo } from '../../shared/types.ts';
import { roleLabel, t } from '../i18n.ts';
import { AppIcon, BrandLogo, type ShipverseIconName } from '../icons.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';

export interface NavItem {
  id: string;
  label: string;
  icon: ShipverseIconName;
  badgeCount?: number;
}

export interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

const SIDEBAR_STORAGE_KEY = 'shipverse_sidebar_collapsed';

function readCollapsedPref(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export function AppShell({
  locale,
  onToggleLocale,
  user,
  workspaceLabel,
  navGroups,
  activeNav,
  onSelectNav,
  onSignOut,
  headerActions,
  children,
}: {
  locale: Locale;
  onToggleLocale: () => void;
  user: SessionUserInfo;
  workspaceLabel: string;
  navGroups: NavGroup[];
  activeNav: string;
  onSelectNav: (id: string) => void;
  onSignOut: () => void;
  headerActions?: ReactNode;
  children: ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsedPref);

  const isRtl = locale === 'ar';
  const allItems = navGroups.flatMap((g) => g.items);
  const activeItem = allItems.find((item) => item.id === activeNav);
  const bottomPinnedItems = allItems.slice(0, 4);
  const overflowItems = allItems.slice(4);
  const hasOverflowBadge = overflowItems.some(
    (item) => typeof item.badgeCount === 'number' && item.badgeCount > 0,
  );
  const isOverflowActive = overflowItems.some((item) => item.id === activeNav);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
  }, [collapsed]);

  useEffect(() => {
    if (!mobileOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mobileOpen]);

  const collapseIcon: ShipverseIconName = isRtl
    ? collapsed
      ? 'expandRight'
      : 'collapseRight'
    : collapsed
      ? 'expandLeft'
      : 'collapseLeft';

  const renderSidebarContent = (isMobileDrawer: boolean) => {
    const isCollapsed = !isMobileDrawer && collapsed;

    return (
      <div className="flex flex-col h-full bg-[var(--sv-sidebar-bg)]">
        {/* Brand header */}
        <div
          className={`min-h-14 lg:h-16 pt-safe flex items-center border-b border-[var(--sv-border)] shrink-0 ${
            isCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              onSelectNav('overview');
              setMobileOpen(false);
            }}
            title={t(locale, 'brand')}
            className="flex items-center gap-2.5 min-w-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]/35 rounded-lg"
          >
            <BrandLogo size={30} />
            {!isCollapsed ? (
              <span className="text-[15px] font-bold tracking-tight text-[var(--sv-text)] whitespace-nowrap">
                {t(locale, 'brand')}
              </span>
            ) : null}
          </button>

          {isMobileDrawer ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="w-10 h-10 inline-flex items-center justify-center rounded-xl text-[var(--sv-text-subtle)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] active:scale-95 transition-all cursor-pointer"
              aria-label={t(locale, 'close')}
              title={t(locale, 'close')}
            >
              <AppIcon name="close" variant="header" />
            </button>
          ) : null}
        </div>

        {/* Grouped Navigation */}
        <nav
          className={`flex-1 py-4 overflow-y-auto ${isCollapsed ? 'px-2 space-y-3' : 'px-3 space-y-5'}`}
          aria-label={workspaceLabel}
        >
          {navGroups.map((group) => (
            <div key={group.id} className="space-y-1">
              {!isCollapsed ? (
                <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-wide text-[var(--sv-text-subtle)]">
                  {group.label}
                </div>
              ) : (
                <div className="mx-2 my-1 border-t border-[var(--sv-border-subtle)] first:hidden" />
              )}
              {group.items.map((item) => {
                const isActive = item.id === activeNav;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectNav(item.id);
                      setMobileOpen(false);
                    }}
                    title={isCollapsed ? item.label : undefined}
                    aria-label={item.label}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center ${
                      isCollapsed
                        ? 'justify-center px-0 h-10'
                        : isMobileDrawer
                          ? 'justify-between px-3 min-h-[44px]'
                          : 'justify-between px-3 h-10'
                    } text-sm font-medium rounded-xl sm:rounded-lg border transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]/35 ${
                      isActive
                        ? 'bg-[var(--sv-nav-active-bg)] border-[var(--sv-nav-active-border)] text-[var(--sv-nav-active-text)]'
                        : 'border-transparent text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)]'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <AppIcon
                        name={item.icon}
                        variant="sidebar"
                        duotone={isActive}
                        className={`transition-colors ${
                          isActive
                            ? 'text-[var(--sv-nav-active-icon)]'
                            : 'text-[var(--sv-text-subtle)]'
                        }`}
                      />
                      {!isCollapsed ? <span className="truncate">{item.label}</span> : null}
                    </span>
                    {!isCollapsed && typeof item.badgeCount === 'number' && item.badgeCount > 0 ? (
                      <span className="text-[11px] font-semibold tabular-nums text-[var(--sv-warning-text)] bg-[var(--sv-warning-soft)] border border-[var(--sv-warning-soft-border)] rounded px-1.5 py-0.5 leading-none">
                        {item.badgeCount}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Collapse Toggle (Desktop) */}
        {!isMobileDrawer ? (
          <div className="px-3 py-2 border-t border-[var(--sv-border-subtle)] shrink-0">
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              title={collapsed ? t(locale, 'expandSidebar') : t(locale, 'collapseSidebar')}
              aria-label={collapsed ? t(locale, 'expandSidebar') : t(locale, 'collapseSidebar')}
              className={`w-full h-9 flex items-center ${
                isCollapsed ? 'justify-center' : 'justify-start gap-2.5 px-3'
              } text-xs font-medium text-[var(--sv-text-subtle)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] rounded-lg transition-colors cursor-pointer`}
            >
              <AppIcon name={collapseIcon} variant="action" />
              {!isCollapsed ? <span>{t(locale, 'collapseSidebar')}</span> : null}
            </button>
          </div>
        ) : null}

        {/* User Profile & Sign Out */}
        <div
          className={`p-3 border-t border-[var(--sv-border)] shrink-0 space-y-2.5 ${
            isMobileDrawer ? 'pb-[max(0.75rem,env(safe-area-inset-bottom))]' : ''
          }`}
        >
          {!isCollapsed ? (
            <div className="flex items-center gap-3 px-1">
              <div
                className="w-9 h-9 rounded-lg bg-[var(--sv-surface-subtle)] border border-[var(--sv-border)] flex items-center justify-center text-xs font-semibold text-[var(--sv-accent-text)] shrink-0"
                aria-hidden="true"
              >
                {getInitials(user.fullName)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-[var(--sv-text)] truncate">
                  {user.fullName}
                </div>
                <div className="text-[11px] text-[var(--sv-text-subtle)] truncate">
                  {roleLabel(locale, user.role)}
                </div>
              </div>
            </div>
          ) : null}

          <button
            type="button"
            onClick={onSignOut}
            title={t(locale, 'signOut')}
            aria-label={t(locale, 'signOut')}
            className={`w-full ${isMobileDrawer ? 'min-h-[44px]' : 'h-9'} flex items-center justify-center ${
              isCollapsed ? 'px-0' : 'gap-2 px-3'
            } text-xs font-medium text-[var(--sv-text-secondary)] bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl sm:rounded-lg hover:bg-[var(--sv-surface-subtle)] hover:border-[var(--sv-border-strong)] hover:text-[var(--sv-text)] transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]/35`}
          >
            <AppIcon name="signOut" variant="table" />
            {!isCollapsed ? <span>{t(locale, 'signOut')}</span> : null}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen flex bg-[var(--sv-canvas)] text-[var(--sv-text)]">
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden lg:block shrink-0 border-e border-[var(--sv-border)] sticky top-0 h-screen transition-[width] duration-200 ${
          collapsed ? 'w-[72px]' : 'w-[264px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile drawer navigation */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex sv-animate-overlay">
          <div
            className="fixed inset-0 bg-[var(--sv-overlay)] backdrop-blur-[2px]"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-[82vw] max-w-[320px] h-full border-e border-[var(--sv-border)] shadow-2xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      ) : null}

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Sticky enterprise frosted header */}
        <header className="sticky top-0 z-30 pt-safe bg-[var(--sv-header-bg)] backdrop-blur-md border-b border-[var(--sv-border)] shrink-0">
          <div className="h-14 lg:h-16 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                className="lg:hidden w-10 h-10 inline-flex items-center justify-center rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] active:scale-95 transition-all cursor-pointer shrink-0"
                aria-label={t(locale, 'openMenu')}
                title={t(locale, 'openMenu')}
              >
                <AppIcon name="menu" variant="header" />
              </button>

              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-[var(--sv-text-subtle)] whitespace-nowrap hidden sm:inline truncate max-w-[200px]">
                  {user.subjectType === 'tenant' && user.tenantNameAr
                    ? locale === 'ar'
                      ? user.tenantNameAr
                      : user.tenantNameEn || user.tenantNameAr
                    : workspaceLabel}
                </span>
                <AppIcon
                  name={isRtl ? 'chevronLeft' : 'chevronRight'}
                  variant="inline"
                  className="text-[var(--sv-border-strong)] hidden sm:block"
                />
                <span className="font-semibold text-[var(--sv-text)] text-[15px] sm:text-sm truncate">
                  {activeItem?.label}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {headerActions}
              <ThemeToggle locale={locale} />
              <button
                type="button"
                onClick={onToggleLocale}
                title={t(locale, 'langSwitch')}
                aria-label={t(locale, 'langSwitch')}
                className="inline-flex items-center justify-center gap-1.5 min-w-[40px] h-10 sm:h-9 px-2.5 sm:px-3 text-xs font-medium text-[var(--sv-text-secondary)] bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl sm:rounded-lg hover:bg-[var(--sv-surface-subtle)] hover:border-[var(--sv-border-strong)] transition-all active:scale-95 whitespace-nowrap shrink-0 cursor-pointer shadow-[var(--sv-shadow-xs)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--sv-accent)]/35"
              >
                <AppIcon name="language" variant="header" className="hidden sm:block" />
                <span className="sm:hidden font-semibold">{locale === 'ar' ? 'EN' : 'ع'}</span>
                <span className="hidden sm:inline">{t(locale, 'langSwitch')}</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 px-3.5 py-4 sm:p-6 lg:p-8 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-8 max-w-[1360px] w-full mx-auto sv-animate-view">
          {children}
        </main>

        {/* Thumb-zone mobile bottom navigation */}
        <nav
          aria-label={locale === 'ar' ? 'التنقل السريع' : 'Quick navigation'}
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 pb-safe bg-[var(--sv-header-bg)] backdrop-blur-md border-t border-[var(--sv-border)]"
        >
          <div
            className={`grid h-[60px] ${
              overflowItems.length > 0
                ? 'grid-cols-5'
                : bottomPinnedItems.length <= 1
                  ? 'grid-cols-1'
                  : bottomPinnedItems.length === 2
                    ? 'grid-cols-2'
                    : bottomPinnedItems.length === 3
                      ? 'grid-cols-3'
                      : 'grid-cols-4'
            }`}
          >
            {bottomPinnedItems.map((item) => {
              const isActive = item.id === activeNav;
              const hasBadge = typeof item.badgeCount === 'number' && item.badgeCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectNav(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={item.label}
                  className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 transition-colors cursor-pointer active:scale-95 ${
                    isActive
                      ? 'text-[var(--sv-accent-text)] font-semibold'
                      : 'text-[var(--sv-text-subtle)] hover:text-[var(--sv-text)]'
                  }`}
                >
                  {isActive ? (
                    <span
                      className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[var(--sv-accent)]"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span
                    className={`relative inline-flex items-center justify-center px-3.5 py-1 rounded-full transition-colors duration-150 ${
                      isActive ? 'bg-[var(--sv-accent-soft)]' : ''
                    }`}
                  >
                    <AppIcon name={item.icon} variant="header" duotone={isActive} />
                    {hasBadge ? (
                      <span
                        className="absolute top-0.5 end-2 w-2 h-2 rounded-full bg-[var(--sv-warning)] ring-2 ring-[var(--sv-surface)]"
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                  <span className="text-[10px] leading-tight truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}

            {overflowItems.length > 0 ? (
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label={locale === 'ar' ? 'المزيد' : 'More'}
                className={`relative flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-1 transition-colors cursor-pointer active:scale-95 ${
                  isOverflowActive || mobileOpen
                    ? 'text-[var(--sv-accent-text)] font-semibold'
                    : 'text-[var(--sv-text-subtle)] hover:text-[var(--sv-text)]'
                }`}
              >
                {isOverflowActive ? (
                  <span
                    className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[var(--sv-accent)]"
                    aria-hidden="true"
                  />
                ) : null}
                <span
                  className={`relative inline-flex items-center justify-center px-3.5 py-1 rounded-full transition-colors duration-150 ${
                    isOverflowActive || mobileOpen ? 'bg-[var(--sv-accent-soft)]' : ''
                  }`}
                >
                  <AppIcon name="menu" variant="header" />
                  {hasOverflowBadge ? (
                    <span
                      className="absolute top-0.5 end-2 w-2 h-2 rounded-full bg-[var(--sv-warning)] ring-2 ring-[var(--sv-surface)]"
                      aria-hidden="true"
                    />
                  ) : null}
                </span>
                <span className="text-[10px] leading-tight truncate max-w-full">
                  {locale === 'ar' ? 'المزيد' : 'More'}
                </span>
              </button>
            ) : null}
          </div>
        </nav>
      </div>
    </div>
  );
}
