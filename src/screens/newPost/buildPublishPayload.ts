import type { IPostTranslations, LanguageCode } from '../../types/models';
import { POST_LOCALE_ORDER } from '../../utils/postLocalization';
import type { TranslateFn } from '../../utils/time';
import {
  formatContentToHtml,
  isAllowedCoverImageUrl,
  type FieldErrors,
  type LocaleDrafts,
} from './draftHelpers';

export interface ValidatePostDraftInput {
  drafts: LocaleDrafts;
  defaultLocale: LanguageCode;
  activeLocale: LanguageCode;
  image: string;
  originalImage: string;
  categories: string[];
  isEditMode: boolean;
  t: TranslateFn;
}

export type ValidatePostDraftResult =
  | {
      ok: false;
      fieldErrors: FieldErrors;
      submitError: string;
      focusLocale?: LanguageCode;
    }
  | {
      ok: true;
      cleanTitle: string;
      cleanDescription: string;
      cleanContent: string;
      cleanImage: string;
      effectiveDefaultLocale: LanguageCode;
      normalizedTranslations: IPostTranslations;
    };

export function validateAndBuildPostDraft({
  drafts,
  defaultLocale,
  activeLocale,
  image,
  originalImage,
  categories,
  isEditMode,
  t,
}: ValidatePostDraftInput): ValidatePostDraftResult {
  const cleanImage = image.trim();
  const isUnchangedLegacyImage =
    isEditMode && cleanImage.length > 0 && cleanImage === originalImage.trim();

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
    const localeName = t(`common.language.${firstPartialLocale}`);
    const submitError =
      completedLocales.length > 0 || firstPartialLocale !== activeLocale
        ? t('pages.newPost.validation_incomplete_locale', { language: localeName })
        : (Object.values(partialFieldErrors)[0] ??
            t('pages.newPost.validation_incomplete_locale', { language: localeName }));
    return {
      ok: false,
      fieldErrors: nextErrors,
      submitError,
      focusLocale: firstPartialLocale,
    };
  }

  if (completedLocales.length === 0) {
    nextErrors.title = t('pages.newPost.validation_title');
    nextErrors.description = t('pages.newPost.validation_description');
    nextErrors.content = t('pages.newPost.validation_content');
    return {
      ok: false,
      fieldErrors: nextErrors,
      submitError:
        Object.values(nextErrors)[0] ??
        (isEditMode ? t('pages.editPost.saveFailed') : t('pages.newPost.publishFailed')),
    };
  }

  if (Object.keys(nextErrors).length > 0) {
    return {
      ok: false,
      fieldErrors: nextErrors,
      submitError:
        Object.values(nextErrors)[0] ??
        (isEditMode ? t('pages.editPost.saveFailed') : t('pages.newPost.publishFailed')),
    };
  }

  const effectiveDefaultLocale: LanguageCode = completedLocales.includes(defaultLocale)
    ? defaultLocale
    : completedLocales.includes(activeLocale)
      ? activeLocale
      : completedLocales[0];

  const primaryEntry = normalizedTranslations[effectiveDefaultLocale]!;

  return {
    ok: true,
    cleanTitle: primaryEntry.title,
    cleanDescription: primaryEntry.description,
    cleanContent: primaryEntry.content ?? '',
    cleanImage,
    effectiveDefaultLocale,
    normalizedTranslations,
  };
}
