import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';
import dayjs from 'dayjs';

import {
  ApiError,
  canEditPost,
  createPost,
  deletePost,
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
import { DeletePostSheet } from '../components/DeletePostSheet';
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
  ICreatePostPayload,
  IHealthResponse,
  IPostItem,
  IPostTranslations,
  IUpdatePostPayload,
  LanguageCode,
} from '../types/models';
import {
  POST_LOCALE_ORDER,
  POST_LOCALE_SHORT_LABELS,
  isSupportedPostLocale,
} from '../utils/postLocalization';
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

interface LocaleDraft {
  title: string;
  description: string;
  content: string;
}

type LocaleDrafts = Record<LanguageCode, LocaleDraft>;
type DraftStatus = 'empty' | 'partial' | 'complete';

function createEmptyDrafts(): LocaleDrafts {
  return {
    vi: { title: '', description: '', content: '' },
    en: { title: '', description: '', content: '' },
    ja: { title: '', description: '', content: '' },
  };
}

function getDraftStatus(draft: LocaleDraft): DraftStatus {
  const hasTitle = draft.title.trim().length > 0;
  const hasDesc = draft.description.trim().length > 0;
  const hasContent = draft.content.trim().length > 0;
  if (!hasTitle && !hasDesc && !hasContent) {
    return 'empty';
  }
  if (hasTitle && hasDesc && hasContent) {
    return 'complete';
  }
  return 'partial';
}

function hasPostBodyContent(post: IPostItem | null | undefined): boolean {
  if (!post) {
    return false;
  }
  if (post.content?.trim()) {
    return true;
  }
  if (post.translations && typeof post.translations === 'object') {
    return POST_LOCALE_ORDER.some((loc) => Boolean(post.translations?.[loc]?.content?.trim()));
  }
  return false;
}

function seedDraftsFromPost(
  post: IPostItem | null | undefined,
  appLocale: LanguageCode,
): {
  drafts: LocaleDrafts;
  defaultLocale: LanguageCode;
  activeLocale: LanguageCode;
} {
  const safeAppLocale: LanguageCode = isSupportedPostLocale(appLocale) ? appLocale : 'vi';
  if (!post) {
    return {
      drafts: createEmptyDrafts(),
      defaultLocale: safeAppLocale,
      activeLocale: safeAppLocale,
    };
  }

  const resolvedDefault: LanguageCode = isSupportedPostLocale(post.defaultLocale)
    ? post.defaultLocale
    : 'vi';
  const drafts = createEmptyDrafts();

  if (post.translations && typeof post.translations === 'object') {
    for (const loc of POST_LOCALE_ORDER) {
      const entry = post.translations[loc];
      if (entry) {
        drafts[loc] = {
          title: typeof entry.title === 'string' ? entry.title : '',
          description: typeof entry.description === 'string' ? entry.description : '',
          content: typeof entry.content === 'string' ? entry.content : '',
        };
      }
    }
  }

  if (
    getDraftStatus(drafts[resolvedDefault]) === 'empty' &&
    (post.title?.trim() || post.description?.trim() || post.content?.trim())
  ) {
    drafts[resolvedDefault] = {
      title: post.title || '',
      description: post.description || '',
      content: post.content || '',
    };
  } else if (!drafts[resolvedDefault].content.trim() && post.content?.trim()) {
    drafts[resolvedDefault] = {
      ...drafts[resolvedDefault],
      content: post.content,
    };
  }

  const activeLocale: LanguageCode =
    getDraftStatus(drafts[safeAppLocale]) !== 'empty' ? safeAppLocale : resolvedDefault;

  return {
    drafts,
    defaultLocale: resolvedDefault,
    activeLocale,
  };
}

export interface NewPostScreenProps {
  editingSlugOrId?: string;
  initialPost?: IPostItem;
}

export function NewPostScreen({ editingSlugOrId, initialPost }: NewPostScreenProps = {}) {
  const {
    t,
    locale,
    auth,
    navigateAuth,
    openPost,
    bumpPostsVersion,
    goBack,
    finishEditPost,
    finishDeletePost,
  } = useApp();

  const isEditMode = Boolean(editingSlugOrId);
  const primaryIconColor = 'var(--color-01)';

  const [initialSeed] = useState(() => seedDraftsFromPost(initialPost, locale));

  const [mode, setMode] = useState<ComposerMode>('edit');
  const [editingPost, setEditingPost] = useState<IPostItem | null>(initialPost ?? null);
  const [loadingExisting, setLoadingExisting] = useState<boolean>(
    Boolean(editingSlugOrId && !hasPostBodyContent(initialPost)),
  );
  const [loadExistingError, setLoadExistingError] = useState<string | null>(null);
  const [loadExistingTick, setLoadExistingTick] = useState<number>(0);

  const initialCoverImage = initialPost?.image || initialPost?.rawImage || '';
  const [drafts, setDrafts] = useState<LocaleDrafts>(() => initialSeed.drafts);
  const [defaultLocale, setDefaultLocale] = useState<LanguageCode>(() => initialSeed.defaultLocale);
  const [activeLocale, setActiveLocale] = useState<LanguageCode>(() => initialSeed.activeLocale);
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
  const [confirmReset, setConfirmReset] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteSheetOpen, setDeleteSheetOpen] = useState(false);
  const [deletingPost, setDeletingPost] = useState(false);
  const [deletePostError, setDeletePostError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const initialPostRef = useRef<IPostItem | undefined>(initialPost);
  initialPostRef.current = initialPost;
  const originalImageRef = useRef<string>(initialCoverImage);
  const hasUserEditedRef = useRef<boolean>(false);
  const hasUserSwitchedTabRef = useRef<boolean>(false);
  const localeRef = useRef<LanguageCode>(locale);
  localeRef.current = locale;

  const activeDraft = drafts[activeLocale];
  const title = activeDraft.title;
  const description = activeDraft.description;
  const content = activeDraft.content;

  const formattedContent = useMemo(() => formatContentToHtml(content), [content]);
  const isCategoryLimitReached = categories.length >= MAX_CATEGORIES;
  const resolvedCoverPreview = useMemo(() => resolveMediaUrl(image), [image]);
  const completedLocalesCount = useMemo(
    () => POST_LOCALE_ORDER.filter((loc) => getDraftStatus(drafts[loc]) === 'complete').length,
    [drafts],
  );

  useEffect(() => {
    if (!isEditMode && !hasUserEditedRef.current && !hasUserSwitchedTabRef.current) {
      const safeLocale: LanguageCode = isSupportedPostLocale(locale) ? locale : 'vi';
      setActiveLocale(safeLocale);
      setDefaultLocale(safeLocale);
    }
  }, [locale, isEditMode]);

  useEffect(() => {
    if (!editingSlugOrId || !auth.isLoggedIn) {
      return;
    }
    let cancelled = false;
    const hasSeedContent = hasPostBodyContent(initialPostRef.current);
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
          const seeded = seedDraftsFromPost(fresh, localeRef.current);
          setDrafts(seeded.drafts);
          setDefaultLocale(seeded.defaultLocale);
          if (!hasUserSwitchedTabRef.current) {
            setActiveLocale(seeded.activeLocale);
          }
          setImage(freshCover);
          setCategories(fresh.categories ? [...fresh.categories] : []);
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

  const isDirty = useMemo(() => {
    const anyDraftText = POST_LOCALE_ORDER.some((loc) => {
      const d = drafts[loc];
      return Boolean(d.title.trim() || d.description.trim() || d.content.trim());
    });
    return Boolean(
      anyDraftText || image.trim() || categories.length > 0 || categoryInput.trim(),
    );
  }, [drafts, image, categories.length, categoryInput]);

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

  const updateActiveDraftField = useCallback(
    (field: keyof LocaleDraft, value: string) => {
      hasUserEditedRef.current = true;
      setDrafts((prev) => ({
        ...prev,
        [activeLocale]: {
          ...prev[activeLocale],
          [field]: value,
        },
      }));
    },
    [activeLocale],
  );

  const handleSelectLocaleTab = useCallback((nextLocale: LanguageCode) => {
    hasUserSwitchedTabRef.current = true;
    setActiveLocale(nextLocale);
    setFieldErrors((prev) => {
      if (!prev.title && !prev.description && !prev.content) {
        return prev;
      }
      const next = { ...prev };
      delete next.title;
      delete next.description;
      delete next.content;
      return next;
    });
  }, []);

  const resetForm = useCallback(() => {
    const safeLocale: LanguageCode = isSupportedPostLocale(locale) ? locale : 'vi';
    setDrafts(createEmptyDrafts());
    setActiveLocale(safeLocale);
    setDefaultLocale(safeLocale);
    hasUserEditedRef.current = false;
    hasUserSwitchedTabRef.current = false;
    setImage('');
    setCoverPreviewError(false);
    setCategories([]);
    setCategoryInput('');
    setCategorySuggestions([]);
    setFieldErrors({});
    setSubmitError(null);
    setConfirmReset(false);
    setMode('edit');
  }, [locale]);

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

  const handleOpenDeleteSheet = useCallback(() => {
    if (!isEditMode || !isAuthorizedToEdit || submitting || uploadingCover || deletingPost) {
      return;
    }
    setDeletePostError(null);
    setDeleteSheetOpen(true);
  }, [isEditMode, isAuthorizedToEdit, submitting, uploadingCover, deletingPost]);

  const handleCloseDeleteSheet = useCallback(() => {
    if (deletingPost) {
      return;
    }
    setDeleteSheetOpen(false);
    setDeletePostError(null);
  }, [deletingPost]);

  const handleConfirmDeletePost = useCallback(async () => {
    if (!isEditMode || !editingSlugOrId || !isAuthorizedToEdit || deletingPost) {
      return;
    }
    const targetRef = editingPost?.slug || editingPost?.id || editingSlugOrId;
    if (!targetRef) {
      return;
    }
    setDeletingPost(true);
    setDeletePostError(null);
    try {
      await deletePost(targetRef, auth.token);
      setDeleteSheetOpen(false);
      finishDeletePost(targetRef);
    } catch (err: unknown) {
      const errMessage =
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : t('pages.deletePost.deleteFailed');
      setDeletePostError(errMessage || t('pages.deletePost.deleteFailed'));
    } finally {
      setDeletingPost(false);
    }
  }, [
    isEditMode,
    editingSlugOrId,
    isAuthorizedToEdit,
    deletingPost,
    editingPost,
    auth.token,
    finishDeletePost,
    t,
  ]);

  const handlePublish = useCallback(async () => {
    if (submitting || uploadingCover || deletingPost) {
      return;
    }
    setConfirmReset(false);

    const cleanImage = image.trim();
    const isUnchangedLegacyImage =
      isEditMode &&
      cleanImage.length > 0 &&
      cleanImage === originalImageRef.current.trim();

    const normalizedTranslations: IPostTranslations = {};
    const completedLocales: LanguageCode[] = [];
    let firstPartialLocale: LanguageCode | null = null;
    let partialFieldErrors: FieldErrors = {};

    for (const loc of POST_LOCALE_ORDER) {
      const rawDraft = drafts[loc];
      const cleanTitle = rawDraft.title.trim();
      const cleanDescription = rawDraft.description.trim();
      const cleanContent = formatContentToHtml(rawDraft.content).trim();
      const hasAny = Boolean(cleanTitle || cleanDescription || cleanContent);
      const hasAll = Boolean(cleanTitle && cleanDescription && cleanContent);

      if (hasAll) {
        completedLocales.push(loc);
        normalizedTranslations[loc] = {
          title: cleanTitle,
          description: cleanDescription,
          content: cleanContent,
        };
      } else if (hasAny && !firstPartialLocale) {
        firstPartialLocale = loc;
        partialFieldErrors = {};
        if (!cleanTitle) {
          partialFieldErrors.title = t('pages.newPost.validation_title');
        }
        if (!cleanDescription) {
          partialFieldErrors.description = t('pages.newPost.validation_description');
        }
        if (!cleanContent) {
          partialFieldErrors.content = t('pages.newPost.validation_content');
        }
      }
    }

    const nextErrors: FieldErrors = {};

    if (!isEditMode && !cleanImage) {
      nextErrors.image = t('pages.newPost.validation_image');
    } else if (cleanImage && !isUnchangedLegacyImage && !isAllowedCoverImageUrl(cleanImage)) {
      nextErrors.image = t('pages.newPost.validation_image_url');
    }
    if (!isEditMode && categories.length === 0) {
      nextErrors.categories = t('pages.newPost.validation_categories');
    }

    if (firstPartialLocale) {
      Object.assign(nextErrors, partialFieldErrors);
      setActiveLocale(firstPartialLocale);
      setFieldErrors(nextErrors);
      const localeName = t(`common.language.${firstPartialLocale}`);
      setSubmitError(
        completedLocales.length > 0 || firstPartialLocale !== activeLocale
          ? t('pages.newPost.validation_incomplete_locale', { language: localeName })
          : (Object.values(partialFieldErrors)[0] ??
              t('pages.newPost.validation_incomplete_locale', { language: localeName })),
      );
      if (mode === 'preview') {
        setMode('edit');
      }
      return;
    }

    if (completedLocales.length === 0) {
      nextErrors.title = t('pages.newPost.validation_title');
      nextErrors.description = t('pages.newPost.validation_description');
      nextErrors.content = t('pages.newPost.validation_content');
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

    const effectiveDefaultLocale: LanguageCode = completedLocales.includes(defaultLocale)
      ? defaultLocale
      : completedLocales.includes(activeLocale)
        ? activeLocale
        : completedLocales[0];

    const primaryEntry = normalizedTranslations[effectiveDefaultLocale]!;
    const cleanTitle = primaryEntry.title;
    const cleanDescription = primaryEntry.description;
    const cleanContent = primaryEntry.content ?? '';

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
          defaultLocale: effectiveDefaultLocale,
          translations: normalizedTranslations,
        };
        const res = await updatePost(targetRef, updatePayload, auth.token ?? undefined);
        finishEditPost(res.post);
      } else {
        const createPayload: ICreatePostPayload = {
          title: cleanTitle,
          description: cleanDescription,
          image: cleanImage,
          categories,
          content: cleanContent,
          defaultLocale: effectiveDefaultLocale,
          translations: normalizedTranslations,
        };
        const res = await createPost(createPayload, auth.token ?? undefined);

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
    deletingPost,
    drafts,
    defaultLocale,
    activeLocale,
    image,
    categories,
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

  if (isEditMode && loadingExisting && !hasPostBodyContent(editingPost)) {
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

  if (isEditMode && loadExistingError && !hasPostBodyContent(editingPost)) {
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
          <view className="compose-header-row">
            <view className="compose-header">
              <text className="section-heading">
                {isEditMode ? t('pages.editPost.title') : t('pages.newPost.title')}
              </text>
              <text className="muted-text">
                {isEditMode ? t('pages.editPost.subtitle') : t('pages.newPost.subtitle')}
              </text>
            </view>

            {isEditMode && isAuthorizedToEdit && (
              <view
                className={
                  submitting || uploadingCover || deletingPost
                    ? 'btn-danger compose-delete-btn btn-primary--disabled'
                    : 'btn-danger compose-delete-btn'
                }
                accessibility-element
                accessibility-label={t('pages.editPost.deleteBtn')}
                accessibility-traits="button"
                bindtap={handleOpenDeleteSheet}
              >
                <NavIcon name="trash" size={15} color="var(--danger-ink)" />
                <text className="btn-danger-text compose-delete-btn-text" text-maxline="1">
                  {t('pages.editPost.deleteBtn')}
                </text>
              </view>
            )}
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

          <view className="card-surface compose-locale-card">
            <view className="compose-locale-header">
              <text className="compose-locale-title">{t('pages.newPost.languageVersions')}</text>
              <text className="compose-locale-summary" text-maxline="1">
                {t('pages.newPost.completedLanguages', {
                  count: completedLocalesCount,
                  total: POST_LOCALE_ORDER.length,
                })}
              </text>
            </view>

            <view className="compose-locale-tabs">
              {POST_LOCALE_ORDER.map((loc) => {
                const isActive = activeLocale === loc;
                const isDefault = defaultLocale === loc;
                const status = getDraftStatus(drafts[loc]);
                return (
                  <view
                    key={loc}
                    className={
                      isActive
                        ? 'compose-locale-tab compose-locale-tab--active'
                        : 'compose-locale-tab'
                    }
                    accessibility-element={true}
                    accessibility-label={`${POST_LOCALE_SHORT_LABELS[loc]} ${t(`common.language.${loc}`)}`}
                    accessibility-traits={isActive ? 'selected' : 'button'}
                    bindtap={() => handleSelectLocaleTab(loc)}
                  >
                    <view
                      className={
                        status === 'complete'
                          ? 'compose-locale-dot compose-locale-dot--complete'
                          : status === 'partial'
                            ? 'compose-locale-dot compose-locale-dot--partial'
                            : 'compose-locale-dot'
                      }
                    />
                    <text
                      className={
                        isActive
                          ? 'compose-locale-tab-code compose-locale-tab-code--active'
                          : 'compose-locale-tab-code'
                      }
                    >
                      {POST_LOCALE_SHORT_LABELS[loc]}
                    </text>
                    {isDefault && (
                      <view
                        className={
                          isActive
                            ? 'compose-locale-default-tag compose-locale-default-tag--active'
                            : 'compose-locale-default-tag'
                        }
                      >
                        <text
                          className={
                            isActive
                              ? 'compose-locale-default-tag-text compose-locale-default-tag-text--active'
                              : 'compose-locale-default-tag-text'
                          }
                          text-maxline="1"
                        >
                          {t('pages.newPost.defaultLocaleBadge')}
                        </text>
                      </view>
                    )}
                  </view>
                );
              })}
            </view>

            <view className="compose-locale-footer">
              <text className="compose-locale-active-hint" text-maxline="1">
                {t('pages.newPost.editingLanguageHint', {
                  language: t(`common.language.${activeLocale}`),
                })}
              </text>
              {defaultLocale !== activeLocale && (
                <view
                  className="compose-set-default-btn"
                  accessibility-element={true}
                  accessibility-label={t('pages.newPost.setAsDefault')}
                  accessibility-traits="button"
                  bindtap={() => {
                    hasUserEditedRef.current = true;
                    setDefaultLocale(activeLocale);
                  }}
                >
                  <text className="compose-set-default-text" text-maxline="1">
                    {t('pages.newPost.setAsDefault')}
                  </text>
                </view>
              )}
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
                    updateActiveDraftField('title', val);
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
                    updateActiveDraftField('description', val);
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
                    updateActiveDraftField('content', val);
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
                  submitting || uploadingCover || deletingPost
                    ? 'btn-outline compose-reset-btn btn-primary--disabled'
                    : 'btn-outline compose-reset-btn'
                }
                accessibility-element
                accessibility-label={t('common.cancel')}
                bindtap={() => {
                  if (!submitting && !uploadingCover && !deletingPost) {
                    goBack();
                  }
                }}
              >
                <text className="btn-outline-text">{t('common.cancel')}</text>
              </view>

              <view
                className={
                  submitting || uploadingCover || deletingPost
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

      {isEditMode && (
        <DeletePostSheet
          open={deleteSheetOpen}
          postTitle={title.trim() || editingPost?.title || editingSlugOrId || ''}
          deleting={deletingPost}
          error={deletePostError}
          onCancel={handleCloseDeleteSheet}
          onConfirm={() => {
            void handleConfirmDeletePost();
          }}
        />
      )}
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
