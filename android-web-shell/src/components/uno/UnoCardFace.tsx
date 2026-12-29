import type { CSSProperties } from 'react';
import { getUnoCardBackUrl, getUnoEmblemUrl } from './unoDecks';
import type { UnoCard, UnoCardCode, UnoMode } from './unoTypes';

export interface UnoCardFaceProps {
  card?: UnoCard;
  faceDown?: boolean;
  mode?: UnoMode;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  playable?: boolean;
  jumpIn?: boolean;
  selected?: boolean;
  dimmed?: boolean;
  disabled?: boolean;
  jumpInLabel?: string;
  style?: CSSProperties;
  className?: string;
  testId?: string;
  onClick?: () => void;
}

function getCornerLabel(code: UnoCardCode): string {
  switch (code) {
    case 'SKIP':
      return '⊘';
    case 'REV':
      return '⇄';
    case 'D2':
      return '+2';
    case 'SKIPEVERYONE':
      return '⊘⊘';
    case 'DISCARDALL':
      return 'ALL';
    case 'WILD':
      return 'W';
    case 'WD4':
      return '+4';
    case 'WRD4':
      return '⇄+4';
    case 'WD6':
      return '+6';
    case 'WD10':
      return '+10';
    default:
      return code;
  }
}

function renderCenterArt(card: UnoCard) {
  switch (card.code) {
    case 'WILD':
      return (
        <img
          src={getUnoEmblemUrl('wildPrism')}
          alt="Wild"
          className="uno-card-emblem"
          draggable={false}
        />
      );
    case 'WRD4':
      return (
        <div className="uno-card-emblem-stack">
          <img
            src={getUnoEmblemUrl('reverseDrawShield')}
            alt="Wild Reverse +4"
            className="uno-card-emblem"
            draggable={false}
          />
          <span className="uno-card-emblem-tag">⇄+4</span>
        </div>
      );
    case 'WD6':
    case 'WD10':
      return (
        <div className="uno-card-emblem-stack">
          <img
            src={getUnoEmblemUrl('noMercySkull')}
            alt={card.code === 'WD10' ? 'Wild +10' : 'Wild +6'}
            className="uno-card-emblem"
            draggable={false}
          />
          <span className="uno-card-emblem-tag">{card.code === 'WD10' ? '+10' : '+6'}</span>
        </div>
      );
    case 'DISCARDALL':
      return (
        <div className="uno-card-emblem-stack">
          <img
            src={getUnoEmblemUrl('chaosVortex')}
            alt="Discard All"
            className="uno-card-emblem"
            draggable={false}
          />
          <span className="uno-card-emblem-tag">ALL</span>
        </div>
      );
    case 'SKIPEVERYONE':
      return (
        <div className="uno-card-emblem-stack">
          <img
            src={getUnoEmblemUrl('skipEveryoneBolt')}
            alt="Skip Everyone"
            className="uno-card-emblem"
            draggable={false}
          />
        </div>
      );
    case 'WD4':
      return (
        <div className="uno-card-wd4-fan" aria-hidden="true">
          <span className="uno-wd4-chip uno-wd4-chip--r" />
          <span className="uno-wd4-chip uno-wd4-chip--y" />
          <span className="uno-wd4-chip uno-wd4-chip--g" />
          <span className="uno-wd4-chip uno-wd4-chip--b" />
          <span className="uno-card-wd4-text">+4</span>
        </div>
      );
    case 'D2':
      return (
        <div className="uno-card-d2-graphic" aria-hidden="true">
          <span className="uno-d2-mini uno-d2-mini--back" />
          <span className="uno-d2-mini uno-d2-mini--front">+2</span>
        </div>
      );
    case 'SKIP':
      return (
        <svg className="uno-card-svg-icon" viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="13" fill="none" stroke="currentColor" strokeWidth="4.2" />
          <line x1="10.5" y1="29.5" x2="29.5" y2="10.5" stroke="currentColor" strokeWidth="4.2" strokeLinecap="round" />
        </svg>
      );
    case 'REV':
      return (
        <svg className="uno-card-svg-icon" viewBox="0 0 40 40" aria-hidden="true">
          <path
            d="M11 16h16l-4.5-4.5M29 24H13l4.5 4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="3.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    default: {
      const needsUnderline = card.code === '6' || card.code === '9';
      return (
        <span
          className={`uno-card-digit${needsUnderline ? ' uno-card-digit--underlined' : ''}`}
        >
          {card.code}
        </span>
      );
    }
  }
}

export function UnoCardFace({
  card,
  faceDown = false,
  mode = 'classic',
  size = 'md',
  playable = false,
  jumpIn = false,
  selected = false,
  dimmed = false,
  disabled = false,
  jumpInLabel = 'JUMP!',
  style,
  className = '',
  testId,
  onClick,
}: UnoCardFaceProps) {
  const interactive = Boolean(onClick) && !disabled;

  if (faceDown || !card) {
    const backUrl = getUnoCardBackUrl(mode);
    const cls = `uno-card uno-card--${size} uno-card--back${className ? ` ${className}` : ''}`;
    if (interactive) {
      return (
        <button
          type="button"
          className={cls}
          style={style}
          onClick={onClick}
          data-testid={testId}
        >
          <img src={backUrl} alt="UNO card back" className="uno-card-back-img" draggable={false} />
        </button>
      );
    }
    return (
      <div className={cls} style={style} data-testid={testId}>
        <img src={backUrl} alt="UNO card back" className="uno-card-back-img" draggable={false} />
      </div>
    );
  }

  const corner = getCornerLabel(card.code);
  const colorClass = `uno-card--color-${card.color.toLowerCase()}`;
  const stateClasses = [
    'uno-card',
    `uno-card--${size}`,
    colorClass,
    playable ? 'uno-card--playable' : '',
    jumpIn ? 'uno-card--jumpin' : '',
    selected ? 'uno-card--selected' : '',
    dimmed ? 'uno-card--dimmed' : '',
    card.drawPenalty >= 6 ? 'uno-card--heavy' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const inner = (
    <>
      <span className="uno-card-rim" aria-hidden="true" />
      <span className="uno-card-oval" aria-hidden="true" />
      <span className="uno-card-corner uno-card-corner--tl">{corner}</span>
      <span className="uno-card-center">{renderCenterArt(card)}</span>
      <span className="uno-card-corner uno-card-corner--br">{corner}</span>
      {jumpIn && <span className="uno-card-jump-pill">{jumpInLabel}</span>}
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
        aria-label={`${card.color} ${card.code}`}
        data-card-id={card.id}
        data-playable={playable ? 'true' : 'false'}
        data-testid={testId}
      >
        {inner}
      </button>
    );
  }

  return (
    <div className={stateClasses} style={style} data-card-id={card.id} data-testid={testId}>
      {inner}
    </div>
  );
}
