import { useCallback, useState } from '@lynx-js/react';

import { ApiError, requestPasswordReset } from '../../api/client';
import { BrandLogo } from '../../components/BrandLogo';
import { LynxInput } from '../../components/LynxInput';
import { useApp } from '../../store/AppContext';
import { RAUTHY_RECOVERY_URL } from './authValidation';

export function ForgotPasswordScreen() {
  if (__MAIN_THREAD__) return null;
  const { t, locale, auth, navigateReplace, openExternalUrl } = useApp();
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentNotice, setSentNotice] = useState('');
  const [errorNotice, setErrorNotice] = useState('');
  const [ssoNotice, setSsoNotice] = useState('');

  const handleEmailChange = useCallback((value: string) => {
    'background only';
    setEmail(value);
    setEmailError('');
    setErrorNotice('');
  }, []);

  const handleSendResetEmail = useCallback(async () => {
    'background only';
    if (submitting) return;
    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes('@')) {
      setEmailError(t('pages.forgotPassword.validation_email'));
      return;
    }

    setSubmitting(true);
    setEmailError('');
    setErrorNotice('');
    setSentNotice('');
    try {
      await requestPasswordReset(trimmed, locale);
      setSentNotice(t('pages.forgotPassword.sentMessage', { email: trimmed }));
    } catch (err) {
      if (err instanceof ApiError && err.message) {
        setErrorNotice(err.message);
      } else {
        setErrorNotice(t('pages.forgotPassword.errorGeneric'));
      }
    } finally {
      setSubmitting(false);
    }
  }, [email, locale, submitting, t]);

  const handleOpenSsoPortal = useCallback(async () => {
    'background only';
    setSsoNotice('');
    try {
      const result = await auth.openRauthySso();
      if (!result.launched) {
        const opened = openExternalUrl(RAUTHY_RECOVERY_URL);
        if (!opened) {
          const suffix = result.fallbackUrl
            ? `: ${result.fallbackUrl}`
            : `: ${RAUTHY_RECOVERY_URL}`;
          setSsoNotice(`${t('pages.login.sso_unavailable')}${suffix}`);
        }
      }
    } catch {
      setSsoNotice(`${t('pages.login.sso_unavailable')}: ${RAUTHY_RECOVERY_URL}`);
    }
  }, [auth, openExternalUrl, t]);

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container auth-screen auth-screen--centered">
        <view className="card-surface auth-card">
          <view className="auth-brand-header">
            <BrandLogo variant="auth" />
            <text className="auth-card-title">{t('pages.forgotPassword.title')}</text>
            <text className="auth-card-subtitle">{t('pages.forgotPassword.subtitle')}</text>
          </view>

          {!!sentNotice && (
            <view className="status-banner auth-info-banner">
              <text className="status-banner-text auth-info-banner-text">{sentNotice}</text>
            </view>
          )}

          {!!errorNotice && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{errorNotice}</text>
            </view>
          )}

          <view className="auth-form">
            <LynxInput
              label={t('pages.forgotPassword.email')}
              placeholder={t('pages.forgotPassword.emailPlaceholder')}
              value={email}
              onChange={handleEmailChange}
              error={emailError}
              disabled={submitting}
              confirmType="send"
              onConfirm={() => {
                'background only';
                void handleSendResetEmail();
              }}
            />

            <view
              className={submitting ? 'btn-primary btn-primary--disabled' : 'btn-primary'}
              bindtap={() => {
                'background only';
                void handleSendResetEmail();
              }}
            >
              <text className="btn-primary-text">
                {submitting
                  ? t('pages.forgotPassword.sending')
                  : t('pages.forgotPassword.submitBtn')}
              </text>
            </view>
          </view>

          <view className="status-banner auth-info-banner">
            <text className="status-banner-text auth-info-banner-text">
              {t('pages.forgotPassword.infoNote')}
            </text>
          </view>

          <view
            className="auth-recovery-url-box"
            bindtap={() => {
              'background only';
              openExternalUrl(RAUTHY_RECOVERY_URL);
            }}
          >
            <text className="auth-recovery-url-label">
              {t('pages.forgotPassword.recoveryUrlLabel')}
            </text>
            <text className="auth-recovery-url-value">{RAUTHY_RECOVERY_URL}</text>
          </view>

          {!!ssoNotice && (
            <view className="status-banner auth-info-banner">
              <text className="status-banner-text auth-info-banner-text">{ssoNotice}</text>
            </view>
          )}

          <view className="auth-action-stack">
            <view
              className="btn-outline"
              bindtap={() => {
                'background only';
                void handleOpenSsoPortal();
              }}
            >
              <text className="btn-outline-text">
                {t('pages.forgotPassword.openSsoRecovery')}
              </text>
            </view>

            <view
              className="btn-outline"
              bindtap={() => {
                'background only';
                navigateReplace('login');
              }}
            >
              <text className="btn-outline-text">{t('pages.forgotPassword.backToLogin')}</text>
            </view>
          </view>
        </view>
      </view>
    </scroll-view>
  );
}
