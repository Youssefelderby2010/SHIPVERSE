import { useState, type FormEvent } from 'react';
import type { Locale } from '../../shared/types.ts';
import { apiRequest, ApiError } from '../api.ts';
import { t } from '../i18n.ts';
import {
  AlertBanner,
  FormField,
  Modal,
  inputClass,
  primaryBtnClass,
  secondaryBtnClass,
} from './UiPrimitives.tsx';

export function PasswordChangeModal({
  open,
  locale,
  onClose,
  onSuccess,
}: {
  open: boolean;
  locale: Locale;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 10) {
      setError(
        locale === 'ar'
          ? 'كلمة المرور الجديدة يجب أن تكون 10 أحرف على الأقل.'
          : 'New password must be at least 10 characters.',
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(
        locale === 'ar' ? 'كلمتا المرور الجديدتان غير متطابقتين.' : 'New passwords do not match.',
      );
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      reset();
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t(locale, 'errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      title={locale === 'ar' ? 'تغيير كلمة المرور' : 'Change Password'}
      onClose={handleClose}
      closeLabel={t(locale, 'close')}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? <AlertBanner tone="error" message={error} /> : null}
        <FormField label={locale === 'ar' ? 'كلمة المرور الحالية' : 'Current Password'}>
          <input
            type="password"
            required
            autoComplete="current-password"
            className={inputClass}
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </FormField>
        <FormField label={t(locale, 'newPasswordLabel')} hint={t(locale, 'passwordHint')}>
          <input
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            className={inputClass}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </FormField>
        <FormField label={locale === 'ar' ? 'تأكيد كلمة المرور الجديدة' : 'Confirm New Password'}>
          <input
            type="password"
            required
            minLength={10}
            autoComplete="new-password"
            className={inputClass}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </FormField>
        <p className="text-xs text-[var(--sv-text-subtle)]">
          {locale === 'ar'
            ? 'سيتم إنهاء جميع الجلسات الأخرى النشطة تلقائيًا مع بقاء هذه الجلسة فعّالة.'
            : 'All other active sessions will be signed out automatically while keeping this session active.'}
        </p>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className={secondaryBtnClass} onClick={handleClose}>
            {t(locale, 'cancel')}
          </button>
          <button type="submit" className={primaryBtnClass} disabled={busy}>
            {busy ? t(locale, 'saving') : t(locale, 'save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
