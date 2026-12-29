import { NavIcon } from '../../components/NavIcons';
import type {
  IAboutTeamMember,
  ISanitizedPublicCv,
  TeamMemberKey,
} from '../../data/aboutTeam';
import { getAuthorInitials, type TranslateFn } from '../../utils/time';

export interface AboutTeamSectionProps {
  t: TranslateFn;
  isDark: boolean;
  primaryIconColor: string;
  teamMembers: readonly IAboutTeamMember[];
  hydratedCvs: Partial<Record<TeamMemberKey, ISanitizedPublicCv>>;
  failedAvatars: Record<string, boolean>;
  dmPendingUser: string | null;
  dmError: string | null;
  onAvatarError: (memberKey: TeamMemberKey) => void;
  onDmMember: (username: string) => void;
  onOpenExternalUrl: (url: string) => void;
}

export function AboutTeamSection({
  t,
  isDark,
  primaryIconColor,
  teamMembers,
  hydratedCvs,
  failedAvatars,
  dmPendingUser,
  dmError,
  onAvatarError,
  onDmMember,
  onOpenExternalUrl,
}: AboutTeamSectionProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <view className="about-section">
      <view className="about-section-heading">
        <text className="about-card-title">{t('pages.about.teamTitle')}</text>
        <text className="muted-text">{t('pages.about.teamSubtitle')}</text>
      </view>

      {!!dmError && (
        <view className="status-banner status-banner--error">
          <text className="status-banner-text status-banner-text--error">{dmError}</text>
        </view>
      )}

      <view className="about-team-list">
        {teamMembers.map((member) => {
          const hydrated = hydratedCvs[member.key];
          const avatarUrl = hydrated?.avatarUrl ?? null;
          const avatarFailed = Boolean(failedAvatars[member.key]);
          const initials = getAuthorInitials(member.fullName, member.username);
          const memberAccent = isDark ? member.accentHexDark : member.accentHexLight;
          const isDmBusy = dmPendingUser === member.username;

          return (
            <view key={member.key} className="card-surface about-member-card">
              <view className="about-member-top">
                {avatarUrl && !avatarFailed ? (
                  <image
                    className="about-member-avatar"
                    src={avatarUrl}
                    mode="aspectFill"
                    binderror={() => {
                      'background only';
                      onAvatarError(member.key);
                    }}
                  />
                ) : (
                  <view
                    className="about-member-avatar about-member-avatar--fallback"
                    style={{ backgroundColor: member.accentHexLight }}
                  >
                    <text className="about-member-avatar-text">{initials}</text>
                  </view>
                )}

                <view className="about-member-identity">
                  <text className="about-member-name" text-maxline="1">
                    {member.fullName}
                  </text>
                  <text className="about-member-handle" text-maxline="1">
                    {`@${member.username}`}
                  </text>
                </view>
              </view>

              <view className="about-member-role-pill">
                <text
                  className="about-member-role-text"
                  style={{ color: memberAccent }}
                  text-maxline="1"
                >
                  {member.roleBadge}
                </text>
              </view>

              <text className="about-member-focus">{member.codeAndCafeFocus}</text>

              <view className="about-member-skills">
                {member.skills.map((skill) => (
                  <view key={`${member.key}-${skill}`} className="about-skill-chip">
                    <text className="about-skill-chip-text" text-maxline="1">
                      {skill}
                    </text>
                  </view>
                ))}
              </view>

              <view className="about-member-actions">
                <view
                  className={
                    isDmBusy
                      ? 'about-member-btn about-member-btn--dm btn-primary--disabled'
                      : 'about-member-btn about-member-btn--dm'
                  }
                  accessibility-element
                  accessibility-label={`${t('pages.about.dmMember')} ${member.fullName}`}
                  bindtap={() => {
                    'background only';
                    onDmMember(member.username);
                  }}
                >
                  <NavIcon name="chat" size={16} color={primaryIconColor} />
                  <text className="about-member-btn-text about-member-btn-text--accent">
                    {t('pages.about.dmMember')}
                  </text>
                </view>

                <view
                  className="about-member-btn about-member-btn--cv"
                  accessibility-element
                  accessibility-label={`${t('pages.about.viewMemberCv')} ${member.fullName}`}
                  bindtap={() => {
                    'background only';
                    onOpenExternalUrl(member.cvUrl);
                  }}
                >
                  <NavIcon name="external-link" size={16} color={primaryIconColor} />
                  <text className="about-member-btn-text">
                    {t('pages.about.viewMemberCv')}
                  </text>
                </view>
              </view>
            </view>
          );
        })}
      </view>
    </view>
  );
}
