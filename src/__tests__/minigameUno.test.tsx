import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  buildClassicDeck,
  buildNoMercyDeck,
  getDefaultUnoRules,
  UNO_ALL_ASSET_FILES,
} from '../../android-web-shell/src/components/uno/unoDecks';
import {
  applyUnoAction,
  createUnoMatch,
  getPlayableCardIds,
  projectUnoStateForViewer,
  sortUnoHand,
  verifyUnoConservation,
} from '../../android-web-shell/src/components/uno/unoEngine';
import { stepUnoAiTurn } from '../../android-web-shell/src/components/uno/unoAiAndOnline';
import { getUnoStrings } from '../../android-web-shell/src/components/uno/unoStrings';
import type { UnoCard, UnoMatchState, UnoMode } from '../../android-web-shell/src/components/uno/unoTypes';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

function makeTestCard(id: string, color: UnoCard['color'], code: UnoCard['code'], drawPenalty = 0, points = 20): UnoCard {
  return { id, color, code, drawPenalty, points };
}

function setMinimalDeterministicState(
  mode: UnoMode,
  playerCount: 2 | 3 | 4,
  overrides?: Partial<UnoMatchState['rules']>,
): UnoMatchState {
  const st = createUnoMatch({
    mode,
    rules: overrides,
    playerCount,
    aiDifficulty: 'hard',
    tableTheme: 'emerald',
    avatarId: 'fox',
    playerName: 'Tester',
    seed: 1001,
  });
  st.phase = 'waiting_turn';
  st.pendingWild = null;
  st.pendingChallenge = null;
  st.pendingDrawnCardId = null;
  st.pendingSwapActorId = null;
  st.pendingDrawCount = 0;
  st.stackMinPenalty = 0;
  st.currentPlayerIndex = 0;
  st.currentPlayerId = st.players[0].id;
  st.direction = 1;
  st.activeColor = 'R';
  st.discardPile = [makeTestCard('R_5_1', 'R', '5', 0, 5)];
  st.topDiscard = st.discardPile[0];
  st.discardPreview = [...st.discardPile];
  st.discardCount = 1;
  return st;
}

describe('UNO Dai Chien: i18n parity, guardrails, decks, complete rule engine & 100-match conservation fuzz', () => {
  it('verifies minigame.uno.* 3-locale parity, getUnoStrings vi/en/ja key parity, 19 .webp assets, and file guardrails', () => {
    const viJson = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/vi.json'), 'utf8'),
    ) as { minigame: { uno: Record<string, string> } };
    const enJson = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/en.json'), 'utf8'),
    ) as { minigame: { uno: Record<string, string> } };
    const jaJson = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/ja.json'), 'utf8'),
    ) as { minigame: { uno: Record<string, string> } };

    expect(Object.keys(viJson.minigame.uno).sort()).toEqual(Object.keys(enJson.minigame.uno).sort());
    expect(Object.keys(jaJson.minigame.uno).sort()).toEqual(Object.keys(enJson.minigame.uno).sort());

    const viStr = getUnoStrings('vi');
    const enStr = getUnoStrings('en');
    const jaStr = getUnoStrings('ja');
    expect(Object.keys(viStr).sort()).toEqual(Object.keys(enStr).sort());
    expect(Object.keys(jaStr).sort()).toEqual(Object.keys(enStr).sort());

    // All 19 Studio-HD .webp assets exist
    const artDir = path.join(PROJECT_ROOT, 'android-web-shell', 'public', 'minigames', 'uno');
    expect(fs.existsSync(artDir)).toBe(true);
    const present = fs.readdirSync(artDir).filter((f) => f.endsWith('.webp')).sort();
    expect(present).toEqual([...UNO_ALL_ASSET_FILES].sort());
    expect(present).toHaveLength(19);

    // Every file under android-web-shell/src/components/uno/ <= 850 lines, 0 legacy amber hex, 0 em/en-dashes
    const legacyAmberHex = `#f5${'9e0b'}`;
    const unoDir = path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'components', 'uno');
    for (const file of fs.readdirSync(unoDir)) {
      const full = path.join(unoDir, file);
      const raw = fs.readFileSync(full, 'utf8');
      const lines = raw.split(/\r?\n/).length;
      expect(lines, `${file} has ${lines} lines (> 850)`).toBeLessThanOrEqual(850);
      expect(raw.toLowerCase(), `${file} contains forbidden legacy amber`).not.toContain(legacyAmberHex);
      expect(raw, `${file} contains em-dash`).not.toContain('\u2014');
      expect(raw, `${file} contains en-dash`).not.toContain('\u2013');
    }
  });

  it('builds exact 108-card Classic/Party and 168-card No Mercy decks with unique IDs and hand sorting', () => {
    const classic = buildClassicDeck();
    expect(classic).toHaveLength(108);
    expect(new Set(classic.map((c) => c.id)).size).toBe(108);
    expect(classic.filter((c) => c.code === 'WILD')).toHaveLength(4);
    expect(classic.filter((c) => c.code === 'WD4')).toHaveLength(4);

    const noMercy = buildNoMercyDeck();
    expect(noMercy).toHaveLength(168);
    expect(new Set(noMercy.map((c) => c.id)).size).toBe(168);
    expect(noMercy.filter((c) => c.code === 'WRD4')).toHaveLength(8);
    expect(noMercy.filter((c) => c.code === 'WD6')).toHaveLength(8);
    expect(noMercy.filter((c) => c.code === 'WD10')).toHaveLength(4);
    expect(noMercy.filter((c) => c.code === 'SKIPEVERYONE')).toHaveLength(12);
    expect(noMercy.filter((c) => c.code === 'DISCARDALL')).toHaveLength(12);

    const sample = [
      makeTestCard('W_WILD_1', 'W', 'WILD', 0, 50),
      makeTestCard('B_2_1', 'B', '2', 0, 2),
      makeTestCard('R_9_1', 'R', '9', 0, 9),
      makeTestCard('G_2_1', 'G', '2', 0, 2),
    ];
    expect(sortUnoHand(sample, 'color').map((c) => c.color)).toEqual(['R', 'G', 'B', 'W']);
    expect(sortUnoHand(sample, 'value').map((c) => c.code)).toEqual(['2', '2', '9', 'WILD']);
  });

  it('enforces 2P Reverse=Skip, 2P WRD4 backfire, Wild+4 Bluff Challenge (+4 guilty / +6 legal), and Stacking', () => {
    // 1. 2P Reverse acts as Skip so actor plays again
    const stRev = setMinimalDeterministicState('classic', 2);
    stRev.players[0].hand = [makeTestCard('R_REV_1', 'R', 'REV'), makeTestCard('B_3_1', 'B', '3', 0, 3)];
    stRev.players[0].cardCount = 2;
    const revRes = applyUnoAction(stRev, stRev.players[0].id, {
      action: 'play_card',
      cardId: 'R_REV_1',
    });
    expect(revRes.ok).toBe(true);
    expect(revRes.state.currentPlayerIndex).toBe(0);
    expect(revRes.state.direction).toBe(-1);

    // 2. 2P WRD4 backfires onto the player who played it in No Mercy
    const stWrd4 = setMinimalDeterministicState('no_mercy', 2);
    stWrd4.players[0].hand = [
      makeTestCard('W_WRD4_1', 'W', 'WRD4', 4, 50),
      makeTestCard('R_1_1', 'R', '1', 0, 1),
    ];
    stWrd4.players[0].cardCount = 2;
    const wrd4Res = applyUnoAction(stWrd4, stWrd4.players[0].id, {
      action: 'play_card',
      cardId: 'W_WRD4_1',
      chosenColor: 'G',
    });
    expect(wrd4Res.ok).toBe(true);
    expect(wrd4Res.state.pendingDrawCount).toBe(4);
    expect(wrd4Res.state.currentPlayerIndex).toBe(0); // Backfired onto self!

    // 3. Wild+4 Bluff Challenge: GUILTY -> offender draws 4 with revealedColorMatch, challenger keeps turn
    const stGuilty = setMinimalDeterministicState('classic', 3);
    stGuilty.activeColor = 'R';
    stGuilty.players[0].hand = [
      makeTestCard('W_WD4_1', 'W', 'WD4', 4, 50),
      makeTestCard('R_7_1', 'R', '7', 0, 7), // Matching red card -> illegal bluff!
      makeTestCard('B_4_1', 'B', '4', 0, 4),
    ];
    stGuilty.players[0].cardCount = 3;
    const p1 = applyUnoAction(stGuilty, stGuilty.players[0].id, {
      action: 'play_card',
      cardId: 'W_WD4_1',
      chosenColor: 'B',
    });
    expect(p1.state.phase).toBe('awaiting_challenge');
    const c1 = applyUnoAction(p1.state, stGuilty.players[1].id, { action: 'challenge_wild4' });
    expect(c1.ok).toBe(true);
    expect(c1.state.lastChallengeResult?.guilty).toBe(true);
    expect(c1.state.lastChallengeResult?.revealedColorMatch?.id).toBe('R_7_1');
    expect(c1.state.players[0].hand.length).toBe(6); // 2 remaining + 4 penalty
    expect(c1.state.currentPlayerId).toBe(stGuilty.players[1].id); // Challenger keeps turn

    // 4. Wild+4 Bluff Challenge: LEGAL -> challenger draws 6 and loses turn
    const stLegal = setMinimalDeterministicState('classic', 3);
    stLegal.activeColor = 'R';
    stLegal.players[0].hand = [
      makeTestCard('W_WD4_2', 'W', 'WD4', 4, 50),
      makeTestCard('B_4_2', 'B', '4', 0, 4),
    ];
    stLegal.players[0].cardCount = 2;
    const beforeChallengerCount = stLegal.players[1].hand.length;
    const p2 = applyUnoAction(stLegal, stLegal.players[0].id, {
      action: 'play_card',
      cardId: 'W_WD4_2',
      chosenColor: 'G',
    });
    const c2 = applyUnoAction(p2.state, stLegal.players[1].id, { action: 'challenge_wild4' });
    expect(c2.ok).toBe(true);
    expect(c2.state.lastChallengeResult?.guilty).toBe(false);
    expect(c2.state.players[1].hand.length).toBe(beforeChallengerCount + 6);
    expect(c2.state.currentPlayerId).toBe(stLegal.players[2].id);

    // 5. Cross-tier stacking in No Mercy (+2 -> +6 -> +10)
    const stStack = setMinimalDeterministicState('no_mercy', 3);
    stStack.players[0].hand = [makeTestCard('R_D2_1', 'R', 'D2', 2, 20), makeTestCard('B_1_1', 'B', '1', 0, 1)];
    stStack.players[1].hand = [makeTestCard('W_WD6_1', 'W', 'WD6', 6, 60), makeTestCard('G_1_1', 'G', '1', 0, 1)];
    stStack.players[2].hand = [makeTestCard('W_WD10_1', 'W', 'WD10', 10, 100), makeTestCard('Y_1_1', 'Y', '1', 0, 1)];
    const s1 = applyUnoAction(stStack, stStack.players[0].id, { action: 'play_card', cardId: 'R_D2_1' });
    expect(s1.state.pendingDrawCount).toBe(2);
    const s2 = applyUnoAction(s1.state, stStack.players[1].id, { action: 'play_card', cardId: 'W_WD6_1', chosenColor: 'B' });
    expect(s2.state.pendingDrawCount).toBe(8);
    expect(s2.state.stackMinPenalty).toBe(6);
    const s3 = applyUnoAction(s2.state, stStack.players[2].id, { action: 'play_card', cardId: 'W_WD10_1', chosenColor: 'R' });
    expect(s3.state.pendingDrawCount).toBe(18);
    expect(s3.state.stackMinPenalty).toBe(10);
  });

  it('enforces 7-Swap, 0-Pass-All, Jump-In, Discard All, Skip Everyone, UNO call/catch, Mercy KO >= 25, multi-round & hidden-hand projection', () => {
    // 1. 7-Swap & 0-Pass-All
    const st70 = setMinimalDeterministicState('party', 3, getDefaultUnoRules('party'));
    st70.players[0].hand = [makeTestCard('R_7_1', 'R', '7', 0, 7), makeTestCard('G_1_1', 'G', '1', 0, 1)];
    st70.players[1].hand = [makeTestCard('B_9_1', 'B', '9', 0, 9), makeTestCard('Y_8_1', 'Y', '8', 0, 8)];
    st70.players[2].hand = [makeTestCard('R_0_1', 'R', '0', 0, 0), makeTestCard('G_4_1', 'G', '4', 0, 4)];
    const r7 = applyUnoAction(st70, st70.players[0].id, {
      action: 'play_card',
      cardId: 'R_7_1',
    });
    expect(r7.state.phase).toBe('awaiting_swap_target');
    const swapped = applyUnoAction(r7.state, st70.players[0].id, {
      action: 'select_swap_target',
      swapTargetId: st70.players[1].id,
    });
    expect(swapped.ok).toBe(true);
    expect(swapped.state.players[0].hand.map((c) => c.id)).toEqual(['B_9_1', 'Y_8_1']);
    expect(swapped.state.players[1].hand.map((c) => c.id)).toEqual(['G_1_1']);
    expect(swapped.state.players[1].unoVulnerable).toBe(false); // Passive 1-card safety!

    // 2. Jump-In exact color+code interrupt & stale version check
    const stJump = setMinimalDeterministicState('party', 3);
    stJump.players[2].hand = [makeTestCard('R_5_2', 'R', '5', 0, 5), makeTestCard('B_2_1', 'B', '2', 0, 2)];
    const stale = applyUnoAction(stJump, stJump.players[2].id, {
      action: 'jump_in',
      cardId: 'R_5_2',
      expectedDiscardVersion: stJump.discardVersion + 99,
    });
    expect(stale.ok).toBe(false);
    const okJump = applyUnoAction(stJump, stJump.players[2].id, {
      action: 'jump_in',
      cardId: 'R_5_2',
      expectedDiscardVersion: stJump.discardVersion,
    });
    expect(okJump.ok).toBe(true);
    expect(okJump.state.currentPlayerIndex).toBe(0); // Next after seat 2 in 3P

    // 3. Discard All & Skip Everyone
    const stNm = setMinimalDeterministicState('no_mercy', 3);
    stNm.players[0].hand = [
      makeTestCard('R_DISCARDALL_1', 'R', 'DISCARDALL', 0, 30),
      makeTestCard('R_2_1', 'R', '2', 0, 2),
      makeTestCard('R_SKIP_1', 'R', 'SKIP', 0, 20),
      makeTestCard('G_SKIPEVERYONE_1', 'G', 'SKIPEVERYONE', 0, 30),
      makeTestCard('B_3_1', 'B', '3', 0, 3),
    ];
    const daRes = applyUnoAction(stNm, stNm.players[0].id, {
      action: 'play_card',
      cardId: 'R_DISCARDALL_1',
    });
    expect(daRes.ok).toBe(true);
    expect(daRes.state.players[0].hand.map((c) => c.id)).toEqual(['G_SKIPEVERYONE_1', 'B_3_1']);
    expect(daRes.state.topDiscard?.id).toBe('R_DISCARDALL_1'); // Stays on top!

    daRes.state.currentPlayerIndex = 0;
    daRes.state.currentPlayerId = daRes.state.players[0].id;
    daRes.state.activeColor = 'G';
    const seRes = applyUnoAction(daRes.state, daRes.state.players[0].id, {
      action: 'play_card',
      cardId: 'G_SKIPEVERYONE_1',
    });
    expect(seRes.ok).toBe(true);
    expect(seRes.state.currentPlayerIndex).toBe(0); // Plays again!

    // 4. UNO pre-arm & Catch UNO +2
    const stUno = setMinimalDeterministicState('classic', 3);
    stUno.players[0].hand = [makeTestCard('R_2_1', 'R', '2', 0, 2), makeTestCard('B_8_1', 'B', '8', 0, 8)];
    const forgotUno = applyUnoAction(stUno, stUno.players[0].id, {
      action: 'play_card',
      cardId: 'R_2_1',
    }, { nowMs: 10_000 });
    expect(forgotUno.state.players[0].unoVulnerable).toBe(true);
    const tooEarly = applyUnoAction(
      forgotUno.state,
      stUno.players[1].id,
      { action: 'catch_uno', targetPlayerId: stUno.players[0].id },
      { nowMs: 10_500, enforceUnoGrace: true },
    );
    expect(tooEarly.ok).toBe(false);
    const caught = applyUnoAction(
      forgotUno.state,
      stUno.players[1].id,
      { action: 'catch_uno', targetPlayerId: stUno.players[0].id },
      { nowMs: 12_000, enforceUnoGrace: true },
    );
    expect(caught.ok).toBe(true);
    expect(caught.state.players[0].hand.length).toBe(3); // 1 + 2 penalty

    // 5. Mercy KO >= 25 returns all 25 cards to drawPile + Last Standing +250
    const stMercy = createUnoMatch({
      mode: 'no_mercy',
      playerCount: 2,
      aiDifficulty: 'medium',
      tableTheme: 'obsidian',
      avatarId: 'oni',
      playerName: 'MercyTester',
      seed: 4242,
    });
    stMercy.phase = 'waiting_turn';
    stMercy.currentPlayerIndex = 0;
    stMercy.currentPlayerId = stMercy.players[0].id;
    // Move cards from drawPile to p0 until p0 has 24 cards
    while (stMercy.players[0].hand.length < 24 && stMercy.drawPile.length > 5) {
      stMercy.players[0].hand.push(stMercy.drawPile.pop()!);
    }
    stMercy.pendingDrawCount = 2;
    stMercy.stackMinPenalty = 2;
    const mercyRes = applyUnoAction(stMercy, stMercy.players[0].id, { action: 'draw_card' });
    expect(mercyRes.ok).toBe(true);
    expect(mercyRes.state.players[0].eliminated).toBe(true);
    expect(mercyRes.state.players[0].hand.length).toBe(0);
    expect(mercyRes.state.phase).toBe('match_over');
    expect(mercyRes.state.roundWinReason).toBe('last_standing');
    expect(mercyRes.state.roundPointsAwarded).toBeGreaterThanOrEqual(250);
    expect(verifyUnoConservation(mercyRes.state).valid).toBe(true);

    // 6. Strict hidden-hand viewer projection leaks zero opponent cards or drawPile
    const projected = projectUnoStateForViewer(stUno, stUno.players[0].id);
    expect(projected.drawPile).toHaveLength(0);
    expect(projected.players[0].hand.length).toBe(2);
    expect(projected.players[1].hand).toHaveLength(0);
    expect(projected.players[1].cardCount).toBe(7);
    expect(getPlayableCardIds(stUno, stUno.players[0].id)).toContain('R_2_1');
  });

  it('passes 100-match card conservation fuzz test across Classic, Party, and No Mercy with zero deadlocks', () => {
    const modes: UnoMode[] = ['classic', 'party', 'no_mercy'];
    const playerCounts: Array<2 | 3 | 4> = [2, 3, 4];

    for (let i = 0; i < 100; i += 1) {
      const mode = modes[i % modes.length];
      const playerCount = playerCounts[i % playerCounts.length];
      const targetScore = i % 10 === 0 ? 200 : 0;

      let state = createUnoMatch({
        mode,
        playerCount,
        aiDifficulty: i % 3 === 0 ? 'hard' : i % 3 === 1 ? 'medium' : 'easy',
        tableTheme: 'emerald',
        avatarId: 'fox',
        playerName: 'Bot0',
        targetScore,
        seed: 7000 + i * 37,
      });
      // Make seat 0 AI too so full match runs autonomously
      state.players[0].isAi = true;
      state.players[0].aiDifficulty = 'hard';

      expect(verifyUnoConservation(state).valid).toBe(true);

      let steps = 0;
      while (state.phase !== 'match_over' && steps < 900) {
        if (state.phase === 'round_over') {
          const next = applyUnoAction(state, state.players[0].id, { action: 'next_round' });
          expect(next.ok).toBe(true);
          state = next.state;
        } else {
          const step = stepUnoAiTurn(state);
          expect(step.acted, `Match ${i} (${mode} ${playerCount}P) stalled at phase ${state.phase}`).toBe(true);
          state = step.state;
        }
        const inv = verifyUnoConservation(state);
        expect(inv.valid, `Conservation violated in match ${i}: total=${inv.total}/${inv.expected}`).toBe(true);
        steps += 1;
      }

      expect(state.phase, `Match ${i} did not finish within 900 steps`).toBe('match_over');
      expect(state.matchWinnerId).toBeTruthy();
      expect(state.standings.length).toBe(playerCount);
    }
  });
});
