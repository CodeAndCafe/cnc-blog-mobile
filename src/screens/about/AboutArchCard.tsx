import type {
  IAboutArchitectureLayer,
  IAboutTeamMember,
  StackLayerId,
} from '../../data/aboutTeam';
import type { TranslateFn } from '../../utils/time';

export interface AboutArchCardProps {
  t: TranslateFn;
  isDark: boolean;
  archLayers: readonly IAboutArchitectureLayer[];
  selectedLayer: IAboutArchitectureLayer | undefined;
  teamMembers: readonly IAboutTeamMember[];
  onSelectLayer: (layerId: StackLayerId) => void;
}

export function AboutArchCard({
  t,
  isDark,
  archLayers,
  selectedLayer,
  teamMembers,
  onSelectLayer,
}: AboutArchCardProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <view className="card-surface about-arch-card">
      <view className="about-section-heading">
        <text className="about-card-title">{t('pages.about.archTitle')}</text>
        <text className="muted-text">{t('pages.about.archSubtitle')}</text>
      </view>

      <view className="about-arch-selector">
        {archLayers.map((layer) => {
          const active = selectedLayer?.id === layer.id;
          return (
            <view
              key={layer.id}
              className={
                active
                  ? 'about-arch-chip about-arch-tab about-arch-chip--active'
                  : 'about-arch-chip about-arch-tab'
              }
              accessibility-element
              accessibility-label={`${layer.code} ${layer.title}`}
              bindtap={() => {
                'background only';
                onSelectLayer(layer.id);
              }}
            >
              <text
                className={
                  active
                    ? 'about-arch-chip-text about-arch-chip-text--active'
                    : 'about-arch-chip-text'
                }
              >
                {layer.code}
              </text>
            </view>
          );
        })}
      </view>

      {selectedLayer && (
        <view className="about-arch-detail">
          <view className="about-arch-detail-header">
            <view className="about-arch-code-badge">
              <text className="about-arch-code-badge-text">{selectedLayer.code}</text>
            </view>
            <text className="about-arch-layer-title">{selectedLayer.title}</text>
          </view>

          <text className="about-arch-layer-sub">{selectedLayer.subtitle}</text>

          <view className="about-arch-protocol-pill">
            <text className="about-arch-protocol-text">{selectedLayer.protocol}</text>
          </view>

          <view className="about-stack-badges">
            {selectedLayer.stackTags.map((tag) => (
              <view key={`${selectedLayer.id}-${tag}`} className="about-stack-badge">
                <text className="about-stack-badge-text" text-maxline="1">
                  {tag}
                </text>
              </view>
            ))}
          </view>

          <text className="about-arch-decision">{selectedLayer.decision}</text>

          <view className="about-arch-owners">
            {selectedLayer.contributors.map((ownerKey) => {
              const owner = teamMembers.find((m) => m.key === ownerKey);
              if (!owner) {
                return null;
              }
              const ownerAccent = isDark ? owner.accentHexDark : owner.accentHexLight;
              return (
                <view
                  key={`${selectedLayer.id}-${owner.key}`}
                  className="about-arch-owner-pill"
                >
                  <view
                    className="about-arch-owner-dot"
                    style={{ backgroundColor: ownerAccent }}
                  />
                  <text className="about-arch-owner-text">{owner.shortName}</text>
                </view>
              );
            })}
          </view>
        </view>
      )}
    </view>
  );
}
