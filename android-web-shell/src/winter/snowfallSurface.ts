export const CHAT_SUPPRESSED_SURFACE_SELECTOR =
  '.chat-thread-shell, .chat-composer, .chat-inline-tray--open, .app-shell--bubble';

export const ACCOUNT_SUPPRESSED_SURFACE_SELECTOR =
  '.account-hub, .account-screen, .profile-screen, .auth-screen, .account-sheet-overlay, .account-sheet-backdrop, .account-sheet, .account-hero-card, .auth-card';

export const MINIGAME_SUPPRESSED_SURFACE_SELECTOR =
  '.minigame-screen, .minigame-hub-card, .minigame-lobby-sheet, .monopoly-overlay, .gunny-overlay, .uno-overlay, .kittens-overlay';

export const ALL_SUPPRESSED_SURFACE_SELECTOR = `${CHAT_SUPPRESSED_SURFACE_SELECTOR}, ${ACCOUNT_SUPPRESSED_SURFACE_SELECTOR}, ${MINIGAME_SUPPRESSED_SURFACE_SELECTOR}`;

export function isChatSurfacePresent(root: ParentNode | null | undefined): boolean {
  if (!root || typeof root.querySelector !== 'function') {
    return false;
  }
  try {
    return Boolean(root.querySelector(CHAT_SUPPRESSED_SURFACE_SELECTOR));
  } catch {
    return false;
  }
}

export function isAccountSurfacePresent(root: ParentNode | null | undefined): boolean {
  if (!root || typeof root.querySelector !== 'function') {
    return false;
  }
  try {
    return Boolean(root.querySelector(ACCOUNT_SUPPRESSED_SURFACE_SELECTOR));
  } catch {
    return false;
  }
}

export function isMinigameSurfacePresent(root: ParentNode | null | undefined): boolean {
  if (!root || typeof root.querySelector !== 'function') {
    return false;
  }
  try {
    return Boolean(root.querySelector(MINIGAME_SUPPRESSED_SURFACE_SELECTOR));
  } catch {
    return false;
  }
}

export function isSnowfallSuppressedSurfacePresent(root: ParentNode | null | undefined): boolean {
  if (!root || typeof root.querySelector !== 'function') {
    return false;
  }
  try {
    return Boolean(root.querySelector(ALL_SUPPRESSED_SURFACE_SELECTOR));
  } catch {
    return false;
  }
}

export function detectDocumentSnowfallSuppressedSurface(
  doc: Document | null | undefined = typeof document !== 'undefined' ? document : null,
): boolean {
  if (!doc) {
    return false;
  }
  if (isSnowfallSuppressedSurfacePresent(doc)) {
    return true;
  }
  try {
    const lynxViews = doc.querySelectorAll('lynx-view');
    for (let i = 0; i < lynxViews.length; i += 1) {
      const sr = (lynxViews[i] as HTMLElement).shadowRoot;
      if (isSnowfallSuppressedSurfacePresent(sr)) {
        return true;
      }
    }
  } catch {
    // Ignore DOM / ShadowRoot query errors.
  }
  return false;
}
