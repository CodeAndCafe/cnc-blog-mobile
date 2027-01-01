import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { VideoTrack } from 'livekit-client/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CallFloatingView, resolveFloatingModel } from '../call/CallFloatingView';
import type { ParticipantViewModel } from '../call/CallParticipantViews';
import {
  installPictureInPictureBridge,
  isPictureInPictureActive,
  usePictureInPicture,
  type PictureInPictureState,
} from '../shell/pictureInPicture';
import { AppUpdateOverlay } from '../update/AppUpdateOverlay';
import { APP_UPDATE_STRINGS } from '../update/appUpdateStrings';
import {
  clearAppUpdateNotice,
  formatUpdateSize,
  installAppUpdateBridge,
  parseAppUpdateNotice,
  useAppUpdateNotice,
  type AppUpdateNotice,
} from '../update/appUpdateNotice';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const track = (sid: string) => ({ sid }) as unknown as VideoTrack;

function person(sid: string, overrides: Partial<ParticipantViewModel> = {}): ParticipantViewModel {
  return {
    sid,
    identity: sid,
    name: sid,
    avatarUrl: '',
    initials: 'AB',
    isLocal: false,
    isSpeaking: false,
    isMicMuted: false,
    cameraTrack: null,
    screenTrack: null,
    audioTrack: null,
    ...overrides,
  };
}

const AVAILABLE = {
  status: 'available',
  manual: false,
  installedVersionName: '1.2.20',
  installedVersionCode: 26,
  versionName: '1.2.21',
  versionCode: 27,
  sizeBytes: 9_961_472,
  changelog: { vi: ['Một', 'Hai', 'Ba'], en: ['One', 'Two', 'Three'], ja: ['一'] },
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  clearAppUpdateNotice();
  vi.useRealTimers();
});

describe('floating call window', () => {
  it('shows a shared screen first, then whoever is talking on camera, never an empty self view', () => {
    const local = person('me', { isLocal: true, cameraTrack: track('me-cam') });
    const quiet = person('quiet', { cameraTrack: track('quiet-cam') });
    const talking = person('talking', { cameraTrack: track('talking-cam'), isSpeaking: true });
    const sharing = person('sharing', { screenTrack: track('screen') });

    expect(resolveFloatingModel(sharing, [talking, sharing], local)?.sid).toBe('sharing');
    expect(resolveFloatingModel(null, [quiet, talking], local)?.sid).toBe('talking');
    expect(resolveFloatingModel(null, [person('voice'), quiet], local)?.sid).toBe('quiet');
    expect(resolveFloatingModel(null, [], local)?.sid).toBe('me');
    expect(resolveFloatingModel(null, [], person('me', { isLocal: true }))).toBeNull();
  });

  it('draws the video without its own sound, or the person and the call time', () => {
    const Video = vi.fn(({ className }: { className?: string }) => <video className={className} />);
    const shared = {
      title: 'Linh',
      statusText: '02:10',
      mirrorLocal: true,
      onVideoDimensions: () => {},
      VideoComponent: Video as never,
    };
    act(() =>
      root.render(
        <CallFloatingView {...shared} micEnabled model={person('a', { cameraTrack: track('a') })} />,
      ),
    );
    expect(container.querySelector('video.lk-floating-video')).not.toBeNull();
    expect(Video.mock.calls[0][0]).toMatchObject({ muted: true, mirrored: false });
    expect(container.textContent).toBe('02:10');

    act(() => root.render(<CallFloatingView {...shared} micEnabled={false} model={person('a')} />));
    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('.lk-floating-name')?.textContent).toBe('Linh');
    expect(container.querySelector('.lk-floating-status svg')).not.toBeNull();
  });

  it('remembers the full window size while Android shows the small one', () => {
    const seen: PictureInPictureState[] = [];
    function Probe() {
      seen.push(usePictureInPicture());
      return null;
    }
    Object.assign(window, { innerWidth: 412, innerHeight: 915 });
    installPictureInPictureBridge();
    act(() => root.render(<Probe />));

    // Android may resize the page just before it reports the new mode.
    Object.assign(window, { innerWidth: 180, innerHeight: 320 });
    window.dispatchEvent(new Event('resize'));
    act(() => window.__cncPictureInPicture?.(true));
    expect(isPictureInPictureActive()).toBe(true);
    expect(seen.at(-1)).toEqual({ active: true, fullWidth: 412, fullHeight: 915 });

    act(() => window.__cncPictureInPicture?.(false));
    expect(isPictureInPictureActive()).toBe(false);
  });
});

describe('new version card', () => {
  it('only accepts complete notices from the host', () => {
    expect(parseAppUpdateNotice('not json')).toBeNull();
    expect(parseAppUpdateNotice({ status: 'available', versionName: '1.2.21' })).toBeNull();
    expect(parseAppUpdateNotice({ status: 'other' })).toBeNull();
    const notice = parseAppUpdateNotice(JSON.stringify({ ...AVAILABLE, changelog: { vi: ['A', 3, ' '] } }));
    expect(notice?.changelog).toEqual({ vi: ['A'], en: [], ja: [] });
    expect(formatUpdateSize(AVAILABLE.sizeBytes, 'vi')).toBe('9,5 MB');
    expect(formatUpdateSize(AVAILABLE.sizeBytes, 'en')).toBe('9.5 MB');
  });

  it('goes from the host event to the card, and starts or postpones the update', () => {
    const onUpdate = vi.fn();
    const onLater = vi.fn();
    const onClose = vi.fn();
    function Host() {
      const notice = useAppUpdateNotice();
      return notice ? (
        <AppUpdateOverlay
          notice={notice}
          locale="vi"
          theme="dark"
          safeAreaBottom={24}
          onUpdate={onUpdate}
          onLater={onLater}
          onClose={onClose}
        />
      ) : null;
    }
    installAppUpdateBridge();
    act(() => root.render(<Host />));
    expect(container.innerHTML).toBe('');

    act(() => window.__cncAppUpdate?.(JSON.stringify(AVAILABLE)));
    expect(container.querySelector('h2')?.textContent).toBe('Đã có phiên bản 1.2.21');
    expect(container.querySelector('.app-update-meta')?.textContent).toBe(
      'Bạn đang dùng 1.2.20 · 9,5 MB',
    );
    expect(container.querySelectorAll('li')).toHaveLength(2);
    act(() => container.querySelector<HTMLButtonElement>('.app-update-more')?.click());
    expect(container.querySelectorAll('li')).toHaveLength(3);

    const [later, update] = Array.from(
      container.querySelectorAll<HTMLButtonElement>('.app-update-actions button'),
    );
    act(() => later.click());
    expect(onLater).toHaveBeenCalledOnce();
    act(() => update.click());
    expect(onUpdate).toHaveBeenCalledOnce();
    expect(container.querySelector('h2')?.textContent).toBe('Đang tải trong trình duyệt');
    // Closing after the download began must not count as putting the version off.
    act(() => later.click());
    expect(onLater).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('answers a manual check with a short message that goes away by itself', () => {
    const onClose = vi.fn();
    const notice = parseAppUpdateNotice({
      status: 'latest',
      manual: true,
      installedVersionName: '1.2.21',
    }) as AppUpdateNotice;
    act(() =>
      root.render(
        <AppUpdateOverlay
          notice={notice}
          locale="en"
          theme="light"
          safeAreaBottom={0}
          onUpdate={() => {}}
          onLater={() => {}}
          onClose={onClose}
        />,
      ),
    );
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'You have the latest version (1.2.21)',
    );
    act(() => vi.advanceTimersByTime(3300));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('has every text in all three languages without long dashes', () => {
    for (const strings of Object.values(APP_UPDATE_STRINGS)) {
      for (const value of Object.values(strings)) {
        const text = typeof value === 'function' ? value('1.0.0') : value;
        expect(text.trim().length).toBeGreaterThan(0);
        expect(text).not.toMatch(/[\u2013\u2014]/);
      }
    }
  });
});
