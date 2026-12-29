import { useCallback, useEffect, useMemo, useRef, useState } from '@lynx-js/react';

import {
  ApiError,
  getCachedPosts,
  getCategories,
  getPosts,
  hydratePostListCache,
  prefetchPostDetail,
} from '../api/client';
import { CategoryTag } from '../components/CategoryTag';
import { LynxInput } from '../components/LynxInput';
import { NavIcon } from '../components/NavIcons';
import { PostCard } from '../components/PostCard';
import {
  readHomeFeedState,
  restoreScrollViewOffset,
  saveHomeFeedState,
} from '../lib/homeFeedState';
import {
  buildNormalizedHaystack,
  matchesNormalizedSearch,
  tokenizeSearchQuery,
} from '../lib/searchNormalize';
import { usePullToRefresh } from '../lib/usePullToRefresh';
import {
  useAuth,
  useMarkStartupServicesReady,
  useNavigation,
  useThemeLocale,
} from '../store/AppContext';
import type { IPostItem } from '../types/models';
import { resolveLocalizedPost } from '../utils/postLocalization';
import './HomeScreen.scss';

const POSTS_PAGE_SIZE = 6;
const CATEGORY_DEBOUNCE_MS = 250;

type PageToken = number | 'ellipsis-left' | 'ellipsis-right';

function buildPaginationWindow(current: number, total: number): PageToken[] {
  if (total <= 5) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const tokens: PageToken[] = [1];
  const windowStart = Math.max(2, current - 1);
  const windowEnd = Math.min(total - 1, current + 1);

  if (windowStart > 2) {
    tokens.push('ellipsis-left');
  }
  for (let p = windowStart; p <= windowEnd; p += 1) {
    tokens.push(p);
  }
  if (windowEnd < total - 1) {
    tokens.push('ellipsis-right');
  }
  tokens.push(total);
  return tokens;
}

function getPostKey(post: IPostItem, fallbackIndex: number): string {
  return post._id || (post.id ? String(post.id) : '') || post.slug || `${post.title}-${fallbackIndex}`;
}

function getCanonicalPostRef(post: IPostItem): string {
  return post.slug || post.id || post._id;
}

function isSameCategory(a: string | null, b: string): boolean {
  if (!a) {
    return false;
  }
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function CategoryStripSkeleton() {
  return (
    <scroll-view className="home-cat-scroll" scroll-orientation="horizontal">
      <view className="home-cat-strip">
        <view className="skeleton-block home-skeleton-cat-pill home-skeleton-cat-pill--all" />
        <view className="skeleton-block home-skeleton-cat-pill home-skeleton-cat-pill--md" />
        <view className="skeleton-block home-skeleton-cat-pill home-skeleton-cat-pill--lg" />
        <view className="skeleton-block home-skeleton-cat-pill home-skeleton-cat-pill--sm" />
      </view>
    </scroll-view>
  );
}

function FeaturedSkeletonCard() {
  return (
    <view className="home-skeleton-card">
      <view className="skeleton-block home-skeleton-media" />
      <view className="home-skeleton-body">
        <view className="skeleton-block home-skeleton-date" />
        <view className="skeleton-block home-skeleton-title" />
        <view className="skeleton-block home-skeleton-title home-skeleton-title--second" />
        <view className="skeleton-block home-skeleton-line" />
        <view className="skeleton-block home-skeleton-line home-skeleton-line--short" />
        <view className="home-skeleton-tags">
          <view className="skeleton-block home-skeleton-tag" />
          <view className="skeleton-block home-skeleton-tag home-skeleton-tag--wide" />
          <view className="skeleton-block home-skeleton-tag" />
        </view>
      </view>
      <view className="home-skeleton-actions">
        <view className="skeleton-block home-skeleton-action-pill" />
        <view className="skeleton-block home-skeleton-action-pill home-skeleton-action-pill--wide" />
      </view>
    </view>
  );
}

function CompactSkeletonCard() {
  return (
    <view className="home-skeleton-card home-skeleton-card--compact">
      <view className="skeleton-block home-skeleton-thumb" />
      <view className="home-skeleton-body">
        <view className="skeleton-block home-skeleton-date" />
        <view className="skeleton-block home-skeleton-title" />
        <view className="skeleton-block home-skeleton-line home-skeleton-line--short" />
      </view>
    </view>
  );
}

export function HomeScreen() {
  const { t, locale } = useThemeLocale();
  const auth = useAuth();
  const { openPost, goBack, postsVersion } = useNavigation();
  const markStartupServicesReady = useMarkStartupServicesReady();
  const initialFeedStateRef = useRef(
    readHomeFeedState(goBack) ?? { page: 1, selectedCategory: null, searchQuery: '', scrollTop: 0 },
  );

  const [refreshTick, setRefreshTick] = useState(0);
  const [page, setPage] = useState(() => initialFeedStateRef.current.page);
  const initialCachedRef = useRef(
    getCachedPosts(initialFeedStateRef.current.page, POSTS_PAGE_SIZE, auth.token),
  );
  const [posts, setPosts] = useState<IPostItem[]>(() => initialCachedRef.current?.data.posts ?? []);
  const [totalPage, setTotalPage] = useState(() =>
    Math.max(1, initialCachedRef.current?.data.totalPage ?? 1),
  );
  const [totalPosts, setTotalPosts] = useState(
    () => initialCachedRef.current?.data.totalPosts ?? 0,
  );
  const [loading, setLoading] = useState(() => !initialCachedRef.current);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);

  const prevForceStateRef = useRef({ refreshTick: 0, retryTick: 0, postsVersion });
  const postsRef = useRef<IPostItem[]>(posts);
  postsRef.current = posts;
  const loadedPageRef = useRef<number | null>(
    initialCachedRef.current ? initialFeedStateRef.current.page : null,
  );

  // Category & debounced server-backed search filter state (preserved across route nav)
  const [searchQuery, setSearchQuery] = useState(() => initialFeedStateRef.current.searchQuery);
  const [serverSearchPosts, setServerSearchPosts] = useState<IPostItem[] | null>(null);
  const [isSearchingPosts, setIsSearchingPosts] = useState(false);
  const [categorySuggestions, setCategorySuggestions] = useState<string[]>([]);
  const [isSearchingCategories, setIsSearchingCategories] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(
    () => initialFeedStateRef.current.selectedCategory,
  );

  const primaryIconColor = 'var(--color-01)';

  // Persist Home feed filter/page state inside the active app session
  useEffect(() => {
    'background only';
    saveHomeFeedState({ page, selectedCategory, searchQuery }, goBack);
  }, [page, selectedCategory, searchQuery, goBack]);

  // Restore saved scroll offset after remounting (e.g. Back from PostDetail)
  useEffect(() => {
    'background only';
    const savedScrollTop = initialFeedStateRef.current.scrollTop;
    if (savedScrollTop > 0 && !loading) {
      restoreScrollViewOffset('home-feed-scroll', savedScrollTop);
      initialFeedStateRef.current = { ...initialFeedStateRef.current, scrollTop: 0 };
    }
  }, [loading]);

  // Single paginated posts request (page, 6) with L1/L2 SWR caching and background revalidation
  useEffect(() => {
    'background only';
    let cancelled = false;
    let networkResolved = false;

    const prevForce = prevForceStateRef.current;
    const isExplicitForce =
      refreshTick !== prevForce.refreshTick ||
      retryTick !== prevForce.retryTick ||
      postsVersion !== prevForce.postsVersion;
    prevForceStateRef.current = { refreshTick, retryTick, postsVersion };

    const cached = isExplicitForce
      ? null
      : getCachedPosts(page, POSTS_PAGE_SIZE, auth.token);

    if (cached) {
      setPosts(cached.data.posts);
      setTotalPosts(cached.data.totalPosts);
      const safeCachedTotal = Math.max(1, cached.data.totalPage);
      setTotalPage(safeCachedTotal);
      loadedPageRef.current = page;
      setError(null);
      setLoading(false);
      if (cached.isFresh) {
        setIsRefreshing(false);
        markStartupServicesReady();
        return () => {
          cancelled = true;
        };
      }
      setIsRefreshing(true);
    } else {
      const keepVisibleDuringRefresh =
        isExplicitForce && loadedPageRef.current === page && postsRef.current.length > 0;
      if (keepVisibleDuringRefresh) {
        setIsRefreshing(true);
      } else {
        setLoading(true);
        setIsRefreshing(false);
      }
      setError(null);

      // Hydrate persistent L2 cache asynchronously on cold start without blocking network
      if (!isExplicitForce && page === 1) {
        void hydratePostListCache(page, POSTS_PAGE_SIZE, auth.token)
          .then((hydrated) => {
            if (cancelled || networkResolved || !hydrated) {
              return;
            }
            setPosts(hydrated.data.posts);
            setTotalPosts(hydrated.data.totalPosts);
            setTotalPage(Math.max(1, hydrated.data.totalPage));
            loadedPageRef.current = page;
            setLoading(false);
            setIsRefreshing(true);
          })
          .catch(() => {
            // Non-fatal if persistent cache is unavailable
          });
      }
    }

    getPosts(page, POSTS_PAGE_SIZE, auth.token ?? undefined, {
      forceRefresh: isExplicitForce,
    })
      .then((res) => {
        if (cancelled) {
          return;
        }
        networkResolved = true;
        setPosts(res.posts);
        setTotalPosts(res.totalPosts);
        const safeTotalPage = Math.max(1, res.totalPage);
        setTotalPage(safeTotalPage);
        loadedPageRef.current = page;
        if (page > safeTotalPage) {
          setPage(safeTotalPage);
        }
        setError(null);
        setLoading(false);
        setIsRefreshing(false);
        markStartupServicesReady();
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        networkResolved = true;
        const hasVisiblePosts =
          loadedPageRef.current === page && postsRef.current.length > 0;
        if (!hasVisiblePosts) {
          const detail = err instanceof ApiError ? err.message : '';
          setError(detail);
        }
        setLoading(false);
        setIsRefreshing(false);
        markStartupServicesReady();
      });

    return () => {
      cancelled = true;
    };
  }, [page, postsVersion, refreshTick, retryTick, auth.token, markStartupServicesReady]);

  // Debounced category search via getCategories(query)
  useEffect(() => {
    'background only';
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setCategorySuggestions([]);
      setIsSearchingCategories(false);
      return;
    }

    let cancelled = false;
    setIsSearchingCategories(true);

    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      getCategories(trimmed)
        .then((results) => {
          if (cancelled) {
            return;
          }
          const seen = new Set<string>();
          const unique: string[] = [];
          for (const item of results) {
            const clean = item.trim();
            const key = clean.toLowerCase();
            if (clean && !seen.has(key)) {
              seen.add(key);
              unique.push(clean);
            }
          }
          setCategorySuggestions(unique);
          setIsSearchingCategories(false);
        })
        .catch(() => {
          if (cancelled) {
            return;
          }
          setCategorySuggestions([]);
          setIsSearchingCategories(false);
        });
    }, CATEGORY_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery]);

  // Debounced server-backed full-corpus post search when totalPage > 1 so page 2+ posts match
  useEffect(() => {
    'background only';
    const trimmed = searchQuery.trim();
    if (!trimmed || totalPage <= 1) {
      setServerSearchPosts(null);
      setIsSearchingPosts(false);
      return;
    }

    let cancelled = false;
    setIsSearchingPosts(true);
    const searchLimit = Math.min(50, Math.max(totalPosts, POSTS_PAGE_SIZE * totalPage));

    const timer: ReturnType<typeof setTimeout> = setTimeout(() => {
      getPosts(1, searchLimit, auth.token ?? undefined)
        .then((res) => {
          if (!cancelled) {
            setServerSearchPosts(res.posts);
            setIsSearchingPosts(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setServerSearchPosts(null);
            setIsSearchingPosts(false);
          }
        });
    }, CATEGORY_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, totalPage, totalPosts, auth.token]);

  // Unique categories derived from loaded posts
  const availableCategories = useMemo(() => {
    const map = new Map<string, string>();
    for (const post of posts) {
      for (const raw of post.categories) {
        const clean = raw.trim();
        const key = clean.toLowerCase();
        if (clean && !map.has(key)) {
          map.set(key, clean);
        }
      }
    }
    return Array.from(map.values());
  }, [posts]);

  // Merge API category suggestions with matching categories from loaded posts as fallback
  const mergedSuggestions = useMemo(() => {
    const trimmed = searchQuery.trim().toLowerCase();
    if (!trimmed) {
      return [];
    }
    const map = new Map<string, string>();
    for (const item of categorySuggestions) {
      const clean = item.trim();
      const key = clean.toLowerCase();
      if (clean && !map.has(key)) {
        map.set(key, clean);
      }
    }
    for (const item of availableCategories) {
      const key = item.toLowerCase();
      if (key.includes(trimmed) && !map.has(key)) {
        map.set(key, item);
      }
    }
    return Array.from(map.values());
  }, [searchQuery, categorySuggestions, availableCategories]);

  // Categories shown in the single horizontal strip (keep selectedCategory visible if external)
  const stripCategories = useMemo(() => {
    if (!selectedCategory) {
      return availableCategories;
    }
    const exists = availableCategories.some((cat) => isSameCategory(selectedCategory, cat));
    return exists ? availableCategories : [selectedCategory, ...availableCategories];
  }, [availableCategories, selectedCategory]);

  const trimmedSearch = searchQuery.trim();

  // Diacritic-insensitive category + server-backed search filtering across loaded or full corpus
  const displayedPosts = useMemo(() => {
    const sourcePosts =
      trimmedSearch && serverSearchPosts && serverSearchPosts.length > 0
        ? serverSearchPosts
        : posts;
    let result = sourcePosts;
    if (selectedCategory) {
      const target = selectedCategory.trim().toLowerCase();
      result = result.filter((post) =>
        post.categories.some((cat) => cat.trim().toLowerCase() === target),
      );
    }
    if (trimmedSearch) {
      const tokens = tokenizeSearchQuery(trimmedSearch);
      const qLower = trimmedSearch.toLowerCase();
      result = result.filter((post) => {
        const localized = resolveLocalizedPost(post, locale);
        const haystack = buildNormalizedHaystack([
          localized.title,
          post.title,
          localized.description,
          post.description,
          ...post.categories,
          post.authorProfile?.fullName,
          post.authorProfile?.username,
          post.author,
        ]);
        if (tokens.length > 0 && matchesNormalizedSearch(haystack, tokens)) {
          return true;
        }
        return (
          localized.title.toLowerCase().includes(qLower) ||
          post.title.toLowerCase().includes(qLower) ||
          localized.description.toLowerCase().includes(qLower) ||
          post.description.toLowerCase().includes(qLower) ||
          post.categories.some((cat) => cat.toLowerCase().includes(qLower))
        );
      });
    }
    return result;
  }, [posts, serverSearchPosts, selectedCategory, trimmedSearch, locale]);

  const isFilterActive = selectedCategory !== null || trimmedSearch.length > 0;
  const isPrevDisabled = loading || page <= 1;
  const isNextDisabled = loading || page >= totalPage;
  const isDefaultHeroMode = page === 1 && !isFilterActive;

  const pageTokens = useMemo(
    () => (totalPage > 1 ? buildPaginationWindow(page, totalPage) : []),
    [page, totalPage],
  );

  const handleOpenPost = useCallback(
    (post: IPostItem) => {
      'background only';
      openPost(getCanonicalPostRef(post), post);
    },
    [openPost],
  );

  const handlePrefetchPost = useCallback(
    (post: IPostItem) => {
      'background only';
      prefetchPostDetail(getCanonicalPostRef(post), auth.token ?? undefined);
    },
    [auth.token],
  );

  const handleRefresh = useCallback(() => {
    'background only';
    if (loading || isRefreshing) {
      return;
    }
    setRefreshTick((prev) => prev + 1);
  }, [loading, isRefreshing]);

  const pullToRefresh = usePullToRefresh({
    onRefresh: handleRefresh,
    disabled: loading || isRefreshing,
    onScrollTopChange: (scrollTop) => {
      'background only';
      saveHomeFeedState({ scrollTop }, goBack);
    },
  });

  const handleRetry = useCallback(() => {
    'background only';
    setRetryTick((prev) => prev + 1);
  }, []);

  const handleSelectCategory = useCallback((category: string) => {
    'background only';
    const clean = category.trim();
    if (!clean) {
      return;
    }
    setSelectedCategory((prev) => (isSameCategory(prev, clean) ? null : clean));
    setSearchQuery('');
  }, []);

  const handleSearchConfirm = useCallback(
    (value: string) => {
      'background only';
      const trimmed = value.trim();
      if (!trimmed) {
        setSelectedCategory(null);
        return;
      }
      const exactCategory = mergedSuggestions.find(
        (cat) => cat.toLowerCase() === trimmed.toLowerCase(),
      );
      if (exactCategory) {
        setSelectedCategory(exactCategory);
        setSearchQuery('');
      }
    },
    [mergedSuggestions],
  );

  const handleClearFilter = useCallback(() => {
    setSelectedCategory(null);
    setSearchQuery('');
  }, []);

  const handlePrevPage = useCallback(() => {
    if (loading || page <= 1) {
      return;
    }
    setPage((prev) => Math.max(1, prev - 1));
  }, [loading, page]);

  const handleNextPage = useCallback(() => {
    if (loading || page >= totalPage) {
      return;
    }
    setPage((prev) => Math.min(totalPage, prev + 1));
  }, [loading, page, totalPage]);

  const handleGoToPage = useCallback(
    (targetPage: number) => {
      if (loading || targetPage === page || targetPage < 1 || targetPage > totalPage) {
        return;
      }
      setPage(targetPage);
    },
    [loading, page, totalPage],
  );

  const heroPost = isDefaultHeroMode ? displayedPosts[0] : undefined;
  const secondaryPosts = isDefaultHeroMode ? displayedPosts.slice(1) : displayedPosts;

  return (
    <scroll-view
      id="home-feed-scroll"
      className="screen-scroll"
      scroll-orientation="vertical"
      bindscroll={pullToRefresh.handleScroll}
      bindtouchstart={pullToRefresh.handleTouchStart}
      bindtouchmove={pullToRefresh.handleTouchMove}
      bindtouchend={pullToRefresh.handleTouchEnd}
      bindtouchcancel={pullToRefresh.handleTouchCancel}
    >
      <view className="screen-container home-screen">
        {(pullToRefresh.pullDistancePx > 12 || isRefreshing) && (
          <view className="pull-refresh-pill">
            <NavIcon name="refresh" size={14} color={primaryIconColor} />
            <text className="pull-refresh-pill-text">
              {isRefreshing
                ? t('common.refreshing')
                : pullToRefresh.pullReady
                  ? t('common.releaseToRefresh')
                  : t('common.pullToRefresh')}
            </text>
          </view>
        )}
        {/* Editorial luxury THE BLOG masthead when not actively searching */}
        {!trimmedSearch && (
          <view className="home-masthead">
            <text className="home-masthead-title" text-maxline="1">
              {t('common.blogHero')}
            </text>
            <view className="home-masthead-rule-row">
              <view className="home-masthead-rule" />
              <view className="home-masthead-accent" />
              <view className="home-masthead-rule" />
            </view>
          </view>
        )}

        {/* iOS 26 Liquid Glass search capsule + detached refresh orb & category strip */}
        <view className="home-controls">
          <view className="home-search-bar">
            <view className="home-search-input-wrap">
              <LynxInput
                id="home-category-search"
                variant="glass-pill"
                leadingIcon="search"
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder={t('pages.posts.search_placeholder')}
                confirmType="search"
                clearable
                onConfirm={handleSearchConfirm}
              />
            </view>

            <view
              className={
                loading || isRefreshing
                  ? 'home-icon-btn home-refresh-btn home-icon-btn--loading'
                  : 'home-icon-btn home-refresh-btn'
              }
              accessibility-element
              accessibility-label={t('pages.posts.refresh')}
              bindtap={handleRefresh}
            >
              <NavIcon name="refresh" size={18} color={primaryIconColor} />
            </view>
          </view>

          {/* Compact inline suggestions while searching */}
          {trimmedSearch.length > 0 ? (
            mergedSuggestions.length > 0 || isSearchingCategories ? (
              <scroll-view className="home-cat-scroll" scroll-orientation="horizontal">
                <view className="home-cat-strip">
                  {isSearchingCategories ? (
                    <text className="home-inline-note">{t('common.loading')}</text>
                  ) : (
                    mergedSuggestions.map((cat) => (
                      <view key={`suggest-${cat}`} className="home-cat-chip-item">
                        <CategoryTag
                          name={cat}
                          active={isSameCategory(selectedCategory, cat)}
                          onTap={() => handleSelectCategory(cat)}
                        />
                      </view>
                    ))
                  )}
                </view>
              </scroll-view>
            ) : null
          ) : loading ? (
            <CategoryStripSkeleton />
          ) : (
            (stripCategories.length > 0 || isFilterActive) && (
              <scroll-view className="home-cat-scroll" scroll-orientation="horizontal">
                <view className="home-cat-strip">
                  <view
                    className={
                      !isFilterActive
                        ? 'home-all-pill home-all-pill--active'
                        : 'home-all-pill'
                    }
                    bindtap={handleClearFilter}
                  >
                    <text
                      className={
                        !isFilterActive
                          ? 'home-all-pill-text home-all-pill-text--active'
                          : 'home-all-pill-text'
                      }
                    >
                      {t('pages.posts.all_categories')}
                    </text>
                  </view>

                  {stripCategories.map((cat) => (
                    <view key={`cat-${cat}`} className="home-cat-chip-item">
                      <CategoryTag
                        name={cat}
                        active={isSameCategory(selectedCategory, cat)}
                        onTap={() => handleSelectCategory(cat)}
                      />
                    </view>
                  ))}
                </view>
              </scroll-view>
            )
          )}

          {/* Slim active filter strip (only shown while filtered by category) */}
          {selectedCategory !== null && (
            <view className="home-active-filter">
              <view className="home-active-filter-info">
                <CategoryTag name={selectedCategory} active />
                <text className="home-active-filter-count">
                  {t('pages.posts.total_posts', { count: displayedPosts.length })}
                </text>
              </view>

              <view className="home-clear-filter-btn" bindtap={handleClearFilter}>
                <text className="home-clear-filter-text">{t('common.clear')}</text>
              </view>
            </view>
          )}
        </view>

        {/* Single unified feed - zero duplicate posts */}
        {loading ? (
          <view className="home-feed">
            <view className="home-section">
              <view className="home-section-header">
                <view className="skeleton-block home-skeleton-section-title" />
              </view>
              <FeaturedSkeletonCard />
            </view>
            <view className="home-section">
              <view className="home-section-header">
                <view className="skeleton-block home-skeleton-section-title home-skeleton-section-title--wide" />
                <view className="skeleton-block home-skeleton-section-badge" />
              </view>
              <view className="home-compact-list">
                <CompactSkeletonCard />
                <CompactSkeletonCard />
              </view>
            </view>
          </view>
        ) : error !== null ? (
          <view className="status-banner status-banner--error home-error-banner">
            <text className="status-banner-text status-banner-text--error">
              {t('pages.posts.load_error')}
            </text>
            {error.length > 0 && <text className="home-error-detail">{error}</text>}
            <view className="home-error-actions">
              <view className="btn-outline home-retry-btn" bindtap={handleRetry}>
                <text className="btn-outline-text">{t('common.retry')}</text>
              </view>
            </view>
          </view>
        ) : displayedPosts.length === 0 ? (
          <view className="empty-state">
            <text className="muted-text home-empty-text">
              {isSearchingPosts
                ? t('common.loading')
                : isFilterActive
                  ? t('pages.posts.no_matching_posts')
                  : t('pages.posts.no_posts')}
            </text>

            {isFilterActive ? (
              <view className="btn-outline home-empty-action" bindtap={handleClearFilter}>
                <text className="btn-outline-text">{t('common.clear')}</text>
              </view>
            ) : (
              <view className="btn-outline home-empty-action" bindtap={handleRefresh}>
                <text className="btn-outline-text">{t('pages.posts.refresh')}</text>
              </view>
            )}
          </view>
        ) : (
          <view className="home-feed">
            {heroPost && (
              <view className="home-section">
                <view className="home-section-header">
                  <text className="home-section-title">{t('pages.posts.recentHeading')}</text>
                </view>
                <PostCard
                  key={getPostKey(heroPost, 0)}
                  post={heroPost}
                  variant="featured"
                  showActions={true}
                  onTap={handleOpenPost}
                  onPrefetch={handlePrefetchPost}
                />
              </view>
            )}

            {secondaryPosts.length > 0 && (
              <view className="home-section">
                {!isFilterActive && (
                  <view className="home-section-header">
                    <text className="home-section-title">{t('pages.posts.allHeading')}</text>
                    <view className="home-section-badge">
                      <text className="home-section-badge-text">
                        {t('pages.posts.total_posts', { count: totalPosts })}
                      </text>
                    </view>
                  </view>
                )}

                <view className="home-compact-list">
                  {secondaryPosts.map((post, idx) => (
                    <PostCard
                      key={getPostKey(post, idx + (heroPost ? 1 : 0))}
                      post={post}
                      variant="compact"
                      showActions={false}
                      onTap={handleOpenPost}
                      onPrefetch={handlePrefetchPost}
                    />
                  ))}
                </view>
              </view>
            )}
          </view>
        )}

        {/* Pagination bar (kept visible whenever totalPage > 1, even if current page filter has 0 matches) */}
        {!loading && error === null && totalPage > 1 && (
          <view className="home-pagination">
            <view className="home-pagination-nav">
              <view
                className={
                  isPrevDisabled ? 'home-page-btn home-page-btn--disabled' : 'home-page-btn'
                }
                bindtap={handlePrevPage}
              >
                <NavIcon name="back" size={14} color={primaryIconColor} />
                <text className="home-page-btn-text">{t('pages.posts.prev')}</text>
              </view>

              <view className="home-page-status">
                <text className="home-page-indicator" text-maxline="1">
                  {t('pages.posts.page_of', { current: page, total: totalPage })}
                </text>
              </view>

              <view
                className={
                  isNextDisabled ? 'home-page-btn home-page-btn--disabled' : 'home-page-btn'
                }
                bindtap={handleNextPage}
              >
                <text className="home-page-btn-text">{t('pages.posts.next')}</text>
                <NavIcon name="chevron-right" size={14} color={primaryIconColor} />
              </view>
            </view>

            {pageTokens.length > 0 && (
              <view className="home-page-numbers">
                {pageTokens.map((token) =>
                  typeof token === 'number' ? (
                    <view
                      key={`page-${token}`}
                      className={
                        token === page
                          ? 'home-page-num home-page-num--active'
                          : 'home-page-num'
                      }
                      bindtap={() => handleGoToPage(token)}
                    >
                      <text
                        className={
                          token === page
                            ? 'home-page-num-text home-page-num-text--active'
                            : 'home-page-num-text'
                        }
                      >
                        {String(token)}
                      </text>
                    </view>
                  ) : (
                    <text key={token} className="home-page-ellipsis">
                      …
                    </text>
                  ),
                )}
              </view>
            )}
          </view>
        )}
      </view>
    </scroll-view>
  );
}
