import { useState, type FormEvent, type KeyboardEvent } from 'react';
import authHeroImg from '../../assets/images/shipverse_auth_hero_1797676037503.jpg';
import {
  SUPPORTED_REGIONS,
  getRegionByCountry,
  type BootstrapStatus,
  type Locale,
  type SessionUserInfo,
} from '../../shared/types.ts';
import { apiRequest, ApiError, setMemorySessionToken } from '../api.ts';
import { t } from '../i18n.ts';
import { AppIcon, BrandLogo, type ShipverseIconName } from '../icons.tsx';
import { ThemeToggle } from './ThemeToggle.tsx';
import {
  AlertBanner,
  FormField,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
  textareaClass,
} from './UiPrimitives.tsx';

type AuthMode = 'tenant_login' | 'platform_login' | 'register_company';

function evaluatePasswordStrength(value: string): 0 | 1 | 2 | 3 | 4 {
  if (!value) return 0;
  let score = 0;
  if (value.length >= 6) score += 1;
  if (value.length >= 10) score += 1;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 1;
  if (/\d/.test(value) || /[^a-zA-Z0-9]/.test(value)) score += 1;
  return Math.min(4, Math.max(1, score)) as 0 | 1 | 2 | 3 | 4;
}

function PasswordStrengthMeter({ value, locale }: { value: string; locale: Locale }) {
  if (!value) return null;
  const score = evaluatePasswordStrength(value);
  const label =
    score <= 1
      ? t(locale, 'passwordStrengthWeak')
      : score <= 2
        ? t(locale, 'passwordStrengthMedium')
        : t(locale, 'passwordStrengthStrong');
  const activeColor =
    score <= 1 ? 'var(--sv-danger)' : score <= 2 ? 'var(--sv-warning)' : 'var(--sv-success)';
  const textColor =
    score <= 1
      ? 'text-[var(--sv-danger-text)]'
      : score <= 2
        ? 'text-[var(--sv-warning-text)]'
        : 'text-[var(--sv-success-text)]';

  return (
    <div className="flex items-center gap-2 pt-0.5" aria-live="polite">
      <div className="grid grid-cols-4 gap-1 flex-1">
        {[1, 2, 3, 4].map((bar) => (
          <span
            key={bar}
            className="h-1 rounded-full transition-colors duration-200"
            style={{
              backgroundColor: bar <= score ? activeColor : 'var(--sv-border)',
            }}
          />
        ))}
      </div>
      <span className={`text-[11px] font-medium whitespace-nowrap ${textColor}`}>{label}</span>
    </div>
  );
}

function PasswordInput({
  value,
  onChange,
  required,
  minLength,
  autoComplete,
  locale,
  disabled,
  showStrength = false,
  placeholder,
}: {
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  minLength?: number;
  autoComplete?: string;
  locale: Locale;
  disabled?: boolean;
  showStrength?: boolean;
  placeholder?: string;
}) {
  const [visible, setVisible] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);

  function updateCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    if (typeof event.getModifierState === 'function') {
      setCapsLockOn(event.getModifierState('CapsLock'));
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="relative" dir="ltr">
        <AppIcon
          name="lock"
          variant="table"
          className="absolute top-1/2 -translate-y-1/2 start-3 text-[var(--sv-text-subtle)] pointer-events-none"
        />
        <input
          type={visible ? 'text' : 'password'}
          className={`${inputClass} ps-9 pe-12 sm:pe-10`}
          required={required}
          minLength={minLength}
          disabled={disabled}
          autoComplete={autoComplete}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyUp={updateCapsLock}
          onKeyDown={updateCapsLock}
          onBlur={() => setCapsLockOn(false)}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => setVisible((prev) => !prev)}
          title={visible ? t(locale, 'hidePassword') : t(locale, 'showPassword')}
          aria-label={visible ? t(locale, 'hidePassword') : t(locale, 'showPassword')}
          className="absolute top-1/2 -translate-y-1/2 end-1 w-10 h-10 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-lg text-[var(--sv-text-subtle)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          <AppIcon name={visible ? 'hidePassword' : 'showPassword'} variant="table" />
        </button>
      </div>
      {showStrength ? <PasswordStrengthMeter value={value} locale={locale} /> : null}
      {capsLockOn ? (
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--sv-warning-text)]">
          <AppIcon name="warning" variant="inline" />
          <span>{t(locale, 'capsLockWarning')}</span>
        </div>
      ) : null}
    </div>
  );
}

function IconInput({
  icon,
  type = 'text',
  value,
  onChange,
  required,
  disabled,
  autoFocus,
  autoComplete,
  placeholder,
  dir = 'ltr',
  maxLength,
  className = '',
}: {
  icon: ShipverseIconName;
  type?: string;
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  autoComplete?: string;
  placeholder?: string;
  dir?: 'ltr' | 'rtl';
  maxLength?: number;
  className?: string;
}) {
  return (
    <div className="relative" dir={dir}>
      <AppIcon
        name={icon}
        variant="table"
        className="absolute top-1/2 -translate-y-1/2 start-3 text-[var(--sv-text-subtle)] pointer-events-none"
      />
      <input
        type={type}
        className={`${inputClass} ps-9 ${className}`.trim()}
        required={required}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        placeholder={placeholder}
        maxLength={maxLength}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function slugifyCompanyName(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

export function AuthView({
  locale,
  onToggleLocale,
  onOpenTracking,
  bootstrap,
  serviceUnavailable = false,
  onAuthenticated,
}: {
  locale: Locale;
  onToggleLocale: () => void;
  onOpenTracking?: () => void;
  bootstrap: BootstrapStatus;
  /** True when /api/auth/bootstrap-status could not be loaded or returned an invalid payload. */
  serviceUnavailable?: boolean;
  onAuthenticated: (user: SessionUserInfo) => void;
}) {
  const [mode, setMode] = useState<AuthMode>('tenant_login');
  const [regStep, setRegStep] = useState<1 | 2>(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [regSubmitted, setRegSubmitted] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  // Login fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // First-run owner setup fields
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [ownerPasscode, setOwnerPasscode] = useState('');

  // Owner password recovery fields
  const [ownerResetOpen, setOwnerResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetPasscode, setResetPasscode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');

  // Company self-registration fields
  const [companyNameAr, setCompanyNameAr] = useState('');
  const [companyNameEn, setCompanyNameEn] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [countryCode, setCountryCode] = useState('EG');
  const [currencyCode, setCurrencyCode] = useState('EGP');
  const [city, setCity] = useState('');
  const [notes, setNotes] = useState('');

  const selectedRegion = getRegionByCountry(countryCode) ?? SUPPORTED_REGIONS[0];
  const egyptRegions = SUPPORTED_REGIONS.filter((r) => r.regionGroup === 'egypt');
  const gulfRegions = SUPPORTED_REGIONS.filter((r) => r.regionGroup === 'gulf');

  const isRtl = locale === 'ar';
  const showOwnerSetup =
    mode === 'platform_login' && bootstrap.setupAllowed && !bootstrap.ownerInitialized;
  const showOwnerReset = mode === 'platform_login' && !showOwnerSetup && ownerResetOpen;
  // Recovery needs a reachable API AND a configured passcode; the two causes get different messages.
  const recoveryDisabled = serviceUnavailable || !bootstrap.passcodeRequired;

  const pillars: Array<{ icon: ShipverseIconName; title: string; desc: string }> = [
    {
      icon: 'security',
      title: t(locale, 'authPillarIsolationTitle'),
      desc: t(locale, 'authPillarIsolationDesc'),
    },
    {
      icon: 'key',
      title: t(locale, 'authPillarAuthTitle'),
      desc: t(locale, 'authPillarAuthDesc'),
    },
    {
      icon: 'audit',
      title: t(locale, 'authPillarAuditTitle'),
      desc: t(locale, 'authPillarAuditDesc'),
    },
  ];

  function switchMode(next: AuthMode) {
    setMode(next);
    setRegStep(1);
    setError(null);
    setNotice(null);
    setRegSubmitted(false);
    setOwnerResetOpen(false);
  }

  function handleNextRegStep() {
    setError(null);
    if (
      !companyNameAr.trim() ||
      !slug.trim() ||
      !city.trim() ||
      !countryCode.trim() ||
      !currencyCode.trim()
    ) {
      setError(t(locale, 'registerStepRequiredError'));
      return;
    }
    setRegStep(2);
  }

  async function handleOwnerReset(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const normalizedEmail = resetEmail.trim();
      const normalizedPasscode = resetPasscode.trim();
      await apiRequest('/api/auth/platform/reset-owner-password', {
        method: 'POST',
        body: {
          email: normalizedEmail,
          passcode: normalizedPasscode,
          newPassword: resetNewPassword,
        },
      });
      setEmail(normalizedEmail);
      setPassword('');
      setResetPasscode('');
      setResetNewPassword('');
      setOwnerResetOpen(false);
      setNotice(t(locale, 'ownerResetSuccess'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const endpoint =
        mode === 'platform_login' ? '/api/auth/platform/login' : '/api/auth/tenant/login';
      const data = await apiRequest<{ token: string; user: SessionUserInfo }>(endpoint, {
        method: 'POST',
        body: { email, password },
      });
      setMemorySessionToken(data.token);
      onAuthenticated(data.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setLoading(false);
    }
  }

  async function handleOwnerSetup(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: SessionUserInfo }>('/api/setup/owner', {
        method: 'POST',
        body: {
          fullName: ownerName,
          email: ownerEmail,
          password: ownerPassword,
          passcode: bootstrap.passcodeRequired ? ownerPasscode : undefined,
        },
      });
      setMemorySessionToken(data.token);
      onAuthenticated(data.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setLoading(false);
    }
  }

  async function handleRegisterCompany(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiRequest('/api/public/register-company', {
        method: 'POST',
        body: {
          companyNameAr,
          companyNameEn,
          slug,
          adminName,
          adminEmail,
          adminPhone,
          adminPassword,
          countryCode,
          currencyCode,
          city,
          notes,
        },
      });
      setRegSubmitted(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setLoading(false);
    }
  }

  const activeKicker =
    mode === 'register_company'
      ? t(locale, 'authKickerRegister')
      : showOwnerSetup
        ? t(locale, 'authKickerSetup')
        : showOwnerReset
          ? t(locale, 'authKickerReset')
          : mode === 'platform_login'
            ? t(locale, 'authKickerPlatform')
            : t(locale, 'authKickerTenant');

  const activeHeading =
    mode === 'register_company'
      ? t(locale, 'registerCompanyHeading')
      : showOwnerSetup
        ? t(locale, 'ownerSetupTitle')
        : showOwnerReset
          ? t(locale, 'ownerResetHeading')
          : mode === 'platform_login'
            ? t(locale, 'platformLoginHeading')
            : t(locale, 'companyLoginHeading');

  const activeDesc =
    mode === 'register_company'
      ? t(locale, 'registerCompanyDesc')
      : showOwnerSetup
        ? t(locale, 'ownerSetupDesc')
        : showOwnerReset
          ? t(locale, 'ownerResetDesc')
          : mode === 'platform_login'
            ? t(locale, 'platformWelcomeDesc')
            : t(locale, 'tenantWelcomeDesc');

  const formContainerWidth = mode === 'register_company' ? 'max-w-[540px]' : 'max-w-[440px]';

  return (
    <div className="min-h-screen bg-[var(--sv-canvas)] text-[var(--sv-text)] grid lg:grid-cols-12">
      {/* Desktop full-height architectural photography brand panel */}
      <aside className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-[var(--sv-brand-panel-bg)] border-e border-[var(--sv-brand-panel-border)] text-[var(--sv-brand-panel-text)] flex-col justify-between p-10 xl:p-12">
        {!heroImgFailed ? (
          <img
            src={authHeroImg}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            onError={() => setHeroImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center scale-[1.01] select-none pointer-events-none"
          />
        ) : null}

        {/* Calibrated dark navy scrim ensuring >= 7:1 text legibility */}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#081122]/92 via-[#091428]/78 to-[#070f1e]/95 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-tr from-[#0d7377]/20 via-transparent to-transparent pointer-events-none"
        />

        {/* Brand mark */}
        <div className="relative z-10 flex items-center gap-3">
          <BrandLogo size={36} />
          <span className="text-lg font-bold tracking-tight text-[var(--sv-brand-panel-text)]">
            {t(locale, 'brand')}
          </span>
        </div>

        {/* Hero message + clean unboxed security pillars */}
        <div className="relative z-10 space-y-8 my-auto py-12 max-w-md">
          <div className="space-y-4">
            <h1 className="text-[30px] xl:text-[36px] font-bold tracking-tight leading-[1.2] text-balance text-[var(--sv-brand-panel-text)]">
              {t(locale, 'authHeroHeadline')}
            </h1>
            <p className="text-[15px] text-[var(--sv-brand-panel-muted)] leading-relaxed">
              {t(locale, 'platformSubtitle')}
            </p>
          </div>

          <div className="pt-7 border-t border-white/15 space-y-5">
            {pillars.map((pillar) => (
              <div key={pillar.title} className="flex items-start gap-3.5">
                <span className="w-9 h-9 rounded-xl bg-teal-400/12 border border-teal-300/25 text-teal-300 inline-flex items-center justify-center shrink-0">
                  <AppIcon name={pillar.icon} variant="action" duotone />
                </span>
                <div className="min-w-0 space-y-0.5">
                  <div className="text-sm font-semibold text-[var(--sv-brand-panel-text)]">
                    {pillar.title}
                  </div>
                  <p className="text-xs text-[var(--sv-brand-panel-muted)]/90 leading-relaxed">
                    {pillar.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Quiet footer */}
        <div className="relative z-10 flex items-center justify-between gap-4 text-xs text-[var(--sv-brand-panel-subtle)]">
          <span>{t(locale, 'authHeroFooter')}</span>
        </div>
      </aside>

      {/* Main authentication workspace */}
      <div className="lg:col-span-7 flex flex-col min-h-screen bg-[var(--sv-canvas)] lg:bg-[var(--sv-surface)]">
        {/* Top utility bar */}
        <header className="sticky top-0 z-20 pt-safe bg-[var(--sv-header-bg)] backdrop-blur-md lg:bg-transparent lg:backdrop-blur-none border-b border-[var(--sv-border-subtle)] lg:border-b-0 shrink-0">
          <div className="h-14 sm:h-16 px-4 sm:px-8 flex items-center justify-between gap-2 sm:gap-4">
            <div className="flex items-center gap-2.5 lg:invisible min-w-0">
              <BrandLogo size={28} />
              <span className="text-[15px] font-bold tracking-tight text-[var(--sv-text)] whitespace-nowrap truncate">
                {t(locale, 'brand')}
              </span>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {onOpenTracking ? (
                <button
                  type="button"
                  onClick={onOpenTracking}
                  aria-label={t(locale, 'publicTrackingLink')}
                  title={t(locale, 'publicTrackingLink')}
                  className="inline-flex items-center justify-center gap-1.5 min-w-[40px] h-10 sm:h-9 px-2.5 sm:px-3 text-xs font-medium text-[var(--sv-accent-text)] bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl sm:rounded-lg hover:bg-[var(--sv-surface-subtle)] hover:border-[var(--sv-border-strong)] transition-all active:scale-95 cursor-pointer whitespace-nowrap shadow-[var(--sv-shadow-xs)]"
                >
                  <AppIcon name="route" variant="header" />
                  <span className="hidden sm:inline">{t(locale, 'publicTrackingLink')}</span>
                </button>
              ) : null}
              <ThemeToggle locale={locale} />
              <button
                type="button"
                onClick={onToggleLocale}
                title={t(locale, 'langSwitch')}
                aria-label={t(locale, 'langSwitch')}
                className="inline-flex items-center justify-center gap-1.5 min-w-[40px] h-10 sm:h-9 px-2.5 sm:px-3 text-xs font-medium text-[var(--sv-text-secondary)] bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-xl sm:rounded-lg hover:bg-[var(--sv-surface-subtle)] hover:border-[var(--sv-border-strong)] transition-all active:scale-95 cursor-pointer whitespace-nowrap shadow-[var(--sv-shadow-xs)]"
              >
                <AppIcon name="language" variant="header" className="hidden sm:block" />
                <span className="sm:hidden font-semibold">{locale === 'ar' ? 'EN' : 'ع'}</span>
                <span className="hidden sm:inline">{t(locale, 'langSwitch')}</span>
              </button>
            </div>
          </div>
        </header>

        {/* Mobile compact architectural visual banner (keeps form comfortably above the fold) */}
        <div className="lg:hidden relative h-[112px] sm:h-[140px] w-full overflow-hidden bg-[var(--sv-brand-panel-bg)] shrink-0">
          {!heroImgFailed ? (
            <img
              src={authHeroImg}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full object-cover object-center"
            />
          ) : null}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#081122]/92 via-[#091428]/65 to-[#081122]/45"
          />
          <div className="absolute inset-x-0 bottom-0 px-4 pb-4 flex flex-col justify-end gap-0.5">
            <h1 className="text-[17px] sm:text-xl font-bold tracking-tight text-balance text-[var(--sv-brand-panel-text)] leading-snug">
              {t(locale, 'authHeroHeadline')}
            </h1>
            <p className="text-[11px] sm:text-xs text-[var(--sv-brand-panel-muted)] truncate">
              {t(locale, 'platformSubtitle')}
            </p>
          </div>
        </div>

        {/* Form container */}
        <main className="flex-1 flex flex-col justify-start lg:justify-center px-3.5 py-4 sm:px-8 sm:py-8 lg:px-12 pb-[max(2rem,env(safe-area-inset-bottom))] sv-animate-view">
          <div
            className={`w-full ${formContainerWidth} mx-auto transition-[max-width] duration-200 bg-[var(--sv-surface)] lg:bg-transparent border border-[var(--sv-border)] lg:border-0 rounded-2xl lg:rounded-none p-5 sm:p-6 lg:p-0 shadow-[var(--sv-shadow-sm)] lg:shadow-none`}
          >
            {/* Mode heading with quiet unboxed kicker */}
            <div className="space-y-1.5 mb-5 sm:mb-6">
              <div className="text-xs font-semibold text-[var(--sv-accent-text)]">
                {activeKicker}
              </div>
              <h2 className="text-xl sm:text-[26px] font-bold tracking-tight text-[var(--sv-text)] text-balance leading-tight">
                {activeHeading}
              </h2>
              <p className="text-[13px] sm:text-sm text-[var(--sv-text-subtle)] leading-relaxed">
                {activeDesc}
              </p>
            </div>

            {/* Interactive 3-mode segmented selector — fits cleanly on 360px+ with zero clipping */}
            {!showOwnerSetup && !showOwnerReset ? (
              <div
                className="grid grid-cols-3 gap-1 p-1 bg-[var(--sv-surface-subtle)] border border-[var(--sv-border-subtle)] rounded-xl mb-5 sm:mb-6"
                role="tablist"
              >
                {(
                  [
                    [
                      'tenant_login',
                      t(locale, 'companyLoginTab'),
                      t(locale, 'companyLoginTabShort'),
                      'companies',
                    ],
                    [
                      'platform_login',
                      t(locale, 'platformLoginTab'),
                      t(locale, 'platformLoginTabShort'),
                      'security',
                    ],
                    [
                      'register_company',
                      t(locale, 'registerCompanyTab'),
                      t(locale, 'registerCompanyTabShort'),
                      'add',
                    ],
                  ] as const
                ).map(([tabId, fullLabel, shortLabel, icon]) => {
                  const active = mode === tabId;
                  return (
                    <button
                      key={tabId}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => switchMode(tabId)}
                      className={`inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-0 sm:h-9 px-2 text-xs font-medium rounded-lg border transition-all cursor-pointer whitespace-nowrap min-w-0 active:scale-[0.98] ${
                        active
                          ? 'bg-[var(--sv-surface)] text-[var(--sv-text)] border-[var(--sv-border)] shadow-[var(--sv-shadow-xs)]'
                          : 'text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] border-transparent'
                      }`}
                    >
                      <AppIcon
                        name={icon}
                        variant="inline"
                        className={
                          active ? 'text-[var(--sv-accent-text)]' : 'text-[var(--sv-text-subtle)]'
                        }
                      />
                      <span className="sm:hidden truncate">{shortLabel}</span>
                      <span className="hidden sm:inline truncate">{fullLabel}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            {serviceUnavailable ? (
              <div className="mb-5">
                <AlertBanner tone="warning" message={t(locale, 'apiUnavailableNote')} />
              </div>
            ) : null}
            {error ? (
              <div className="mb-5">
                <AlertBanner
                  tone="error"
                  message={error}
                  onDismiss={() => setError(null)}
                  dismissLabel={t(locale, 'dismiss')}
                />
              </div>
            ) : null}
            {notice ? (
              <div className="mb-5">
                <AlertBanner
                  tone="success"
                  message={notice}
                  onDismiss={() => setNotice(null)}
                  dismissLabel={t(locale, 'dismiss')}
                />
              </div>
            ) : null}

            {mode === 'register_company' ? (
              regSubmitted ? (
                <div className="py-8 text-center space-y-4">
                  <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[var(--sv-success-soft)] to-[var(--sv-blue-soft)] border border-[var(--sv-success-soft-border)] shadow-[var(--sv-shadow-sm)] text-[var(--sv-success-text)] flex items-center justify-center mx-auto">
                    <AppIcon name="success" size={30} duotone />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-lg font-bold text-[var(--sv-text)]">
                      {t(locale, 'registrationSuccessTitle')}
                    </h3>
                    <p className="text-sm text-[var(--sv-text-muted)] max-w-md mx-auto leading-relaxed">
                      {t(locale, 'registrationSuccessDesc')}
                    </p>
                  </div>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={() => switchMode('tenant_login')}
                      className={`${primaryBtnClass} min-w-[200px]`}
                    >
                      <AppIcon name={isRtl ? 'arrowRight' : 'arrowLeft'} variant="table" />
                      <span>{t(locale, 'backToLogin')}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleRegisterCompany} className="space-y-5">
                  {/* Clean 2-step progress indicator */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setRegStep(1);
                        }}
                        className={`font-semibold transition-colors cursor-pointer ${
                          regStep === 1
                            ? 'text-[var(--sv-accent-text)]'
                            : 'text-[var(--sv-text-muted)] hover:text-[var(--sv-text)]'
                        }`}
                      >
                        1. {t(locale, 'registerStep1Title')}
                      </button>
                      <span className="text-[var(--sv-border-strong)]" aria-hidden="true">
                        /
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (regStep === 1) handleNextRegStep();
                        }}
                        className={`font-semibold transition-colors cursor-pointer ${
                          regStep === 2
                            ? 'text-[var(--sv-accent-text)]'
                            : 'text-[var(--sv-text-subtle)] hover:text-[var(--sv-text)]'
                        }`}
                      >
                        2. {t(locale, 'registerStep2Title')}
                      </button>
                    </div>
                    <div className="h-1 w-full bg-[var(--sv-border-subtle)] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[var(--sv-accent)] rounded-full transition-all duration-200"
                        style={{ width: regStep === 1 ? '50%' : '100%' }}
                      />
                    </div>
                  </div>

                  {regStep === 1 ? (
                    <div className="space-y-4 sv-animate-view">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <FormField label={t(locale, 'companyNameArLabel')}>
                          <IconInput
                            icon="companies"
                            dir="rtl"
                            required
                            value={companyNameAr}
                            onChange={setCompanyNameAr}
                          />
                        </FormField>
                        <FormField label={t(locale, 'companyNameEnLabel')}>
                          <IconInput
                            icon="companies"
                            dir="ltr"
                            placeholder="My Express Co"
                            value={companyNameEn}
                            onChange={(next) => {
                              setCompanyNameEn(next);
                              if (!slugTouched) {
                                setSlug(slugifyCompanyName(next));
                              }
                            }}
                          />
                        </FormField>
                        <FormField label={t(locale, 'slugLabel')} hint={t(locale, 'slugHint')}>
                          <input
                            className={`${inputClass} font-mono`}
                            required
                            dir="ltr"
                            placeholder="my-express-co"
                            value={slug}
                            onChange={(e) => {
                              setSlugTouched(true);
                              setSlug(e.target.value.toLowerCase());
                            }}
                          />
                        </FormField>
                        <FormField label={t(locale, 'cityLabel')}>
                          <IconInput
                            icon="mapPin"
                            dir={isRtl ? 'rtl' : 'ltr'}
                            required
                            placeholder={
                              isRtl ? selectedRegion.defaultCityAr : selectedRegion.defaultCityEn
                            }
                            value={city}
                            onChange={setCity}
                          />
                        </FormField>
                        <FormField label={t(locale, 'countryLabel')}>
                          <select
                            className={inputClass}
                            required
                            value={countryCode}
                            onChange={(e) => {
                              const nextCode = e.target.value;
                              setCountryCode(nextCode);
                              const preset = getRegionByCountry(nextCode);
                              if (preset) {
                                setCurrencyCode(preset.currencyCode);
                              }
                            }}
                          >
                            <optgroup label={t(locale, 'regionEgypt')}>
                              {egyptRegions.map((r) => (
                                <option key={r.countryCode} value={r.countryCode}>
                                  {isRtl ? r.nameAr : r.nameEn} ({r.countryCode})
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label={t(locale, 'regionGulf')}>
                              {gulfRegions.map((r) => (
                                <option key={r.countryCode} value={r.countryCode}>
                                  {isRtl ? r.nameAr : r.nameEn} ({r.countryCode})
                                </option>
                              ))}
                            </optgroup>
                          </select>
                        </FormField>
                        <FormField label={t(locale, 'currencyLabel')}>
                          <select
                            className={inputClass}
                            required
                            value={currencyCode}
                            onChange={(e) => setCurrencyCode(e.target.value)}
                          >
                            <optgroup label={t(locale, 'regionEgypt')}>
                              {egyptRegions.map((r) => (
                                <option key={r.currencyCode} value={r.currencyCode}>
                                  {isRtl ? r.nameAr : r.nameEn} — {r.currencyCode}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label={t(locale, 'regionGulf')}>
                              {gulfRegions.map((r) => (
                                <option key={r.currencyCode} value={r.currencyCode}>
                                  {isRtl ? r.nameAr : r.nameEn} — {r.currencyCode}
                                </option>
                              ))}
                            </optgroup>
                          </select>
                        </FormField>
                      </div>

                      <button
                        type="button"
                        onClick={handleNextRegStep}
                        className={`${primaryBtnClass} w-full h-11`}
                      >
                        <span>{t(locale, 'registerStepNext')}</span>
                        <AppIcon name={isRtl ? 'arrowLeft' : 'arrowRight'} variant="action" />
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4 sv-animate-view">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--sv-border-subtle)] text-xs text-[var(--sv-text-subtle)]">
                        <span className="truncate">
                          <span className="font-medium text-[var(--sv-text-muted)]">
                            {t(locale, 'registerSummaryLabel')}
                          </span>{' '}
                          {companyNameAr} · <span className="font-mono">{slug}</span> · {city}
                        </span>
                        <button
                          type="button"
                          onClick={() => setRegStep(1)}
                          className="font-semibold text-[var(--sv-accent-text)] hover:underline cursor-pointer shrink-0"
                        >
                          {t(locale, 'edit')}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <FormField label={t(locale, 'adminNameLabel')}>
                          <IconInput
                            icon="user"
                            dir={isRtl ? 'rtl' : 'ltr'}
                            required
                            value={adminName}
                            onChange={setAdminName}
                          />
                        </FormField>
                        <FormField label={t(locale, 'phoneLabel')}>
                          <IconInput
                            icon="phone"
                            type="tel"
                            dir="ltr"
                            required
                            placeholder={selectedRegion.phonePlaceholder}
                            className="font-mono"
                            value={adminPhone}
                            onChange={setAdminPhone}
                          />
                        </FormField>
                      </div>

                      <FormField label={t(locale, 'adminEmailLabel')}>
                        <IconInput
                          icon="mail"
                          type="email"
                          dir="ltr"
                          required
                          autoComplete="email"
                          placeholder={t(locale, 'emailPlaceholder')}
                          value={adminEmail}
                          onChange={setAdminEmail}
                        />
                      </FormField>

                      <FormField
                        label={t(locale, 'adminPasswordLabel')}
                        hint={t(locale, 'passwordHint')}
                      >
                        <PasswordInput
                          locale={locale}
                          required
                          minLength={10}
                          autoComplete="new-password"
                          showStrength
                          value={adminPassword}
                          onChange={setAdminPassword}
                        />
                      </FormField>

                      <FormField label={t(locale, 'notesLabel')}>
                        <textarea
                          className={textareaClass}
                          rows={2}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                        />
                      </FormField>

                      <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
                        <button
                          type="button"
                          onClick={() => setRegStep(1)}
                          className={`${secondaryBtnClass} sm:w-auto h-11`}
                        >
                          <AppIcon name={isRtl ? 'arrowRight' : 'arrowLeft'} variant="table" />
                          <span>{t(locale, 'registerStepBack')}</span>
                        </button>
                        <button
                          type="submit"
                          disabled={loading}
                          className={`${primaryBtnClass} flex-1 h-11`}
                        >
                          {loading ? (
                            <span className="w-4 h-4 rounded-full border-2 border-current/30 border-t-current animate-spin" />
                          ) : (
                            <AppIcon name="requests" variant="action" />
                          )}
                          <span>
                            {loading ? t(locale, 'creating') : t(locale, 'submitRegistration')}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  <p className="text-center text-xs text-[var(--sv-text-subtle)] pt-1">
                    {t(locale, 'haveAccountPrompt')}{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('tenant_login')}
                      className="font-semibold text-[var(--sv-accent-text)] hover:underline cursor-pointer"
                    >
                      {t(locale, 'signIn')}
                    </button>
                  </p>
                </form>
              )
            ) : showOwnerSetup ? (
              <form onSubmit={handleOwnerSetup} className="space-y-4">
                <button
                  type="button"
                  onClick={() => switchMode('tenant_login')}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] transition-colors cursor-pointer"
                >
                  <AppIcon name={isRtl ? 'arrowRight' : 'arrowLeft'} variant="inline" />
                  <span>{t(locale, 'backToLogin')}</span>
                </button>

                <AlertBanner
                  tone="warning"
                  message={
                    bootstrap.passcodeRequired
                      ? t(locale, 'ownerSetupPasscodeNote')
                      : t(locale, 'ownerSetupLocalNote')
                  }
                />

                <FormField label={t(locale, 'fullNameLabel')}>
                  <IconInput
                    icon="user"
                    dir={isRtl ? 'rtl' : 'ltr'}
                    required
                    value={ownerName}
                    onChange={setOwnerName}
                  />
                </FormField>
                <FormField label={t(locale, 'emailLabel')}>
                  <IconInput
                    icon="mail"
                    type="email"
                    dir="ltr"
                    required
                    autoComplete="email"
                    placeholder={t(locale, 'emailPlaceholder')}
                    value={ownerEmail}
                    onChange={setOwnerEmail}
                  />
                </FormField>
                <FormField label={t(locale, 'passwordLabel')} hint={t(locale, 'passwordHint')}>
                  <PasswordInput
                    locale={locale}
                    required
                    minLength={10}
                    autoComplete="new-password"
                    showStrength
                    value={ownerPassword}
                    onChange={setOwnerPassword}
                  />
                </FormField>
                {bootstrap.passcodeRequired ? (
                  <FormField label={t(locale, 'passcodeLabel')}>
                    <PasswordInput
                      locale={locale}
                      required
                      value={ownerPasscode}
                      onChange={setOwnerPasscode}
                    />
                  </FormField>
                ) : null}

                <button
                  type="submit"
                  disabled={loading}
                  className={`${primaryBtnClass} w-full h-11 mt-1`}
                >
                  {loading ? (
                    <span className="w-4 h-4 rounded-full border-2 border-current/30 border-t-current animate-spin" />
                  ) : (
                    <AppIcon name="security" variant="action" />
                  )}
                  <span>{loading ? t(locale, 'creating') : t(locale, 'setupOwnerButton')}</span>
                </button>
              </form>
            ) : showOwnerReset ? (
              <form onSubmit={handleOwnerReset} className="space-y-4">
                <button
                  type="button"
                  onClick={() => {
                    setOwnerResetOpen(false);
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] transition-colors cursor-pointer"
                >
                  <AppIcon name={isRtl ? 'arrowRight' : 'arrowLeft'} variant="inline" />
                  <span>{t(locale, 'backToLogin')}</span>
                </button>

                {!serviceUnavailable && !bootstrap.passcodeRequired ? (
                  <AlertBanner tone="warning" message={t(locale, 'ownerResetUnavailableNote')} />
                ) : null}

                <FormField label={t(locale, 'emailLabel')}>
                  <IconInput
                    icon="mail"
                    type="email"
                    dir="ltr"
                    required
                    autoFocus
                    autoComplete="email"
                    placeholder={t(locale, 'emailPlaceholder')}
                    value={resetEmail}
                    onChange={setResetEmail}
                    disabled={recoveryDisabled}
                  />
                </FormField>

                <FormField label={t(locale, 'passcodeLabel')}>
                  <PasswordInput
                    locale={locale}
                    required
                    disabled={recoveryDisabled}
                    value={resetPasscode}
                    onChange={setResetPasscode}
                  />
                </FormField>

                <FormField label={t(locale, 'newPasswordLabel')} hint={t(locale, 'passwordHint')}>
                  <PasswordInput
                    locale={locale}
                    required
                    minLength={10}
                    disabled={recoveryDisabled}
                    autoComplete="new-password"
                    showStrength
                    value={resetNewPassword}
                    onChange={setResetNewPassword}
                  />
                </FormField>

                <button
                  type="submit"
                  disabled={loading || recoveryDisabled}
                  className={`${primaryBtnClass} w-full h-11 mt-1`}
                >
                  {loading ? (
                    <span className="w-4 h-4 rounded-full border-2 border-current/30 border-t-current animate-spin" />
                  ) : (
                    <AppIcon name="key" variant="action" />
                  )}
                  <span>
                    {loading ? t(locale, 'resettingPassword') : t(locale, 'resetPasswordButton')}
                  </span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                <FormField label={t(locale, 'emailLabel')}>
                  <IconInput
                    icon="mail"
                    type="email"
                    dir="ltr"
                    required
                    autoFocus
                    autoComplete="email"
                    placeholder={t(locale, 'emailPlaceholder')}
                    value={email}
                    onChange={setEmail}
                  />
                </FormField>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-medium text-[var(--sv-text-secondary)]">
                      {t(locale, 'passwordLabel')}
                    </label>
                    {mode === 'platform_login' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setResetEmail(email);
                          setError(null);
                          setNotice(null);
                          setOwnerResetOpen(true);
                        }}
                        className="text-xs font-medium text-[var(--sv-accent-text)] hover:underline cursor-pointer"
                      >
                        {t(locale, 'forgotPasswordLink')}
                      </button>
                    ) : null}
                  </div>
                  <PasswordInput
                    locale={locale}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={setPassword}
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className={`${primaryBtnClass} w-full h-11 mt-2`}
                >
                  {loading ? (
                    <span className="w-4 h-4 rounded-full border-2 border-current/30 border-t-current animate-spin" />
                  ) : (
                    <AppIcon name={isRtl ? 'arrowLeft' : 'arrowRight'} variant="action" />
                  )}
                  <span>{loading ? t(locale, 'signingIn') : t(locale, 'signIn')}</span>
                </button>

                {mode === 'tenant_login' ? (
                  <p className="pt-2 text-center text-xs text-[var(--sv-text-subtle)]">
                    {t(locale, 'noCompanyAccountPrompt')}{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('register_company')}
                      className="font-semibold text-[var(--sv-accent-text)] hover:underline cursor-pointer"
                    >
                      {t(locale, 'registerCompanyLink')}
                    </button>
                  </p>
                ) : null}
              </form>
            )}

            {/* Quiet security assurance line */}
            <div className="mt-7 pt-5 border-t border-[var(--sv-border-subtle)] flex items-center justify-center gap-2 text-xs text-[var(--sv-text-subtle)] text-center">
              <AppIcon name="security" variant="inline" className="text-[var(--sv-accent-text)]" />
              <span>{t(locale, 'authSecurityNote')}</span>
            </div>
          </div>

          {/* Mobile security pillars below the fold so the login form stays prominent */}
          <div className="lg:hidden mt-6 px-1 space-y-3.5 max-w-[540px] w-full mx-auto">
            {pillars.map((pillar) => (
              <div key={pillar.title} className="flex items-start gap-3">
                <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-[var(--sv-accent-soft)] to-[var(--sv-blue-soft)] border border-[var(--sv-accent-soft-border)] text-[var(--sv-accent-text)] inline-flex items-center justify-center shrink-0">
                  <AppIcon name={pillar.icon} variant="table" duotone />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[var(--sv-text)]">{pillar.title}</div>
                  <p className="mt-0.5 text-xs text-[var(--sv-text-subtle)] leading-relaxed">
                    {pillar.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </main>
      </div>
    </div>
  );
}
