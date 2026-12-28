export const CONFIG = Object.freeze({
  // Local UI/debug mode. Set DEBUG_MODE to true to render synthetic data only.
  // No VRChat API requests are made while this mode is enabled.
  DEBUG_MODE: false,
  // Screenshot builds patch this to true; the shipped build always runs live.
  SCREENSHOT_MODE: false,
  OFFLINE_ACTIVITY_CACHE_TTL_MS: 10 * 60 * 1000,
  OFFLINE_PAGE_CACHE_TTL_MS: 30 * 1000,
  FAVORITE_GROUP_NAME_MAX_LENGTH: 20,
  // VRChat does not publish a note length limit and the official UI shows
  // no maxlength, so the note write is capped locally at 1024 characters
  // (same value in request-policy.js via this constant).
  USER_NOTE_MAX_LENGTH: 1024,
  OFFLINE_PROFILE_FALLBACK_MAX: 20,
  OFFLINE_UNAVAILABLE_CACHE_TTL_MS: 10 * 60 * 1000,
  DEBUG_FRIEND_COUNT: 20,
  DEBUG_FAVORITE_COUNT: 2,
  API_BASE: 'https://vrchat.com/api/1',
  // Live pipeline (WebSocket). The auth token is fetched per connection
  // and held in page memory only; see pipeline.js and SECURITY.md.
  PIPELINE_URL: 'wss://pipeline.vrchat.cloud/',
  // A connection that stayed open at least this long counts as stable:
  // the fast-failure counter (contention detection) resets.
  PIPELINE_STABLE_MS: 60 * 1000,
  // Consecutive connection attempts that never reach a stable open
  // (near-instant closes, failed token fetches, handshakes that never
  // complete) are treated as contention (e.g. the official site
  // holding the same session): the client then degrades silently to
  // fetch-only instead of looping.
  PIPELINE_MAX_FAST_FAILURES: 5,
  // A handshake that neither opens nor closes within this bound is
  // forced through the close path and counted in the same budget
  // above, so a stuck connection attempt cannot retry forever.
  PIPELINE_HANDSHAKE_TIMEOUT_MS: 30 * 1000,
  // While another dashboard tab owns the pipeline lock, re-check on this
  // slow interval instead of connecting a second socket.
  PIPELINE_LOCK_RETRY_MS: 30 * 1000,
  // Event-driven instance detail refresh under ライブ更新. Instance
  // details are otherwise fetched once and never refreshed, so a
  // friend-location event touching an already-loaded instance schedules
  // one forced refetch of just that instance: requests for the same
  // instance coalesce over the debounce window, runs are spaced by at
  // least the minimum interval, and a continuous burst cannot defer a
  // run past the maximum wait. See pipeline.js
  // (createTrailingScheduler) and app.js (refreshLiveInstanceDetails).
  LIVE_INSTANCE_REFRESH_DEBOUNCE_MS: 2500,
  LIVE_INSTANCE_REFRESH_MIN_INTERVAL_MS: 15 * 1000,
  LIVE_INSTANCE_REFRESH_MAX_WAIT_MS: 10 * 1000,
  // Event-driven group-name resolution under ライブ更新. The load-time
  // name pass only runs when load() runs, which a healthy live session
  // never does again, so live rebuilds schedule the same pass for
  // entries whose group name is still missing. Scheduling coalesces
  // like the instance-detail refresh above, and a group is fetched
  // only while its name is unresolved (resolved names are kept for
  // the session), so request volume scales with the number of
  // distinct groups encountered, not with friend moves. A failed
  // lookup (429 included) retries with exponential backoff up to a
  // bounded attempt count instead of being dropped silently.
  LIVE_GROUP_NAME_DEBOUNCE_MS: 2500,
  LIVE_GROUP_NAME_MIN_INTERVAL_MS: 15 * 1000,
  LIVE_GROUP_NAME_MAX_WAIT_MS: 10 * 1000,
  LIVE_GROUP_NAME_RETRY_BASE_MS: 60 * 1000,
  LIVE_GROUP_NAME_RETRY_MAX_MS: 15 * 60 * 1000,
  LIVE_GROUP_NAME_MAX_ATTEMPTS: 5,
  LOGIN_URL: 'https://vrchat.com/login',
  WORLD_PAGE_BASE: 'https://vrchat.com/home/world',
  AVATAR_PAGE_BASE: 'https://vrchat.com/home/avatar',
  LAUNCH_PAGE: 'https://vrchat.com/home/launch',
  MAX_FRIENDS: 5000,
  // Documented maximum for Favorites and friend lists. Pagination advances
  // by actual returned rows because some servers still cap responses at 50.
  API_PAGE_SIZE: 100,
  DISPLAY_BATCH_SIZE: 100,
  MAX_FAVORITES: 5000,
  MAX_GROUP_LOOKUPS: 100,
  MAX_GROUP_INSTANCE_DETAILS: 100,
  MAX_INSTANCE_MANUAL_RETRIES: 3,
  GROUP_LOOKUP_CONCURRENCY: 2,
  HYDRATE_CONCURRENCY: 5,
  INITIAL_WORLD_PREVIEW_COUNT: 4,
  INITIAL_HYDRATE_COUNT: 4,
  HYDRATE_PRELOAD_PX: 840,
  FOCUS_HYDRATION_DELAY_MS: 1050,
  API_MIN_INTERVAL_MS: 100,
  API_MAX_RETRIES: 3,
  // Overall cap on waiting out request-gate deferrals (e.g. a cooldown set
  // by another tab). Past this the request fails instead of lingering.
  API_DEFERRED_MAX_WAIT_MS: 120 * 1000,
  API_MAX_CONCURRENCY: 1,
  API_READ_CONCURRENCY: 5,
  API_TIMEOUT_MS: 20000,
  API_SETUP_TIMEOUT_MS: 5000,
  API_POLICY_TIMEOUT_MS: 3000,
  API_MESSAGE_TIMEOUT_MS: 35000,
  USER_IMAGE_SIZE: 256,
  WORLD_IMAGE_SIZE: 256,
  IMAGE_PRELOAD_PX: 840,
  IMAGE_CONCURRENCY: 10,
  IMAGE_TIMEOUT_MS: 20000,
  IMAGE_MIN_INTERVAL_MS: 10,
  // Profile-effect animations are 168-frame WebPs that run past the
  // pool's general 8 MiB per-image bound (observed 9,304,752 bytes), so
  // the user-detail effect image carries this higher per-image bound.
  PROFILE_EFFECT_IMAGE_MAX_BYTES: 16 * 1024 * 1024,
  CACHE_WRITE_DELAY_MS: 300,
  WORLD_CACHE_TTL_MS: 7 * 24 * 60 * 60 * 1000,
  WORLD_STALE_MAX_AGE_MS: 30 * 24 * 60 * 60 * 1000,
  INSTANCE_CACHE_TTL_MS: 30 * 1000,
  USER_DETAIL_CACHE_MAX_ENTRIES: 3000,
  USER_DETAIL_CACHE_TTL_MS: 24 * 60 * 60 * 1000,
  FRIEND_CACHE_TTL_MS: 15 * 1000,
  // Upper bound on the age of primary-dataset stale fallbacks (friends,
  // favorites, group instances) used when a live fetch fails.
  PRIMARY_STALE_MAX_AGE_MS: 7 * 24 * 60 * 60 * 1000,
  FAVORITE_CACHE_TTL_MS: 60 * 1000,
  GROUP_INSTANCES_CACHE_TTL_MS: 30 * 1000,
  GROUP_CACHE_TTL_MS: 24 * 60 * 60 * 1000,
  GROUP_FAILURE_CACHE_TTL_MS: 10 * 60 * 1000,
  UI_PREFERENCES_KEY: 'vrc_friends_and_group_instance_viewer_ui_preferences_v2',
  WORLD_CACHE_KEY: 'vrc_friends_and_group_instance_viewer_world_cache_v1',
  INSTANCE_CACHE_KEY: 'vrc_friends_and_group_instance_viewer_instance_cache_v1',
  USER_DETAIL_CACHE_KEY: 'vrc_friends_and_group_instance_viewer_user_detail_cache_v2',
  FRIEND_CACHE_KEY: 'vrc_friends_and_group_instance_viewer_friend_cache_v2',
  FAVORITE_CACHE_KEY: 'vrc_friends_and_group_instance_viewer_favorite_cache_v3',
  GROUP_INSTANCES_CACHE_KEY: 'vrc_friends_and_group_instance_viewer_group_instances_cache_v2',
  GROUP_CACHE_KEY: 'vrc_friends_and_group_instance_viewer_group_cache_v1',
});

export const PERMISSIONS = Object.freeze({
  PUBLIC: 'public',
  FRIENDS: 'friends',
  FRIEND_PLUS: 'friend+',
  INVITE: 'invite',
  INVITE_PLUS: 'invite+',
  GROUP: 'group',
  GROUP_PLUS: 'group_plus',
  GROUP_PUBLIC: 'group_public',
  PRIVATE: 'private',
  OFFLINE: 'offline',
  UNKNOWN: 'unknown',
});

export const TABS = Object.freeze({
  FAVORITE_PLUS: 'favorite_plus',
  FAVORITE_ONLY: 'favorite_only',
  ALL: 'all',
  GROUPS: 'groups',
});

export const SORTS = Object.freeze({
  FRIENDS_DESC: 'friends_desc',
  USERS_DESC: 'users_desc',
});
