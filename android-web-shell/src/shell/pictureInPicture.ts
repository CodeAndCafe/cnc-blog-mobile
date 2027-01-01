import { useSyncExternalStore } from 'react';

/**
 * Tracks whether Android currently shows the app inside its small floating (picture-in-picture)
 * window, and remembers the full-screen size so the app underneath keeps its layout meanwhile.
 */
export interface PictureInPictureState {
  active: boolean;
  /** Size of the normal window, in CSS pixels, from just before it became a floating window. */
  fullWidth: number;
  fullHeight: number;
}

const SIZE_SETTLE_MS = 600;
const INACTIVE: PictureInPictureState = { active: false, fullWidth: 0, fullHeight: 0 };

let state: PictureInPictureState = INACTIVE;
let settledWidth = 0;
let settledHeight = 0;
let settleTimer: number | null = null;
let installed = false;
const listeners = new Set<() => void>();

function readWindowSize(): { width: number; height: number } {
  return { width: Math.round(window.innerWidth), height: Math.round(window.innerHeight) };
}

function commitWindowSize(): void {
  settleTimer = null;
  if (state.active) return;
  const { width, height } = readWindowSize();
  if (width > 0 && height > 0) {
    settledWidth = width;
    settledHeight = height;
  }
}

// The window can shrink a moment before Android reports the new mode, so a size only counts
// once it has been stable for a while.
function handleResize(): void {
  if (settleTimer !== null) window.clearTimeout(settleTimer);
  settleTimer = window.setTimeout(commitWindowSize, SIZE_SETTLE_MS);
}

function setActive(active: boolean): void {
  if (state.active === active) return;
  if (active) {
    if (settleTimer !== null) {
      window.clearTimeout(settleTimer);
      settleTimer = null;
    }
    state = { active: true, fullWidth: settledWidth, fullHeight: settledHeight };
  } else {
    state = INACTIVE;
    handleResize();
  }
  for (const listener of Array.from(listeners)) listener();
}

export function installPictureInPictureBridge(): void {
  window.__cncPictureInPicture = (active: boolean) => setActive(Boolean(active));
  if (installed) return;
  installed = true;
  commitWindowSize();
  window.addEventListener('resize', handleResize);
}

export function isPictureInPictureActive(): boolean {
  return state.active;
}

export function subscribePictureInPicture(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePictureInPicture(): PictureInPictureState {
  return useSyncExternalStore(subscribePictureInPicture, () => state, () => INACTIVE);
}
