import {
  API_ENDPOINTS,
  DEFAULT_PRODUCTION_API_URL,
  getApiBaseUrl,
} from '../../api/runtime';
import type { RauthySsoLaunchResult } from '../../types/models';
import { callNativeBridge, getNativeBridge, isValidHttpsUrl } from './bootHelpers';
import type { SystemThemeWindowLike } from './types';

export async function launchRauthySso(
  ssoSupported?: boolean,
): Promise<RauthySsoLaunchResult> {
  const url = `${getApiBaseUrl() || DEFAULT_PRODUCTION_API_URL}${API_ENDPOINTS.AUTH_RAUTHY}`;
  const bridge = getNativeBridge();
  if (bridge && typeof bridge.call === 'function') {
    if (ssoSupported === false) {
      return { launched: false, fallbackUrl: url };
    }
    try {
      return await new Promise<RauthySsoLaunchResult>((resolve) => {
        let settled = false;
        const finish = (result: RauthySsoLaunchResult) => {
          if (!settled) {
            settled = true;
            resolve(result);
          }
        };
        const timer = setTimeout(() => finish({ launched: true }), 400);
        bridge.call?.('auth.openSso', { url }, (res: unknown) => {
          clearTimeout(timer);
          if (res === false) {
            finish({ launched: false, fallbackUrl: url });
            return;
          }
          if (res && typeof res === 'object' && 'launched' in res) {
            const launched = Boolean((res as { launched?: unknown }).launched);
            finish(launched ? { launched: true } : { launched: false, fallbackUrl: url });
            return;
          }
          finish({ launched: true });
        });
      });
    } catch {
      return { launched: false, fallbackUrl: url };
    }
  }
  try {
    if (
      typeof window !== 'undefined' &&
      window.location &&
      typeof window.location.assign === 'function' &&
      typeof window.location.origin === 'string' &&
      window.location.origin.startsWith('http')
    ) {
      window.location.assign(url);
      return { launched: true };
    }
  } catch {}
  return { launched: false, fallbackUrl: url };
}

export function openExternalHttpsUrl(url: string): boolean {
  const safeUrl = isValidHttpsUrl(url);
  if (!safeUrl) return false;
  if (callNativeBridge('browser.openUrl', { url: safeUrl })) return true;
  try {
    const win =
      typeof window !== 'undefined' ? (window as unknown as SystemThemeWindowLike) : undefined;
    if (win && typeof win.open === 'function') {
      win.open(safeUrl, '_blank', 'noopener,noreferrer');
      return true;
    }
  } catch {}
  return false;
}

export async function performNativeShare(payload: {
  title: string;
  text?: string;
  url: string;
}): Promise<boolean> {
  const title = payload.title?.trim() || '';
  const text = payload.text?.trim() || title;
  const safeUrl = payload.url ? (isValidHttpsUrl(payload.url) ?? '') : '';
  if (!title && !text && !safeUrl) return false;
  const bridge = getNativeBridge();
  if (bridge && typeof bridge.call === 'function') {
    try {
      const bridgeShared = await new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
          if (!settled) {
            settled = true;
            resolve(ok);
          }
        };
        const timer = setTimeout(() => finish(true), 350);
        bridge.call?.('share.native', { title, text, url: safeUrl }, (res: unknown) => {
          clearTimeout(timer);
          if (res === false) {
            finish(false);
            return;
          }
          if (res && typeof res === 'object' && 'shared' in res) {
            finish(Boolean((res as { shared?: unknown }).shared));
            return;
          }
          finish(true);
        });
      });
      if (bridgeShared) return true;
    } catch {}
  }
  try {
    const navObj =
      typeof navigator !== 'undefined'
        ? (navigator as unknown as {
            share?: (data: { title?: string; text?: string; url?: string }) => Promise<void>;
          })
        : undefined;
    if (navObj && typeof navObj.share === 'function') {
      await navObj.share({
        title: title || undefined,
        text: text || undefined,
        url: safeUrl || undefined,
      });
      return true;
    }
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') return true;
  }
  return false;
}

export async function performClipboardCopy(rawText: string): Promise<boolean> {
  const cleanText = rawText.trim();
  if (!cleanText) return false;
  const bridge = getNativeBridge();
  if (bridge && typeof bridge.call === 'function') {
    try {
      const bridgeCopied = await new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
          if (!settled) {
            settled = true;
            resolve(ok);
          }
        };
        const timer = setTimeout(() => finish(true), 350);
        bridge.call?.('clipboard.write', { text: cleanText }, (res: unknown) => {
          clearTimeout(timer);
          if (res === false) {
            finish(false);
            return;
          }
          if (res && typeof res === 'object' && 'copied' in res) {
            finish(Boolean((res as { copied?: unknown }).copied));
            return;
          }
          finish(true);
        });
      });
      if (bridgeCopied) return true;
    } catch {}
  }
  try {
    const navObj =
      typeof navigator !== 'undefined'
        ? (navigator as unknown as {
            clipboard?: { writeText?: (value: string) => Promise<void> };
          })
        : undefined;
    if (navObj?.clipboard && typeof navObj.clipboard.writeText === 'function') {
      await navObj.clipboard.writeText(cleanText);
      return true;
    }
  } catch {}
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const textarea = document.createElement('textarea');
      textarea.value = cleanText;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok =
        typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
      document.body.removeChild(textarea);
      return ok;
    }
  } catch {}
  return false;
}
