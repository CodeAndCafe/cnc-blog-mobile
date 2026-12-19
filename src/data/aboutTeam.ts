import { resolveMediaUrl } from '../api/client';
import type {
  IPublicCvBlock,
  IPublicCvResponse,
  LanguageCode,
} from '../types/models';

export const CODE_AND_CAFE_WEB_URL = 'https://codeandcafe.com';

export type TeamMemberKey = 'phuoc' | 'nguyen' | 'hieu';

export type StackLayerId =
  | 'clients'
  | 'realtime'
  | 'rust-core'
  | 'security'
  | 'data-runtime';

export const TEAM_USERNAMES: Record<TeamMemberKey, string> = {
  phuoc: 'thanhphuocho11',
  nguyen: 'nguyen123mitu',
  hieu: 'minhhieudn98',
};

export const TEAM_MEMBER_ORDER: readonly TeamMemberKey[] = [
  'phuoc',
  'nguyen',
  'hieu',
] as const;

export const MEMBER_ACCENTS: Record<TeamMemberKey, { light: string; dark: string }> = {
  phuoc: { light: '#6941c6', dark: '#b692f6' },
  nguyen: { light: '#026aa2', dark: '#38bdf8' },
  hieu: { light: '#b82d08', dark: '#fb923c' },
};

export interface IAboutTeamMember {
  key: TeamMemberKey;
  username: string;
  fullName: string;
  shortName: string;
  accentHexLight: string;
  accentHexDark: string;
  roleBadge: string;
  roleTitle: string;
  summary: string;
  codeAndCafeFocus: string;
  skills: string[];
  cvUrl: string;
}

export interface IAboutArchitectureLayer {
  id: StackLayerId;
  index: number;
  code: 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
  title: string;
  subtitle: string;
  protocol: string;
  stackTags: string[];
  decision: string;
  contributors: TeamMemberKey[];
  liveUrl: string;
}

export interface ISanitizedPublicCv {
  username: string;
  fullName: string;
  headline: string;
  avatarUrl: string | null;
  skills: string[];
  cvUrl: string;
  hasPublicCv: boolean;
}

export function getAboutMemberCvUrl(username: string): string {
  const clean = username.trim().replace(/^@+/, '');
  return `${CODE_AND_CAFE_WEB_URL}/${encodeURIComponent(clean)}`;
}

/* ============================================================================
 * Public CV Sanitization (strict PII stripping: no email, phone, address, docs)
 * ========================================================================== */

const STARTER_COPY_SIGNATURES = [
  'khởi tạo tự động từ tài khoản cnc blog',
  'mở cv studio để tự do sáng chế',
  'builder, writer & creator on cnc blog',
];

const INLINE_EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const INLINE_MAILTO_RE = /mailto:[^\s)]+/gi;
const INLINE_TEL_RE = /tel:[^\s)]+/gi;
const INLINE_PHONE_RE =
  /(?:\(\+?\d{1,4}\)|\+\d{1,3}|(?<!\d)0\d{1,2})[\s.-]?\d{2,4}[\s.-]?\d{3}[\s.-]?\d{3,4}\b/g;

function stripPersonalContacts(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') {
    return '';
  }
  return raw
    .replace(INLINE_MAILTO_RE, '')
    .replace(INLINE_TEL_RE, '')
    .replace(INLINE_EMAIL_RE, '')
    .replace(INLINE_PHONE_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function looksLikeStarterCopy(text?: string | null): boolean {
  if (!text) {
    return true;
  }
  const normalized = text.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return STARTER_COPY_SIGNATURES.some((sig) => normalized.includes(sig));
}

function isSafeMemberAvatarUrl(raw?: string | null): string | null {
  const resolved = resolveMediaUrl(raw);
  if (!resolved) {
    return null;
  }
  if (/^https?:\/\//i.test(resolved)) {
    try {
      const parsed = new URL(resolved);
      const host = parsed.hostname.toLowerCase();
      if (host === 'dicebear.com' || host.endsWith('.dicebear.com')) {
        return null;
      }
    } catch {
      return null;
    }
  }
  return resolved;
}

interface RawSkillGroup {
  items?: Array<{ name?: unknown; tier?: unknown }>;
}

function extractSafeSkillNames(blocks: IPublicCvBlock[]): string[] {
  const buckets: string[][] = [];

  for (const block of blocks) {
    if (!block?.visible || !block.data || typeof block.data !== 'object') {
      continue;
    }
    const groups = (block.data as { groups?: unknown }).groups;
    if (!Array.isArray(groups)) {
      continue;
    }

    if (block.type === 'tech_stack') {
      for (const rawGroup of groups) {
        const group = rawGroup as RawSkillGroup;
        if (!Array.isArray(group?.items)) {
          continue;
        }
        const ordered = [...group.items].sort((a, b) => {
          const rank = (tier: unknown) =>
            tier === 'core' ? 0 : tier === 'proficient' ? 1 : 2;
          return rank(a?.tier) - rank(b?.tier);
        });
        const names = ordered
          .map((item) =>
            typeof item?.name === 'string' ? stripPersonalContacts(item.name) : '',
          )
          .filter(Boolean);
        if (names.length > 0) {
          buckets.push(names);
        }
      }
    } else if (block.type === 'skills') {
      for (const rawGroup of groups) {
        const group = rawGroup as RawSkillGroup;
        if (!Array.isArray(group?.items)) {
          continue;
        }
        const names = group.items
          .map((item) =>
            typeof item?.name === 'string' ? stripPersonalContacts(item.name) : '',
          )
          .filter(Boolean);
        if (names.length > 0) {
          buckets.push(names);
        }
      }
    }
  }

  const uniqueSkills = new Set<string>();
  const maxDepth = buckets.reduce((max, arr) => Math.max(max, arr.length), 0);
  for (let depth = 0; depth < maxDepth && uniqueSkills.size < 10; depth += 1) {
    for (const bucket of buckets) {
      const candidate = bucket[depth];
      if (candidate) {
        uniqueSkills.add(candidate);
        if (uniqueSkills.size >= 10) {
          break;
        }
      }
    }
  }

  return Array.from(uniqueSkills);
}

/**
 * Sanitize a public CV envelope from `GET /api/cv/{username}`.
 * Strictly strips email, phone, street address, downloadable files, and employer blocks.
 */
export function sanitizePublicCv(raw: IPublicCvResponse | null): ISanitizedPublicCv | null {
  if (!raw || typeof raw !== 'object' || !raw.user || !raw.cv || typeof raw.cv !== 'object') {
    return null;
  }
  if (raw.cv.isPublished === false) {
    return null;
  }

  const resolvedUsername =
    typeof raw.user.username === 'string' ? raw.user.username.trim().replace(/^@+/, '') : '';
  if (!resolvedUsername) {
    return null;
  }

  const isCustomized = Boolean(raw.isCustomized);
  const blocks = Array.isArray(raw.cv.blocks)
    ? raw.cv.blocks.filter((b) => Boolean(b?.visible))
    : [];

  const rawHeadline = stripPersonalContacts(raw.cv.headline);
  const resolvedName =
    stripPersonalContacts(raw.cv.fullName) ||
    stripPersonalContacts(raw.user.fullName) ||
    resolvedUsername;

  return {
    username: resolvedUsername,
    fullName: resolvedName,
    headline: isCustomized && !looksLikeStarterCopy(rawHeadline) ? rawHeadline : '',
    avatarUrl: isSafeMemberAvatarUrl(raw.cv.avatarUrl || raw.user.avatarImageUrl),
    skills: isCustomized ? extractSafeSkillNames(blocks) : [],
    cvUrl: getAboutMemberCvUrl(resolvedUsername),
    hasPublicCv: true,
  };
}

/* ============================================================================
 * Canonical Equal 3-Engineer Team Data (Synced with Web team-data.ts)
 * ========================================================================== */

export const ABOUT_TEAM_MEMBERS: Record<LanguageCode, readonly IAboutTeamMember[]> = {
  vi: [
    {
      key: 'phuoc',
      username: TEAM_USERNAMES.phuoc,
      fullName: 'Hồ Thanh Phước',
      shortName: 'Phước',
      accentHexLight: MEMBER_ACCENTS.phuoc.light,
      accentHexDark: MEMBER_ACCENTS.phuoc.dark,
      roleBadge: 'UI/UX & Frontend chính',
      roleTitle: 'Thiết kế giao diện & Frontend',
      summary:
        'Phụ trách hệ thống giao diện, chuyển động và bố cục đáp ứng trên web lẫn app Android Code & Cafe. Tập trung vào khả năng đọc rõ, độ tương phản và thao tác gọn trên màn hình nhỏ.',
      codeAndCafeFocus:
        'Thiết kế hệ thống component 14 theme sáng/tối cho blog, CV Studio và Messenger trên TanStack Start (Tailwind CSS 3) lẫn ReactLynx.',
      skills: [
        'UI/UX',
        'Design System',
        'TanStack Start',
        'React 18',
        'TypeScript',
        'Tailwind CSS',
        'ReactLynx',
      ],
      cvUrl: getAboutMemberCvUrl(TEAM_USERNAMES.phuoc),
    },
    {
      key: 'nguyen',
      username: TEAM_USERNAMES.nguyen,
      fullName: 'Nguyễn Đắc Khôi Nguyên',
      shortName: 'Nguyên',
      accentHexLight: MEMBER_ACCENTS.nguyen.light,
      accentHexDark: MEMBER_ACCENTS.nguyen.dark,
      roleBadge: 'Core / Backend & Systems chính',
      roleTitle: 'Hệ thống lõi & Backend',
      summary:
        'Xây dựng tầng lõi Go 1.26, PostgreSQL 18 (UUID v7), Valkey 9 và kênh đẩy tin realtime SSE cho Code & Cafe. Chú trọng độ trễ thấp, fail-open và an toàn phiên đăng nhập.',
      codeAndCafeFocus:
        'Phát triển API Go 1.26, pool pgx/v5, chiến lược cache Valkey 9, Pub/Sub SSE Messenger và luồng Rauthy OIDC PKCE.',
      skills: [
        'Go',
        'PostgreSQL 18',
        'Valkey 9',
        'SSE',
        'OIDC Security',
        'Rust',
      ],
      cvUrl: getAboutMemberCvUrl(TEAM_USERNAMES.nguyen),
    },
    {
      key: 'hieu',
      username: TEAM_USERNAMES.hieu,
      fullName: 'Lương Minh Hiếu',
      shortName: 'Hiếu',
      accentHexLight: MEMBER_ACCENTS.hieu.light,
      accentHexDark: MEMBER_ACCENTS.hieu.dark,
      roleBadge: 'Full-Stack & Tech Lead',
      roleTitle: 'Full-Stack & điều phối kỹ thuật',
      summary:
        'Nối mảng web TanStack Start, app Android ReactLynx/Kotlin và Go 1.26 API thành luồng chạy thống nhất, phụ trách LiveKit, SeaweedFS S3, Coolify CI/CD và tiến độ bàn giao.',
      codeAndCafeFocus:
        'Kết nối full-stack cho mục phỏng vấn, CV Studio, gọi video LiveKit, SeaweedFS S3, Coolify và phát hành web lẫn APK Android.',
      skills: [
        'TypeScript',
        'TanStack Start',
        'Go',
        'ReactLynx',
        'Docker',
        'Coolify',
      ],
      cvUrl: getAboutMemberCvUrl(TEAM_USERNAMES.hieu),
    },
  ],
  en: [
    {
      key: 'phuoc',
      username: TEAM_USERNAMES.phuoc,
      fullName: 'Ho Thanh Phuoc',
      shortName: 'Phuoc',
      accentHexLight: MEMBER_ACCENTS.phuoc.light,
      accentHexDark: MEMBER_ACCENTS.phuoc.dark,
      roleBadge: 'UI/UX & Frontend Lead',
      roleTitle: 'UI/UX & Frontend Engineer',
      summary:
        'Owns the design system, motion language, and responsive layouts across Code & Cafe web and Android screens. Focuses on typography, contrast, and clean mobile ergonomics.',
      codeAndCafeFocus:
        '14 light/dark theme system and components for the blog, CV Studio, and Messenger on TanStack Start (Tailwind CSS 3) and ReactLynx.',
      skills: [
        'UI/UX',
        'Design System',
        'TanStack Start',
        'React 18',
        'TypeScript',
        'Tailwind CSS',
        'ReactLynx',
      ],
      cvUrl: getAboutMemberCvUrl(TEAM_USERNAMES.phuoc),
    },
    {
      key: 'nguyen',
      username: TEAM_USERNAMES.nguyen,
      fullName: 'Nguyen Dac Khoi Nguyen',
      shortName: 'Nguyen',
      accentHexLight: MEMBER_ACCENTS.nguyen.light,
      accentHexDark: MEMBER_ACCENTS.nguyen.dark,
      roleBadge: 'Core / Backend & Systems Lead',
      roleTitle: 'Core & Backend Systems Engineer',
      summary:
        'Builds the Go 1.26 backend, PostgreSQL 18 (UUID v7), Valkey 9 caching, and SSE realtime hub powering Code & Cafe. Focuses on low latency, fail-open reliability, and session security.',
      codeAndCafeFocus:
        'Go 1.26 APIs, pgx/v5 pooling, Valkey 9 caching strategies, Messenger SSE fan-out, and Rauthy OIDC PKCE security.',
      skills: [
        'Go',
        'PostgreSQL 18',
        'Valkey 9',
        'SSE',
        'OIDC Security',
        'Rust',
      ],
      cvUrl: getAboutMemberCvUrl(TEAM_USERNAMES.nguyen),
    },
    {
      key: 'hieu',
      username: TEAM_USERNAMES.hieu,
      fullName: 'Luong Minh Hieu',
      shortName: 'Hieu',
      accentHexLight: MEMBER_ACCENTS.hieu.light,
      accentHexDark: MEMBER_ACCENTS.hieu.dark,
      roleBadge: 'Full-Stack & Tech Lead',
      roleTitle: 'Full-Stack Engineer & Tech Lead',
      summary:
        'Connects TanStack Start web, ReactLynx/Kotlin Android, and Go 1.26 APIs into one shipping pipeline while handling LiveKit, SeaweedFS S3, and Coolify CI/CD.',
      codeAndCafeFocus:
        'Full-stack integration for Interviews, CV Studio, LiveKit HD video calls, SeaweedFS S3 storage, Coolify, and web/Android releases.',
      skills: [
        'TypeScript',
        'TanStack Start',
        'Go',
        'ReactLynx',
        'Docker',
        'Coolify',
      ],
      cvUrl: getAboutMemberCvUrl(TEAM_USERNAMES.hieu),
    },
  ],
  ja: [
    {
      key: 'phuoc',
      username: TEAM_USERNAMES.phuoc,
      fullName: 'Ho Thanh Phuoc',
      shortName: 'Phuoc',
      accentHexLight: MEMBER_ACCENTS.phuoc.light,
      accentHexDark: MEMBER_ACCENTS.phuoc.dark,
      roleBadge: 'UI/UX・フロントエンド主担当',
      roleTitle: 'UI/UX・フロントエンドエンジニア',
      summary:
        'Code & Cafe の Web と Android 全体でデザインシステム、モーション、レスポンシブ設計を担当。可読性、コントラスト、モバイル操作性を重視します。',
      codeAndCafeFocus:
        'TanStack Start（Tailwind CSS 3）と ReactLynx における 14 テーマ、ブログ、CV Studio、チャット画面の設計。',
      skills: [
        'UI/UX',
        'Design System',
        'TanStack Start',
        'React 18',
        'TypeScript',
        'Tailwind CSS',
        'ReactLynx',
      ],
      cvUrl: getAboutMemberCvUrl(TEAM_USERNAMES.phuoc),
    },
    {
      key: 'nguyen',
      username: TEAM_USERNAMES.nguyen,
      fullName: 'Nguyen Dac Khoi Nguyen',
      shortName: 'Nguyen',
      accentHexLight: MEMBER_ACCENTS.nguyen.light,
      accentHexDark: MEMBER_ACCENTS.nguyen.dark,
      roleBadge: 'コア・バックエンド主担当',
      roleTitle: 'コア・バックエンドシステムエンジニア',
      summary:
        'Go 1.26 バックエンド、PostgreSQL 18（UUID v7）、Valkey 9 キャッシュ、SSE リアルタイム基盤を担当。低遅延、fail-open 設計、認証保護に注力します。',
      codeAndCafeFocus:
        'Go 1.26 API、pgx/v5 プール、Valkey 9 キャッシュ設計、SSE メッセンジャー配信、Rauthy OIDC PKCE 実装。',
      skills: [
        'Go',
        'PostgreSQL 18',
        'Valkey 9',
        'SSE',
        'OIDC Security',
        'Rust',
      ],
      cvUrl: getAboutMemberCvUrl(TEAM_USERNAMES.nguyen),
    },
    {
      key: 'hieu',
      username: TEAM_USERNAMES.hieu,
      fullName: 'Luong Minh Hieu',
      shortName: 'Hieu',
      accentHexLight: MEMBER_ACCENTS.hieu.light,
      accentHexDark: MEMBER_ACCENTS.hieu.dark,
      roleBadge: 'フルスタック・テックリード',
      roleTitle: 'フルスタックエンジニア・テックリード',
      summary:
        'TanStack Start、ReactLynx/Kotlin Android、Go 1.26 API の結合と LiveKit・SeaweedFS S3・Coolify CI/CD・進行管理を担当します。',
      codeAndCafeFocus:
        '面接体験記や CV Studio の統合、LiveKit HD 通話、SeaweedFS S3、Coolify 運用、Web/Android リリース整備。',
      skills: [
        'TypeScript',
        'TanStack Start',
        'Go',
        'ReactLynx',
        'Docker',
        'Coolify',
      ],
      cvUrl: getAboutMemberCvUrl(TEAM_USERNAMES.hieu),
    },
  ],
};

/* ============================================================================
 * Code & Cafe 5-Layer Architecture (Synced with Web team-data.ts)
 * ========================================================================== */

export const ABOUT_ARCHITECTURE_LAYERS: Record<LanguageCode, readonly IAboutArchitectureLayer[]> = {
  vi: [
    {
      id: 'clients',
      index: 1,
      code: 'L1',
      title: 'Giao diện web & Android',
      subtitle:
        'TanStack Start SSR và App Android APK v1.2.2 (ReactLynx + Kotlin) đồng bộ 14 theme sáng/tối và 3 ngôn ngữ.',
      protocol: 'HTTPS · SSR · ReactLynx',
      stackTags: ['TanStack Start', 'React 18', 'Vite 8', 'Tailwind CSS 3', 'ReactLynx', 'Kotlin'],
      decision:
        'Cache HTML SSR ở Nitro cho /app và /about (5p fresh / 24h stale), còn bản Android gói offline ReactLynx kèm bong bóng chat Kotlin.',
      contributors: ['phuoc', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/app`,
    },
    {
      id: 'realtime',
      index: 2,
      code: 'L2',
      title: 'Realtime SSE & LiveKit Media',
      subtitle:
        'Messenger, đính kèm S3, sticker, thông báo và gọi Audio/Video HD đồng bộ qua SSE và LiveKit SFU.',
      protocol: 'HTTP/1.1 SSE · Valkey Pub/Sub · WebRTC',
      stackTags: ['Valkey Pub/Sub', 'EventSource SSE', 'LiveKit SFU v1.14', 'PresenceHub'],
      decision:
        'SSE đi qua Cloudflare lành để đẩy chat và trạng thái online, còn WebRTC gọi Video HD đi thẳng qua LiveKit SFU với khung hình Fit-to-frame.',
      contributors: ['nguyen', 'phuoc'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/messenger`,
    },
    {
      id: 'rust-core',
      index: 3,
      code: 'L3',
      title: 'API lõi Go 1.26',
      subtitle:
        'Binary Go 1.26 biên dịch tĩnh (CGO_ENABLED=0) gánh 6 nhóm route ServeMux và 10 package nghiệp vụ.',
      protocol: 'REST JSON · Go 1.26 · CGO_ENABLED=0',
      stackTags: ['Go 1.26', 'net/http ServeMux', '6 Route Groups', 'Lua Rate Limit'],
      decision:
        'Một binary Go thuần không CGO giúp kiểm soát giới hạn body từng nhóm route, dễ bảo trì và giữ RAM gọn nhẹ.',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/interviews`,
    },
    {
      id: 'security',
      index: 4,
      code: 'L4',
      title: 'CNC SSO & bảo mật',
      subtitle:
        'Đăng nhập Rauthy OIDC PKCE qua Valkey GETDEL, thu hồi JWT jti và lọc dữ liệu đầu vào.',
      protocol: 'OIDC PKCE · Valkey GETDEL · JWT jti',
      stackTags: ['Rauthy OIDC', 'PKCE S256', 'JWT jti', 'Cloudflare WAF', 'bcrypt'],
      decision:
        'Tách xác thực CNC SSO (không lưu mật khẩu SSO ở blog DB, dùng bcrypt cho tài khoản thường), xóa PKCE verifier 1 lần bằng GETDEL và thu hồi JWT tức thì theo jti.',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/cv-studio`,
    },
    {
      id: 'data-runtime',
      index: 5,
      code: 'L5',
      title: 'Dữ liệu, cache & vận hành',
      subtitle:
        'PostgreSQL 18 (14 bảng UUID v7), Valkey 9 Private, SeaweedFS S3 chạy gọn trong Coolify.',
      protocol: 'PostgreSQL 18 · Valkey 9 · SeaweedFS S3',
      stackTags: [
        'PostgreSQL 18',
        'UUID v7 / pgx',
        'Valkey 9',
        'SeaweedFS S3',
        'Coolify',
      ],
      decision:
        'Tách dữ liệu nguồn (PostgreSQL 18 UUID v7 + SeaweedFS S3) khỏi container và Valkey 9 fail-open (bài viết 7 ngày, CV vĩnh viễn TTL 0), deploy tự động qua Coolify và GHCR.',
      contributors: ['phuoc', 'nguyen', 'hieu'],
      liveUrl: CODE_AND_CAFE_WEB_URL,
    },
  ],
  en: [
    {
      id: 'clients',
      index: 1,
      code: 'L1',
      title: 'Web & Android Clients',
      subtitle:
        'TanStack Start SSR web app and Android APK v1.2.2 (ReactLynx + Kotlin) sharing 14 themes and 3 languages.',
      protocol: 'HTTPS · SSR · ReactLynx',
      stackTags: ['TanStack Start', 'React 18', 'Vite 8', 'Tailwind CSS 3', 'ReactLynx', 'Kotlin'],
      decision:
        'Nitro SSR HTML cache serves /app and /about fast (5m fresh / 24h stale), while Android bundles ReactLynx offline with Kotlin chat bubbles.',
      contributors: ['phuoc', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/app`,
    },
    {
      id: 'realtime',
      index: 2,
      code: 'L2',
      title: 'Realtime SSE & LiveKit Media',
      subtitle:
        'Messenger, S3 media, stickers, notifications, and HD Audio/Video calls stay synced over SSE and LiveKit SFU.',
      protocol: 'HTTP/1.1 SSE · Valkey Pub/Sub · WebRTC',
      stackTags: ['Valkey Pub/Sub', 'EventSource SSE', 'LiveKit SFU v1.14', 'PresenceHub'],
      decision:
        'SSE passes cleanly through Cloudflare for chat and presence, while WebRTC HD calls stream directly through LiveKit SFU with fit-to-frame framing.',
      contributors: ['nguyen', 'phuoc'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/messenger`,
    },
    {
      id: 'rust-core',
      index: 3,
      code: 'L3',
      title: 'Go 1.26 API Core',
      subtitle:
        'Single statically compiled pure-Go 1.26 binary (CGO_ENABLED=0) organizing 6 ServeMux route groups and 10 handlers.',
      protocol: 'REST JSON · Go 1.26 · CGO_ENABLED=0',
      stackTags: ['Go 1.26', 'net/http ServeMux', '6 Route Groups', 'Lua Rate Limit'],
      decision:
        'One CGO-free Go binary keeps per-route body limits and compression explicit while remaining simple to extend and light on RAM.',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/interviews`,
    },
    {
      id: 'security',
      index: 4,
      code: 'L4',
      title: 'CNC SSO & Security',
      subtitle:
        'Rauthy OIDC PKCE via single-use Valkey GETDEL, JWT jti revocation, parameterized SQL, and HTML sanitization.',
      protocol: 'OIDC PKCE · Valkey GETDEL · JWT jti',
      stackTags: ['Rauthy OIDC', 'PKCE S256', 'JWT jti', 'Cloudflare WAF', 'bcrypt'],
      decision:
        'CNC SSO keeps SSO passwords out of the blog DB (local accounts hash with bcrypt), verifies PKCE once with GETDEL, and revokes tokens by jti on logout.',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/cv-studio`,
    },
    {
      id: 'data-runtime',
      index: 5,
      code: 'L5',
      title: 'Data, Cache & Runtime Ops',
      subtitle:
        'PostgreSQL 18 (14 UUID v7 tables), Valkey 9 Private, and SeaweedFS S3 managed inside Coolify.',
      protocol: 'PostgreSQL 18 · Valkey 9 · SeaweedFS S3',
      stackTags: [
        'PostgreSQL 18',
        'UUID v7 / pgx',
        'Valkey 9',
        'SeaweedFS S3',
        'Coolify',
      ],
      decision:
        'Origin data (PostgreSQL 18 UUID v7 + SeaweedFS S3) stays separated from containers and fail-open Valkey 9 (posts 7d, public CVs permanent TTL 0), deployed via Coolify and GHCR.',
      contributors: ['phuoc', 'nguyen', 'hieu'],
      liveUrl: CODE_AND_CAFE_WEB_URL,
    },
  ],
  ja: [
    {
      id: 'clients',
      index: 1,
      code: 'L1',
      title: 'Web・Android クライアント',
      subtitle:
        'TanStack Start SSR と Android APK v1.2.2（ReactLynx + Kotlin）が14テーマ・3言語で動作します。',
      protocol: 'HTTPS · SSR · ReactLynx',
      stackTags: ['TanStack Start', 'React 18', 'Vite 8', 'Tailwind CSS 3', 'ReactLynx', 'Kotlin'],
      decision:
        'Nitro SSR キャッシュで /app と /about を高速配信し（5分生鮮 / 24時間SWR）、Android版はReactLynxを同梱しつつKotlinでチャットバブルを動かします。',
      contributors: ['phuoc', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/app`,
    },
    {
      id: 'realtime',
      index: 2,
      code: 'L2',
      title: 'SSE リアルタイム・LiveKit 通話層',
      subtitle:
        'メッセンジャー、S3添付、ステッカー、通知、LiveKit SFU による HD 通話を同期します。',
      protocol: 'HTTP/1.1 SSE · Valkey Pub/Sub · WebRTC',
      stackTags: ['Valkey Pub/Sub', 'EventSource SSE', 'LiveKit SFU v1.14', 'PresenceHub'],
      decision:
        'Cloudflare 越しの SSE でテキスト・オンライン状態を配信し、音声・映像通話は LiveKit SFU でFit-to-frame表示します。',
      contributors: ['nguyen', 'phuoc'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/messenger`,
    },
    {
      id: 'rust-core',
      index: 3,
      code: 'L3',
      title: 'Go 1.26 コアAPI',
      subtitle:
        'CGO 無効（CGO_ENABLED=0）の単一 Go 1.26 バイナリで 6 つの ServeMux ルートグループと 10 ハンドラを統括します。',
      protocol: 'REST JSON · Go 1.26 · CGO_ENABLED=0',
      stackTags: ['Go 1.26', 'net/http ServeMux', '6 Route Groups', 'Lua Rate Limit'],
      decision:
        'CGOなしの単一バイナリでルートごとのボディ上限や圧縮設定を明確に制御し、低いメモリ消費で保ちやすい構造にしました。',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/interviews`,
    },
    {
      id: 'security',
      index: 4,
      code: 'L4',
      title: 'CNC SSO・セキュリティ層',
      subtitle:
        'Rauthy OIDC PKCE と Valkey GETDEL、JWT jti 即時失効、パラメータ化 SQL、HTMLサニタイズを担います。',
      protocol: 'OIDC PKCE · Valkey GETDEL · JWT jti',
      stackTags: ['Rauthy OIDC', 'PKCE S256', 'JWT jti', 'Cloudflare WAF', 'bcrypt'],
      decision:
        'CNC SSO で認証を分離し（通常登録は bcrypt ハッシュ）、PKCE を Valkey GETDEL で1回限り検証、ログアウト時は jti で即時失効させます。',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/cv-studio`,
    },
    {
      id: 'data-runtime',
      index: 5,
      code: 'L5',
      title: 'データ・キャッシュ・運用基盤',
      subtitle:
        'PostgreSQL 18（UUID v7 の14テーブル）、Valkey 9 Private、SeaweedFS S3 を Coolify 上で運用します。',
      protocol: 'PostgreSQL 18 · Valkey 9 · SeaweedFS S3',
      stackTags: [
        'PostgreSQL 18',
        'UUID v7 / pgx',
        'Valkey 9',
        'SeaweedFS S3',
        'Coolify',
      ],
      decision:
        '永続データ（PostgreSQL 18 UUID v7 + SeaweedFS S3）をコンテナと fail-open の Valkey 9（記事7日・公開CV TTL 0）から分離し、Coolify と GHCR で配布します。',
      contributors: ['phuoc', 'nguyen', 'hieu'],
      liveUrl: CODE_AND_CAFE_WEB_URL,
    },
  ],
};

export function getAboutTeamMembers(locale: LanguageCode): readonly IAboutTeamMember[] {
  return ABOUT_TEAM_MEMBERS[locale] ?? ABOUT_TEAM_MEMBERS.vi;
}

export function getAboutArchitectureLayers(
  locale: LanguageCode,
): readonly IAboutArchitectureLayer[] {
  return ABOUT_ARCHITECTURE_LAYERS[locale] ?? ABOUT_ARCHITECTURE_LAYERS.vi;
}

export function getAboutMemberByKey(
  locale: LanguageCode,
  key: TeamMemberKey,
): IAboutTeamMember | undefined {
  return getAboutTeamMembers(locale).find((m) => m.key === key);
}
