import { useSyncExternalStore } from 'react';

export type UpdateLocale = 'vi' | 'en' | 'ja';

/** Sent by the native host (`window.__cncAppUpdate`) after it checked the published release. */
export interface AppUpdateNotice {
  status: 'available' | 'latest' | 'error';
  /** True when the user asked for it: shown anywhere, even if the version was put off before. */
  manual: boolean;
  installedVersionName: string;
  versionName: string;
  versionCode: number;
  sizeBytes: number;
  changelog: Record<UpdateLocale, string[]>;
}

const LOCALES: UpdateLocale[] = ['vi', 'en', 'ja'];

let notice: AppUpdateNotice | null = null;
const listeners = new Set<() => void>();

function publish(next: AppUpdateNotice | null): void {
  if (notice === next) return;
  notice = next;
  for (const listener of Array.from(listeners)) listener();
}

function readLines(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((line): line is string => typeof line === 'string' && line.trim().length > 0);
}

export function parseAppUpdateNotice(raw: unknown): AppUpdateNotice | null {
  try {
    const obj = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown> | null;
    if (!obj || typeof obj !== 'object') return null;
    const { status } = obj;
    if (status !== 'available' && status !== 'latest' && status !== 'error') return null;
    const versionName = typeof obj.versionName === 'string' ? obj.versionName : '';
    const versionCode = typeof obj.versionCode === 'number' ? obj.versionCode : 0;
    if (status === 'available' && (!versionName || versionCode <= 0)) return null;
    const changelog = (obj.changelog ?? {}) as Record<string, unknown>;
    return {
      status,
      manual: obj.manual === true,
      installedVersionName:
        typeof obj.installedVersionName === 'string' ? obj.installedVersionName : '',
      versionName,
      versionCode,
      sizeBytes: typeof obj.sizeBytes === 'number' && obj.sizeBytes > 0 ? obj.sizeBytes : 0,
      changelog: Object.fromEntries(
        LOCALES.map((locale) => [locale, readLines(changelog[locale])]),
      ) as Record<UpdateLocale, string[]>,
    };
  } catch {
    return null;
  }
}

export function installAppUpdateBridge(): void {
  window.__cncAppUpdate = (updateJson: string) => {
    const next = parseAppUpdateNotice(updateJson);
    if (next) publish(next);
  };
}

export function clearAppUpdateNotice(): void {
  publish(null);
}

export function useAppUpdateNotice(): AppUpdateNotice | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => notice,
    () => null,
  );
}

export function formatUpdateSize(bytes: number, locale: UpdateLocale): string {
  if (bytes <= 0) return '';
  const megabytes = (bytes / (1024 * 1024)).toFixed(1);
  return `${locale === 'vi' ? megabytes.replace('.', ',') : megabytes} MB`;
}
