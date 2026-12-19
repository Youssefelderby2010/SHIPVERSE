import { useState, type FormEvent, type KeyboardEvent } from 'react';
import type { BootstrapStatus, Locale, SessionUserInfo } from '../../shared/types.ts';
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

function PasswordInput({
  value,
  onChange,
  required,
  minLength,
  autoComplete,
  locale,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  required?: boolean;
  minLength?: number;
  autoComplete?: string;
  locale: Locale;
  disabled?: boolean;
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
          className={`${inputClass} ps-9 pe-10`}
          required={required}
          minLength={minLength}
          disabled={disabled}
          autoComplete={autoComplete}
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
          className="absolute top-1/2 -translate-y-1/2 end-2 w-7 h-7 inline-flex items-center justify-center rounded-md text-[var(--sv-text-subtle)] hover:text-[var(--sv-text)] hover:bg-[var(--sv-surface-subtle)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          <AppIcon name={visible ? 'hidePassword' : 'showPassword'} variant="table" />
        </button>
      </div>
      {capsLockOn ? (
        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--sv-warning-text)]">
          <AppIcon name="warning" variant="inline" />
          <span>{t(locale, 'capsLockWarning')}</span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Architectural logistics routing motif rendered with pure vector strokes.
 * Crisp at every DPI, zero external requests, zero fake telemetry numbers.
 */
function RouteNetworkBackdrop() {
  return (
    <svg
      viewBox="0 0 640 900"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 w-full h-full pointer-events-none select-none opacity-65"
    >
      <defs>
        <pattern id="sv-auth-grid" width="48" height="48" patternUnits="userSpaceOnUse">
          <path
            d="M 48 0 L 0 0 0 48"
            stroke="var(--sv-brand-panel-border)"
            strokeWidth="0.75"
            opacity="0.55"
          />
        </pattern>
        <radialGradient id="sv-auth-fade" cx="50%" cy="35%" r="65%">
          <stop offset="0%" stopColor="var(--sv-accent)" stopOpacity="0.14" />
          <stop offset="100%" stopColor="var(--sv-brand-panel-bg)" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="640" height="900" fill="url(#sv-auth-grid)" />
      <rect width="640" height="900" fill="url(#sv-auth-fade)" />

      {/* Subtle dispatch arcs */}
      <g stroke="var(--sv-brand-panel-border)" strokeWidth="1.25">
        <path d="M-20 680 C 120 560, 260 590, 420 430 S 590 250, 660 220" strokeDasharray="5 7" />
        <path d="M-10 470 C 140 420, 240 280, 380 260 S 540 160, 670 110" />
        <path d="M120 920 C 190 730, 340 650, 470 520 S 600 410, 670 360" opacity="0.7" />
      </g>

      {/* Subtle hub coordinates */}
      <g stroke="#2DD4BF" strokeWidth="1.5" opacity="0.5">
        <circle cx="420" cy="430" r="18" strokeOpacity="0.3" />
        <circle cx="420" cy="430" r="5" fill="var(--sv-brand-panel-bg)" />
        <circle cx="380" cy="260" r="14" strokeOpacity="0.25" />
        <circle cx="380" cy="260" r="4" fill="var(--sv-brand-panel-bg)" />
      </g>
      <g stroke="#38BDF8" strokeWidth="1.5" opacity="0.45">
        <circle cx="195" cy="575" r="12" strokeOpacity="0.28" />
        <circle cx="195" cy="575" r="3.5" fill="var(--sv-brand-panel-bg)" />
        <circle cx="470" cy="520" r="12" strokeOpacity="0.25" />
        <circle cx="470" cy="520" r="3.5" fill="var(--sv-brand-panel-bg)" />
      </g>
    </svg>
  );
}

export function AuthView({
  locale,
  onToggleLocale,
  bootstrap,
  onAuthenticated,
}: {
  locale: Locale;
  onToggleLocale: () => void;
  bootstrap: BootstrapStatus;
  onAuthenticated: (user: SessionUserInfo) => void;
}) {
  const [mode, setMode] = useState<AuthMode>('tenant_login');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [regSubmitted, setRegSubmitted] = useState(false);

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
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [countryCode, setCountryCode] = useState('SA');
  const [currencyCode, setCurrencyCode] = useState('SAR');
  const [city, setCity] = useState('');
  const [notes, setNotes] = useState('');

  const isRtl = locale === 'ar';
  const showOwnerSetup =
    mode === 'platform_login' && bootstrap.setupAllowed && !bootstrap.ownerInitialized;
  const showOwnerReset = mode === 'platform_login' && !showOwnerSetup && ownerResetOpen;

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
    setError(null);
    setNotice(null);
    setRegSubmitted(false);
    setOwnerResetOpen(false);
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

  const formContainerWidth = mode === 'register_company' ? 'max-w-[560px]' : 'max-w-[440px]';

  return (
    <div className="min-h-screen bg-[var(--sv-canvas)] text-[var(--sv-text)] grid lg:grid-cols-12">
      {/* Desktop full-height architectural brand panel */}
      <aside className="hidden lg:flex lg:col-span-5 relative overflow-hidden bg-[var(--sv-brand-panel-bg)] border-e border-[var(--sv-brand-panel-border)] text-[var(--sv-brand-panel-text)] flex-col justify-between p-10 xl:p-12">
        <RouteNetworkBackdrop />

        <div className="relative z-10 flex items-center gap-3">
          <BrandLogo size={34} />
          <span className="text-lg font-bold tracking-tight">{t(locale, 'brand')}</span>
        </div>

        <div className="relative z-10 space-y-8 my-auto py-12 max-w-md">
          <div className="space-y-4">
            <h1 className="text-3xl xl:text-[34px] font-bold tracking-tight leading-[1.2] text-balance text-[var(--sv-brand-panel-text)]">
              {t(locale, 'authHeroHeadline')}
            </h1>
            <p className="text-[15px] text-[var(--sv-brand-panel-muted)] leading-relaxed">
              {t(locale, 'platformSubtitle')}
            </p>
          </div>

          <div className="pt-8 border-t border-[var(--sv-brand-panel-border)] space-y-5">
            {pillars.map((pillar) => (
              <div key={pillar.title} className="flex items-start gap-3.5">
                <span className="mt-0.5 text-teal-400 shrink-0">
                  <AppIcon name={pillar.icon} variant="action" />
                </span>
                <div className="min-w-0 space-y-0.5">
                  <div className="text-sm font-semibold text-[var(--sv-brand-panel-text)]">
                    {pillar.title}
                  </div>
                  <p className="text-xs text-[var(--sv-brand-panel-subtle)] leading-relaxed">
                    {pillar.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 text-xs text-[var(--sv-brand-panel-subtle)]">
          {t(locale, 'authHeroFooter')}
        </div>
      </aside>

      {/* Main auth workspace */}
      <div className="lg:col-span-7 flex flex-col min-h-screen bg-[var(--sv-surface)]">
        {/* Top utility bar */}
        <header className="h-16 px-5 sm:px-8 flex items-center justify-between gap-4 shrink-0 border-b border-[var(--sv-border-subtle)] lg:border-b-0">
          <div className="flex items-center gap-2.5 lg:invisible">
            <BrandLogo size={28} />
            <span className="text-base font-bold tracking-tight text-[var(--sv-text)] whitespace-nowrap">
              {t(locale, 'brand')}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle locale={locale} />
            <button
              type="button"
              onClick={onToggleLocale}
              title={t(locale, 'langSwitch')}
              aria-label={t(locale, 'langSwitch')}
              className="inline-flex items-center gap-1.5 h-9 px-2.5 sm:px-3 text-xs font-medium text-[var(--sv-text-secondary)] bg-[var(--sv-surface)] border border-[var(--sv-border)] rounded-lg hover:bg-[var(--sv-surface-subtle)] hover:border-[var(--sv-border-strong)] transition-colors cursor-pointer whitespace-nowrap shadow-[var(--sv-shadow-xs)]"
            >
              <AppIcon name="language" variant="header" />
              <span>{t(locale, 'langSwitch')}</span>
            </button>
          </div>
        </header>

        {/* Centered form container */}
        <main className="flex-1 flex flex-col justify-center px-5 py-8 sm:px-8 lg:px-12 sv-animate-view">
          <div
            className={`w-full ${formContainerWidth} mx-auto transition-[max-width] duration-200`}
          >
            {/* Mode heading */}
            <div className="space-y-1.5 mb-6">
              <h2 className="text-2xl font-bold tracking-tight text-[var(--sv-text)] text-balance">
                {mode === 'register_company'
                  ? t(locale, 'registerCompanyHeading')
                  : showOwnerSetup
                    ? t(locale, 'ownerSetupTitle')
                    : showOwnerReset
                      ? t(locale, 'ownerResetHeading')
                      : mode === 'platform_login'
                        ? t(locale, 'platformLoginHeading')
                        : t(locale, 'companyLoginHeading')}
              </h2>
              <p className="text-sm text-[var(--sv-text-subtle)] leading-relaxed">
                {mode === 'register_company'
                  ? t(locale, 'registerCompanyDesc')
                  : showOwnerSetup
                    ? t(locale, 'ownerSetupDesc')
                    : showOwnerReset
                      ? t(locale, 'ownerResetDesc')
                      : mode === 'platform_login'
                        ? t(locale, 'platformWelcomeDesc')
                        : t(locale, 'tenantWelcomeDesc')}
              </p>
            </div>

            {/* Interactive segmented role/mode selector */}
            <div
              className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-[var(--sv-surface-subtle)] border border-[var(--sv-border-subtle)] rounded-xl mb-6"
              role="tablist"
            >
              {(
                [
                  ['tenant_login', t(locale, 'companyLoginTab'), 'companies'],
                  ['platform_login', t(locale, 'platformLoginTab'), 'security'],
                  ['register_company', t(locale, 'registerCompanyTab'), 'add'],
                ] as const
              ).map(([tabId, label, icon]) => (
                <button
                  key={tabId}
                  type="button"
                  role="tab"
                  aria-selected={mode === tabId}
                  onClick={() => switchMode(tabId)}
                  className={`inline-flex items-center justify-center gap-1.5 h-10 sm:h-9 px-2.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap min-w-0 ${
                    mode === tabId
                      ? 'bg-[var(--sv-surface)] text-[var(--sv-text)] border-[var(--sv-border)] shadow-[var(--sv-shadow-xs)]'
                      : 'text-[var(--sv-text-muted)] hover:text-[var(--sv-text)] border-transparent'
                  }`}
                >
                  <AppIcon
                    name={icon}
                    variant="inline"
                    className={
                      mode === tabId
                        ? 'text-[var(--sv-accent-text)]'
                        : 'text-[var(--sv-text-subtle)]'
                    }
                  />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>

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
                <div className="py-10 text-center space-y-4">
                  <div className="w-12 h-12 rounded-xl bg-[var(--sv-success-soft)] border border-[var(--sv-success-soft-border)] text-[var(--sv-success-text)] flex items-center justify-center mx-auto">
                    <AppIcon name="success" size={24} />
                  </div>
                  <h3 className="text-lg font-semibold text-[var(--sv-text)]">
                    {t(locale, 'registrationSuccessTitle')}
                  </h3>
                  <p className="text-sm text-[var(--sv-text-muted)] max-w-md mx-auto leading-relaxed">
                    {t(locale, 'registrationSuccessDesc')}
                  </p>
                  <button
                    type="button"
                    onClick={() => switchMode('tenant_login')}
                    className={secondaryBtnClass}
                  >
                    <AppIcon name={isRtl ? 'arrowRight' : 'arrowLeft'} variant="table" />
                    <span>{t(locale, 'backToLogin')}</span>
                  </button>
                </div>
              ) : (
                <form onSubmit={handleRegisterCompany} className="space-y-5">
                  <div className="space-y-3.5">
                    <div className="text-xs font-semibold text-[var(--sv-text-secondary)]">
                      {t(locale, 'registerCompanySectionCompany')}
                    </div>
                    <div className="grid sm:grid-cols-2 gap-4">
                      <FormField label={t(locale, 'companyNameArLabel')}>
                        <input
                          className={inputClass}
                          required
                          value={companyNameAr}
                          onChange={(e) => setCompanyNameAr(e.target.value)}
                        />
                      </FormField>
                      <FormField label={t(locale, 'companyNameEnLabel')}>
                        <input
                          className={inputClass}
                          value={companyNameEn}
                          onChange={(e) => setCompanyNameEn(e.target.value)}
                          dir="ltr"
                        />
                      </FormField>
                      <FormField label={t(locale, 'slugLabel')} hint={t(locale, 'slugHint')}>
                        <input
                          className={`${inputClass} font-mono`}
                          required
                          dir="ltr"
                          placeholder="my-express-co"
                          value={slug}
                          onChange={(e) => setSlug(e.target.value.toLowerCase())}
                        />
                      </FormField>
                      <FormField label={t(locale, 'cityLabel')}>
                        <input
                          className={inputClass}
                          required
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                        />
                      </FormField>
                      <FormField label={t(locale, 'countryLabel')}>
                        <input
                          className={`${inputClass} font-mono uppercase`}
                          required
                          maxLength={2}
                          dir="ltr"
                          value={countryCode}
                          onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                        />
                      </FormField>
                      <FormField label={t(locale, 'currencyLabel')}>
                        <input
                          className={`${inputClass} font-mono uppercase`}
                          required
                          maxLength={3}
                          dir="ltr"
                          value={currencyCode}
                          onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())}
                        />
                      </FormField>
                    </div>
                  </div>

                  <div className="pt-5 border-t border-[var(--sv-border-subtle)] space-y-3.5">
                    <div className="text-xs font-semibold text-[var(--sv-text-secondary)]">
                      {t(locale, 'registerCompanySectionAdmin')}
                    </div>
                    <div className="grid sm:grid-cols-2 gap-4">
                      <FormField label={t(locale, 'adminNameLabel')}>
                        <input
                          className={inputClass}
                          required
                          value={adminName}
                          onChange={(e) => setAdminName(e.target.value)}
                        />
                      </FormField>
                      <FormField label={t(locale, 'phoneLabel')}>
                        <input
                          className={`${inputClass} font-mono`}
                          required
                          dir="ltr"
                          value={adminPhone}
                          onChange={(e) => setAdminPhone(e.target.value)}
                        />
                      </FormField>
                      <FormField label={t(locale, 'adminEmailLabel')}>
                        <div className="relative" dir="ltr">
                          <AppIcon
                            name="mail"
                            variant="table"
                            className="absolute top-1/2 -translate-y-1/2 start-3 text-[var(--sv-text-subtle)] pointer-events-none"
                          />
                          <input
                            type="email"
                            className={`${inputClass} ps-9`}
                            required
                            placeholder={t(locale, 'emailPlaceholder')}
                            value={adminEmail}
                            onChange={(e) => setAdminEmail(e.target.value)}
                          />
                        </div>
                      </FormField>
                      <FormField
                        label={t(locale, 'adminPasswordLabel')}
                        hint={t(locale, 'passwordHint')}
                      >
                        <PasswordInput
                          locale={locale}
                          required
                          minLength={10}
                          value={adminPassword}
                          onChange={setAdminPassword}
                        />
                      </FormField>
                    </div>
                  </div>

                  <FormField label={t(locale, 'notesLabel')}>
                    <textarea
                      className={textareaClass}
                      rows={2}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </FormField>

                  <button
                    type="submit"
                    disabled={loading}
                    className={`${primaryBtnClass} w-full h-11`}
                  >
                    {loading ? (
                      <span className="w-4 h-4 rounded-full border-2 border-current/30 border-t-current animate-spin" />
                    ) : (
                      <AppIcon name="requests" variant="action" />
                    )}
                    <span>{loading ? t(locale, 'creating') : t(locale, 'submitRegistration')}</span>
                  </button>

                  <p className="text-center text-xs text-[var(--sv-text-subtle)]">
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
                <AlertBanner
                  tone="warning"
                  message={
                    bootstrap.passcodeRequired
                      ? t(locale, 'ownerSetupPasscodeNote')
                      : t(locale, 'ownerSetupLocalNote')
                  }
                />

                <FormField label={t(locale, 'fullNameLabel')}>
                  <input
                    className={inputClass}
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                  />
                </FormField>
                <FormField label={t(locale, 'emailLabel')}>
                  <div className="relative" dir="ltr">
                    <AppIcon
                      name="mail"
                      variant="table"
                      className="absolute top-1/2 -translate-y-1/2 start-3 text-[var(--sv-text-subtle)] pointer-events-none"
                    />
                    <input
                      type="email"
                      className={`${inputClass} ps-9`}
                      required
                      placeholder={t(locale, 'emailPlaceholder')}
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                    />
                  </div>
                </FormField>
                <FormField label={t(locale, 'passwordLabel')} hint={t(locale, 'passwordHint')}>
                  <PasswordInput
                    locale={locale}
                    required
                    minLength={10}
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
                {!bootstrap.passcodeRequired ? (
                  <AlertBanner tone="warning" message={t(locale, 'ownerResetUnavailableNote')} />
                ) : null}

                <FormField label={t(locale, 'emailLabel')}>
                  <div className="relative" dir="ltr">
                    <AppIcon
                      name="mail"
                      variant="table"
                      className="absolute top-1/2 -translate-y-1/2 start-3 text-[var(--sv-text-subtle)] pointer-events-none"
                    />
                    <input
                      type="email"
                      className={`${inputClass} ps-9`}
                      required
                      autoFocus
                      autoComplete="email"
                      placeholder={t(locale, 'emailPlaceholder')}
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      disabled={!bootstrap.passcodeRequired}
                    />
                  </div>
                </FormField>

                <FormField label={t(locale, 'passcodeLabel')}>
                  <PasswordInput
                    locale={locale}
                    required
                    disabled={!bootstrap.passcodeRequired}
                    value={resetPasscode}
                    onChange={setResetPasscode}
                  />
                </FormField>

                <FormField label={t(locale, 'newPasswordLabel')} hint={t(locale, 'passwordHint')}>
                  <PasswordInput
                    locale={locale}
                    required
                    minLength={10}
                    disabled={!bootstrap.passcodeRequired}
                    autoComplete="new-password"
                    value={resetNewPassword}
                    onChange={setResetNewPassword}
                  />
                </FormField>

                <button
                  type="submit"
                  disabled={loading || !bootstrap.passcodeRequired}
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

                <p className="pt-1 text-center text-xs text-[var(--sv-text-subtle)]">
                  <button
                    type="button"
                    onClick={() => {
                      setOwnerResetOpen(false);
                      setError(null);
                    }}
                    className="font-semibold text-[var(--sv-accent-text)] hover:underline cursor-pointer"
                  >
                    {t(locale, 'backToLogin')}
                  </button>
                </p>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                <FormField label={t(locale, 'emailLabel')}>
                  <div className="relative" dir="ltr">
                    <AppIcon
                      name="mail"
                      variant="table"
                      className="absolute top-1/2 -translate-y-1/2 start-3 text-[var(--sv-text-subtle)] pointer-events-none"
                    />
                    <input
                      type="email"
                      className={`${inputClass} ps-9`}
                      required
                      autoFocus
                      autoComplete="email"
                      placeholder={t(locale, 'emailPlaceholder')}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                  </div>
                </FormField>

                <FormField label={t(locale, 'passwordLabel')}>
                  <PasswordInput
                    locale={locale}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={setPassword}
                  />
                </FormField>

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
                ) : (
                  <p className="pt-2 text-center text-xs text-[var(--sv-text-subtle)]">
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(email);
                        setError(null);
                        setNotice(null);
                        setOwnerResetOpen(true);
                      }}
                      className="font-semibold text-[var(--sv-accent-text)] hover:underline cursor-pointer"
                    >
                      {t(locale, 'forgotPasswordLink')}
                    </button>
                  </p>
                )}
              </form>
            )}

            {/* Quiet security assurance line */}
            <div className="mt-8 pt-5 border-t border-[var(--sv-border-subtle)] flex items-center justify-center gap-2 text-xs text-[var(--sv-text-subtle)]">
              <AppIcon name="security" variant="inline" className="text-[var(--sv-accent-text)]" />
              <span>{t(locale, 'authSecurityNote')}</span>
            </div>

            {/* Mobile security pillars summary below the fold so the form stays above the fold */}
            <div className="lg:hidden mt-8 pt-6 border-t border-[var(--sv-border-subtle)] space-y-4">
              {pillars.map((pillar) => (
                <div key={pillar.title} className="flex items-start gap-3">
                  <span className="mt-0.5 text-[var(--sv-accent-text)] shrink-0">
                    <AppIcon name={pillar.icon} variant="table" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[var(--sv-text)]">
                      {pillar.title}
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--sv-text-subtle)] leading-relaxed">
                      {pillar.desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
