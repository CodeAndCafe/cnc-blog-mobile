import {
  isChatVideoAttachment,
  resolveChatAttachmentUrl,
  resolveMediaUrl,
} from '../../api/client';
import { NavIcon } from '../../components/NavIcons';
import type { IChatAttachment, ISharedPostPreview } from '../../types/models';
import type { TranslateFn } from '../../utils/time';
import { formatFileSize, getFileExtensionLabel } from './chatHelpers';

export interface ChatInfoSharedSectionProps {
  t: TranslateFn;
  authToken: string | null;
  primaryIconColor: string;
  mutedIconColor: string;
  sharedMediaInThread: IChatAttachment[];
  sharedFilesInThread: IChatAttachment[];
  sharedPostsInThread: ISharedPostPreview[];
  failedImages: Record<string, boolean>;
  onImageError: (key: string) => void;
  onOpenMediaViewer: (gallery: IChatAttachment[], activeId: string) => void;
  onDownloadAttachment: (att: IChatAttachment) => void;
  onOpenSharedPost: (post: ISharedPostPreview) => void;
}

export function ChatInfoSharedSection({
  t,
  authToken,
  primaryIconColor,
  mutedIconColor,
  sharedMediaInThread,
  sharedFilesInThread,
  sharedPostsInThread,
  failedImages,
  onImageError,
  onOpenMediaViewer,
  onDownloadAttachment,
  onOpenSharedPost,
}: ChatInfoSharedSectionProps) {
  if (__MAIN_THREAD__) return null;

  return (
    <>
      {/* Shared Photos & Videos in Thread */}
      <view className="chat-info-section">
        <text className="chat-panel-label">
          {`${t('chat.sharedMediaTitle')} (${sharedMediaInThread.length})`}
        </text>

        {sharedMediaInThread.length === 0 ? (
          <view className="chat-shared-empty-card">
            <text className="muted-text">{t('chat.sharedMediaEmpty')}</text>
          </view>
        ) : (
          <view className="chat-shared-media-grid">
            {sharedMediaInThread.map((att) => {
              const isVideo = isChatVideoAttachment(att);
              const sheetImgKey = `sheet-media-${att.id}`;
              const inlineThumb = !isVideo
                ? resolveChatAttachmentUrl(att.downloadUrl, authToken, {
                    inline: true,
                  })
                : '';
              return (
                <view
                  key={att.id}
                  className={
                    isVideo
                      ? 'chat-shared-media-tile chat-shared-media-tile--video'
                      : 'chat-shared-media-tile'
                  }
                  accessibility-element={true}
                  accessibility-label={`${isVideo ? t('chat.playVideo') : t('chat.viewPhoto')} ${att.fileName}`}
                  accessibility-traits="button"
                  bindtap={() => {
                    'background only';
                    onOpenMediaViewer(sharedMediaInThread, att.id);
                  }}
                >
                  {!isVideo && inlineThumb && !failedImages[sheetImgKey] ? (
                    <image
                      className="chat-shared-media-img"
                      src={inlineThumb}
                      mode="aspectFill"
                      binderror={() => {
                        'background only';
                        onImageError(sheetImgKey);
                      }}
                    />
                  ) : isVideo ? (
                    <>
                      <view className="chat-shared-media-play-badge">
                        <NavIcon name="play" size={18} color="#ffffff" />
                      </view>
                      <text className="chat-shared-media-video-tag" text-maxline="1">
                        {`VIDEO · ${formatFileSize(att.sizeBytes)}`}
                      </text>
                    </>
                  ) : (
                    <view className="chat-shared-media-fallback">
                      <NavIcon name="image" size={20} color={primaryIconColor} />
                    </view>
                  )}
                </view>
              );
            })}
          </view>
        )}
      </view>

      {/* Shared Non-Media Files in Thread */}
      <view className="chat-info-section">
        <text className="chat-panel-label">
          {`${t('chat.sharedFilesTitle')} (${sharedFilesInThread.length})`}
        </text>

        {sharedFilesInThread.length === 0 ? (
          <view className="chat-shared-empty-card">
            <text className="muted-text">{t('chat.sharedFilesEmpty')}</text>
          </view>
        ) : (
          <view className="chat-shared-sheet-list">
            {sharedFilesInThread.map((att) => (
              <view
                key={att.id}
                className="chat-shared-sheet-row"
                accessibility-element={true}
                accessibility-label={`${t('chat.downloadFile')} ${att.fileName}`}
                accessibility-traits="button"
                bindtap={() => {
                  'background only';
                  onDownloadAttachment(att);
                }}
              >
                <view className="chat-shared-sheet-thumb chat-shared-sheet-thumb--fallback">
                  <NavIcon name="file" size={18} color={primaryIconColor} />
                </view>

                <view className="chat-shared-sheet-meta">
                  <text className="chat-shared-sheet-title" text-maxline="1">
                    {att.fileName}
                  </text>
                  <text className="chat-shared-sheet-author" text-maxline="1">
                    {`${getFileExtensionLabel(att.fileName, att.mimeType)} · ${formatFileSize(att.sizeBytes)}`}
                  </text>
                </view>

                <NavIcon name="download" size={17} color={mutedIconColor} />
              </view>
            ))}
          </view>
        )}
      </view>

      {/* Shared Posts in Thread */}
      <view className="chat-info-section">
        <text className="chat-panel-label">
          {`${t('chat.sharedPostsTitle')} (${sharedPostsInThread.length})`}
        </text>

        {sharedPostsInThread.length === 0 ? (
          <view className="chat-shared-empty-card">
            <text className="muted-text">{t('chat.sharedPostsEmpty')}</text>
          </view>
        ) : (
          <view className="chat-shared-sheet-list">
            {sharedPostsInThread.map((post) => {
              const postThumb = resolveMediaUrl(post.image);
              const thumbKey = `sheet-post-${post.id || post.slug}`;
              return (
                <view
                  key={post.id || post.slug}
                  className="chat-shared-sheet-row"
                  accessibility-element
                  accessibility-label={post.title}
                  bindtap={() => {
                    'background only';
                    onOpenSharedPost(post);
                  }}
                >
                  {postThumb && !failedImages[thumbKey] ? (
                    <image
                      className="chat-shared-sheet-thumb"
                      src={postThumb}
                      mode="aspectFill"
                      binderror={() => {
                        'background only';
                        onImageError(thumbKey);
                      }}
                    />
                  ) : (
                    <view className="chat-shared-sheet-thumb chat-shared-sheet-thumb--fallback">
                      <NavIcon name="share" size={18} color={primaryIconColor} />
                    </view>
                  )}

                  <view className="chat-shared-sheet-meta">
                    <text className="chat-shared-sheet-title" text-maxline="2">
                      {post.title}
                    </text>
                    {(!!post.authorFullName || !!post.authorUsername) && (
                      <text className="chat-shared-sheet-author" text-maxline="1">
                        {post.authorFullName || `@${post.authorUsername}`}
                      </text>
                    )}
                  </view>
                </view>
              );
            })}
          </view>
        )}
      </view>
    </>
  );
}
