import '@testing-library/jest-dom/vitest';
import { useState } from '@lynx-js/react';
import { act, createEvent, render } from '@lynx-js/react/testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { LynxInput, computeAutoGrowHeightPx } from '../components/LynxInput';
import {
  computeBottomSlotMetrics,
  createInitialComposerFsmSnapshot,
  isComposerTrayState,
  isTrayState,
  reduceComposerFsm,
  type ComposerFsmEvent,
  type ComposerFsmSnapshot,
} from '../lib/composerFsm';
import {
  SYNC_INPUT_CARET_EVENT,
  clampGraphemeSelection,
  deleteGraphemeBeforeCaret,
  insertTextAtCaret,
  segmentGraphemes,
  snapCaretToGraphemeBoundary,
} from '../lib/inputCaret';
import {
  MAX_TRAY_HEIGHT_PX,
  MAX_VIEWPORT_FRACTION,
} from '../lib/keyboardMetrics';

function createSeededPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hasBrokenSurrogate(str: string): boolean {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < str.length ? str.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return true;
      }
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function getGraphemeBoundaries(text: string): Set<number> {
  const set = new Set<number>([0, text.length]);
  for (const seg of segmentGraphemes(text)) {
    set.add(seg.index);
    set.add(seg.end);
  }
  return set;
}

function assertFsmInvariants(
  prev: ComposerFsmSnapshot,
  event: ComposerFsmEvent,
  next: ComposerFsmSnapshot,
): void {
  const trayOpen = isTrayState(next.state);
  const holdingForKeyboard =
    next.state === 'keyboard' && next.pendingTransition === 'to_keyboard';
  const expectedReserved = trayOpen || holdingForKeyboard ? next.trayHeightDp : 0;
  const expectedBottomSlot = Math.max(next.liveImeHeightDp, expectedReserved);

  // 1. Atomic bottom-slot invariant: 0px double-height crush, 0px unaccounted overlap
  expect(next.bottomSlotHeightDp).toBe(expectedBottomSlot);
  expect(next.liveImeHeightDp + next.traySpacerHeightDp + next.slotHolderHeightDp).toBe(
    next.bottomSlotHeightDp,
  );
  // 2. Tray spacer and keyboard hold spacer are strictly mutually exclusive
  expect(next.traySpacerHeightDp > 0 && next.slotHolderHeightDp > 0).toBe(false);
  expect(next.traySpacerHeightDp).toBeGreaterThanOrEqual(0);
  expect(next.slotHolderHeightDp).toBeGreaterThanOrEqual(0);

  // 3. Zero blank jump on Tray -> Keyboard handoff
  if (
    (event.type === 'TOGGLE_TRAY' && isComposerTrayState(prev)) ||
    (event.type === 'TAP_INPUT_DIRECT' && isTrayState(prev.state))
  ) {
    expect(next.state).toBe('keyboard');
    expect(next.pendingTransition).toBe('to_keyboard');
    expect(next.bottomSlotHeightDp).toBeGreaterThanOrEqual(next.trayHeightDp);
    if (prev.state !== 'tray_search') {
      expect(next.bottomSlotHeightDp).toBeGreaterThanOrEqual(prev.trayHeightDp);
    }
    expect(next.slotHolderHeightDp).toBe(
      Math.max(0, next.bottomSlotHeightDp - next.liveImeHeightDp),
    );
  }

  // 4. Zero spurious focus/blur trap closing composer inline tray (historical bug #a926415)
  const prevNonSearchComposerTray =
    isComposerTrayState(prev) && prev.state !== 'tray_search';
  if (prevNonSearchComposerTray && (event.type === 'FOCUS_INPUT' || event.type === 'BLUR_INPUT')) {
    expect(next.state).toBe(prev.state);
    expect(next.inputMode).toBe('none');
    expect(next.keepCaretFocus).toBe(true);
    expect(next.composerFocused).toBe(true);
  }
  if (prev.state === 'tray_search' && isComposerTrayState(prev) && (event.type === 'FOCUS_INPUT' || event.type === 'BLUR_INPUT')) {
    expect(next.state).toBe('tray_search');
    expect(next.inputMode).toBe('text');
  }

  // 5. Reaction mode & composer tray invariants
  if (isComposerTrayState(next)) {
    if (next.state === 'tray_search') {
      expect(next.inputMode).toBe('text');
      expect(next.keepCaretFocus).toBe(false);
    } else {
      expect(next.inputMode).toBe('none');
      expect(next.keepCaretFocus).toBe(true);
    }
    expect(next.reactionTargetMessageId).toBeNull();
  }
  if (!isTrayState(next.state)) {
    expect(next.reactionTargetMessageId).toBeNull();
  }

  // 6. Tray height safety clamp for non-search states
  if (next.state !== 'tray_search' && next.viewportHeightPx > 0) {
    const maxAllowed = Math.min(
      MAX_TRAY_HEIGHT_PX,
      Math.max(180, Math.floor(next.viewportHeightPx * MAX_VIEWPORT_FRACTION)),
    );
    expect(next.trayHeightDp).toBeLessThanOrEqual(maxAllowed);
    expect(next.trayHeightDp).toBeGreaterThanOrEqual(180);
  }
}

describe('Mobile Composer-IME-Tray FSM, Grapheme Caret & Gboard IME Property Fuzzer', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('proves 0 focus traps, 0 double-height crush, 0 blank jumps, and clean idle recovery across 2,500 randomized FSM sequences (50,000+ transitions)', () => {
    const rng = createSeededPrng(0x20261229);
    const viewportPool = [390, 412, 560, 667, 740, 844, 915, 0];
    const measuredPool = [0, 240, 280, 300, 310, 332, 348, 390, 415];

    const SEQUENCES = 2500;
    const STEPS_PER_SEQUENCE = 20;
    let totalTransitions = 0;

    for (let seq = 0; seq < SEQUENCES; seq += 1) {
      const initialViewport = viewportPool[Math.floor(rng() * viewportPool.length)];
      const initialMeasured = measuredPool[Math.floor(rng() * measuredPool.length)];
      const initialVisible = rng() < 0.35;
      const initialTab: 'emoji' | 'sticker' = rng() < 0.5 ? 'emoji' : 'sticker';

      let snapshot = createInitialComposerFsmSnapshot({
        measuredKeyboardHeightDp: initialMeasured,
        viewportHeightPx: initialViewport,
        activeTrayTab: initialTab,
        imeVisible: initialVisible,
      });

      for (let step = 0; step < STEPS_PER_SEQUENCE; step += 1) {
        const roll = Math.floor(rng() * 17);
        let event: ComposerFsmEvent;
        switch (roll) {
          case 0:
            event = { type: 'FOCUS_INPUT' };
            break;
          case 1:
            event = { type: 'BLUR_INPUT' };
            break;
          case 2:
            event = { type: 'COMPOSITION_START' };
            break;
          case 3:
            event = { type: 'COMPOSITION_END' };
            break;
          case 4:
            event = { type: 'TOGGLE_TRAY' };
            break;
          case 5:
            event = { type: 'OPEN_REACTION_TRAY', messageId: `msg-${seq}-${step}` };
            break;
          case 6:
            event = { type: 'SELECT_TRAY_TAB', tab: rng() < 0.5 ? 'emoji' : 'sticker' };
            break;
          case 7:
            event = { type: 'ENTER_TRAY_SEARCH' };
            break;
          case 8:
            event = { type: 'EXIT_TRAY_SEARCH' };
            break;
          case 9:
            event = { type: 'TAP_INPUT_DIRECT' };
            break;
          case 10:
            event = { type: 'CLOSE_TRAY', keepFocus: rng() < 0.35 };
            break;
          case 11:
          case 12: {
            const visible = rng() < 0.55;
            const animating = rng() < 0.4;
            const fullH = measuredPool[Math.floor(rng() * measuredPool.length)];
            const liveH = visible
              ? animating
                ? Math.round((fullH || 300) * rng())
                : fullH || 300
              : animating
                ? Math.round(280 * rng())
                : 0;
            event = {
              type: 'IME_METRICS',
              visible,
              ...(fullH > 0 ? { heightDp: fullH } : {}),
              liveHeightDp: liveH,
              animating,
              ...(rng() < 0.25
                ? { viewportHeightPx: viewportPool[Math.floor(rng() * viewportPool.length)] }
                : {}),
            };
            break;
          }
          case 13:
            event = { type: 'DRAFT_CHANGED', hasText: rng() < 0.6 };
            break;
          case 14:
            event = { type: 'EXPAND_ACTIONS' };
            break;
          case 15:
            event = { type: 'SEND_SUBMITTED', keepTrayOpen: rng() < 0.4 };
            break;
          default:
            event = rng() < 0.5 ? { type: 'HYDRATE_TRAY_TAB', tab: 'sticker' } : { type: 'RESET' };
            break;
        }

        const { next } = reduceComposerFsm(snapshot, event);
        assertFsmInvariants(snapshot, event, next);
        snapshot = next;
        totalTransitions += 1;
      }

      // Terminal reachability proof: ANY reachable state must recover cleanly to idle with 0 slot height.
      const exitEvents: ComposerFsmEvent[] = [
        { type: 'CLOSE_TRAY', keepFocus: false },
        { type: 'COMPOSITION_END' },
        { type: 'BLUR_INPUT' },
        { type: 'IME_METRICS', visible: false, liveHeightDp: 0, animating: false },
      ];
      for (const ev of exitEvents) {
        const res = reduceComposerFsm(snapshot, ev);
        assertFsmInvariants(snapshot, ev, res.next);
        snapshot = res.next;
      }
      expect(snapshot.state).toBe('idle');
      expect(snapshot.bottomSlotHeightDp).toBe(0);
      expect(snapshot.traySpacerHeightDp).toBe(0);
      expect(snapshot.slotHolderHeightDp).toBe(0);
      expect(snapshot.inputMode).toBe('text');
      expect(snapshot.reactionTargetMessageId).toBeNull();
    }

    expect(totalTransitions).toBe(SEQUENCES * STEPS_PER_SEQUENCE);

    // Explicit double-height crush edge verification across continuous animation frames (0 -> 340dp)
    for (let live = 0; live <= 340; live += 17) {
      const m = computeBottomSlotMetrics({
        state: 'tray_emoji',
        liveImeHeightDp: live,
        trayHeightDp: 320,
        pendingTransition: 'to_tray',
        viewportHeightPx: 844,
      });
      expect(m.bottomSlotHeightDp).toBe(Math.max(live, 320));
      expect(live + m.traySpacerHeightDp).toBe(m.bottomSlotHeightDp);
      expect(m.slotHolderHeightDp).toBe(0);
    }
  });

  it('proves 0 broken UTF-16 surrogates or split ZWJ/flag/skin-tone/Vietnamese graphemes across 2,500 randomized caret edit sequences', () => {
    const rng = createSeededPrng(0x51a7f00d);
    const tokens = [
      'a',
      'Z',
      ' ',
      '\n',
      'Cà',
      'phê',
      'Đà',
      'ca\u0300',
      '笑顔',
      '😀',
      '👍🏽',
      '🇻🇳',
      '🇯🇵',
      '👨‍👩‍👧‍👦',
      '👩‍💻',
      '🏳️‍🌈',
      '❤️',
      '☀️',
    ];

    const SEQUENCES = 2500;
    for (let seq = 0; seq < SEQUENCES; seq += 1) {
      let text = '';
      let sel = { start: 0, end: 0 };

      // 10 random operations per sequence (insert, backspace, range delete, adversarial caret snap)
      for (let op = 0; op < 10; op += 1) {
        const action = Math.floor(rng() * 4);
        if (action === 0 || text.length === 0) {
          // Intentionally choose raw UTF-16 indices (which may land mid-surrogate/mid-ZWJ)
          const rawStart = Math.floor(rng() * (text.length + 1));
          const rawEnd =
            rng() < 0.35
              ? Math.min(text.length, rawStart + Math.floor(rng() * 6))
              : rawStart;
          const clamped = clampGraphemeSelection(text, { start: rawStart, end: rawEnd });
          const boundaries = getGraphemeBoundaries(text);
          expect(boundaries.has(clamped.start)).toBe(true);
          expect(boundaries.has(clamped.end)).toBe(true);

          const token = tokens[Math.floor(rng() * tokens.length)];
          const inserted = insertTextAtCaret(text, token, { start: rawStart, end: rawEnd });
          text = inserted.nextValue;
          sel = { start: inserted.nextCaret, end: inserted.nextCaret };

          expect(hasBrokenSurrogate(text)).toBe(false);
          expect(getGraphemeBoundaries(text).has(sel.start)).toBe(true);
        } else if (action === 1) {
          const prevCount = segmentGraphemes(text).length;
          const rawCaret = Math.floor(rng() * (text.length + 1));
          const snapped = snapCaretToGraphemeBoundary(text, rawCaret, 'nearest');
          const res = deleteGraphemeBeforeCaret(text, { start: snapped, end: snapped });
          expect(hasBrokenSurrogate(res.nextValue)).toBe(false);
          expect(getGraphemeBoundaries(res.nextValue).has(res.nextCaret)).toBe(true);
          if (snapped > 0) {
            expect(segmentGraphemes(res.nextValue).length).toBe(prevCount - 1);
            expect(res.deleted).toBe(true);
          } else {
            expect(res.nextValue).toBe(text);
            expect(res.deleted).toBe(false);
          }
          text = res.nextValue;
          sel = { start: res.nextCaret, end: res.nextCaret };
        } else if (action === 2) {
          // Non-collapsed range delete with intentionally adversarial UTF-16 bounds
          const a = Math.floor(rng() * (text.length + 1));
          const b = Math.floor(rng() * (text.length + 1));
          const res = deleteGraphemeBeforeCaret(text, {
            start: Math.min(a, b),
            end: Math.max(a, b),
          });
          expect(hasBrokenSurrogate(res.nextValue)).toBe(false);
          expect(getGraphemeBoundaries(res.nextValue).has(res.nextCaret)).toBe(true);
          text = res.nextValue;
          sel = { start: res.nextCaret, end: res.nextCaret };
        } else {
          // Backspace at current caret
          const res = deleteGraphemeBeforeCaret(text, sel);
          expect(hasBrokenSurrogate(res.nextValue)).toBe(false);
          expect(getGraphemeBoundaries(res.nextValue).has(res.nextCaret)).toBe(true);
          text = res.nextValue;
          sel = { start: res.nextCaret, end: res.nextCaret };
        }
      }

      // Repeated backspace from end must drain ANY complex string cleanly to ""
      let guard = 0;
      let drainText = text;
      while (drainText.length > 0 && guard < 120) {
        const res = deleteGraphemeBeforeCaret(drainText, {
          start: drainText.length,
          end: drainText.length,
        });
        expect(hasBrokenSurrogate(res.nextValue)).toBe(false);
        expect(res.nextValue.length).toBeLessThan(drainText.length);
        drainText = res.nextValue;
        guard += 1;
      }
      expect(drainText).toBe('');
    }
  });

  it('proves 0 stale DOM text in LynxInput when clearing value during active Vietnamese Gboard/Telex IME composition across 40 randomized cases', () => {
    const rng = createSeededPrng(0x7e1e0001);
    const setValueCalls: Array<{ id: string; value: string }> = [];
    const syncCaretEvents: Array<{ selector?: string; value?: string; forceSync?: boolean }> = [];

    const onSyncCaret = (evt: Event) => {
      const detail = (evt as CustomEvent<{ selector?: string; value?: string; forceSync?: boolean }>)
        .detail;
      if (detail) {
        syncCaretEvents.push(detail);
      }
    };
    window.addEventListener(SYNC_INPUT_CARET_EVENT, onSyncCaret);

    const lynxGlobal =
      (globalThis as unknown as { lynx?: Record<string, unknown> }).lynx ??
      ((globalThis as unknown as { lynx?: Record<string, unknown> }).lynx = {});
    const prevQuery = lynxGlobal.createSelectorQuery;
    lynxGlobal.createSelectorQuery = () => ({
      select: (selector: string) => ({
        invoke: (args: { method: string; params?: Record<string, unknown> }) => ({
          exec: () => {
            if (args.method === 'setValue') {
              setValueCalls.push({
                id: selector,
                value: String(args.params?.value ?? ''),
              });
            }
          },
        }),
      }),
    });

    const vietnamesePayloads = [
      'tieengs',
      'tiếng việt',
      'cà phê sữa đá',
      'đang gõ dở',
      'dòng 1\ndòng 2 đang gõ',
      '😀 xin chà',
      '👨‍👩‍👧‍👦 gia đì',
      'nhật bản 笑顔',
    ];

    let triggerClear!: () => void;
    let latestValue = '';

    function ComposerImeHarness() {
      const [val, setVal] = useState('');
      latestValue = val;
      triggerClear = () => setVal('');
      return (
        <LynxInput
          id="fuzzer-gboard-input"
          value={val}
          onChange={setVal}
          multiline
          autoGrow
          minRows={1}
          maxRows={5}
        />
      );
    }

    const { container, unmount } = render(<ComposerImeHarness />);
    const inputEl = container.querySelector('#fuzzer-gboard-input')!;
    expect(inputEl).not.toBeNull();

    try {
      for (let i = 0; i < 40; i += 1) {
        const sample = vietnamesePayloads[Math.floor(rng() * vietnamesePayloads.length)];
        setValueCalls.length = 0;
        syncCaretEvents.length = 0;

        // Simulate Gboard/Telex active underlined composition (isComposing: true)
        const composingEvt = createEvent('bindEvent:input', inputEl, {});
        Object.assign(composingEvt, {
          detail: { value: sample, isComposing: true },
        });
        act(() => {
          inputEl.dispatchEvent(composingEvt);
        });
        expect(latestValue).toBe(sample);

        // User taps Send button while Gboard is STILL composing -> parent clears value to ""
        act(() => {
          triggerClear();
        });
        expect(latestValue).toBe('');

        // Hard invariant: LynxInput MUST force-flush native value to "" even though isComposing was true!
        expect(
          setValueCalls.some((c) => c.id === '#fuzzer-gboard-input' && c.value === ''),
        ).toBe(true);
        expect(
          syncCaretEvents.some(
            (e) =>
              e.selector === '#fuzzer-gboard-input' &&
              e.value === '' &&
              e.forceSync === true,
          ),
        ).toBe(true);
      }
    } finally {
      unmount();
      window.removeEventListener(SYNC_INPUT_CARET_EVENT, onSyncCaret);
      lynxGlobal.createSelectorQuery = prevQuery;
    }
  });

  it('enforces monotonic multiline auto-grow bounds (1 to 5 lines, maxHeight clamp, internal scroll beyond 5 lines)', () => {
    const empty = computeAutoGrowHeightPx({
      value: '',
      minRows: 1,
      maxRows: 5,
      lineHeightPx: 22,
      verticalPaddingPx: 20,
      minHeightPx: 44,
      maxHeightPx: 128,
    });
    expect(empty.heightPx).toBe(44);
    expect(empty.overflowsMax).toBe(false);

    let prevHeight = empty.heightPx;
    for (let lines = 1; lines <= 8; lines += 1) {
      const value = Array.from({ length: lines }, (_, idx) => `Line ${idx + 1}`).join('\n');
      const res = computeAutoGrowHeightPx({
        value,
        minRows: 1,
        maxRows: 5,
        lineHeightPx: 22,
        verticalPaddingPx: 20,
        minHeightPx: 44,
        maxHeightPx: 128,
      });
      expect(res.heightPx).toBeGreaterThanOrEqual(prevHeight);
      expect(res.heightPx).toBeLessThanOrEqual(128);
      if (lines > 5) {
        expect(res.heightPx).toBe(128);
        expect(res.overflowsMax).toBe(true);
      }
      prevHeight = res.heightPx;
    }
  });
});
