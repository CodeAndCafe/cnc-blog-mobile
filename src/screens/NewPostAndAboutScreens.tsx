import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';
import dayjs from 'dayjs';

import {
  ApiError,
  canEditPost,
  createPost,
  getAbout,
  getCategories,
  getEffectiveApiBaseUrl,
  getHealth,
  getPostDetail,
  getPublicCv,
  resolveMediaUrl,
  updatePost,
  uploadImage,
} from '../api/client';
import { BrandLogo } from '../components/BrandLogo';
import { CategoryTag } from '../components/CategoryTag';
import { HtmlRichContent } from '../components/HtmlRichContent';
import { LynxInput } from '../components/LynxInput';
import { NavIcon } from '../components/NavIcons';
import { PostCard } from '../components/PostCard';
import {
  CODE_AND_CAFE_WEB_URL,
  TEAM_MEMBER_ORDER,
  TEAM_USERNAMES,
  getAboutArchitectureLayers,
  getAboutTeamMembers,
  sanitizePublicCv,
  type ISanitizedPublicCv,
  type StackLayerId,
  type TeamMemberKey,
} from '../data/aboutTeam';
import { useApp } from '../store/AppContext';
import type {
  IAboutResponse,
  IHealthResponse,
  IPostItem,
  IUpdatePostPayload,
} from '../types/models';
import { getAuthorInitials } from '../utils/time';
import './NewPostAndAboutScreens.scss';

const MAX_CATEGORIES = 5;
const CATEGORY_DEBOUNCE_MS = 250;

const COVER_IMAGE_PRESETS = [
  {
    id: 'violet',
    label: 'Violet',
    url: 'https://api.dicebear.com/7.x/shapes/png?seed=codeandcafe-editorial&size=256&backgroundColor=6941c6',
  },
  {
    id: 'indigo',
    label: 'Indigo',
    url: 'https://api.dicebear.com/7.x/shapes/png?seed=codeandcafe-rust-api&size=256&backgroundColor=3538cd',
  },
  {
    id: 'ocean',
    label: 'Ocean',
    url: 'https://api.dicebear.com/7.x/shapes/png?seed=codeandcafe-mobile&size=256&backgroundColor=026aa2',
  },
] as const;

const KNOWN_HTML_TAG_REGEX =
  /<\/?(?:p|div|span|h[1-6]|blockquote|pre|code|ul|ol|li|br|hr|img|a|strong|b|em|i|u|s|del|section|article|header|footer|figure|figcaption|table|thead|tbody|tr|th|td)\b[^>]*>/i;

const DANGEROUS_BLOCK_TAG_NAMES = [
  'script',
  'style',
  'iframe',
  'object',
  'svg',
  'noscript',
  'template',
] as const;

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function isAllowedCoverImageUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }
  return resolveMediaUrl(trimmed).length > 0;
}

export function sanitizeDraftHtml(html: string): string {
  let cleaned = html;

  for (const tag of DANGEROUS_BLOCK_TAG_NAMES) {
    // Strip paired dangerous blocks including closing tags with trailing whitespace like </script >
    const pairedRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
    cleaned = cleaned.replace(pairedRe, '');
    // Strip unclosed dangerous tags to end of input
    const unclosedRe = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`, 'gi');
    cleaned = cleaned.replace(unclosedRe, '');
    // Strip stray closing dangerous tags
    const strayCloseRe = new RegExp(`<\\/${tag}\\s*>`, 'gi');
    cleaned = cleaned.replace(strayCloseRe, '');
  }

  // Strip void dangerous tags (<embed>, <link>, <meta>, <base>)
  cleaned = cleaned.replace(/<(?:embed|link|meta|base)\b[^>]*\/?>/gi, '');

  // Strip inline event handler attributes (on*=)
  cleaned = cleaned.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Neutralize dangerous URI schemes inside href/src attributes
  cleaned = cleaned.replace(
    /\b(src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
    (full, attr: string, dq?: string, sq?: string, bare?: string) => {
      const val = (dq ?? sq ?? bare ?? '').replace(/[\u0000-\u0020]+/g, '').toLowerCase();
      if (
        val.startsWith('javascript:') ||
        val.startsWith('vbscript:') ||
        val.startsWith('file:') ||
        val.startsWith('data:text/html') ||
        val.startsWith('data:image/svg+xml')
      ) {
        return `${attr}=""`;
      }
      return full;
    },
  );

  return cleaned.trim();
}

export function formatContentToHtml(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    return '';
  }
  if (KNOWN_HTML_TAG_REGEX.test(trimmed)) {
    return sanitizeDraftHtml(trimmed);
  }
  const paragraphs = trimmed
    .replace(/\r\n/g, '\n')
    .split(/\n+/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  return paragraphs.map((paragraph) => `<p>${escapeHtmlText(paragraph)}</p>`).join('\n');
}

export function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return '0s';
  }
  const totalSec = Math.floor(seconds);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (days > 0) {
    return `${days}d ${hours}h ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m ${secs}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${secs}s`;
  }
  return `${secs}s`;
}

type ComposerMode = 'edit' | 'preview';

interface FieldErrors {
  title?: string;
  description?: string;
  image?: string;
  categories?: string;
  content?: string;
}

export interface NewPostScreenProps {
  editingSlugOrId?: string;
  initialPost?: IPostItem;
}

export function NewPostScreen({ editingSlugOrId, initialPost }: NewPostScreenProps = {}) {
  const { t, auth, navigateAuth, openPost, bumpPostsVersion, goBack, finishEditPost } = useApp();

  const isEditMode = Boolean(editingSlugOrId);
  const primaryIconColor = 'var(--color-01)';

  const [mode, setMode] = useState<ComposerMode>('edit');
  const [editingPost, setEditingPost] = useState<IPostItem | null>(initialPost ?? null);
  const [loadingExisting, setLoadingExisting] = useState<boolean>(
    Boolean(editingSlugOrId && !initialPost?.content?.trim()),
  );
  const [loadExistingError, setLoadExistingError] = useState<string | null>(null);
  const [loadExistingTick, setLoadExistingTick] = useState<number>(0);

  const initialCoverImage = initialPost?.image || initialPost?.rawImage || '';
  const [title, setTitle] = useState(initialPost?.title ?? '');
  const [description, setDescription] = useState(initialPost?.description ?? '');
  const [image, setImage] = useState(initialCoverImage);
  const [coverPreviewError, setCoverPreviewError] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [failedPresets, setFailedPresets] = useState<Record<string, boolean>>({});
  const [categories, setCategories] = useState<string[]>(
    initialPost?.categories ? [...initialPost.categories] : [],
  );
  const [categoryInput, setCategoryInput] = useState('');
  const [categorySuggestions, setCategorySuggestions] = useState<string[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [content, setContent] = useState(initialPost?.content ?? '');
  const [confirmReset, setConfirmReset] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initialPostRef = useRef<IPostItem | undefined>(initialPost);
  initialPostRef.current = initialPost;
  const originalImageRef = useRef<string>(initialCoverImage);
  const hasUserEditedRef = useRef<boolean>(false);

  const formattedContent = useMemo(() => formatContentToHtml(content), [content]);
  const isCategoryLimitReached = categories.length >= MAX_CATEGORIES;
  const resolvedCoverPreview = useMemo(() => resolveMediaUrl(image), [image]);

  useEffect(() => {
    if (!editingSlugOrId || !auth.isLoggedIn) {
      return;
    }
    let cancelled = false;
    const hasSeedContent = Boolean(initialPostRef.current?.content?.trim());
    if (!hasSeedContent) {
      setLoadingExisting(true);
    }
    setLoadExistingError(null);

    getPostDetail(editingSlugOrId, auth.token ?? undefined)
      .then((fresh) => {
        if (cancelled) {
          return;
        }
        const freshCover = fresh.image || fresh.rawImage || '';
        originalImageRef.current = freshCover;
        setEditingPost(fresh);
        if (!hasUserEditedRef.current) {
          setTitle(fresh.title || '');
          setDescription(fresh.description || '');
          setImage(freshCover);
          setCategories(fresh.categories ? [...fresh.categories] : []);
          setContent(fresh.content || '');
        }
        setLoadingExisting(false);
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        if (!hasSeedContent) {
          setLoadExistingError(
            err instanceof Error && err.message ? err.message : t('pages.editPost.loadError'),
          );
        }
        setLoadingExisting(false);
      });

    return () => {
      cancelled = true;
    };
  }, [editingSlugOrId, auth.isLoggedIn, auth.token, loadExistingTick, t]);

  const isAuthorizedToEdit = useMemo(
    () => !isEditMode || !editingPost || canEditPost(editingPost, auth),
    [isEditMode, editingPost, auth],
  );

  const isDirty = useMemo(
    () =>
      Boolean(
        title.trim() ||
          description.trim() ||
          image.trim() ||
          categories.length > 0 ||
          categoryInput.trim() ||
          content.trim(),
      ),
    [title, description, image, categories.length, categoryInput, content],
  );

  const canUploadCoverFile = useMemo(
    () =>
      typeof document !== 'undefined' &&
      typeof document.createElement === 'function' &&
      typeof FormData !== 'undefined',
    [],
  );

  useEffect(() => {
    setCoverPreviewError(false);
  }, [resolvedCoverPreview]);

  useEffect(() => {
    if (!isDirty && confirmReset) {
      setConfirmReset(false);
    }
  }, [isDirty, confirmReset]);

  useEffect(() => {
    return () => {
      if (fileInputRef.current?.parentNode) {
        fileInputRef.current.parentNode.removeChild(fileInputRef.current);
        fileInputRef.current = null;
      }
    };
  }, []);

  const previewPost = useMemo<IPostItem>(
    () => ({
      id: editingPost?.id || 'draft-preview',
      _id: editingPost?._id || editingPost?.id || 'draft-preview',
      title: title.trim() || t('pages.newPost.postTitlePlaceholder'),
      description: description.trim() || t('pages.newPost.descriptionPlaceholder'),
      content: formattedContent,
      image: coverPreviewError ? '' : resolvedCoverPreview,
      categories,
      slug: editingPost?.slug || 'draft-preview',
      createdAt: editingPost?.createdAt || new Date().toISOString(),
      updatedAt: editingPost?.updatedAt,
      user_id: editingPost?.user_id ?? auth.userId ?? undefined,
      author: editingPost?.author ?? auth.user?.username ?? t('common.anonymous'),
      ...(editingPost?.authorProfile ? { authorProfile: editingPost.authorProfile } : {}),
    }),
    [
      editingPost,
      title,
      description,
      formattedContent,
      coverPreviewError,
      resolvedCoverPreview,
      categories,
      auth.userId,
      auth.user?.username,
      t,
    ],
  );

  useEffect(() => {
    const trimmed = categoryInput.trim();
    if (!auth.isLoggedIn || !trimmed || isCategoryLimitReached) {
      setCategorySuggestions([]);
      setLoadingSuggestions(false);
      return;
    }

    let cancelled = false;
    setLoadingSuggestions(true);

    const timer = setTimeout(() => {
      getCategories(trimmed)
        .then((items) => {
          if (cancelled) {
            return;
          }
          const existingLower = new Set(categories.map((cat) => cat.toLowerCase()));
          const filtered = items.filter((item) => !existingLower.has(item.toLowerCase()));
          setCategorySuggestions(filtered.slice(0, 8));
        })
        .catch(() => {
          if (!cancelled) {
            setCategorySuggestions([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoadingSuggestions(false);
          }
        });
    }, CATEGORY_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [auth.isLoggedIn, categoryInput, categories, isCategoryLimitReached]);

  const clearFieldError = useCallback((field: keyof FieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) {
        return prev;
      }
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const addCategory = useCallback(
    (rawTag: string) => {
      const trimmed = rawTag.trim();
      if (!trimmed || categories.length >= MAX_CATEGORIES) {
        return;
      }
      hasUserEditedRef.current = true;
      const alreadyExists = categories.some(
        (existing) => existing.toLowerCase() === trimmed.toLowerCase(),
      );
      if (!alreadyExists) {
        setCategories((prev) => [...prev, trimmed]);
        clearFieldError('categories');
      }
      setCategoryInput('');
      setCategorySuggestions([]);
    },
    [categories, clearFieldError],
  );

  const removeCategory = useCallback((target: string) => {
    hasUserEditedRef.current = true;
    setCategories((prev) => prev.filter((item) => item !== target));
  }, []);

  const resetForm = useCallback(() => {
    setTitle('');
    setDescription('');
    setImage('');
    setCoverPreviewError(false);
    setCategories([]);
    setCategoryInput('');
    setCategorySuggestions([]);
    setContent('');
    setFieldErrors({});
    setSubmitError(null);
    setConfirmReset(false);
    setMode('edit');
  }, []);

  const handleUploadCoverImage = useCallback(() => {
    if (submitting || uploadingCover || !canUploadCoverFile) {
      return;
    }
    try {
      if (fileInputRef.current?.parentNode) {
        fileInputRef.current.parentNode.removeChild(fileInputRef.current);
      }
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif';
      input.style.display = 'none';
      fileInputRef.current = input;

      input.onchange = () => {
        const file = input.files?.[0];
        if (input.parentNode) {
          input.parentNode.removeChild(input);
        }
        if (fileInputRef.current === input) {
          fileInputRef.current = null;
        }
        if (!file) {
          return;
        }
        setUploadingCover(true);
        setSubmitError(null);
        clearFieldError('image');

        void uploadImage(file, file.name || 'cover.png', auth.token ?? undefined)
          .then((res) => {
            const uploadedUrl = res.filePath || res.url || '';
            if (uploadedUrl) {
              hasUserEditedRef.current = true;
              setImage(uploadedUrl);
              setCoverPreviewError(false);
              clearFieldError('image');
            }
          })
          .catch((err: unknown) => {
            const errMessage =
              err instanceof ApiError
                ? err.message
                : err instanceof Error
                  ? err.message
                  : t('pages.newPost.coverLoadError');
            setFieldErrors((prev) => ({ ...prev, image: errMessage }));
            setSubmitError(errMessage);
          })
          .finally(() => {
            setUploadingCover(false);
          });
      };

      document.body?.appendChild(input);
      input.click();
    } catch {
      // Gracefully keep URL paste + presets if local file picker is unavailable
    }
  }, [submitting, uploadingCover, canUploadCoverFile, auth.token, clearFieldError, t]);

  const handlePublish = useCallback(async () => {
    if (submitting || uploadingCover) {
      return;
    }
    setConfirmReset(false);

    const nextErrors: FieldErrors = {};
    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    const cleanImage = image.trim();
    const cleanContent = formattedContent.trim();

    const isUnchangedLegacyImage =
      isEditMode &&
      cleanImage.length > 0 &&
      cleanImage === originalImageRef.current.trim();

    if (!cleanTitle) {
      nextErrors.title = t('pages.newPost.validation_title');
    }
    if (!cleanDescription) {
      nextErrors.description = t('pages.newPost.validation_description');
    }
    if (!isEditMode && !cleanImage) {
      nextErrors.image = t('pages.newPost.validation_image');
    } else if (cleanImage && !isUnchangedLegacyImage && !isAllowedCoverImageUrl(cleanImage)) {
      nextErrors.image = t('pages.newPost.validation_image_url');
    }
    if (!isEditMode && categories.length === 0) {
      nextErrors.categories = t('pages.newPost.validation_categories');
    }
    if (!cleanContent) {
      nextErrors.content = t('pages.newPost.validation_content');
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setSubmitError(
        Object.values(nextErrors)[0] ??
          (isEditMode ? t('pages.editPost.saveFailed') : t('pages.newPost.publishFailed')),
      );
      if (mode === 'preview') {
        setMode('edit');
      }
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setSubmitting(true);

    try {
      if (isEditMode && editingSlugOrId) {
        const targetRef = editingPost?.id || editingPost?.slug || editingSlugOrId;
        const updatePayload: IUpdatePostPayload = {
          title: cleanTitle,
          description: cleanDescription,
          content: cleanContent,
          categories,
          image: cleanImage,
        };
        const res = await updatePost(targetRef, updatePayload, auth.token ?? undefined);
        finishEditPost(res.post);
      } else {
        const res = await createPost(
          {
            title: cleanTitle,
            description: cleanDescription,
            image: cleanImage,
            categories,
            content: cleanContent,
          },
          auth.token ?? undefined,
        );

        bumpPostsVersion();
        resetForm();
        openPost(res.post.slug || res.post.id || res.post._id, res.post);
      }
    } catch (err) {
      const fallbackError = isEditMode
        ? t('pages.editPost.saveFailed')
        : t('pages.newPost.publishFailed');
      const errMessage =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : fallbackError;
      setSubmitError(errMessage || fallbackError);
    } finally {
      setSubmitting(false);
    }
  }, [
    submitting,
    uploadingCover,
    title,
    description,
    image,
    categories,
    formattedContent,
    isEditMode,
    editingSlugOrId,
    editingPost,
    t,
    mode,
    auth.token,
    finishEditPost,
    bumpPostsVersion,
    resetForm,
    openPost,
  ]);

  if (!auth.isLoggedIn) {
    return (
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container compose-gate-screen">
          <view className="card-surface compose-gate-card">
            <view className="compose-gate-badge">
              <NavIcon name="write" size={26} color={primaryIconColor} />
            </view>
            <text className="compose-gate-title">{t('pages.newPost.authRequiredTitle')}</text>
            <text className="compose-gate-message">{t('pages.newPost.authRequiredMessage')}</text>
            <view
              className="btn-primary compose-gate-cta"
              accessibility-element
              accessibility-label={t('pages.newPost.goToLogin')}
              bindtap={() => navigateAuth('login')}
            >
              <text className="btn-primary-text">{t('pages.newPost.goToLogin')}</text>
            </view>
          </view>
        </view>
      </scroll-view>
    );
  }

  if (isEditMode && loadingExisting && !editingPost?.content?.trim()) {
    return (
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container compose-gate-screen">
          <view className="card-surface compose-gate-card">
            <text className="compose-gate-message">{t('pages.editPost.loading')}</text>
          </view>
        </view>
      </scroll-view>
    );
  }

  if (isEditMode && loadExistingError && !editingPost?.content?.trim()) {
    return (
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container compose-gate-screen">
          <view className="card-surface compose-gate-card">
            <text className="compose-gate-title">{t('pages.editPost.loadError')}</text>
            <text className="compose-gate-message">{loadExistingError}</text>
            <view
              className="btn-primary compose-gate-cta"
              accessibility-element
              accessibility-label={t('common.retry')}
              bindtap={() => setLoadExistingTick((prev) => prev + 1)}
            >
              <text className="btn-primary-text">{t('common.retry')}</text>
            </view>
            <view
              className="btn-outline compose-gate-cta"
              accessibility-element
              accessibility-label={t('common.back')}
              bindtap={goBack}
            >
              <text className="btn-outline-text">{t('common.back')}</text>
            </view>
          </view>
        </view>
      </scroll-view>
    );
  }

  if (isEditMode && !loadingExisting && editingPost && !isAuthorizedToEdit) {
    return (
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container compose-gate-screen">
          <view className="card-surface compose-gate-card">
            <view className="compose-gate-badge">
              <NavIcon name="edit" size={26} color={primaryIconColor} />
            </view>
            <text className="compose-gate-title">{t('pages.editPost.unauthorizedTitle')}</text>
            <text className="compose-gate-message">{t('pages.editPost.unauthorizedMessage')}</text>
            <view
              className="btn-outline compose-gate-cta"
              accessibility-element
              accessibility-label={t('common.back')}
              bindtap={goBack}
            >
              <text className="btn-outline-text">{t('common.back')}</text>
            </view>
          </view>
        </view>
      </scroll-view>
    );
  }

  return (
    <view className="compose-screen-shell">
      <scroll-view className="screen-scroll" scroll-orientation="vertical">
        <view className="screen-container write-about-screen compose-scroll-container">
          <view className="compose-header">
            <text className="section-heading">
              {isEditMode ? t('pages.editPost.title') : t('pages.newPost.title')}
            </text>
            <text className="muted-text">
              {isEditMode ? t('pages.editPost.subtitle') : t('pages.newPost.subtitle')}
            </text>
          </view>

          {isEditMode && !!editingPost?.slug && (
            <view className="compose-slug-note">
              <text className="compose-slug-path" text-maxline="1">
                {`/blogs/${editingPost.slug}`}
              </text>
              <text className="compose-slug-hint">{t('pages.editPost.slugNote')}</text>
            </view>
          )}

          <view className="compose-segmented">
            <view
              className={
                mode === 'edit'
                  ? 'compose-segment compose-mode-tab compose-segment--active'
                  : 'compose-segment compose-mode-tab'
              }
              accessibility-element
              accessibility-label={t('pages.newPost.editorMode')}
              bindtap={() => setMode('edit')}
            >
              <text
                className={
                  mode === 'edit'
                    ? 'compose-segment-text compose-segment-text--active'
                    : 'compose-segment-text'
                }
              >
                {t('pages.newPost.editorMode')}
              </text>
            </view>
            <view
              className={
                mode === 'preview'
                  ? 'compose-segment compose-mode-tab compose-segment--active'
                  : 'compose-segment compose-mode-tab'
              }
              accessibility-element
              accessibility-label={t('pages.newPost.previewMode')}
              bindtap={() => setMode('preview')}
            >
              <text
                className={
                  mode === 'preview'
                    ? 'compose-segment-text compose-segment-text--active'
                    : 'compose-segment-text'
                }
              >
                {t('pages.newPost.previewMode')}
              </text>
            </view>
          </view>

          {!!submitError && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{submitError}</text>
            </view>
          )}

          {mode === 'preview' ? (
            <view className="compose-preview-stack">
              <PostCard post={previewPost} variant="featured" showActions={false} />

              <view className="card-surface compose-preview-body">
                <text className="compose-preview-eyebrow">{t('pages.newPost.previewMode')}</text>
                <HtmlRichContent
                  html={formattedContent}
                  emptyText={t('pages.detail.empty_content')}
                />
              </view>
            </view>
          ) : (
            <view className="compose-form">
              <view className="card-surface compose-section">
                <LynxInput
                  label={t('pages.newPost.postTitle')}
                  placeholder={t('pages.newPost.postTitlePlaceholder')}
                  value={title}
                  onChange={(val) => {
                    hasUserEditedRef.current = true;
                    setTitle(val);
                    clearFieldError('title');
                  }}
                  maxLength={300}
                  confirmType="next"
                  clearable
                  error={fieldErrors.title}
                  disabled={submitting}
                />

                <LynxInput
                  label={t('pages.newPost.description')}
                  placeholder={t('pages.newPost.descriptionPlaceholder')}
                  value={description}
                  onChange={(val) => {
                    hasUserEditedRef.current = true;
                    setDescription(val);
                    clearFieldError('description');
                  }}
                  multiline
                  rows={3}
                  maxLength={1000}
                  error={fieldErrors.description}
                  disabled={submitting}
                />
              </view>

              <view className="card-surface compose-section">
                <view className="compose-section-header">
                  <text className="compose-section-label">{t('pages.newPost.coverImage')}</text>
                  <text className="compose-section-meta">16:9</text>
                </view>

                <view className="cover-presets-row">
                  {COVER_IMAGE_PRESETS.map((preset) => {
                    const isActive = image.trim() === preset.url;
                    const presetSrc = resolveMediaUrl(preset.url);
                    return (
                      <view
                        key={preset.id}
                        className={
                          isActive
                            ? 'cover-preset-btn cover-preset-btn--active'
                            : 'cover-preset-btn'
                        }
                        accessibility-element
                        accessibility-label={preset.label}
                        bindtap={() => {
                          if (submitting || uploadingCover) {
                            return;
                          }
                          hasUserEditedRef.current = true;
                          setImage(preset.url);
                          setCoverPreviewError(false);
                          clearFieldError('image');
                        }}
                      >
                        {presetSrc && !failedPresets[preset.id] ? (
                          <image
                            className="cover-preset-thumb"
                            src={presetSrc}
                            mode="aspectFill"
                            binderror={() =>
                              setFailedPresets((prev) => ({ ...prev, [preset.id]: true }))
                            }
                          />
                        ) : (
                          <view className="cover-preset-thumb" />
                        )}
                        <text
                          className={
                            isActive
                              ? 'cover-preset-label cover-preset-label--active'
                              : 'cover-preset-label'
                          }
                          text-maxline="1"
                        >
                          {preset.label}
                        </text>
                      </view>
                    );
                  })}
                </view>

                {canUploadCoverFile && (
                  <view
                    className={
                      submitting || uploadingCover
                        ? 'btn-outline cover-upload-btn btn-primary--disabled'
                        : 'btn-outline cover-upload-btn'
                    }
                    accessibility-element
                    accessibility-label={t('pages.newPost.uploadCoverBtn')}
                    bindtap={handleUploadCoverImage}
                  >
                    <NavIcon name="plus" size={16} color={primaryIconColor} />
                    <text className="cover-upload-btn-text">
                      {uploadingCover
                        ? t('pages.newPost.uploadingCover')
                        : t('pages.newPost.uploadCoverBtn')}
                    </text>
                  </view>
                )}

                <LynxInput
                  placeholder={t('pages.newPost.coverImagePlaceholder')}
                  value={image}
                  onChange={(val) => {
                    hasUserEditedRef.current = true;
                    setImage(val);
                    setCoverPreviewError(false);
                    clearFieldError('image');
                  }}
                  maxLength={1000000}
                  clearable
                  error={fieldErrors.image}
                  disabled={submitting || uploadingCover}
                />

                {resolvedCoverPreview && !coverPreviewError ? (
                  <view className="cover-preview-frame">
                    <image
                      className="cover-preview-image"
                      src={resolvedCoverPreview}
                      mode="aspectFill"
                      binderror={() => setCoverPreviewError(true)}
                    />
                  </view>
                ) : resolvedCoverPreview && coverPreviewError ? (
                  <view className="cover-preview-placeholder cover-preview-placeholder--error">
                    <text className="cover-preview-error-text">
                      {t('pages.newPost.coverLoadError')}
                    </text>
                  </view>
                ) : (
                  <view className="cover-preview-placeholder">
                    <text className="cover-preview-placeholder-text">
                      {t('pages.newPost.coverImagePlaceholder')}
                    </text>
                  </view>
                )}
              </view>

              <view className="card-surface compose-section">
                <view className="compose-section-header">
                  <text className="compose-section-label">{t('pages.newPost.categories')}</text>
                  <text className="compose-section-meta">
                    {categories.length}/{MAX_CATEGORIES} · {t('pages.newPost.categoryLimit')}
                  </text>
                </view>

                <view className="category-input-row">
                  <view className="category-input-wrap">
                    <LynxInput
                      placeholder={t('pages.newPost.categoryPlaceholder')}
                      value={categoryInput}
                      onChange={(val) => {
                        setCategoryInput(val);
                        clearFieldError('categories');
                      }}
                      onConfirm={(val) => addCategory(val)}
                      confirmType="done"
                      clearable
                      disabled={submitting || isCategoryLimitReached}
                    />
                  </view>
                  <view
                    className={
                      submitting || isCategoryLimitReached || !categoryInput.trim()
                        ? 'btn-outline category-add-btn category-add-btn--disabled'
                        : 'btn-outline category-add-btn'
                    }
                    accessibility-element
                    accessibility-label={t('pages.newPost.addCategory')}
                    bindtap={() => {
                      if (!submitting && !isCategoryLimitReached) {
                        addCategory(categoryInput);
                      }
                    }}
                  >
                    <text className="btn-outline-text">{t('pages.newPost.addCategory')}</text>
                  </view>
                </view>

                {!!fieldErrors.categories && (
                  <text className="compose-field-error">{fieldErrors.categories}</text>
                )}

                {loadingSuggestions && (
                  <text className="compose-helper-note">{t('common.loading')}</text>
                )}

                {categorySuggestions.length > 0 && (
                  <view className="category-suggestions-box">
                    <text className="compose-helper-note">{t('pages.newPost.suggestions')}</text>
                    <view className="category-chips-wrap">
                      {categorySuggestions.map((suggestion) => (
                        <CategoryTag
                          key={`sug-${suggestion}`}
                          name={suggestion}
                          onTap={() => addCategory(suggestion)}
                        />
                      ))}
                    </view>
                  </view>
                )}

                {categories.length > 0 && (
                  <view className="category-chips-wrap">
                    {categories.map((cat) => (
                      <CategoryTag
                        key={`sel-${cat}`}
                        name={cat}
                        active
                        removable
                        onRemove={() => removeCategory(cat)}
                      />
                    ))}
                  </view>
                )}
              </view>

              <view className="card-surface compose-section">
                <LynxInput
                  label={t('pages.newPost.content')}
                  placeholder={t('pages.newPost.contentPlaceholder')}
                  value={content}
                  onChange={(val) => {
                    hasUserEditedRef.current = true;
                    setContent(val);
                    clearFieldError('content');
                  }}
                  multiline
                  rows={isEditMode ? 8 : 5}
                  maxLength={200000}
                  error={fieldErrors.content}
                  disabled={submitting}
                />
              </view>
            </view>
          )}
        </view>
      </scroll-view>

      <view
        className={
          isEditMode ? 'compose-docked-footer compose-docked-footer--edit' : 'compose-docked-footer'
        }
      >
        {!!submitError && (
          <text className="compose-docked-error" text-maxline="2">
            {submitError}
          </text>
        )}

        <view className="compose-actions-row">
          {isEditMode ? (
            <>
              <view
                className={
                  submitting || uploadingCover
                    ? 'btn-outline compose-reset-btn btn-primary--disabled'
                    : 'btn-outline compose-reset-btn'
                }
                accessibility-element
                accessibility-label={t('common.cancel')}
                bindtap={() => {
                  if (!submitting && !uploadingCover) {
                    goBack();
                  }
                }}
              >
                <text className="btn-outline-text">{t('common.cancel')}</text>
              </view>

              <view
                className={
                  submitting || uploadingCover
                    ? 'btn-primary compose-publish-btn btn-primary--disabled'
                    : 'btn-primary compose-publish-btn'
                }
                accessibility-element
                accessibility-label={t('pages.editPost.saveBtn')}
                bindtap={() => {
                  void handlePublish();
                }}
              >
                <text className="btn-primary-text">
                  {submitting ? t('pages.editPost.saving') : t('pages.editPost.saveBtn')}
                </text>
              </view>
            </>
          ) : confirmReset ? (
            <>
              <view
                className="btn-danger compose-confirm-reset-btn"
                accessibility-element
                accessibility-label={t('pages.newPost.confirmClearBtn')}
                bindtap={() => {
                  if (!submitting) {
                    resetForm();
                  }
                }}
              >
                <text className="btn-danger-text">{t('pages.newPost.confirmClearBtn')}</text>
              </view>
              <view
                className="btn-outline compose-cancel-reset-btn"
                accessibility-element
                accessibility-label={t('pages.newPost.cancelClearBtn')}
                bindtap={() => setConfirmReset(false)}
              >
                <text className="btn-outline-text">{t('pages.newPost.cancelClearBtn')}</text>
              </view>
            </>
          ) : (
            <>
              <view
                className={
                  submitting || uploadingCover || !isDirty
                    ? 'btn-outline compose-reset-btn btn-primary--disabled'
                    : 'btn-outline compose-reset-btn'
                }
                accessibility-element
                accessibility-label={t('pages.newPost.clearBtn')}
                bindtap={() => {
                  if (!submitting && !uploadingCover && isDirty) {
                    setConfirmReset(true);
                  }
                }}
              >
                <text className="btn-outline-text">{t('pages.newPost.clearBtn')}</text>
              </view>

              <view
                className={
                  submitting || uploadingCover
                    ? 'btn-primary compose-publish-btn btn-primary--disabled'
                    : 'btn-primary compose-publish-btn'
                }
                accessibility-element
                accessibility-label={t('pages.newPost.publishBtn')}
                bindtap={() => {
                  void handlePublish();
                }}
              >
                <text className="btn-primary-text">
                  {submitting ? t('pages.newPost.publishing') : t('pages.newPost.publishBtn')}
                </text>
              </view>
            </>
          )}
        </view>
      </view>
    </view>
  );
}

export function AboutScreen() {
  const { t, locale, theme, openExternalUrl, openDirectChatByUsername } = useApp();

  const isDark = theme === 'dark';
  const primaryIconColor = 'var(--color-01)';

  const teamMembers = useMemo(() => getAboutTeamMembers(locale), [locale]);
  const archLayers = useMemo(() => getAboutArchitectureLayers(locale), [locale]);

  const [selectedLayerId, setSelectedLayerId] = useState<StackLayerId>('clients');
  const [hydratedCvs, setHydratedCvs] = useState<Partial<Record<TeamMemberKey, ISanitizedPublicCv>>>(
    {},
  );
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const [dmPendingUser, setDmPendingUser] = useState<string | null>(null);
  const [dmError, setDmError] = useState<string | null>(null);

  const [health, setHealth] = useState<IHealthResponse | null>(null);
  const [about, setAbout] = useState<IAboutResponse | null>(null);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [checking, setChecking] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const mountedRef = useRef(true);

  const apiBaseInfo = useMemo(() => {
    const base = getEffectiveApiBaseUrl();
    return base || t('pages.about.devProxyLabel');
  }, [t]);

  const selectedLayer = useMemo(
    () => archLayers.find((layer) => layer.id === selectedLayerId) ?? archLayers[0],
    [archLayers, selectedLayerId],
  );

  // Hydrate all 3 equal team members' public CVs in parallel with graceful offline fallback
  useEffect(() => {
    let cancelled = false;
    const keys = TEAM_MEMBER_ORDER;

    Promise.allSettled(keys.map((key) => getPublicCv(TEAM_USERNAMES[key])))
      .then((results) => {
        if (cancelled) {
          return;
        }
        const nextMap: Partial<Record<TeamMemberKey, ISanitizedPublicCv>> = {};
        results.forEach((result, idx) => {
          const memberKey = keys[idx];
          if (memberKey && result.status === 'fulfilled' && result.value) {
            const sanitized = sanitizePublicCv(result.value);
            if (sanitized) {
              nextMap[memberKey] = sanitized;
            }
          }
        });
        setHydratedCvs(nextMap);
      })
      .catch(() => {
        // Keep canonical offline team-data snapshot
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const fetchBackendStatus = useCallback(async () => {
    setChecking(true);
    setStatusError(null);

    const startedAt =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();

    const [healthRes, aboutRes] = await Promise.allSettled([getHealth(), getAbout()]);

    const endedAt =
      typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();

    if (!mountedRef.current) {
      return;
    }

    const nextHealth = healthRes.status === 'fulfilled' ? healthRes.value : null;
    const nextAbout = aboutRes.status === 'fulfilled' ? aboutRes.value : null;

    setHealth(nextHealth);
    setAbout(nextAbout);
    setRttMs(nextHealth || nextAbout ? Math.max(1, Math.round(endedAt - startedAt)) : null);

    if (!nextHealth && !nextAbout) {
      const firstErr =
        healthRes.status === 'rejected'
          ? healthRes.reason
          : aboutRes.status === 'rejected'
            ? aboutRes.reason
            : null;
      const errMsg =
        firstErr instanceof ApiError
          ? firstErr.message
          : firstErr instanceof Error
            ? firstErr.message
            : t('pages.about.statusOffline');
      setStatusError(errMsg);
    }

    setChecking(false);
  }, [t]);

  useEffect(() => {
    mountedRef.current = true;
    void fetchBackendStatus();
    return () => {
      mountedRef.current = false;
    };
  }, [fetchBackendStatus]);

  const handleDmMember = useCallback(
    async (username: string) => {
      if (dmPendingUser) {
        return;
      }
      setDmPendingUser(username);
      setDmError(null);
      try {
        await openDirectChatByUsername(username);
      } catch (err: unknown) {
        setDmError(
          err instanceof Error && err.message ? err.message : t('chat.startDirectError'),
        );
      } finally {
        if (mountedRef.current) {
          setDmPendingUser(null);
        }
      }
    },
    [dmPendingUser, openDirectChatByUsername, t],
  );

  const isOnline = Boolean(health || about);

  const formattedTimestamp = useMemo(() => {
    if (!about?.timestamp) {
      return null;
    }
    const parsed = dayjs(about.timestamp);
    return parsed.isValid() ? parsed.format('YYYY-MM-DD HH:mm:ss') : about.timestamp;
  }, [about?.timestamp]);

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container write-about-screen">
        {/* 1. Code & Cafe Brand Hero */}
        <view className="about-hero">
          <BrandLogo variant="auth" showTagline tagline={t('common.tagline')} />
          <view className="about-eyebrow">
            <text className="about-eyebrow-text">{t('pages.about.heroBadge')}</text>
          </view>
          <text className="about-hero-title">{t('pages.about.heroTitle')}</text>
          <text className="about-hero-subtitle">{t('pages.about.heroSubtitle')}</text>
        </view>

        {/* 2. 3 Equal Engineer Cards (Strictly Equal Weight) */}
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
                        binderror={() =>
                          setFailedAvatars((prev) => ({ ...prev, [member.key]: true }))
                        }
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
                        void handleDmMember(member.username);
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
                      bindtap={() => openExternalUrl(member.cvUrl)}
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

        {/* 3. Interactive 5-Layer Code & Cafe Architecture Selector */}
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
                  bindtap={() => setSelectedLayerId(layer.id)}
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

        {/* 4. Live Rust API Telemetry Card */}
        <view className="card-surface about-status-card">
          <view className="about-status-header">
            <text className="about-card-title">{t('pages.about.statusTitle')}</text>
            <view
              className={
                checking && !isOnline
                  ? 'about-status-pill about-status-pill--checking'
                  : isOnline
                    ? 'about-status-pill about-status-pill--online'
                    : 'about-status-pill about-status-pill--offline'
              }
            >
              <view
                className={
                  checking && !isOnline
                    ? 'about-status-dot about-status-dot--checking'
                    : isOnline
                      ? 'about-status-dot about-status-dot--online'
                      : 'about-status-dot about-status-dot--offline'
                }
              />
              <text
                className={
                  checking && !isOnline
                    ? 'about-status-pill-text about-status-pill-text--checking'
                    : isOnline
                      ? 'about-status-pill-text about-status-pill-text--online'
                      : 'about-status-pill-text about-status-pill-text--offline'
                }
              >
                {checking && !isOnline
                  ? t('pages.about.statusChecking')
                  : isOnline
                    ? t('pages.about.statusOnline')
                    : t('pages.about.statusOffline')}
              </text>
            </view>
          </view>

          <view className="about-kv-list">
            <view className="about-kv-row">
              <text className="about-kv-label">{t('pages.about.serviceLabel')}</text>
              <text className="about-kv-value">
                {about?.name || (isOnline ? 'Code & Cafe Rust API' : '-')}
              </text>
            </view>

            <view className="about-kv-row">
              <text className="about-kv-label">{t('pages.about.statusRtt')}</text>
              <text className="about-kv-value">
                {rttMs !== null && isOnline ? `${rttMs} ms` : '-'}
              </text>
            </view>

            <view className="about-kv-row">
              <text className="about-kv-label">{t('pages.about.uptimeLabel')}</text>
              <text className="about-kv-value">
                {health ? formatUptime(health.uptime) : '-'}
              </text>
            </view>

            {!!formattedTimestamp && (
              <view className="about-kv-row">
                <text className="about-kv-label">{t('pages.about.timestampLabel')}</text>
                <text className="about-kv-value">{formattedTimestamp}</text>
              </view>
            )}

            <view className="about-kv-row about-kv-row--stacked">
              <text className="about-kv-label">{t('pages.about.apiBaseLabel')}</text>
              <text className="about-kv-value about-kv-value--stacked about-kv-value--mono">
                {apiBaseInfo}
              </text>
            </view>
          </view>

          {!!statusError && !isOnline && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{statusError}</text>
            </view>
          )}

          <view className="about-telemetry-actions">
            <view
              className={
                checking
                  ? 'btn-outline about-refresh-btn btn-primary--disabled'
                  : 'btn-outline about-refresh-btn'
              }
              accessibility-element
              accessibility-label={t('pages.about.refreshStatus')}
              bindtap={() => {
                if (!checking) {
                  void fetchBackendStatus();
                }
              }}
            >
              <NavIcon name="refresh" size={16} color={primaryIconColor} />
              <text className="btn-outline-text">
                {checking ? t('pages.about.statusChecking') : t('pages.about.refreshStatus')}
              </text>
            </view>

            <view
              className="btn-primary about-web-link-btn"
              accessibility-element
              accessibility-label={t('pages.about.openWebAbout')}
              bindtap={() => openExternalUrl(`${CODE_AND_CAFE_WEB_URL}/about`)}
            >
              <NavIcon name="external-link" size={16} color="#ffffff" />
              <text className="btn-primary-text">{t('pages.about.openWebAbout')}</text>
            </view>
          </view>
        </view>
      </view>
    </scroll-view>
  );
}
