import { NavIcon } from '../../components/NavIcons';
import type { TranslateFn } from '../../utils/time';

export interface AuthRequiredGateProps {
  t: TranslateFn;
  primaryIconColor: string;
  onGoToLogin: () => void;
}

export function AuthRequiredGate({
  t,
  primaryIconColor,
  onGoToLogin,
}: AuthRequiredGateProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container compose-gate-screen">
        <view className="card-surface compose-gate-card">
          <view className="compose-gate-badge">
            <NavIcon name="write" size={26} color={primaryIconColor} />
          </view>
          <text className="compose-gate-title">{t('pages.newPost.authRequiredTitle')}</text>
          <text className="compose-gate-message">{t('pages.newPost.authRequiredMessage')}</text>
          <view
            className="btn-primary compose-gate-cta"
            accessibility-element
            accessibility-label={t('pages.newPost.goToLogin')}
            bindtap={() => {
              'background only';
              onGoToLogin();
            }}
          >
            <text className="btn-primary-text">{t('pages.newPost.goToLogin')}</text>
          </view>
        </view>
      </view>
    </scroll-view>
  );
}

export interface LoadingExistingGateProps {
  t: TranslateFn;
}

export function LoadingExistingGate({ t }: LoadingExistingGateProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container compose-gate-screen">
        <view className="card-surface compose-gate-card">
          <text className="compose-gate-message">{t('pages.editPost.loading')}</text>
        </view>
      </view>
    </scroll-view>
  );
}

export interface LoadErrorGateProps {
  t: TranslateFn;
  errorMessage: string;
  onRetry: () => void;
  onGoBack: () => void;
}

export function LoadErrorGate({
  t,
  errorMessage,
  onRetry,
  onGoBack,
}: LoadErrorGateProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container compose-gate-screen">
        <view className="card-surface compose-gate-card">
          <text className="compose-gate-title">{t('pages.editPost.loadError')}</text>
          <text className="compose-gate-message">{errorMessage}</text>
          <view
            className="btn-primary compose-gate-cta"
            accessibility-element
            accessibility-label={t('common.retry')}
            bindtap={() => {
              'background only';
              onRetry();
            }}
          >
            <text className="btn-primary-text">{t('common.retry')}</text>
          </view>
          <view
            className="btn-outline compose-gate-cta"
            accessibility-element
            accessibility-label={t('common.back')}
            bindtap={() => {
              'background only';
              onGoBack();
            }}
          >
            <text className="btn-outline-text">{t('common.back')}</text>
          </view>
        </view>
      </view>
    </scroll-view>
  );
}

export interface UnauthorizedEditGateProps {
  t: TranslateFn;
  primaryIconColor: string;
  onGoBack: () => void;
}

export function UnauthorizedEditGate({
  t,
  primaryIconColor,
  onGoBack,
}: UnauthorizedEditGateProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container compose-gate-screen">
        <view className="card-surface compose-gate-card">
          <view className="compose-gate-badge">
            <NavIcon name="edit" size={26} color={primaryIconColor} />
          </view>
          <text className="compose-gate-title">{t('pages.editPost.unauthorizedTitle')}</text>
          <text className="compose-gate-message">{t('pages.editPost.unauthorizedMessage')}</text>
          <view
            className="btn-outline compose-gate-cta"
            accessibility-element
            accessibility-label={t('common.back')}
            bindtap={() => {
              'background only';
              onGoBack();
            }}
          >
            <text className="btn-outline-text">{t('common.back')}</text>
          </view>
        </view>
      </view>
    </scroll-view>
  );
}
