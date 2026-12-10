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
        'Thiết kế hệ thống component cho blog, CV Studio và giao diện chat trên Next.js lẫn ReactLynx.',
      skills: [
        'UI/UX',
        'Design System',
        'Next.js',
        'React',
        'TypeScript',
        'SCSS',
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
        'Xây dựng tầng lõi Rust Axum, PostgreSQL 18 và kênh đẩy tin realtime SSE cho Code & Cafe. Chú trọng độ trễ thấp, kiểm soát tải đồng thời và an toàn phiên đăng nhập.',
      codeAndCafeFocus:
        'Phát triển API Rust Axum, pool PostgreSQL, hàng đợi SSE Messenger và luồng Rauthy OIDC PKCE.',
      skills: [
        'Rust',
        'Axum',
        'Tokio',
        'PostgreSQL 18',
        'SSE',
        'OIDC Security',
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
        'Nối mảng web Next.js, app Android ReactLynx và API Rust thành luồng chạy thống nhất, giữ nhịp review code, Docker CI/CD và tiến độ bàn giao cùng nhóm.',
      codeAndCafeFocus:
        'Kết nối full-stack cho mục phỏng vấn, CV Studio, đóng gói Docker và quy trình phát hành web lẫn Android.',
      skills: [
        'TypeScript',
        'Next.js',
        'Rust',
        'ReactLynx',
        'Docker',
        'CI/CD',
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
        'Component architecture for the blog, CV Studio, and Messenger UI on Next.js and ReactLynx.',
      skills: [
        'UI/UX',
        'Design System',
        'Next.js',
        'React',
        'TypeScript',
        'SCSS',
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
        'Builds the Rust Axum backend, PostgreSQL 18 schema, and SSE realtime hub powering Code & Cafe. Focuses on low tail latency, safe concurrency, and session security.',
      codeAndCafeFocus:
        'Rust Axum APIs, PostgreSQL pooling, Messenger SSE fan-out, and Rauthy OIDC PKCE security.',
      skills: [
        'Rust',
        'Axum',
        'Tokio',
        'PostgreSQL 18',
        'SSE',
        'OIDC Security',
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
        'Connects Next.js web, ReactLynx Android, and Rust APIs into one shipping pipeline while coordinating reviews, Docker CI/CD, and delivery scope with the team.',
      codeAndCafeFocus:
        'Full-stack integration for Interviews, CV Studio, Docker builds, and web/Android release flow.',
      skills: [
        'TypeScript',
        'Next.js',
        'Rust',
        'ReactLynx',
        'Docker',
        'CI/CD',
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
        'Next.js と ReactLynx 上のブログ、CV Studio、チャット画面のコンポーネント設計。',
      skills: [
        'UI/UX',
        'Design System',
        'Next.js',
        'React',
        'TypeScript',
        'SCSS',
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
        'Rust Axum バックエンド、PostgreSQL 18 設計、SSE リアルタイム基盤を担当。低遅延、安全な並行処理、認証セッション保護に注力します。',
      codeAndCafeFocus:
        'Rust Axum API、PostgreSQL プール、SSE メッセンジャー基盤、Rauthy OIDC PKCE 実装。',
      skills: [
        'Rust',
        'Axum',
        'Tokio',
        'PostgreSQL 18',
        'SSE',
        'OIDC Security',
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
        'Next.js、ReactLynx Android、Rust API の結合と Docker CI/CD、コードレビュー、進行管理をチームと並走して担当します。',
      codeAndCafeFocus:
        '面接体験記や CV Studio のフルスタック統合、Docker ビルド、Web/Android リリース整備。',
      skills: [
        'TypeScript',
        'Next.js',
        'Rust',
        'ReactLynx',
        'Docker',
        'CI/CD',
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
        'Next.js 14 App Router và app Android ReactLynx dùng chung ngôn ngữ giao diện.',
      protocol: 'HTTPS · RSC · ReactLynx',
      stackTags: ['Next.js 14', 'React 18', 'TypeScript', 'SCSS', 'ReactLynx', 'Rspeedy'],
      decision:
        'Dựng SSR cho blog và CV để tải trang đầu nhanh, còn bản Android đóng gói riêng bằng ReactLynx thành APK.',
      contributors: ['phuoc', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/cv-studio`,
    },
    {
      id: 'realtime',
      index: 2,
      code: 'L2',
      title: 'Luồng realtime SSE',
      subtitle:
        'Messenger, trạng thái trực tuyến và thanh chat bên phải đồng bộ qua Server-Sent Events.',
      protocol: 'HTTP/1.1 SSE · Tokio Broadcast',
      stackTags: ['Axum SSE', 'Tokio Sync', 'EventSource', 'Redux Toolkit'],
      decision:
        'Chọn SSE để dễ đi qua reverse proxy, tự nối lại phiên và giữ mức dùng RAM gọn trên từng kết nối mở.',
      contributors: ['nguyen', 'phuoc'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/messenger`,
    },
    {
      id: 'rust-core',
      index: 3,
      code: 'L3',
      title: 'API lõi Rust Axum',
      subtitle:
        'Phục vụ bài viết, bình luận, mục phỏng vấn và hồ sơ CV qua router bất đồng bộ.',
      protocol: 'REST JSON · Tokio Multi-Thread',
      stackTags: ['Rust', 'Axum 0.8', 'Tokio', 'Tower HTTP', 'Serde'],
      decision:
        'Chạy binary Rust biên dịch tĩnh với kiểm tra kiểu chặt, giữ độ trễ ổn định và tốn ít tài nguyên trong container.',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/interviews`,
    },
    {
      id: 'security',
      index: 4,
      code: 'L4',
      title: 'Xác thực & bảo mật',
      subtitle:
        'Đăng nhập tập trung qua Rauthy OIDC PKCE, phiên cookie ký và lọc dữ liệu đầu vào.',
      protocol: 'OIDC PKCE · HttpOnly Cookie · JWT',
      stackTags: ['Rauthy OIDC', 'PKCE S256', 'axum-extra', 'jsonwebtoken', 'bcrypt'],
      decision:
        'Tách xác thực sang Rauthy OIDC kèm PKCE, không lưu token phiên trong localStorage để giảm rủi ro XSS.',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/cv-studio`,
    },
    {
      id: 'data-runtime',
      index: 5,
      code: 'L5',
      title: 'Dữ liệu & vận hành',
      subtitle:
        'PostgreSQL 18 nối qua pool bất đồng bộ và chạy đồng bộ bằng Docker Compose.',
      protocol: 'PostgreSQL 18 · Deadpool · Docker',
      stackTags: [
        'PostgreSQL 18',
        'tokio-postgres',
        'deadpool-postgres',
        'Docker Compose',
        'GitHub CI',
      ],
      decision:
        'Dùng pool kết nối cố định và chỉ mục SQL rõ ràng, đóng gói web cùng backend thành image độc lập để dễ cập nhật.',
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
        'Next.js 14 App Router web app and ReactLynx Android APK sharing one UI language.',
      protocol: 'HTTPS · RSC · ReactLynx',
      stackTags: ['Next.js 14', 'React 18', 'TypeScript', 'SCSS', 'ReactLynx', 'Rspeedy'],
      decision:
        'SSR keeps blog articles and public CVs fast on initial paint, while ReactLynx packages the Android client cleanly.',
      contributors: ['phuoc', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/cv-studio`,
    },
    {
      id: 'realtime',
      index: 2,
      code: 'L2',
      title: 'SSE Realtime Bus',
      subtitle:
        'Messenger, online presence, and notifications stay synced over Server-Sent Events.',
      protocol: 'HTTP/1.1 SSE · Tokio Broadcast',
      stackTags: ['Axum SSE', 'Tokio Sync', 'EventSource', 'Redux Toolkit'],
      decision:
        'SSE passes cleanly through reverse proxies, reconnects automatically, and keeps per-connection memory tight.',
      contributors: ['nguyen', 'phuoc'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/messenger`,
    },
    {
      id: 'rust-core',
      index: 3,
      code: 'L3',
      title: 'Rust Axum API Core',
      subtitle:
        'Serves posts, comments, interview notes, and public CV envelopes over an async router.',
      protocol: 'REST JSON · Tokio Multi-Thread',
      stackTags: ['Rust', 'Axum 0.8', 'Tokio', 'Tower HTTP', 'Serde'],
      decision:
        'A single statically compiled Rust binary gives predictable latency, strict typing, and low container memory overhead.',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/interviews`,
    },
    {
      id: 'security',
      index: 4,
      code: 'L4',
      title: 'Rauthy OIDC PKCE & Security',
      subtitle:
        'Centralized Rauthy OIDC PKCE sign-in, signed cookies, and strict input sanitization.',
      protocol: 'OIDC PKCE · HttpOnly Cookie · JWT',
      stackTags: ['Rauthy OIDC', 'PKCE S256', 'axum-extra', 'jsonwebtoken', 'bcrypt'],
      decision:
        'Moving auth to Rauthy OIDC with PKCE keeps session tokens out of localStorage and limits XSS exposure.',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/cv-studio`,
    },
    {
      id: 'data-runtime',
      index: 5,
      code: 'L5',
      title: 'PostgreSQL 18 & Docker Runtime',
      subtitle:
        'PostgreSQL 18 behind an async connection pool, packaged with Docker Compose.',
      protocol: 'PostgreSQL 18 · Deadpool · Docker',
      stackTags: [
        'PostgreSQL 18',
        'tokio-postgres',
        'deadpool-postgres',
        'Docker Compose',
        'GitHub CI',
      ],
      decision:
        'Bounded connection pooling, explicit SQL indexes, and separate web/API images keep deployments repeatable.',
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
        'Next.js 14 App Router と ReactLynx Android APK が共通デザイン言語で動作します。',
      protocol: 'HTTPS · RSC · ReactLynx',
      stackTags: ['Next.js 14', 'React 18', 'TypeScript', 'SCSS', 'ReactLynx', 'Rspeedy'],
      decision:
        'ブログと公開CVはSSRで初期表示を速く保ち、Android版はReactLynxで専用APKとして配布します。',
      contributors: ['phuoc', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/cv-studio`,
    },
    {
      id: 'realtime',
      index: 2,
      code: 'L2',
      title: 'SSE リアルタイム配信層',
      subtitle:
        'メッセンジャー、オンライン状態、通知を Server-Sent Events で同期します。',
      protocol: 'HTTP/1.1 SSE · Tokio Broadcast',
      stackTags: ['Axum SSE', 'Tokio Sync', 'EventSource', 'Redux Toolkit'],
      decision:
        'リバースプロキシ越えや自動再接続が扱いやすく、接続あたりのメモリ消費も抑えられるためSSEを採用しました。',
      contributors: ['nguyen', 'phuoc'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/messenger`,
    },
    {
      id: 'rust-core',
      index: 3,
      code: 'L3',
      title: 'Rust Axum コアAPI',
      subtitle:
        '記事、コメント、面接記録、公開CVを非同期ルーターで一貫処理します。',
      protocol: 'REST JSON · Tokio Multi-Thread',
      stackTags: ['Rust', 'Axum 0.8', 'Tokio', 'Tower HTTP', 'Serde'],
      decision:
        '静的リンクされた単一Rustバイナリにより、厳格な型検証と安定したレイテンシ、省メモリ運用を両立しています。',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/interviews`,
    },
    {
      id: 'security',
      index: 4,
      code: 'L4',
      title: 'Rauthy OIDC PKCE・セキュリティ層',
      subtitle:
        'Rauthy OIDC PKCE ログイン、署名付きCookieセッション、入力サニタイズを担います。',
      protocol: 'OIDC PKCE · HttpOnly Cookie · JWT',
      stackTags: ['Rauthy OIDC', 'PKCE S256', 'axum-extra', 'jsonwebtoken', 'bcrypt'],
      decision:
        'PKCE付きOIDCで認証を分離し、トークンを localStorage に保存しない構成でXSSリスクを抑えています。',
      contributors: ['nguyen', 'hieu'],
      liveUrl: `${CODE_AND_CAFE_WEB_URL}/cv-studio`,
    },
    {
      id: 'data-runtime',
      index: 5,
      code: 'L5',
      title: 'PostgreSQL 18・Docker 運用基盤',
      subtitle:
        'PostgreSQL 18 を非同期プールで接続し、Docker Compose で一貫デプロイします。',
      protocol: 'PostgreSQL 18 · Deadpool · Docker',
      stackTags: [
        'PostgreSQL 18',
        'tokio-postgres',
        'deadpool-postgres',
        'Docker Compose',
        'GitHub CI',
      ],
      decision:
        '上限付き接続プールと明示的なSQLインデックス、分離されたDockerイメージで更新時の再現性を保ちます。',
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
