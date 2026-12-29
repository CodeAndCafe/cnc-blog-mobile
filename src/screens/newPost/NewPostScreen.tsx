import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  canEditPost,
  createPost,
  deletePost,
  getCategories,
  getPostDetail,
  resolveMediaUrl,
  updatePost,
} from '../../api/client';
import { DeletePostSheet } from '../../components/DeletePostSheet';
import { useApp } from '../../store/AppContext';
import type {
  ICreatePostPayload,
  IPostItem,
  IUpdatePostPayload,
  LanguageCode,
} from '../../types/models';
import { POST_LOCALE_ORDER, isSupportedPostLocale } from '../../utils/postLocalization';
import { previewDraftPostSlug } from '../../utils/postSlug';
import { ComposerEditorBody } from './ComposerEditorBody';
import { ComposerFooterBar } from './ComposerFooterBar';
import {
  AuthRequiredGate,
  LoadErrorGate,
  LoadingExistingGate,
  UnauthorizedEditGate,
} from './ComposerGateViews';
import { validateAndBuildPostDraft } from './buildPublishPayload';
import {
  CATEGORY_DEBOUNCE_MS,
  MAX_CATEGORIES,
  createEmptyDrafts,
  formatContentToHtml,
  getDraftStatus,
  hasPostBodyContent,
  seedDraftsFromPost,
  type ComposerMode,
  type FieldErrors,
  type LocaleDraft,
  type LocaleDrafts,
} from './draftHelpers';
import { uploadPostCoverImage } from './uploadCoverHelper';

export interface NewPostScreenProps {
  editingSlugOrId?: string;
  initialPost?: IPostItem;
}

export function NewPostScreen({ editingSlugOrId, initialPost }: NewPostScreenProps = {}) {
  if (__MAIN_THREAD__) return null;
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
  const slugPreview = useMemo(
    () => (isEditMode ? previewDraftPostSlug(editingPost, drafts, defaultLocale, activeLocale) : null),
    [isEditMode, editingPost, drafts, defaultLocale, activeLocale],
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

  useEffect(() => {
    setCoverPreviewError(false);
  }, [resolvedCoverPreview]);

  useEffect(() => {
    if (!isDirty && confirmReset) {
      setConfirmReset(false);
    }
  }, [isDirty, confirmReset]);

  const previewPost = useMemo<IPostItem>(
    () => ({
      id: editingPost?.id || 'draft-preview',
      _id: editingPost?._id || editingPost?.id || 'draft-preview',
      title: title.trim() || t('pages.newPost.postTitlePlaceholder'),
      description: description.trim() || t('pages.newPost.descriptionPlaceholder'),
      content: formattedContent,
      image: coverPreviewError ? '' : resolvedCoverPreview,
      categories,
      slug: slugPreview?.nextSlug || editingPost?.slug || 'draft-preview',
      createdAt: editingPost?.createdAt || new Date().toISOString(),
      updatedAt: editingPost?.updatedAt,
      user_id: editingPost?.user_id ?? auth.userId ?? undefined,
      author: editingPost?.author ?? auth.user?.username ?? t('common.anonymous'),
      ...(editingPost?.authorProfile ? { authorProfile: editingPost.authorProfile } : {}),
    }),
    [
      editingPost,
      slugPreview?.nextSlug,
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
    'background only';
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
      'background only';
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
    'background only';
    hasUserEditedRef.current = true;
    setCategories((prev) => prev.filter((item) => item !== target));
  }, []);

  const updateActiveDraftField = useCallback(
    (field: keyof LocaleDraft, value: string) => {
      'background only';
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
    'background only';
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

  const handleSetDefaultLocale = useCallback((nextLocale: LanguageCode) => {
    'background only';
    hasUserEditedRef.current = true;
    setDefaultLocale(nextLocale);
  }, []);

  const resetForm = useCallback(() => {
    'background only';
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

  const handleSelectPreset = useCallback(
    (presetUrl: string) => {
      'background only';
      if (submitting || uploadingCover) {
        return;
      }
      hasUserEditedRef.current = true;
      setImage(presetUrl);
      setCoverPreviewError(false);
      clearFieldError('image');
    },
    [submitting, uploadingCover, clearFieldError],
  );

  const handlePresetError = useCallback((presetId: string) => {
    'background only';
    setFailedPresets((prev) => ({ ...prev, [presetId]: true }));
  }, []);

  const handleChangeImage = useCallback(
    (val: string) => {
      'background only';
      hasUserEditedRef.current = true;
      setImage(val);
      setCoverPreviewError(false);
      clearFieldError('image');
    },
    [clearFieldError],
  );

  const handleUploadCoverImage = useCallback(async () => {
    'background only';
    if (submitting || uploadingCover) {
      return;
    }
    setUploadingCover(true);
    setSubmitError(null);
    clearFieldError('image');

    try {
      const outcome = await uploadPostCoverImage(auth.token, t);
      if (outcome.status === 'cancelled') {
        return;
      }
      if (outcome.status === 'error') {
        setFieldErrors((prev) => ({ ...prev, image: outcome.errorMessage }));
        setSubmitError(outcome.errorMessage);
        return;
      }
      hasUserEditedRef.current = true;
      setImage(outcome.resolvedUrl);
      setCoverPreviewError(false);
      clearFieldError('image');
    } finally {
      setUploadingCover(false);
    }
  }, [submitting, uploadingCover, auth.token, clearFieldError, t]);

  const handleOpenDeleteSheet = useCallback(() => {
    'background only';
    if (!isEditMode || !isAuthorizedToEdit || submitting || uploadingCover || deletingPost) {
      return;
    }
    setDeletePostError(null);
    setDeleteSheetOpen(true);
  }, [isEditMode, isAuthorizedToEdit, submitting, uploadingCover, deletingPost]);

  const handleCloseDeleteSheet = useCallback(() => {
    'background only';
    if (deletingPost) {
      return;
    }
    setDeleteSheetOpen(false);
    setDeletePostError(null);
  }, [deletingPost]);

  const handleConfirmDeletePost = useCallback(async () => {
    'background only';
    if (!isEditMode || !editingSlugOrId || !isAuthorizedToEdit || deletingPost) {
      return;
    }
    const targetRef = editingPost?.slug || editingPost?.id || editingSlugOrId;
    if (!targetRef) {
      return;
    }
    const allRefs = [
      editingPost?.slug,
      editingPost?.id,
      editingPost?._id,
      initialPostRef.current?.slug,
      initialPostRef.current?.id,
      editingSlugOrId,
    ];
    setDeletingPost(true);
    setDeletePostError(null);
    try {
      const deletedRes = await deletePost(targetRef, auth.token, { previousRefs: allRefs });
      setDeleteSheetOpen(false);
      finishDeletePost([deletedRes.slug, deletedRes.postId, ...allRefs]);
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
    'background only';
    if (submitting || uploadingCover || deletingPost) {
      return;
    }
    setConfirmReset(false);

    const validated = validateAndBuildPostDraft({
      drafts,
      defaultLocale,
      activeLocale,
      image,
      originalImage: originalImageRef.current,
      categories,
      isEditMode,
      t,
    });

    if (!validated.ok) {
      if (validated.focusLocale) {
        setActiveLocale(validated.focusLocale);
      }
      setFieldErrors(validated.fieldErrors);
      setSubmitError(validated.submitError);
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
        const previousRefs = [
          editingPost?.slug,
          editingPost?.id,
          editingPost?._id,
          initialPostRef.current?.slug,
          initialPostRef.current?.id,
          editingSlugOrId,
        ];
        const updatePayload: IUpdatePostPayload = {
          title: validated.cleanTitle,
          description: validated.cleanDescription,
          content: validated.cleanContent,
          categories,
          image: validated.cleanImage,
          defaultLocale: validated.effectiveDefaultLocale,
          translations: validated.normalizedTranslations,
        };
        const res = await updatePost(targetRef, updatePayload, auth.token ?? undefined, {
          previousRefs,
        });
        finishEditPost(res.post, previousRefs);
      } else {
        const createPayload: ICreatePostPayload = {
          title: validated.cleanTitle,
          description: validated.cleanDescription,
          image: validated.cleanImage,
          categories,
          content: validated.cleanContent,
          defaultLocale: validated.effectiveDefaultLocale,
          translations: validated.normalizedTranslations,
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
      <AuthRequiredGate
        t={t}
        primaryIconColor={primaryIconColor}
        onGoToLogin={() => navigateAuth('login')}
      />
    );
  }

  if (isEditMode && loadingExisting && !hasPostBodyContent(editingPost)) {
    return <LoadingExistingGate t={t} />;
  }

  if (isEditMode && loadExistingError && !hasPostBodyContent(editingPost)) {
    return (
      <LoadErrorGate
        t={t}
        errorMessage={loadExistingError}
        onRetry={() => setLoadExistingTick((prev) => prev + 1)}
        onGoBack={goBack}
      />
    );
  }

  if (isEditMode && !loadingExisting && editingPost && !isAuthorizedToEdit) {
    return (
      <UnauthorizedEditGate
        t={t}
        primaryIconColor={primaryIconColor}
        onGoBack={goBack}
      />
    );
  }

  return (
    <view className="compose-screen-shell">
      <ComposerEditorBody
        t={t}
        primaryIconColor={primaryIconColor}
        isEditMode={isEditMode}
        isAuthorizedToEdit={isAuthorizedToEdit}
        editingPostSlug={editingPost?.slug}
        slugPreview={slugPreview}
        mode={mode}
        drafts={drafts}
        activeLocale={activeLocale}
        defaultLocale={defaultLocale}
        completedLocalesCount={completedLocalesCount}
        title={title}
        description={description}
        content={content}
        formattedContent={formattedContent}
        previewPost={previewPost}
        image={image}
        resolvedCoverPreview={resolvedCoverPreview}
        coverPreviewError={coverPreviewError}
        uploadingCover={uploadingCover}
        failedPresets={failedPresets}
        categories={categories}
        categoryInput={categoryInput}
        categorySuggestions={categorySuggestions}
        loadingSuggestions={loadingSuggestions}
        isCategoryLimitReached={isCategoryLimitReached}
        fieldErrors={fieldErrors}
        submitError={submitError}
        submitting={submitting}
        deletingPost={deletingPost}
        onOpenDeleteSheet={handleOpenDeleteSheet}
        onChangeMode={setMode}
        onSelectLocaleTab={handleSelectLocaleTab}
        onSetDefaultLocale={handleSetDefaultLocale}
        onUpdateDraftField={updateActiveDraftField}
        onClearFieldError={clearFieldError}
        onSelectPreset={handleSelectPreset}
        onPresetError={handlePresetError}
        onUploadCover={() => {
          'background only';
          void handleUploadCoverImage();
        }}
        onChangeImage={handleChangeImage}
        onCoverPreviewError={() => {
          'background only';
          setCoverPreviewError(true);
        }}
        onChangeCategoryInput={(val) => {
          'background only';
          setCategoryInput(val);
          clearFieldError('categories');
        }}
        onAddCategory={addCategory}
        onRemoveCategory={removeCategory}
      />

      <ComposerFooterBar
        t={t}
        isEditMode={isEditMode}
        submitError={submitError}
        submitting={submitting}
        uploadingCover={uploadingCover}
        deletingPost={deletingPost}
        isDirty={isDirty}
        confirmReset={confirmReset}
        onCancelEdit={goBack}
        onPublish={() => {
          'background only';
          void handlePublish();
        }}
        onRequestReset={() => {
          'background only';
          setConfirmReset(true);
        }}
        onConfirmReset={resetForm}
        onCancelReset={() => {
          'background only';
          setConfirmReset(false);
        }}
      />

      {isEditMode && (
        <DeletePostSheet
          open={deleteSheetOpen}
          postTitle={title.trim() || editingPost?.title || editingSlugOrId || ''}
          deleting={deletingPost}
          error={deletePostError}
          onCancel={handleCloseDeleteSheet}
          onConfirm={() => {
            'background only';
            void handleConfirmDeletePost();
          }}
        />
      )}
    </view>
  );
}
