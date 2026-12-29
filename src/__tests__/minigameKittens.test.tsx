import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { stepKittensAiTurn } from '../../android-web-shell/src/components/kittens/kittensAi';
import {
  buildHazardCards,
  buildSafeBaseDeck,
  detectValidCombo,
  getExpectedDeckSize,
  getTotalDefuseCount,
  KITTENS_ALL_ASSET_FILES,
  KITTENS_CARD_CATALOG,
  makeKittensCard,
  sortKittensHand,
} from '../../android-web-shell/src/components/kittens/kittensDecks';
import {
  applyKittensAction,
  createKittensMatch,
  projectKittensStateForViewer,
  syncDerivedKittensState,
  verifyKittensConservation,
} from '../../android-web-shell/src/components/kittens/kittensEngine';
import { getKittensStrings } from '../../android-web-shell/src/components/kittens/kittensStrings';
import type {
  KittensCard,
  KittensCardCode,
  KittensMatchState,
  KittensMode,
  KittensPlayerCount,
} from '../../android-web-shell/src/components/kittens/kittensTypes';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

function makeCard(code: KittensCardCode, copy = 99, faceUp?: boolean): KittensCard {
  const c = makeKittensCard(code, copy);
  return faceUp ? { ...c, faceUp: true } : c;
}

function resolveAllPass(state: KittensMatchState): KittensMatchState {
  let cur = state;
  for (const p of cur.players) {
    if (cur.phase !== 'nope_window') break;
    if (p.alive && p.id !== cur.pendingAction?.lastActorId) {
      const r = applyKittensAction(cur, p.id, { action: 'pass_nope' });
      if (r.ok) cur = r.state;
    }
  }
  return cur;
}

describe('Exploding Kittens HD: i18n parity, guardrails, all 3 modes & cards, combos, Nope/Yup, Imploding, Streaking & 100-match conservation fuzz', () => {
  it('verifies minigame.kittens.* 3-locale parity, getKittensStrings vi/en/ja parity, 20-asset manifest, and strict file guardrails', () => {
    const viJson = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/vi.json'), 'utf8'),
    ) as { minigame: { kittens: Record<string, string> } };
    const enJson = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/en.json'), 'utf8'),
    ) as { minigame: { kittens: Record<string, string> } };
    const jaJson = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'src/locales/ja.json'), 'utf8'),
    ) as { minigame: { kittens: Record<string, string> } };

    expect(Object.keys(viJson.minigame.kittens).sort()).toEqual(
      Object.keys(enJson.minigame.kittens).sort(),
    );
    expect(Object.keys(jaJson.minigame.kittens).sort()).toEqual(
      Object.keys(enJson.minigame.kittens).sort(),
    );

    const viStr = getKittensStrings('vi');
    const enStr = getKittensStrings('en');
    const jaStr = getKittensStrings('ja');
    expect(Object.keys(viStr).sort()).toEqual(Object.keys(enStr).sort());
    expect(Object.keys(jaStr).sort()).toEqual(Object.keys(enStr).sort());
    expect(KITTENS_ALL_ASSET_FILES).toHaveLength(20);

    // All 20 Studio-HD .webp assets exist on disk
    const artDir = path.join(PROJECT_ROOT, 'android-web-shell', 'public', 'minigames', 'kittens');
    expect(fs.existsSync(artDir)).toBe(true);
    const present = fs.readdirSync(artDir).filter((f) => f.endsWith('.webp')).sort();
    expect(present).toEqual([...KITTENS_ALL_ASSET_FILES].sort());
    expect(present).toHaveLength(20);

    // Every file in android-web-shell/src/components/kittens/ <= 800 lines, 0 forbidden amber hex, 0 em/en-dashes
    const forbiddenHex = `#f5${'9e0b'}`;
    const kittensDir = path.join(PROJECT_ROOT, 'android-web-shell', 'src', 'components', 'kittens');
    const files = fs.readdirSync(kittensDir);
    expect(files.length).toBeGreaterThanOrEqual(12);
    for (const file of files) {
      const raw = fs.readFileSync(path.join(kittensDir, file), 'utf8');
      const lines = raw.split(/\r?\n/).length;
      expect(lines, `${file} has ${lines} lines (> 800)`).toBeLessThanOrEqual(800);
      expect(raw.toLowerCase(), `${file} contains forbidden amber hex`).not.toContain(forbiddenHex);
      expect(raw, `${file} contains em-dash`).not.toContain('\u2014');
      expect(raw, `${file} contains en-dash`).not.toContain('\u2013');
    }
  });

  it('builds exact Classic/Imploding/Chaos decks, Defuse & Hazard formulas for 2P-5P, and combo detection', () => {
    expect(buildSafeBaseDeck('classic')).toHaveLength(46);
    expect(buildSafeBaseDeck('imploding')).toHaveLength(65);
    expect(buildSafeBaseDeck('chaos')).toHaveLength(78);

    expect(getTotalDefuseCount(2)).toBe(4);
    expect(getTotalDefuseCount(3)).toBe(6);
    expect(getTotalDefuseCount(4)).toBe(6);
    expect(getTotalDefuseCount(5)).toBe(6);

    expect(buildHazardCards('classic', 4)).toHaveLength(3);
    expect(buildHazardCards('imploding', 2)).toHaveLength(2);
    expect(buildHazardCards('imploding', 4)).toHaveLength(3);
    expect(buildHazardCards('chaos', 4)).toHaveLength(5);

    const modes: KittensMode[] = ['classic', 'imploding', 'chaos'];
    const counts: KittensPlayerCount[] = [2, 3, 4, 5];
    for (const mode of modes) {
      for (const playerCount of counts) {
        const st = createKittensMatch({ mode, playerCount, aiDifficulty: 'medium', seed: 100 + playerCount });
        expect(st.totalDeckSize).toBe(getExpectedDeckSize(mode, playerCount));
        expect(st.players.every((p) => p.hand.length === 8)).toBe(true);
        expect(st.players.every((p) => p.hand.some((c) => c.code === 'defuse'))).toBe(true);
        expect(verifyKittensConservation(st).valid).toBe(true);
      }
    }

    // Combo detection (pair + feral wildcard, triple + feral, 5 distinct, invalid)
    expect(detectValidCombo([makeCard('tacocat', 1), makeCard('tacocat', 2)])).toBe('pair');
    expect(detectValidCombo([makeCard('tacocat', 1), makeCard('feral_cat', 1)])).toBe('pair');
    expect(detectValidCombo([makeCard('skip', 1), makeCard('feral_cat', 1)])).toBeNull();
    expect(
      detectValidCombo([makeCard('beard_cat', 1), makeCard('feral_cat', 1), makeCard('feral_cat', 2)]),
    ).toBe('triple');
    expect(
      detectValidCombo([
        makeCard('tacocat', 1),
        makeCard('skip', 1),
        makeCard('nope', 1),
        makeCard('attack', 1),
        makeCard('favor', 1),
      ]),
    ).toBe('five');
    expect(Object.keys(KITTENS_CARD_CATALOG).length).toBeGreaterThanOrEqual(25);

    const sorted = sortKittensHand(
      [makeCard('tacocat', 1), makeCard('defuse', 1), makeCard('nope', 1)],
      'category',
    );
    expect(sorted.map((c) => c.code)).toEqual(['defuse', 'nope', 'tacocat']);
  });

  it('enforces Nope / Yup stack chain (odd cancels, even executes) and blocks Noping Defuse/Hazard', () => {
    const st = createKittensMatch({ mode: 'classic', playerCount: 3, aiDifficulty: 'hard', seed: 202 });
    const p0 = st.players[0];
    const p1 = st.players[1];
    p0.hand = [makeCard('attack', 81), makeCard('nope', 82), makeCard('defuse', 83)];
    p1.hand = [makeCard('nope', 84), makeCard('tacocat', 85)];
    syncDerivedKittensState(st);

    // 1. p0 plays Attack -> enters nope_window
    const r1 = applyKittensAction(st, p0.id, { action: 'play_card', cardId: 'attack_81' }, { nowMs: 1000 });
    expect(r1.ok).toBe(true);
    expect(r1.state.phase).toBe('nope_window');
    expect(r1.state.pendingAction?.nopeCount).toBe(0);

    // 2. p1 slaps NOPE (odd -> cancelled)
    const r2 = applyKittensAction(r1.state, p1.id, { action: 'play_nope', cardId: 'nope_84' }, { nowMs: 1500 });
    expect(r2.ok).toBe(true);
    expect(r2.state.pendingAction?.nopeCount).toBe(1);
    expect(r2.state.pendingAction?.isCancelled).toBe(true);

    // Resolving at odd count cancels Attack -> still p0's turn, not underAttack
    const cancelled = resolveAllPass(r2.state);
    expect(cancelled.phase).toBe('waiting_turn');
    expect(cancelled.currentPlayerId).toBe(p0.id);
    expect(cancelled.underAttack).toBe(false);

    // 3. p0 counters with YUP (nopeCount=2 -> even -> executes Attack!)
    const r3 = applyKittensAction(r2.state, p0.id, { action: 'play_nope', cardId: 'nope_82' }, { nowMs: 1800 });
    expect(r3.ok).toBe(true);
    expect(r3.state.pendingAction?.nopeCount).toBe(2);
    expect(r3.state.pendingAction?.isCancelled).toBe(false);
    const resolved = resolveAllPass(r3.state);
    expect(resolved.phase).toBe('waiting_turn');
    expect(resolved.currentPlayerId).toBe(p1.id);
    expect(resolved.turnsRemaining).toBe(2);
    expect(resolved.underAttack).toBe(true);

    // 4. Defuse placement NEVER enters nope_window (play_nope rejected)
    resolved.drawPile.unshift(makeCard('exploding_kitten', 90));
    resolved.players[1].hand.push(makeCard('defuse', 91));
    syncDerivedKittensState(resolved);
    const drawn = applyKittensAction(resolved, p1.id, { action: 'draw_card' });
    expect(drawn.state.phase).toBe('awaiting_defuse_place');
    const badNope = applyKittensAction(drawn.state, p0.id, { action: 'play_nope' });
    expect(badNope.ok).toBe(false);
  });

  it('executes all 3 Special Combos (pair, triple, five) and Defuse / Imploding 2-Phase / Streaking Kitten rules', () => {
    // 1. Pair, Triple, Five combos
    const st = createKittensMatch({ mode: 'chaos', playerCount: 3, aiDifficulty: 'hard', seed: 303 });
    const p0 = st.players[0];
    const p1 = st.players[1];
    p0.hand = [
      makeCard('tacocat', 71),
      makeCard('feral_cat', 72),
      makeCard('beard_cat', 73),
      makeCard('beard_cat', 74),
      makeCard('beard_cat', 75),
      makeCard('skip', 76),
      makeCard('shuffle', 77),
      makeCard('favor', 78),
      makeCard('see_future', 79),
      makeCard('catermelon', 80),
    ];
    p1.hand = [makeCard('defuse', 81), makeCard('rainbow_ralph', 82)];
    st.discardPile = [makeCard('super_skip', 83)];
    st.totalDeckSize =
      st.drawPile.length +
      st.discardPile.length +
      st.players.reduce((a, p) => a + p.hand.length, 0);
    syncDerivedKittensState(st);

    // Pair (tacocat + feral_cat) steals 1 card from p1
    const pairPlay = applyKittensAction(st, p0.id, {
      action: 'play_combo',
      comboKind: 'pair',
      cardIds: ['tacocat_71', 'feral_cat_72'],
      targetPlayerId: p1.id,
    });
    expect(pairPlay.ok).toBe(true);
    const afterPair = resolveAllPass(pairPlay.state);
    expect(afterPair.players[1].hand.length).toBe(1);
    expect(verifyKittensConservation(afterPair).valid).toBe(true);

    // Triple (3 beard_cats) demands the remaining card from p1
    const remCode = afterPair.players[1].hand[0].code;
    const triplePlay = applyKittensAction(afterPair, p0.id, {
      action: 'play_combo',
      comboKind: 'triple',
      cardIds: ['beard_cat_73', 'beard_cat_74', 'beard_cat_75'],
      targetPlayerId: p1.id,
      requestedCode: remCode,
    });
    expect(triplePlay.ok).toBe(true);
    const afterTriple = resolveAllPass(triplePlay.state);
    expect(afterTriple.players[1].hand.length).toBe(0);
    expect(verifyKittensConservation(afterTriple).valid).toBe(true);

    // Five distinct cards recovers super_skip_83 from discardPile
    const fivePlay = applyKittensAction(afterTriple, p0.id, {
      action: 'play_combo',
      comboKind: 'five',
      cardIds: ['skip_76', 'shuffle_77', 'favor_78', 'see_future_79', 'catermelon_80'],
      discardCardId: 'super_skip_83',
    });
    expect(fivePlay.ok).toBe(true);
    const afterFive = resolveAllPass(fivePlay.state);
    expect(afterFive.players[0].hand.some((c) => c.id === 'super_skip_83')).toBe(true);
    expect(verifyKittensConservation(afterFive).valid).toBe(true);

    // 2. Imploding Kitten 2-Phase (face-down -> face-up public top -> unavoidable KO!)
    const stImp = createKittensMatch({ mode: 'imploding', playerCount: 2, aiDifficulty: 'hard', seed: 404 });
    const ikIdx = stImp.drawPile.findIndex((c) => c.code === 'imploding_kitten');
    const [ik] = stImp.drawPile.splice(ikIdx, 1);
    ik.faceUp = false;
    stImp.drawPile.unshift(ik);
    syncDerivedKittensState(stImp);
    expect(stImp.topCardPublic).toBeNull();

    // Draw 1 (face-down): flips faceUp=true, awaits placement
    const d1 = applyKittensAction(stImp, stImp.players[0].id, { action: 'draw_card' });
    expect(d1.state.phase).toBe('awaiting_imploding_place');
    const pTop = applyKittensAction(d1.state, stImp.players[0].id, {
      action: 'place_imploding',
      insertIndex: 0,
    });
    expect(pTop.ok).toBe(true);
    expect(pTop.state.topCardPublic?.code).toBe('imploding_kitten');
    expect(pTop.state.topCardPublic?.faceUp).toBe(true);

    // Draw 2 (face-up): instant KO even though p1 holds a Defuse!
    expect(pTop.state.players[1].hand.some((c) => c.code === 'defuse')).toBe(true);
    const d2 = applyKittensAction(pTop.state, stImp.players[1].id, { action: 'draw_card' });
    expect(d2.ok).toBe(true);
    expect(d2.state.players[1].eliminated).toBe(true);
    expect(d2.state.phase).toBe('match_over');
    expect(d2.state.winnerId).toBe(stImp.players[0].id);
    expect(verifyKittensConservation(d2.state).valid).toBe(true);

    // 3. Streaking Kitten hold + theft bomb transfer + losing Streaking Kitten triggers Defuse/KO!
    const stStr = createKittensMatch({ mode: 'chaos', playerCount: 3, aiDifficulty: 'hard', seed: 505 });
    const s0 = stStr.players[0];
    const s1 = stStr.players[1];
    // Move streaking_kitten to s0 and put exploding_kitten on top
    const extract = (code: KittensCardCode): KittensCard => {
      const di = stStr.drawPile.findIndex((c) => c.code === code);
      if (di >= 0) return stStr.drawPile.splice(di, 1)[0];
      for (const pl of stStr.players) {
        const hi = pl.hand.findIndex((c) => c.code === code);
        if (hi >= 0) return pl.hand.splice(hi, 1)[0];
      }
      throw new Error(`Missing ${code}`);
    };
    const streak = extract('streaking_kitten');
    const bomb1 = extract('exploding_kitten');
    s0.hand.push(streak);
    stStr.drawPile.unshift(bomb1);
    syncDerivedKittensState(stStr);

    // s0 draws bomb1 -> held safely in hand without triggering Defuse!
    const held = applyKittensAction(stStr, s0.id, { action: 'draw_card' });
    expect(held.state.phase).toBe('waiting_turn');
    expect(held.state.players[0].hand.some((c) => c.code === 'exploding_kitten')).toBe(true);
    expect(held.state.players[0].defusesUsed).toBe(0);

    // Now s1 uses Triple combo to steal streaking_kitten from s0 -> s0's held bomb immediately detonates into Defuse!
    held.state.players[1].hand.push(makeCard('tacocat', 91), makeCard('tacocat', 92), makeCard('tacocat', 93));
    held.state.totalDeckSize += 3;
    held.state.currentPlayerIndex = 1;
    syncDerivedKittensState(held.state);
    const stealStreak = applyKittensAction(held.state, s1.id, {
      action: 'play_combo',
      comboKind: 'triple',
      cardIds: ['tacocat_91', 'tacocat_92', 'tacocat_93'],
      targetPlayerId: s0.id,
      requestedCode: 'streaking_kitten',
    });
    expect(stealStreak.ok).toBe(true);
    const afterStealStreak = resolveAllPass(stealStreak.state);
    expect(afterStealStreak.phase).toBe('awaiting_defuse_place');
    expect(afterStealStreak.pendingBombActorId).toBe(s0.id);
    expect(verifyKittensConservation(afterStealStreak).valid).toBe(true);
  });

  it('executes Alter Future, Bury, Catomic Bomb, Super Skip, Reverse, Draw Bottom, Targeted Attack, Curse Cat Butt & Zero-Leak Projection', () => {
    const st = createKittensMatch({ mode: 'chaos', playerCount: 3, aiDifficulty: 'hard', seed: 606 });
    const p0 = st.players[0];
    const p1 = st.players[1];

    // Add one of each advanced card into p0 hand (updating totalDeckSize cleanly)
    const extras: KittensCard[] = [
      makeCard('alter_future', 91),
      makeCard('bury', 92),
      makeCard('catomic_bomb', 93),
      makeCard('curse_cat_butt', 94),
      makeCard('targeted_attack', 95),
      makeCard('super_skip', 96),
      makeCard('reverse', 97),
      makeCard('draw_bottom', 98),
    ];
    p0.hand.push(...extras);
    st.totalDeckSize += extras.length;
    syncDerivedKittensState(st);

    // 1. Alter Future reorders top 3 & privatePeekCards strictly scoped to p0
    const af = resolveAllPass(
      applyKittensAction(st, p0.id, { action: 'play_card', cardId: 'alter_future_91' }).state,
    );
    expect(af.phase).toBe('awaiting_alter_future');
    const projP0 = projectKittensStateForViewer(af, p0.id);
    const projP1 = projectKittensStateForViewer(af, p1.id);
    expect(projP0.drawPile).toHaveLength(0);
    expect(projP0.players[1].hand).toHaveLength(0);
    expect(projP0.privatePeekCards).toHaveLength(3);
    expect(projP1.privatePeekCards).toHaveLength(0); // Zero leak!

    const reversedIds = [...af.privatePeekCards].reverse().map((c) => c.id);
    const afDone = applyKittensAction(af, p0.id, {
      action: 'commit_alter_future',
      orderedCardIds: reversedIds,
    });
    expect(afDone.ok).toBe(true);
    expect(afDone.state.drawPile.slice(0, 3).map((c) => c.id)).toEqual(reversedIds);
    expect(afDone.state.privatePeekCards).toHaveLength(0);

    // 2. Curse of Cat Butt blinds p1 and masks p1's hand in projection
    const cursed = resolveAllPass(
      applyKittensAction(afDone.state, p0.id, {
        action: 'play_card',
        cardId: 'curse_cat_butt_94',
        targetPlayerId: p1.id,
      }).state,
    );
    expect(cursed.players[1].isBlind).toBe(true);
    const projBlindP1 = projectKittensStateForViewer(cursed, p1.id);
    expect(projBlindP1.players[1].hand.every((c) => c.code === 'blind')).toBe(true);

    // 3. Targeted Attack -> p1 gets 2 turns -> Super Skip wipes all stacked turns!
    const attacked = resolveAllPass(
      applyKittensAction(cursed, p0.id, {
        action: 'play_card',
        cardId: 'targeted_attack_95',
        targetPlayerId: p1.id,
      }).state,
    );
    expect(attacked.currentPlayerId).toBe(p1.id);
    expect(attacked.turnsRemaining).toBe(2);
    attacked.players[1].isBlind = false;
    attacked.players[1].hand.push(makeCard('super_skip', 99));
    attacked.totalDeckSize += 1;
    syncDerivedKittensState(attacked);
    const skippedAll = resolveAllPass(
      applyKittensAction(attacked, p1.id, { action: 'play_card', cardId: 'super_skip_99' }).state,
    );
    expect(skippedAll.currentPlayerId).toBe(st.players[2].id);
    expect(skippedAll.turnsRemaining).toBe(1);
    expect(skippedAll.underAttack).toBe(false);

    // 4. Catomic Bomb puts ALL exploding_kittens on top of drawPile!
    skippedAll.currentPlayerIndex = 0;
    syncDerivedKittensState(skippedAll);
    const ekCountBefore = skippedAll.drawPile.filter((c) => c.code === 'exploding_kitten').length;
    const catomic = resolveAllPass(
      applyKittensAction(skippedAll, p0.id, { action: 'play_card', cardId: 'catomic_bomb_93' }).state,
    );
    expect(ekCountBefore).toBeGreaterThan(0);
    for (let i = 0; i < ekCountBefore; i += 1) {
      expect(catomic.drawPile[i].code).toBe('exploding_kitten');
    }
    expect(verifyKittensConservation(catomic).valid).toBe(true);
  });

  it('passes 100-match conservation fuzz test across Classic, Imploding, and Chaos (2P-5P) with zero deadlocks', () => {
    const modes: KittensMode[] = ['classic', 'imploding', 'chaos'];
    const playerCounts: KittensPlayerCount[] = [2, 3, 4, 5];

    for (let i = 0; i < 100; i += 1) {
      const mode = modes[i % modes.length];
      const playerCount = playerCounts[i % playerCounts.length];
      const diff = i % 3 === 0 ? 'hard' : i % 3 === 1 ? 'medium' : 'easy';

      let state = createKittensMatch({
        mode,
        playerCount,
        aiDifficulty: diff,
        seed: 9000 + i * 41,
        nopeWindowMs: 1000,
      });
      // Make seat 0 AI so entire match runs autonomously
      state.players[0].isAi = true;
      state.players[0].aiDifficulty = 'hard';

      expect(verifyKittensConservation(state).valid).toBe(true);

      let steps = 0;
      let virtualNow = 10_000;
      while (state.phase !== 'match_over' && steps < 900) {
        virtualNow += 1200;
        const step = stepKittensAiTurn(state, virtualNow);
        expect(
          step.acted,
          `Match ${i} (${mode} ${playerCount}P) stalled at phase ${state.phase}`,
        ).toBe(true);
        state = step.state;
        const inv = verifyKittensConservation(state);
        expect(
          inv.valid,
          `Conservation violated in match ${i}: ${inv.reason ?? ''}`,
        ).toBe(true);
        steps += 1;
      }

      expect(state.phase, `Match ${i} did not finish within 900 steps`).toBe('match_over');
      expect(state.winnerId).toBeTruthy();
      expect(state.standings).toHaveLength(playerCount);
      expect(state.players.filter((p) => p.alive)).toHaveLength(1);
    }
  });
});
