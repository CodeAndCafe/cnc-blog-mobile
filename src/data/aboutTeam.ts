import { resolveMediaUrl } from '../api/runtime';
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
  'background only';
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(INLINE_MAILTO_RE, '')
    .replace(INLINE_TEL_RE, '')
    .replace(INLINE_EMAIL_RE, '')
    .replace(INLINE_PHONE_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function looksLikeStarterCopy(text?: string | null): boolean {
  'background only';
  if (!text) return true;
  const normalized = text.trim().toLowerCase();
  if (!normalized) return true;
  return STARTER_COPY_SIGNATURES.some((sig) => normalized.includes(sig));
}

function isSafeMemberAvatarUrl(raw?: string | null): string | null {
  'background only';
  const resolved = resolveMediaUrl(raw);
  if (!resolved) return null;
  if (/^https?:\/\//i.test(resolved)) {
    try {
      const host = new URL(resolved).hostname.toLowerCase();
      if (host === 'dicebear.com' || host.endsWith('.dicebear.com')) return null;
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
  'background only';
  const buckets: string[][] = [];
  for (const block of blocks) {
    if (!block?.visible || !block.data || typeof block.data !== 'object') continue;
    const groups = (block.data as { groups?: unknown }).groups;
    if (!Array.isArray(groups)) continue;

    if (block.type === 'tech_stack' || block.type === 'skills') {
      for (const rawGroup of groups) {
        const group = rawGroup as RawSkillGroup;
        if (!Array.isArray(group?.items)) continue;
        const list =
          block.type === 'tech_stack'
            ? [...group.items].sort((a, b) => {
                const rank = (tier: unknown) =>
                  tier === 'core' ? 0 : tier === 'proficient' ? 1 : 2;
                return rank(a?.tier) - rank(b?.tier);
              })
            : group.items;
        const names = list
          .map((item) => (typeof item?.name === 'string' ? stripPersonalContacts(item.name) : ''))
          .filter(Boolean);
        if (names.length > 0) buckets.push(names);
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
        if (uniqueSkills.size >= 10) break;
      }
    }
  }
  return Array.from(uniqueSkills);
}

export function sanitizePublicCv(raw: IPublicCvResponse | null): ISanitizedPublicCv | null {
  'background only';
  if (!raw || typeof raw !== 'object' || !raw.user || !raw.cv || typeof raw.cv !== 'object') {
    return null;
  }
  if (raw.cv.isPublished === false) return null;

  const resolvedUsername =
    typeof raw.user.username === 'string' ? raw.user.username.trim().replace(/^@+/, '') : '';
  if (!resolvedUsername) return null;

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

const MEMBER_BASE: Record<TeamMemberKey, { skills: string[] }> = {
  phuoc: {
    skills: ['UI/UX', 'Design System', 'TanStack Start', 'React 18', 'TypeScript', 'Tailwind CSS', 'ReactLynx'],
  },
  nguyen: {
    skills: ['Go', 'PostgreSQL 18', 'Valkey 9', 'SSE', 'OIDC Security', 'Rust'],
  },
  hieu: {
    skills: ['TypeScript', 'TanStack Start', 'Go', 'ReactLynx', 'Docker', 'Coolify'],
  },
};

type MemberCopyRow = readonly [TeamMemberKey, string, string, string, string, string, string];

function unpackMembers(rows: readonly MemberCopyRow[]): readonly IAboutTeamMember[] {
  return rows.map(([key, fullName, shortName, roleBadge, roleTitle, summary, codeAndCafeFocus]) => ({
    key,
    username: TEAM_USERNAMES[key],
    fullName,
    shortName,
    accentHexLight: MEMBER_ACCENTS[key].light,
    accentHexDark: MEMBER_ACCENTS[key].dark,
    roleBadge,
    roleTitle,
    summary,
    codeAndCafeFocus,
    skills: MEMBER_BASE[key].skills,
    cvUrl: getAboutMemberCvUrl(TEAM_USERNAMES[key]),
  }));
}

export const ABOUT_TEAM_MEMBERS: Record<LanguageCode, readonly IAboutTeamMember[]> = {
  vi: unpackMembers([
    [
      'phuoc',
      'Hồ Thanh Phước',
      'Phước',
      'UI/UX & Frontend chính',
      'Thiết kế giao diện & Frontend',
      'Phụ trách hệ thống giao diện, chuyển động và bố cục đáp ứng trên web lẫn app Android Code & Cafe. Tập trung vào khả năng đọc rõ, độ tương phản và thao tác gọn trên màn hình nhỏ.',
      'Thiết kế hệ thống component 14 theme sáng/tối cho blog, CV Studio và Messenger trên TanStack Start (Tailwind CSS 3) lẫn ReactLynx.',
    ],
    [
      'nguyen',
      'Nguyễn Đắc Khôi Nguyên',
      'Nguyên',
      'Core / Backend & Systems chính',
      'Hệ thống lõi & Backend',
      'Xây dựng tầng lõi Go 1.26, PostgreSQL 18 (UUID v7), Valkey 9 và kênh đẩy tin realtime SSE cho Code & Cafe. Chú trọng độ trễ thấp, fail-open và an toàn phiên đăng nhập.',
      'Phát triển API Go 1.26, pool pgx/v5, chiến lược cache Valkey 9, Pub/Sub SSE Messenger và luồng Rauthy OIDC PKCE.',
    ],
    [
      'hieu',
      'Lương Minh Hiếu',
      'Hiếu',
      'Full-Stack & Tech Lead',
      'Full-Stack & điều phối kỹ thuật',
      'Nối mảng web TanStack Start, app Android ReactLynx/Kotlin và Go 1.26 API thành luồng chạy thống nhất, phụ trách LiveKit, SeaweedFS S3, Coolify CI/CD và tiến độ bàn giao.',
      'Kết nối full-stack cho mục phỏng vấn, CV Studio, gọi video LiveKit, SeaweedFS S3, Coolify và phát hành web lẫn APK Android.',
    ],
  ]),
  en: unpackMembers([
    [
      'phuoc',
      'Ho Thanh Phuoc',
      'Phuoc',
      'UI/UX & Frontend Lead',
      'UI/UX & Frontend Engineer',
      'Owns the design system, motion language, and responsive layouts across Code & Cafe web and Android screens. Focuses on typography, contrast, and clean mobile ergonomics.',
      '14 light/dark theme system and components for the blog, CV Studio, and Messenger on TanStack Start (Tailwind CSS 3) and ReactLynx.',
    ],
    [
      'nguyen',
      'Nguyen Dac Khoi Nguyen',
      'Nguyen',
      'Core / Backend & Systems Lead',
      'Core & Backend Systems Engineer',
      'Builds the Go 1.26 backend, PostgreSQL 18 (UUID v7), Valkey 9 caching, and SSE realtime hub powering Code & Cafe. Focuses on low latency, fail-open reliability, and session security.',
      'Go 1.26 APIs, pgx/v5 pooling, Valkey 9 caching strategies, Messenger SSE fan-out, and Rauthy OIDC PKCE security.',
    ],
    [
      'hieu',
      'Luong Minh Hieu',
      'Hieu',
      'Full-Stack & Tech Lead',
      'Full-Stack Engineer & Tech Lead',
      'Connects TanStack Start web, ReactLynx/Kotlin Android, and Go 1.26 APIs into one shipping pipeline while handling LiveKit, SeaweedFS S3, and Coolify CI/CD.',
      'Full-stack integration for Interviews, CV Studio, LiveKit HD video calls, SeaweedFS S3 storage, Coolify, and web/Android releases.',
    ],
  ]),
  ja: unpackMembers([
    [
      'phuoc',
      'Ho Thanh Phuoc',
      'Phuoc',
      'UI/UX・フロントエンド主担当',
      'UI/UX・フロントエンドエンジニア',
      'Code & Cafe の Web と Android 全体でデザインシステム、モーション、レスポンシブ設計を担当。可読性、コントラスト、モバイル操作性を重視します。',
      'TanStack Start（Tailwind CSS 3）と ReactLynx における 14 テーマ、ブログ、CV Studio、チャット画面の設計。',
    ],
    [
      'nguyen',
      'Nguyen Dac Khoi Nguyen',
      'Nguyen',
      'コア・バックエンド主担当',
      'コア・バックエンドシステムエンジニア',
      'Go 1.26 バックエンド、PostgreSQL 18（UUID v7）、Valkey 9 キャッシュ、SSE リアルタイム基盤を担当。低遅延、fail-open 設計、認証保護に注力します。',
      'Go 1.26 API、pgx/v5 プール、Valkey 9 キャッシュ設計、SSE メッセンジャー配信、Rauthy OIDC PKCE 実装。',
    ],
    [
      'hieu',
      'Luong Minh Hieu',
      'Hieu',
      'フルスタック・テックリード',
      'フルスタックエンジニア・テックリード',
      'TanStack Start、ReactLynx/Kotlin Android、Go 1.26 API の結合と LiveKit・SeaweedFS S3・Coolify CI/CD・進行管理を担当します。',
      '面接体験記や CV Studio の統合、LiveKit HD 通話、SeaweedFS S3、Coolify 運用、Web/Android リリース整備。',
    ],
  ]),
};

const LAYER_BASE: readonly {
  id: StackLayerId;
  index: number;
  code: 'L1' | 'L2' | 'L3' | 'L4' | 'L5';
  protocol: string;
  stackTags: string[];
  contributors: TeamMemberKey[];
  liveUrl: string;
}[] = [
  {
    id: 'clients',
    index: 1,
    code: 'L1',
    protocol: 'HTTPS · SSR · ReactLynx',
    stackTags: ['TanStack Start', 'React 18', 'Vite 8', 'Tailwind CSS 3', 'ReactLynx', 'Kotlin'],
    contributors: ['phuoc', 'hieu'],
    liveUrl: `${CODE_AND_CAFE_WEB_URL}/app`,
  },
  {
    id: 'realtime',
    index: 2,
    code: 'L2',
    protocol: 'HTTP/1.1 SSE · Valkey Pub/Sub · WebRTC',
    stackTags: ['Valkey Pub/Sub', 'EventSource SSE', 'LiveKit SFU v1.14', 'PresenceHub'],
    contributors: ['nguyen', 'phuoc'],
    liveUrl: `${CODE_AND_CAFE_WEB_URL}/messenger`,
  },
  {
    id: 'rust-core',
    index: 3,
    code: 'L3',
    protocol: 'REST JSON · Go 1.26 · CGO_ENABLED=0',
    stackTags: ['Go 1.26', 'net/http ServeMux', '6 Route Groups', 'Lua Rate Limit'],
    contributors: ['nguyen', 'hieu'],
    liveUrl: `${CODE_AND_CAFE_WEB_URL}/interviews`,
  },
  {
    id: 'security',
    index: 4,
    code: 'L4',
    protocol: 'OIDC PKCE · Valkey GETDEL · JWT jti',
    stackTags: ['Rauthy OIDC', 'PKCE S256', 'JWT jti', 'Cloudflare WAF', 'bcrypt'],
    contributors: ['nguyen', 'hieu'],
    liveUrl: `${CODE_AND_CAFE_WEB_URL}/cv-studio`,
  },
  {
    id: 'data-runtime',
    index: 5,
    code: 'L5',
    protocol: 'PostgreSQL 18 · Valkey 9 · SeaweedFS S3',
    stackTags: ['PostgreSQL 18', 'UUID v7 / pgx', 'Valkey 9', 'SeaweedFS S3', 'Coolify'],
    contributors: ['phuoc', 'nguyen', 'hieu'],
    liveUrl: CODE_AND_CAFE_WEB_URL,
  },
];

type LayerCopyRow = readonly [string, string, string];

function unpackLayers(rows: readonly LayerCopyRow[]): readonly IAboutArchitectureLayer[] {
  return LAYER_BASE.map((base, idx) => ({
    ...base,
    title: rows[idx][0],
    subtitle: rows[idx][1],
    decision: rows[idx][2],
  }));
}

export const ABOUT_ARCHITECTURE_LAYERS: Record<LanguageCode, readonly IAboutArchitectureLayer[]> = {
  vi: unpackLayers([
    [
      'Giao diện web & Android',
      'TanStack Start SSR và App Android APK v1.2.10 (ReactLynx + Kotlin) đồng bộ 14 theme sáng/tối và 3 ngôn ngữ.',
      'Cache HTML SSR ở Nitro cho /app và /about (5p fresh / 24h stale), còn bản Android gói offline ReactLynx kèm bong bóng chat Kotlin.',
    ],
    [
      'Realtime SSE & LiveKit Media',
      'Messenger, đính kèm S3, sticker, thông báo và gọi Audio/Video HD đồng bộ qua SSE và LiveKit SFU.',
      'SSE đi qua Cloudflare lành để đẩy chat và trạng thái online, còn WebRTC gọi Video HD đi thẳng qua LiveKit SFU với khung hình Fit-to-frame.',
    ],
    [
      'API lõi Go 1.26',
      'Binary Go 1.26 biên dịch tĩnh (CGO_ENABLED=0) gánh 6 nhóm route ServeMux và 10 package nghiệp vụ.',
      'Một binary Go thuần không CGO giúp kiểm soát giới hạn body từng nhóm route, dễ bảo trì và giữ RAM gọn nhẹ.',
    ],
    [
      'CNC SSO & bảo mật',
      'Đăng nhập Rauthy OIDC PKCE qua Valkey GETDEL, thu hồi JWT jti và lọc dữ liệu đầu vào.',
      'Tách xác thực CNC SSO (không lưu mật khẩu SSO ở blog DB, dùng bcrypt cho tài khoản thường), xóa PKCE verifier 1 lần bằng GETDEL và thu hồi JWT tức thì theo jti.',
    ],
    [
      'Dữ liệu, cache & vận hành',
      'PostgreSQL 18 (14 bảng UUID v7), Valkey 9 Private, SeaweedFS S3 chạy gọn trong Coolify.',
      'Tách dữ liệu nguồn (PostgreSQL 18 UUID v7 + SeaweedFS S3) khỏi container và Valkey 9 fail-open (bài viết 7 ngày, CV vĩnh viễn TTL 0), deploy tự động qua Coolify và GHCR.',
    ],
  ]),
  en: unpackLayers([
    [
      'Web & Android Clients',
      'TanStack Start SSR web app and Android APK v1.2.10 (ReactLynx + Kotlin) sharing 14 themes and 3 languages.',
      'Nitro SSR HTML cache serves /app and /about fast (5m fresh / 24h stale), while Android bundles ReactLynx offline with Kotlin chat bubbles.',
    ],
    [
      'Realtime SSE & LiveKit Media',
      'Messenger, S3 media, stickers, notifications, and HD Audio/Video calls stay synced over SSE and LiveKit SFU.',
      'SSE passes cleanly through Cloudflare for chat and presence, while WebRTC HD calls stream directly through LiveKit SFU with fit-to-frame framing.',
    ],
    [
      'Go 1.26 API Core',
      'Single statically compiled pure-Go 1.26 binary (CGO_ENABLED=0) organizing 6 ServeMux route groups and 10 handlers.',
      'One CGO-free Go binary keeps per-route body limits and compression explicit while remaining simple to extend and light on RAM.',
    ],
    [
      'CNC SSO & Security',
      'Rauthy OIDC PKCE via single-use Valkey GETDEL, JWT jti revocation, parameterized SQL, and HTML sanitization.',
      'CNC SSO keeps SSO passwords out of the blog DB (local accounts hash with bcrypt), verifies PKCE once with GETDEL, and revokes tokens by jti on logout.',
    ],
    [
      'Data, Cache & Runtime Ops',
      'PostgreSQL 18 (14 UUID v7 tables), Valkey 9 Private, and SeaweedFS S3 managed inside Coolify.',
      'Origin data (PostgreSQL 18 UUID v7 + SeaweedFS S3) stays separated from containers and fail-open Valkey 9 (posts 7d, public CVs permanent TTL 0), deployed via Coolify and GHCR.',
    ],
  ]),
  ja: unpackLayers([
    [
      'Web・Android クライアント',
      'TanStack Start SSR と Android APK v1.2.10（ReactLynx + Kotlin）が14テーマ・3言語で動作します。',
      'Nitro SSR キャッシュで /app と /about を高速配信し（5分生鮮 / 24時間SWR）、Android版はReactLynxを同梱しつつKotlinでチャットバブルを動かします。',
    ],
    [
      'SSE リアルタイム・LiveKit 通話層',
      'メッセンジャー、S3添付、ステッカー、通知、LiveKit SFU による HD 通話を同期します。',
      'Cloudflare 越しの SSE でテキスト・オンライン状態を配信し、音声・映像通話は LiveKit SFU でFit-to-frame表示します。',
    ],
    [
      'Go 1.26 コアAPI',
      'CGO 無効（CGO_ENABLED=0）の単一 Go 1.26 バイナリで 6 つの ServeMux ルートグループと 10 ハンドラを統括します。',
      'CGOなしの単一バイナリでルートごとのボディ上限や圧縮設定を明確に制御し、低いメモリ消費で保ちやすい構造にしました。',
    ],
    [
      'CNC SSO・セキュリティ層',
      'Rauthy OIDC PKCE と Valkey GETDEL、JWT jti 即時失効、パラメータ化 SQL、HTMLサニタイズを担います。',
      'CNC SSO で認証を分離し（通常登録は bcrypt ハッシュ）、PKCE を Valkey GETDEL で1回限り検証、ログアウト時は jti で即時失効させます。',
    ],
    [
      'データ・キャッシュ・運用基盤',
      'PostgreSQL 18（UUID v7 の14テーブル）、Valkey 9 Private、SeaweedFS S3 を Coolify 上で運用します。',
      '永続データ（PostgreSQL 18 UUID v7 + SeaweedFS S3）をコンテナと fail-open の Valkey 9（記事7日・公開CV TTL 0）から分離し、Coolify と GHCR で配布します。',
    ],
  ]),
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
