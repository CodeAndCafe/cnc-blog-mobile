import type { CSSProperties } from 'react';
import type { LocaleCode } from '../../shell/shellTypes';
import {
  getKittensCardArtUrl,
  getKittensCardBackUrl,
  KITTENS_CARD_CATALOG,
} from './kittensDecks';
import { getKittensCardName } from './kittensStrings';
import type { KittensCard, KittensCardCode, KittensMode } from './kittensTypes';

export interface KittensCardFaceProps {
  card?: KittensCard;
  faceDown?: boolean;
  mode?: KittensMode;
  locale?: LocaleCode | string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  playable?: boolean;
  selected?: boolean;
  dimmed?: boolean;
  disabled?: boolean;
  style?: CSSProperties;
  className?: string;
  testId?: string;
  onClick?: () => void;
}

function getToneClass(code: KittensCardCode): string {
  switch (code) {
    case 'exploding_kitten':
      return 'ek-card--tone-bomb';
    case 'imploding_kitten':
      return 'ek-card--tone-imploding';
    case 'defuse':
      return 'ek-card--tone-defuse';
    case 'nope':
      return 'ek-card--tone-nope';
    case 'attack':
    case 'targeted_attack':
    case 'catomic_bomb':
      return 'ek-card--tone-attack';
    case 'see_future':
    case 'alter_future':
      return 'ek-card--tone-future';
    case 'skip':
    case 'super_skip':
    case 'reverse':
    case 'draw_bottom':
      return 'ek-card--tone-escape';
    case 'favor':
    case 'shuffle':
    case 'swap_top_bottom':
    case 'bury':
    case 'curse_cat_butt':
      return 'ek-card--tone-trick';
    case 'streaking_kitten':
      return 'ek-card--tone-passive';
    case 'feral_cat':
      return 'ek-card--tone-feral';
    case 'blind':
      return 'ek-card--tone-blind';
    default:
      return 'ek-card--tone-cat';
  }
}

export function KittensCardFace({
  card,
  faceDown = false,
  mode = 'classic',
  locale = 'vi',
  size = 'md',
  playable = false,
  selected = false,
  dimmed = false,
  disabled = false,
  style,
  className = '',
  testId,
  onClick,
}: KittensCardFaceProps) {
  const isBlindCard = card?.code === 'blind';

  if (faceDown || !card || isBlindCard) {
    const backUrl = getKittensCardBackUrl(mode);
    const cls = [
      'ek-card',
      `ek-card--${size}`,
      'ek-card--back',
      isBlindCard ? 'ek-card--blind-slot' : '',
      playable ? 'ek-card--playable' : '',
      selected ? 'ek-card--selected' : '',
      className,
    ]
      .filter(Boolean)
      .join(' ');

    const body = (
      <>
        <img src={backUrl} alt="Kittens card back" className="ek-card-back-img" draggable={false} />
        {isBlindCard && (
          <span className="ek-card-blind-seal" aria-hidden="true">
            <span>🙈</span>
            <strong>?</strong>
          </span>
        )}
      </>
    );

    if (onClick) {
      return (
        <button
          type="button"
          className={cls}
          style={style}
          disabled={disabled}
          onClick={onClick}
          data-card-id={card?.id}
          data-testid={testId}
        >
          {body}
        </button>
      );
    }
    return (
      <div className={cls} style={style} data-card-id={card?.id} data-testid={testId}>
        {body}
      </div>
    );
  }

  const meta = KITTENS_CARD_CATALOG[card.code];
  const artUrl = getKittensCardArtUrl(card.code);
  const label = getKittensCardName(card.code, locale);
  const toneCls = getToneClass(card.code);
  const stateClasses = [
    'ek-card',
    `ek-card--${size}`,
    toneCls,
    playable ? 'ek-card--playable' : '',
    selected ? 'ek-card--selected' : '',
    dimmed ? 'ek-card--dimmed' : '',
    card.code === 'imploding_kitten' && card.faceUp ? 'ek-card--faceup-danger' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const inner = (
    <>
      <span className="ek-card-rim" aria-hidden="true" />
      <span className="ek-card-top-bar">
        <span className="ek-card-badge">{meta?.badge ?? 'CARD'}</span>
        <span className="ek-card-mini-glyph" aria-hidden="true">
          {meta?.glyph ?? '🐱'}
        </span>
      </span>

      <span className="ek-card-art-frame">
        {artUrl ? (
          <img
            src={artUrl}
            alt={label}
            className="ek-card-art-img"
            draggable={false}
          />
        ) : (
          <span className="ek-card-glyph-hero" aria-hidden="true">
            {meta?.glyph ?? '🐱'}
          </span>
        )}
      </span>

      <span className="ek-card-title">{label}</span>

      {selected && (
        <span className="ek-card-selected-check" aria-hidden="true">
          ✓
        </span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={stateClasses}
        style={style}
        disabled={disabled}
        onClick={onClick}
        aria-label={label}
        data-card-id={card.id}
        data-card-code={card.code}
        data-playable={playable ? 'true' : 'false'}
        data-selected={selected ? 'true' : 'false'}
        data-testid={testId}
      >
        {inner}
      </button>
    );
  }

  return (
    <div
      className={stateClasses}
      style={style}
      data-card-id={card.id}
      data-card-code={card.code}
      data-testid={testId}
    >
      {inner}
    </div>
  );
}
