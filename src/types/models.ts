import type { IChatCall } from './call';

export type LanguageCode = 'en' | 'vi' | 'ja';

export type ThemeMode = 'dark' | 'light';

export type ThemePreference = 'system' | 'dark' | 'light';

export type ThemePresetId =
  | 'apple-glass'
  | 'espresso-roast'
  | 'cyber-indigo'
  | 'matcha-zen'
  | 'nordic-aurora'
  | 'rose-noir'
  | 'catppuccin'
  | 'tokyo-night'
  | 'dracula'
  | 'gruvbox'
  | 'solarized'
  | 'kanagawa'
  | 'monokai-pro'
  | 'geist-mono';

export type TabKey = 'home' | 'minigame' | 'chat' | 'write' | 'account';

export type AuthScreenName = 'login' | 'register' | 'forgot-password' | 'profile';

export type HostPlatform = 'android' | 'web-preview' | 'lynx';

export type PersistedStorageKey =
  | 'token'
  | 'userId'
  | 'theme'
  | 'themePreset'
  | 'locale'
  | 'chatBubblePrefs'
  | 'snowfallEnabled';

export interface InitialPostListCachePayload {
  persistKey: string;
  savedAt: number;
  data: IPostList;
}

export interface LynxGlobalProps {
  apiBaseUrl?: string;
  token?: string;
  userId?: string;
  theme?: ThemeMode;
  themePreference?: ThemePreference;
  themePreset?: ThemePresetId;
  systemTheme?: ThemeMode;
  locale?: LanguageCode;
  platform?: HostPlatform;
  ssoSupported?: boolean;
  safeAreaTop?: number;
  safeAreaBottom?: number;
  imeBottom?: number;
  imeVisible?: boolean;
  keyboardHeightDp?: number;
  keyboardVisible?: boolean;
  snowfallEnabled?: boolean;
  nativeSplash?: boolean;
  initialPostListCache?: string | InitialPostListCachePayload;
  isBubble?: boolean;
  initialConversationId?: string | null;
  bubblesSupported?: boolean;
  notificationsEnabled?: boolean;
  bubblesAllowed?: boolean;
  bubblePreference?: 'all' | 'selected' | 'none';
  permissionGranted?: boolean;
  bubblesEnabled?: boolean;
  systemBubbleEnabled?: boolean;
  serviceRunning?: boolean;
  chatBubblePrefs?: string;
  activeBubbleIds?: string | string[];
}

export type InitialGlobalProps = LynxGlobalProps;

export interface SsoSessionEventPayload {
  token: string;
  userId: string;
}

export interface RauthySsoLaunchResult {
  launched: boolean;
  fallbackUrl?: string;
}

export interface IMyCvUserSummary {
  id: string;
  username: string;
  fullName: string;
  avatarImageUrl: string;
  createdAt?: string;
}

export interface IMyCvResponse {
  user: IMyCvUserSummary;
  cv?: Record<string, unknown>;
  posts?: unknown[];
  isCustomized?: boolean;
  isOwner?: boolean;
  updatedAt?: string;
}

export interface IPublicCvUser {
  id: string;
  username: string;
  fullName: string;
  avatarImageUrl: string;
  createdAt?: string;
}

export interface IPublicCvSocialLink {
  id?: string;
  platform?: string;
  label?: string;
  url?: string;
}

export interface IPublicCvBlock {
  id?: string;
  type?: string;
  title?: string;
  subtitle?: string;
  visible?: boolean;
  span?: string;
  styleVariant?: string;
  data?: Record<string, unknown>;
}

export interface IPublicCvData {
  isPublished?: boolean;
  fullName?: string;
  headline?: string;
  tagline?: string;
  bio?: string;
  location?: string;
  availability?: string;
  avatarUrl?: string;
  publicEmail?: string;
  phone?: string;
  website?: string;
  resumePdfUrl?: string;
  theme?: Record<string, unknown>;
  socialLinks?: IPublicCvSocialLink[];
  blocks?: IPublicCvBlock[];
}

export interface IPublicCvResponse {
  user: IPublicCvUser;
  cv: IPublicCvData;
  posts?: IPostItem[];
  isCustomized?: boolean;
  isOwner?: boolean;
  updatedAt?: string;
}

export interface IUploadImageResponse {
  message?: string;
  filePath: string;
  url?: string;
}

export interface IPostAuthorProfile {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string;
}

export interface IPostTranslation {
  title: string;
  description: string;
  content?: string;
}

export type IPostTranslations = Partial<Record<LanguageCode, IPostTranslation>>;

export interface RawPostItem {
  id?: string | number;
  post_id?: string | number;
  _id?: string;
  user_id?: string;
  author_id?: string;
  authorId?: string;
  author?: string;
  authorProfile?: Partial<IPostAuthorProfile>;
  title?: string;
  description?: string;
  content?: string;
  defaultLocale?: LanguageCode;
  availableLocales?: LanguageCode[];
  translations?: IPostTranslations;
  image?: string;
  categories?: string[];
  slug?: string;
  createdAt?: string;
  updatedAt?: string;
  deleted?: boolean;
  isOwner?: boolean;
  canEdit?: boolean;
}

export interface IPostItem {
  id: string;
  _id: string;
  title: string;
  description: string;
  content: string;
  defaultLocale?: LanguageCode;
  availableLocales?: LanguageCode[];
  translations?: IPostTranslations;
  image: string;
  rawImage?: string;
  categories: string[];
  slug: string;
  createdAt: string;
  updatedAt?: string;
  user_id?: string;
  author?: string;
  authorProfile?: IPostAuthorProfile;
  isOwner?: boolean;
  canEdit?: boolean;
}

export interface IPostList {
  currentPage: number;
  posts: IPostItem[];
  totalPage: number;
  totalPosts: number;
}

export interface IMyPostsResponse {
  posts: IPostItem[];
}

export interface ICreatePostPayload {
  title: string;
  description: string;
  image: string;
  categories: string[];
  content: string;
  defaultLocale?: LanguageCode;
  availableLocales?: LanguageCode[];
  translations?: IPostTranslations;
  user_id?: string;
  status?: number;
}

export interface ICreatePostResponse {
  message: string;
  post: IPostItem;
}

export interface IUpdatePostPayload {
  title: string;
  description: string;
  content: string;
  defaultLocale?: LanguageCode;
  availableLocales?: LanguageCode[];
  translations?: IPostTranslations;
  image?: string;
  categories?: string[];
}

export interface IUpdatePostResponse {
  message: string;
  post: IPostItem;
}

export interface IDeletePostResponse {
  message: string;
  deleted?: boolean;
  postId?: string;
  slug?: string;
}

export interface ILoginPayload {
  username: string;
  password: string;
}

export interface ILoginResponse {
  token: string;
  userId: string;
  userRole?: string;
}

export interface ICreateAccountPayload {
  username: string;
  password: string;
  confirmPassword: string;
  fullName: string;
  email: string;
  dateOfBirth: string;
  avatarImageUrl: string;
  locale?: LanguageCode;
}

export interface IRegisterResponse {
  message: string;
  requiresVerification: boolean;
  email?: string;
  verificationSent?: boolean;
  expiresInHours?: number;
}

export interface IVerifyEmailResponse {
  message: string;
  verified: boolean;
  username?: string;
  email?: string;
}

export interface IResendVerificationPayload {
  email?: string;
  username?: string;
  identifier?: string;
  locale?: LanguageCode | string;
}

export interface IResendVerificationResponse {
  message: string;
  sent: boolean;
}

export interface ILogoutResponse {
  message: string;
}

export interface IUserProfile {
  id: string;
  username: string;
  email: string;
  fullName?: string;
  avatarImageUrl?: string;
  dateOfBirth?: string;
  userRole?: string;
}

export interface IHealthResponse {
  status: string;
  uptime: number;
}

export interface IAboutResponse {
  status: string;
  name: string;
  timestamp: string;
}

export interface ICommentAuthor {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string;
}

export interface IReplyToUser {
  id: string;
  username: string;
  fullName: string;
}

export interface ICommentItem {
  id: string;
  postId: string;
  postSlug: string;
  parentId: string | null;
  replyToCommentId: string | null;
  replyToUser: IReplyToUser | null;
  author: ICommentAuthor;
  content: string;
  mentionedUsernames: string[];
  likeCount: number;
  hasLiked: boolean;
  isOwner: boolean;
  createdAt: string;
  updatedAt: string;
  replies: ICommentItem[];
}

export interface ICommentListResponse {
  postId: string;
  postSlug: string;
  totalCount: number;
  comments: ICommentItem[];
}

export interface ICreateCommentPayload {
  content: string;
  parentId?: string | null;
  replyToCommentId?: string | null;
}

export interface ICommentMutationResponse {
  message: string;
  comment: ICommentItem;
}

export interface ICommentDeleteResponse {
  message: string;
  deletedIds: string[];
}

export interface ICommentLikeResponse {
  commentId: string;
  likeCount: number;
  hasLiked: boolean;
}

export type NotificationKind = 'reply' | 'mention' | 'post_comment' | 'comment_like';

export interface INotificationActor {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string;
}

export interface INotificationItem {
  id: string;
  kind: NotificationKind;
  actor: INotificationActor;
  postId: string;
  postSlug: string;
  postTitle: string;
  commentId: string;
  preview: string;
  isRead: boolean;
  createdAt: string;
}

export interface INotificationListResponse {
  unreadCount: number;
  notifications: INotificationItem[];
}

export interface INotificationReadResponse {
  id: string;
  isRead: boolean;
  unreadCount: number;
}

export interface INotificationsReadAllResponse {
  unreadCount: number;
}

export type CommentStreamEventKind =
  | 'comment_created'
  | 'comment_updated'
  | 'comment_deleted'
  | 'comment_liked';

export interface CommentStreamPayload {
  kind: CommentStreamEventKind;
  postId: string;
  postSlug: string;
  commentId: string;
  parentId?: string | null;
  comment?: ICommentItem | null;
  deletedIds?: string[];
  likeCount?: number | null;
  actorUserId: string;
}

export type NotificationStreamEventKind =
  | 'notification_created'
  | 'notification_read'
  | 'notifications_read_all';

export interface NotificationStreamPayload {
  kind: NotificationStreamEventKind;
  unreadCount: number;
  notification?: INotificationItem | null;
  notificationId?: string | null;
}

export type PresenceClientKind = 'web' | 'mobile';

export interface IChatUserPresence {
  userId: string;
  isOnline: boolean;
  onlineClients: PresenceClientKind[];
  lastSeenAt: string | null;
}

export interface IChatPresenceHeartbeatResponse {
  ok: boolean;
  userId: string;
  isOnline: boolean;
  onlineClients: PresenceClientKind[];
  lastSeenAt: string | null;
}

export interface IChatPresenceMapResponse {
  presence: Record<string, IChatUserPresence>;
}

export interface IChatUserDirectory {
  id: string;
  username: string;
  fullName: string;
  avatarUrl: string;
  nickname?: string | null;
  isOnline?: boolean;
  lastSeenAt?: string | null;
  onlineClients?: PresenceClientKind[];
}

export interface IChatParticipant extends IChatUserDirectory {
  role: string;
}

export interface ISharedPostPreview {
  id: string;
  slug: string;
  title: string;
  description: string;
  image: string;
  categories: string[];
  authorUsername: string;
  authorFullName: string;
}

export type ChatAttachmentKind = 'image' | 'video' | 'file';

export interface IChatAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  kind: ChatAttachmentKind;
  downloadUrl: string;
}

export interface MediaViewerItem {
  id: string;
  kind: 'image' | 'video';
  inlineUrl: string;
  downloadUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  token?: string;
}

export interface OpenMediaViewerRequest {
  items: MediaViewerItem[];
  initialIndex: number;
  locale?: LanguageCode;
}

export interface OpenMediaViewerResult {
  ok: boolean;
  error?: string;
}

export interface IChatReactionSummary {
  emoji: string;
  count: number;
  userIds: string[];
  reactedByMe: boolean;
}

export interface IChatStickerLabel {
  vi: string;
  en: string;
  ja: string;
}

export interface IChatSticker {
  packId: string;
  id: string;
  url: string;
  label: IChatStickerLabel;
  keywords?: string[];
  width: number;
  height: number;
}

export interface IChatStickerPack {
  id: string;
  name: string;
  iconUrl: string;
  stickers: IChatSticker[];
}

export interface IChatStickerCatalogResponse {
  packs: IChatStickerPack[];
}

export interface IChatReplyAttachmentPreview {
  id: string;
  fileName: string;
  mimeType: string;
  kind: ChatAttachmentKind;
  downloadUrl: string;
}

export interface IChatReplyPreview {
  id: string;
  sender: IChatUserDirectory;
  content: string;
  createdAt: string;
  sticker?: IChatSticker | null;
  sharedPostTitle?: string | null;
  attachmentCount?: number;
  firstAttachment?: IChatReplyAttachmentPreview | null;
}

export interface IChatMessage {
  id: string;
  conversationId: string;
  sender: IChatUserDirectory;
  content: string;
  sharedPost?: ISharedPostPreview | null;
  attachments?: IChatAttachment[];
  reactions?: IChatReactionSummary[];
  sticker?: IChatSticker | null;
  replyToMessageId?: string | null;
  replyTo?: IChatReplyPreview | null;
  createdAt: string;
}

export interface IChatReactionToggleResponse {
  conversationId: string;
  messageId: string;
  emoji: string;
  reacted: boolean;
  reactions: IChatReactionSummary[];
}

export interface IUploadChatAttachmentResponse {
  message: IChatMessage;
  conversation: IChatConversation;
  attachments: IChatAttachment[];
}

export interface FilePickAndUploadRequest {
  requestId: string;
  uploadUrl: string;
  token?: string;
  fieldName: string;
  accept: string;
  maxSizeBytes: number;
  extraFields?: Record<string, string>;
}

export interface FilePickAndUploadResult {
  requestId: string;
  cancelled: boolean;
  ok: boolean;
  status?: number;
  error?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  body?: unknown;
}

export interface FileDownloadRequest {
  url: string;
  filename: string;
  mimeType?: string;
  token?: string;
}

export interface FileDownloadResult {
  ok: boolean;
  error?: string;
}

export type ChatConversationKind = 'direct' | 'group';

export interface IChatConversation {
  id: string;
  kind: ChatConversationKind;
  title: string;
  avatarUrl?: string | null;
  peerUser?: IChatUserDirectory | null;
  members: IChatParticipant[];
  memberCount: number;
  unreadCount: number;
  lastMessagePreview: string;
  lastMessageSenderId?: string | null;
  lastMessageAt: string;
  createdAt: string;
  updatedAt: string;
}

export type ChatStreamEventKind =
  | 'message_created'
  | 'message_reaction_updated'
  | 'conversation_created'
  | 'conversation_updated'
  | 'conversation_read'
  | 'presence_updated'
  | 'call_started'
  | 'call_updated'
  | 'call_ended';

export interface ChatStreamPayload {
  kind: ChatStreamEventKind;
  totalUnread: number;
  conversation?: IChatConversation | null;
  message?: IChatMessage | null;
  call?: IChatCall | null;
  conversationId?: string | null;
  readerUserId?: string | null;
  lastReadAt?: string | null;
  messageId?: string | null;
  actorUserId?: string | null;
  emoji?: string | null;
  reacted?: boolean | null;
  reactions?: IChatReactionSummary[] | null;
  userId?: string | null;
  isOnline?: boolean | null;
  onlineClients?: PresenceClientKind[] | null;
  lastSeenAt?: string | null;
}

export interface IChatUsersResponse {
  users: IChatUserDirectory[];
}

export interface IChatConversationsResponse {
  totalUnread: number;
  conversations: IChatConversation[];
}

export interface IChatConversationResponse {
  conversation: IChatConversation;
}

export interface IChatMessagesResponse {
  conversation: IChatConversation;
  messages: IChatMessage[];
}

export interface ISendChatMessagePayload {
  content?: string;
  sharedPostRef?: string;
  stickerPackId?: string;
  stickerId?: string;
  replyToMessageId?: string | null;
}

export interface ISendChatMessageResponse {
  message: IChatMessage;
  conversation: IChatConversation;
}

export interface ForwardPostPayload {
  postRef: string;
  conversationIds?: string[];
  dmAuthor?: boolean;
  recipientUserIds?: string[];
  content?: string;
}

export interface ForwardPostResponse {
  forwardedCount: number;
  conversations: IChatConversation[];
  messages: IChatMessage[];
}

export interface IChatReadResponse {
  conversationId: string;
  unreadCount: number;
  totalUnread: number;
}

export type ScreenRoute =
  | { name: 'home' }
  | { name: 'minigame' }
  | {
      name: 'post-detail';
      slugOrTitle: string;
      initialPost?: IPostItem;
      highlightCommentId?: string;
      routeKey?: string;
    }
  | {
      name: 'edit-post';
      slugOrId: string;
      initialPost?: IPostItem;
    }
  | { name: 'chat'; conversationId?: string }
  | { name: 'write' }
  | { name: 'about' }
  | { name: 'login'; prefillUsername?: string }
  | { name: 'register' }
  | { name: 'forgot-password' }
  | { name: 'profile' };

export type RouteState = ScreenRoute;

export type SimpleRouteName = Exclude<ScreenRoute['name'], 'post-detail' | 'edit-post'>;

export type ReplaceableRoute = ScreenRoute | SimpleRouteName;

export * from './chatBubble';
export * from './call';
