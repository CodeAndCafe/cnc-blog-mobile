import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';
import dayjs from 'dayjs';

import {
  ApiError,
  createPost,
  getAbout,
  getCategories,
  getEffectiveApiBaseUrl,
  getHealth,
  resolveMediaUrl,
} from '../api/client';
import { BrandLogo } from '../components/BrandLogo';
import { CategoryTag } from '../components/CategoryTag';
import { HtmlRichContent } from '../components/HtmlRichContent';
import { LynxInput } from '../components/LynxInput';
import { PostCard } from '../components/PostCard';
import { useApp } from '../store/AppContext';
import type { IAboutResponse, IHealthResponse, IPostItem } from '../types/models';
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
  const lower = trimmed.toLowerCase();
  if (
    !lower.startsWith('http://') &&
    !lower.startsWith('https://') &&
    !lower.startsWith('/images/')
  ) {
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
  cleaned = cleaned.replace(
    /\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    '',
  );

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

export function NewPostScreen() {
  const { t, auth, navigateTab, openPost, bumpPostsVersion } = useApp();

  const [mode, setMode] = useState<ComposerMode>('edit');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [image, setImage] = useState('');
  const [coverPreviewError, setCoverPreviewError] = useState(false);
  const [failedPresets, setFailedPresets] = useState<Record<string, boolean>>({});
  const [categories, setCategories] = useState<string[]>([]);
  const [categoryInput, setCategoryInput] = useState('');
  const [categorySuggestions, setCategorySuggestions] = useState<string[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [content, setContent] = useState('');

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const formattedContent = useMemo(() => formatContentToHtml(content), [content]);
  const isCategoryLimitReached = categories.length >= MAX_CATEGORIES;
  const resolvedCoverPreview = useMemo(() => resolveMediaUrl(image), [image]);

  useEffect(() => {
    setCoverPreviewError(false);
  }, [resolvedCoverPreview]);

  const previewPost = useMemo<IPostItem>(
    () => ({
      id: 'draft-preview',
      _id: 'draft-preview',
      title: title.trim() || t('pages.newPost.postTitlePlaceholder'),
      description: description.trim() || t('pages.newPost.descriptionPlaceholder'),
      content: formattedContent,
      image: resolvedCoverPreview,
      categories,
      slug: 'draft-preview',
      createdAt: new Date().toISOString(),
      user_id: auth.userId ?? undefined,
      author: auth.user?.username ?? t('common.anonymous'),
    }),
    [
      title,
      description,
      formattedContent,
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
    setMode('edit');
  }, []);

  const handlePublish = useCallback(async () => {
    if (submitting) {
      return;
    }

    const nextErrors: FieldErrors = {};
    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    const cleanImage = image.trim();
    const cleanContent = formattedContent.trim();

    if (!cleanTitle) {
      nextErrors.title = t('pages.newPost.validation_title');
    }
    if (!cleanDescription) {
      nextErrors.description = t('pages.newPost.validation_description');
    }
    if (!cleanImage) {
      nextErrors.image = t('pages.newPost.validation_image');
    } else if (!isAllowedCoverImageUrl(cleanImage)) {
      nextErrors.image = t('pages.newPost.validation_image_url');
    }
    if (categories.length === 0) {
      nextErrors.categories = t('pages.newPost.validation_categories');
    }
    if (!cleanContent) {
      nextErrors.content = t('pages.newPost.validation_content');
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setSubmitError(Object.values(nextErrors)[0] ?? t('pages.newPost.publishFailed'));
      if (mode === 'preview') {
        setMode('edit');
      }
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setSubmitting(true);

    try {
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
    } catch (err) {
      const errMessage =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : t('pages.newPost.publishFailed');
      setSubmitError(errMessage || t('pages.newPost.publishFailed'));
    } finally {
      setSubmitting(false);
    }
  }, [
    submitting,
    title,
    description,
    image,
    categories,
    formattedContent,
    t,
    mode,
    auth.token,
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
              <text className="compose-gate-badge-text">✎</text>
            </view>
            <text className="compose-gate-title">{t('pages.newPost.authRequiredTitle')}</text>
            <text className="compose-gate-message">{t('pages.newPost.authRequiredMessage')}</text>
            <view
              className="btn-primary compose-gate-cta"
              bindtap={() => navigateTab('account')}
            >
              <text className="btn-primary-text">{t('pages.newPost.goToLogin')}</text>
            </view>
          </view>
        </view>
      </scroll-view>
    );
  }

  return (
    <scroll-view className="screen-scroll" scroll-orientation="vertical">
      <view className="screen-container write-about-screen">
        <view className="compose-header">
          <text className="section-heading">{t('pages.newPost.title')}</text>
          <text className="muted-text">{t('pages.newPost.subtitle')}</text>
        </view>

        <view className="compose-segmented">
          <view
            className={
              mode === 'edit'
                ? 'compose-segment compose-segment--active'
                : 'compose-segment'
            }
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
                ? 'compose-segment compose-segment--active'
                : 'compose-segment'
            }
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
                  setTitle(val);
                  clearFieldError('title');
                }}
                confirmType="next"
                error={fieldErrors.title}
                disabled={submitting}
              />

              <LynxInput
                label={t('pages.newPost.description')}
                placeholder={t('pages.newPost.descriptionPlaceholder')}
                value={description}
                onChange={(val) => {
                  setDescription(val);
                  clearFieldError('description');
                }}
                multiline
                rows={3}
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
                      bindtap={() => {
                        if (submitting) {
                          return;
                        }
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
                      >
                        {preset.label}
                      </text>
                    </view>
                  );
                })}
              </view>

              <LynxInput
                placeholder={t('pages.newPost.coverImagePlaceholder')}
                value={image}
                onChange={(val) => {
                  setImage(val);
                  setCoverPreviewError(false);
                  clearFieldError('image');
                }}
                error={fieldErrors.image}
                disabled={submitting}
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
                    disabled={submitting || isCategoryLimitReached}
                    error={fieldErrors.categories}
                  />
                </view>
                <view
                  className={
                    submitting || isCategoryLimitReached || !categoryInput.trim()
                      ? 'btn-outline category-add-btn category-add-btn--disabled'
                      : 'btn-outline category-add-btn'
                  }
                  bindtap={() => {
                    if (!submitting && !isCategoryLimitReached) {
                      addCategory(categoryInput);
                    }
                  }}
                >
                  <text className="btn-outline-text">{t('pages.newPost.addCategory')}</text>
                </view>
              </view>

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
                  setContent(val);
                  clearFieldError('content');
                }}
                multiline
                rows={8}
                error={fieldErrors.content}
                disabled={submitting}
              />
            </view>
          </view>
        )}

        <view className="compose-actions-row">
          <view
            className={
              submitting
                ? 'btn-outline compose-reset-btn btn-primary--disabled'
                : 'btn-outline compose-reset-btn'
            }
            bindtap={() => {
              if (!submitting) {
                resetForm();
              }
            }}
          >
            <text className="btn-outline-text">{t('pages.newPost.clearBtn')}</text>
          </view>

          <view
            className={
              submitting
                ? 'btn-primary compose-publish-btn btn-primary--disabled'
                : 'btn-primary compose-publish-btn'
            }
            bindtap={() => {
              void handlePublish();
            }}
          >
            <text className="btn-primary-text">
              {submitting ? t('pages.newPost.publishing') : t('pages.newPost.publishBtn')}
            </text>
          </view>
        </view>
      </view>
    </scroll-view>
  );
}

export function AboutScreen() {
  const { t } = useApp();

  const [health, setHealth] = useState<IHealthResponse | null>(null);
  const [about, setAbout] = useState<IAboutResponse | null>(null);
  const [checking, setChecking] = useState(true);
  const [statusError, setStatusError] = useState<string | null>(null);

  const mountedRef = useRef(true);

  const apiBaseInfo = useMemo(() => {
    const base = getEffectiveApiBaseUrl();
    return base || t('pages.about.devProxyLabel');
  }, [t]);

  const fetchBackendStatus = useCallback(async () => {
    setChecking(true);
    setStatusError(null);

    const [healthRes, aboutRes] = await Promise.allSettled([getHealth(), getAbout()]);

    if (!mountedRef.current) {
      return;
    }

    const nextHealth = healthRes.status === 'fulfilled' ? healthRes.value : null;
    const nextAbout = aboutRes.status === 'fulfilled' ? aboutRes.value : null;

    setHealth(nextHealth);
    setAbout(nextAbout);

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
            : t('pages.about.offline');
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
        <view className="about-hero">
          <BrandLogo variant="auth" showTagline tagline={t('common.tagline')} />
          <view className="about-eyebrow">
            <text className="about-eyebrow-text">{t('pages.about.title')}</text>
          </view>
          <text className="about-hero-title">{t('pages.about.welcome')}</text>
          <text className="about-hero-subtitle">{t('pages.about.description')}</text>
        </view>

        <view className="about-quote-card">
          <text className="about-quote-text">{t('pages.about.quote')}</text>
        </view>

        <view className="card-surface about-status-card">
          <view className="about-status-header">
            <text className="about-card-title">{t('pages.about.backendStatus')}</text>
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
                  ? t('pages.about.checking')
                  : isOnline
                    ? t('pages.about.online')
                    : t('pages.about.offline')}
              </text>
            </view>
          </view>

          <view className="about-kv-list">
            <view className="about-kv-row">
              <text className="about-kv-label">{t('pages.about.apiName')}</text>
              <text className="about-kv-value">
                {about?.name || (isOnline ? 'Code & Cafe Rust API' : '—')}
              </text>
            </view>

            <view className="about-kv-row">
              <text className="about-kv-label">{t('pages.about.uptime')}</text>
              <text className="about-kv-value">
                {health ? formatUptime(health.uptime) : '—'}
              </text>
            </view>

            {!!formattedTimestamp && (
              <view className="about-kv-row">
                <text className="about-kv-label">{t('pages.about.timestamp')}</text>
                <text className="about-kv-value">{formattedTimestamp}</text>
              </view>
            )}

            <view className="about-kv-row">
              <text className="about-kv-label">{t('pages.about.apiBase')}</text>
              <text className="about-kv-value about-kv-value--mono">{apiBaseInfo}</text>
            </view>
          </view>

          {!!statusError && !isOnline && (
            <view className="status-banner status-banner--error">
              <text className="status-banner-text status-banner-text--error">{statusError}</text>
            </view>
          )}

          <view
            className={
              checking
                ? 'btn-outline about-refresh-btn btn-primary--disabled'
                : 'btn-outline about-refresh-btn'
            }
            bindtap={() => {
              if (!checking) {
                void fetchBackendStatus();
              }
            }}
          >
            <text className="btn-outline-text">
              {checking ? t('pages.about.checking') : t('pages.about.refreshStatus')}
            </text>
          </view>
        </view>

        <view className="card-surface about-stack-card">
          <text className="about-card-title">{t('pages.about.techStackTitle')}</text>
          <text className="about-stack-headline">
            LynxJS ReactLynx + TypeScript + Rust Axum API
          </text>
          <text className="muted-text">{t('pages.about.techStackDesc')}</text>
          <view className="about-stack-badges">
            <view className="about-stack-badge">
              <text className="about-stack-badge-text">LynxJS ReactLynx</text>
            </view>
            <view className="about-stack-badge">
              <text className="about-stack-badge-text">TypeScript</text>
            </view>
            <view className="about-stack-badge">
              <text className="about-stack-badge-text">Rust Axum API</text>
            </view>
          </view>
        </view>
      </view>
    </scroll-view>
  );
}
