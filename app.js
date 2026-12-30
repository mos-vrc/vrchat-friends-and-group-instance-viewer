import { FloatingMemo } from './floating-memo.js';
import { createViews } from "./views.js";
import { createSettings } from "./settings.js";
import { NotificationImageSaver } from "./notification-image-saver.js";
import { notificationPanelMaxHeight } from "./notification-layout.js";
import { IconFrameCatalog, FrameAnimations, framedAvatar } from "./icon-frames.js";
import { ProfileEffectCatalog } from "./profile-effects.js";
import { renderUserDetail, trustRankLabel, profileLanguageNames, safeBioLink, badgeArtworkUrl } from "./user-detail.js";
import { NotificationLocal, canPinNotification, MEMO_MAX_LENGTH } from "./notification-local.js";
import { elapsedUpdateLabel } from "./update-time.js";
import { renderNotificationList } from "./notification-view.js";
import { renderCalendarMonth, renderCalendarDayList, renderCalendarEventDetail, renderCalendarPersonalEditor, wirePersonalEditorTimeSegments, personalTimeGroupValue, calendarEventDayKey, calendarEventSpan, calendarDayKey } from "./calendar-view.js";
import { summarizeGroupInstances, diagnosticLog } from "./diagnostics.js";
import { refreshIsBlocked } from "./refresh-policy.js";
import { NotificationStore, replySlot, REPLY_MAX_LENGTH, bulkNotificationAction, shouldAutoCloseAfterBulkRead, userId as notificationUserId } from "./notifications.js";
import { UPDATE_NOTICE_KEY, updateNoticeLines, shouldShowUpdateNotice, renderUpdateNotice } from "./update-notice.js";
import { ToolbarLayout } from "./toolbar-layout.js";
import { readFailureMessage } from "./ui-feedback.js";
import { WorldCatalog, worldIsUnavailable } from "./world-catalog.js";
import { AvatarCatalog, avatarIsUnavailable } from "./avatar-catalog.js";
import { fetchRecentWorlds } from "./recent-worlds.js";
import { WorldFavorites } from "./world-favorites.js";
import { AvatarFavorites } from "./avatar-favorites.js";
import { SidebarResizer } from "./sidebar-resize.js";
import { t, lt, captureStaticLabels, setLocale, getLocale, relocalize } from "./i18n.js";
import { normalizeSearch, friendSearchText, matchesSearch, activityComparison } from "./view-query.js";
import { ActionToast } from "./toast.js";
import { patchElement, patchMarkup } from "./dom.js";
import { ImagePool, ImageController } from "./images.js";
import { formatActivityDateTime } from "./ui-format.js";
import { CONFIG, PERMISSIONS, SORTS, TABS } from "./config.js";
import { captureStableView, restoreStableView } from "./view-position.js";
import { JsonStorage } from "./storage.js";
import { DataRepository, VrchatApiClient } from "./api.js";
import { PipelineClient, applyPipelineFriendEvent, isPipelineNotificationEvent, createWebLockManager, createTrailingScheduler, pipelineEventUser, liveChangedLocationKeys } from "./pipeline.js";
import { createLiveAnimator } from "./live-anim.js";
import { InstanceHydrationController } from "./hydration.js";
import { buildLocations, instanceNeedsDetails, classifyPermission, createFriendLocationMap, deriveCanJoin, escapeHtml, filterAndSortInstances, focusEntryMatches, friendFocusTarget, friendIsOnline, instanceOwnerId, mergeInstanceData, needsNonFriendOwnerProfile, nonFriendOwnerForEntry, normalizeFriends, onlineStatusInfo, permissionLabel, participantsForEntry, pickUserIconUrl, resolveFriendLocation, sidebarStatusToggleAllows, sortParticipants, safeImageUrl, sizedImageUrl } from "./domain.js";

const elements = {
  status: document.getElementById('status'),
  statusRow: document.getElementById('statusRow'),
  updatedAt: document.getElementById('updatedAt'),
  sidebarToggle: document.getElementById('sidebarToggle'),
  list: document.getElementById('list'),
  login: document.getElementById('login'),
  loginButton: document.getElementById('loginButton'),
  friendList: document.getElementById('friendList'),
  friendCount: document.getElementById('friendCount'),
  friendSearch: document.getElementById('friendSearch'),
  clearFriendSearch: document.getElementById('clearFriendSearch'),
  friendFilter: document.getElementById('friendFilter'),
  showOnWebsite: document.getElementById('showOnWebsite'),
  showOffline: document.getElementById('showOffline'),
  sidebarFooterToggle: document.getElementById('sidebarFooterToggle'),
  sidebarVisibilityControls: document.getElementById('sidebarVisibilityControls'),
  offlineSearchStatus: document.getElementById('offlineSearchStatus'),
  sort: document.getElementById('sort'),
  offlineSort: document.getElementById('offlineSort'),
  showIconFrames: document.getElementById('showIconFrames'),
  showNonFriendOwners: document.getElementById('showNonFriendOwners'),
  showSelfLocation: document.getElementById('showSelfLocation'),
  showFloatingMemo: document.getElementById('showFloatingMemo'),
  showWorldView: document.getElementById('showWorldView'),
  showAvatarView: document.getElementById('showAvatarView'),
  showCalendarView: document.getElementById('showCalendarView'),
  showNotifications: document.getElementById('showNotifications'),
  settingsButton: document.getElementById('settingsButton'),
  settingsPanel: document.getElementById('settingsPanel'),
  settingsMore: document.getElementById('settingsMore'),
  settingsAdvanced: document.getElementById('settingsAdvanced'),
  backToTop: document.getElementById('backToTop'),
  friendSort: document.getElementById('friendSort'),
  instanceDisplay: document.getElementById('instanceDisplay'),
  friendDisplay: document.getElementById('friendDisplay'),
  autoRefresh: document.getElementById('autoRefresh'),
  reloadButton: document.getElementById('reloadButton'),
  recentButton: document.getElementById('recentButton'),
  avatarsButton: document.getElementById('avatarsButton'),
  calendarButton: document.getElementById('calendarButton'),
  calendarTodayDot: document.getElementById('calendarTodayDot'),
  calendarStarMark: document.getElementById('calendarStarMark'),
  calendarPopup: document.getElementById('calendarPopup'),
  userDetailPopup: document.getElementById('userDetailPopup'),

  notificationsButton: document.getElementById('notificationsButton'),
  notificationCount: document.getElementById('notificationCount'),
  notificationPanel: document.getElementById('notificationPanel'),
  updateNotice: document.getElementById('updateNotice'),
  clearCacheButton: document.getElementById('clearCacheButton'),
  copyDiagnosticButton: document.getElementById('copyDiagnosticButton'),
  copyStatusDiagnostic: document.getElementById('copyStatusDiagnostic'),
  actionToast: document.getElementById('actionToast'),
  friendInstancePreview: document.getElementById('friendInstancePreview'),
  favoriteMenu: document.getElementById('favoriteMenu'),
};

const uiStorage = new JsonStorage();
const notificationLocal=new NotificationLocal(uiStorage,{onChange:()=>renderNotificationPanel()});
const iconFrames=new IconFrameCatalog();
const profileEffects=new ProfileEffectCatalog();
let userDetailState=null;
let userDetailNoteComposing=false;
const mutualCountsCache=new Map();
let repository = new DataRepository(new VrchatApiClient(CONFIG.API_BASE,{onAccountChanged:handleAccountChanged}), uiStorage);
let worldFavorites = null;
let notifications=null, notificationBusy=false, notificationReply=null, notificationBulk=null;
let notificationMemoComposing=false;
let worldCatalog = new WorldCatalog();
let worldView = { selected: 'recent', loading: false, error: null, token: 0, editor: null };
let avatarFavorites = null;
let avatarCatalog = new AvatarCatalog();
let avatarView = { selected: '', loading: false, error: null, token: 0, editor: null };
let calendarView = {
  cursor: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  accountId: '', monthKey: '', events: [], groups: new Map(), groupPending: new Set(),
  loading: false, error: null, partial: false, ready: false, token: 0,
  selectedDay: '', selectedEventId: '', popupAnchor: null,
  personalEvents: [], editor: null, editorKey: '', starredEvents: [], followPending: new Set(),
};

const VIEW_MODES = Object.freeze({
  INSTANCES: 'instances',
  FRIENDS: 'friends',
  RECENT: 'recent',
  AVATARS: 'avatars',
  CALENDAR: 'calendar',
});

const FRIEND_VIEW_SORTS = Object.freeze({
  NAME: 'name',
  LOCATION: 'location',
});

// Pass bound cache readers into pure domain code; never hand a repository object
// whose methods would lose their `this` receiver when extracted as callbacks.
const locationCacheReader = Object.freeze({
  getCachedInstance: (location) => repository.getCachedInstance(location),
  getCachedWorld: (worldId) => repository.getCachedWorld(worldId),
});

const state = {
  recent: { account: '', rows: [], ready: false, loading: false, error: null, token: 0 },
  viewMode: VIEW_MODES.INSTANCES,
  tab: TABS.FAVORITE_PLUS,
  sort: SORTS.FRIENDS_DESC,
  friendViewSort: FRIEND_VIEW_SORTS.NAME,
  instanceSize: 'medium',
  instanceDisplay: 'normal',
  friendDisplay: 'normal',
  friendSort: 'favorite_list',
  offlineSort: 'name',
  showIconFrames: false,
  showNonFriendOwners: false,
  showSelfLocation: false,
  showFloatingMemo: true,
  showWorldView: true,
  showAvatarView: true,
  showCalendarView: true,
  showNotifications: true,
  liveConnection: true,
  displayLimits: new Map(),
  theme: 'ash',
  autoRefreshMinutes: 0,
  autoRefreshTimer: null,
  sidebarMode: 'normal',
  sidebarFooterExpanded: false,
  user: null,
  favorites: new Set(),
  favoriteRecords: new Map(),
  favoriteGroups: [],
  requestedFriendFilter: 'favorite',
  friends: [],
  onlineFriends: [],
  offlineProfiles: new Map(),
  offlineLoadToken: 0,
  offlineNameLoad: { loading: false, failed: false, loaded: 0, total: 0 },
  favoriteUndo: null,
  friendIndex: new Map(),
  instances: [],
  initialWorldPreviews: new Set(),
  groupDetailAttempts: new Set(),
  instanceRetries: new Set(),
  instanceRetryAttempts: new Map(),
  instanceRetryViews: new Map(),
  loading: false,
  loadFailed: false,
  groupLoadFailed: false,
  loadGeneration: 0,
  autoRefreshDueAt: 0,
  favoriteMutationPending: false,
  favoriteGroupEditor: null,
  pendingInvites: new Set(),
  highlight: {
    location: '',
    until: 0,
    timer: null,
    resumeTimer: null,
  },
  dataFromCache: false,
  lastLoadedAt: 0,
  updatedTimeMode: 'relative',
  settingsAdvancedExpanded: false,
  collapsedFriendGroups: new Set(['ungrouped', 'ungrouped-offline']),
  privateCollapsed: true,
  friendPreview: {
    openTimer: null,
    closeTimer: null,
    friendId: '',
    location: '',
    anchor: null,
    pointerX: 0,
    pointerY: 0,
    sidebarSuppressedFriendId: '',
  },
  favoriteMenu: {
    userId: '',
    anchor: null,
    busy: false,
    fromFriendPreview: false,
  },
};

let sidebarHydrationObserver = null;
const sidebarResizer = new SidebarResizer({
  sidebar: document.getElementById('friendSidebar'),
  handle: document.getElementById('sidebarResizer'),
  getMode: () => state.sidebarMode,
  onStart: () => { hideFriendInstancePreview({ immediate: true }); closeFavoriteMenu(); },
  onCommit: () => persistUiPreferences(),
});


const {
  readUiPreferences,
  persistUiPreferences,
  restoreUiPreferences,
  noteExternalUiPreferences,
  updateInstanceSizeButtons,
  applyInstanceSize,
  applyInstanceDisplay,
  applyFriendDisplay,
  syncFriendLocationTips,
  updateThemeButtons,
  applyTheme,
  applySidebarMode,
  toggleFriendSidebar,
  positionSettingsPanel,
  setSettingsAdvanced,
  setSettingsPanelOpen,
  toggleSettingsPanel
} = createSettings({
  FRIEND_VIEW_SORTS,
  VIEW_MODES,
  applyMainSortOptions,
  closeFavoriteMenu,
  elements,
  hideFriendInstancePreview,
  renderFriendSidebar,
  setNotificationPanelOpen,
  sidebarResizer,
  state,
  uiStorage,
});

const floatingMemo=new FloatingMemo({storage:uiStorage,root:document.getElementById('floatingMemo'),main:document.getElementById('mainPane'),list:elements.list,backToTop:elements.backToTop,getEnabled:()=>state.showFloatingMemo,getAccount:()=>state.user?.id||'',onEditingEnd:()=>resumeAutoRefresh()});

const {
  renderFriendSidebarLocationThumbnail,
  renderFriendSidebarItem,
  renderRecentWorlds,
  renderFavoriteAvatars,
  reverseEntryForFriend,
  friendLocationLabel,
  friendLocationSortKey,
  sortReverseFriends,
  getReverseFriendGroups,
  renderFriendLocationPlaceholderIcon,
  renderFriendLocationItem,
  renderFavoriteGroupEditor,
  renderFriendLocationView,
  renderUngroupedOfflineSection,
  buildInstanceLaunchUrl,
  buildWorldUrl,
  buildUserProfileUrl,
  renderSummaryPeopleIcon,
  ownerDisplayState,
  renderParticipantList,
  renderPrivateInstance,
  renderInstanceCard
} = createViews({
  FRIEND_VIEW_SORTS,
  VIEW_MODES,
  compareFriendNames,
  compareOfflineFriends,
  displayImageUrl,
  elements,
  friendAvatarUrl,
  friendMap,
  instanceIsHighlighted,
  limitedMarkup,
  needsHydration,
  getInstanceRetryState: entry => ({pending:state.instanceRetries.has(entry.location),attempts:state.instanceRetryAttempts.get(entry.location)||0}),
  renderFavoriteActionButton,
  renderFramedAvatar,
  renderWorldFavoriteButton,
  renderAvatarFavoriteButton,
  state,
  getRepository: () => repository,
  getWorldFavorites: () => worldFavorites,
  getWorldCatalog: () => worldCatalog,
  getWorldView: () => worldView,
  getAvatarFavorites: () => avatarFavorites,
  getAvatarCatalog: () => avatarCatalog,
  getAvatarView: () => avatarView,
});

window.addEventListener('resize', positionSettingsPanel);

function automaticRefreshBlocked() {
  return floatingMemo.isEditing() || Boolean(document.activeElement?.matches?.('[data-notification-memo]')) || refreshIsBlocked({loading:state.loading || state.instanceRetries.size>0 || worldView.loading || avatarView.loading || state.recent.loading, favoriteMutationPending:state.favoriteMutationPending, pendingInvites:state.pendingInvites.size, notificationBusy, friendEditor:state.favoriteGroupEditor, worldEditor:worldView.editor || avatarView.editor, notificationReply});
}
function resumeAutoRefresh() { if(state.autoRefreshDueAt)scheduleAutoRefresh({preserveDue:true}); }
function clearAutoRefreshTimer() {
  if (!state.autoRefreshTimer) return;
  clearTimeout(state.autoRefreshTimer);
  state.autoRefreshTimer = null;
}

function scheduleAutoRefresh({ preserveDue = false, deferMs = 0 } = {}) {
  clearAutoRefreshTimer();
  if (![5, 10, 30].includes(state.autoRefreshMinutes)) { state.autoRefreshDueAt = 0; return; }
  if (!preserveDue || !state.autoRefreshDueAt) state.autoRefreshDueAt = Date.now() + state.autoRefreshMinutes * 60000;
  if (document.hidden) return;
  const delayMs = Math.max(deferMs, state.autoRefreshDueAt - Date.now());
  state.autoRefreshTimer = setTimeout(async () => {
    state.autoRefreshTimer = null;
    if (document.hidden) return;
    if (automaticRefreshBlocked()) {
      scheduleAutoRefresh({ preserveDue: true, deferMs: 1000 });
      return;
    }
    // Anchor the next deadline to this start, not the fetch completion.
    state.autoRefreshDueAt = Date.now() + state.autoRefreshMinutes * 60000;
    await load({ reason: 'automatic' });
    // Preserve any deadline selected while loading (interval/visibility changes).
    scheduleAutoRefresh({ preserveDue: true });
  }, delayMs);
}

function friendMap() {
  return state.friendIndex;
}

function setFriendState(friends) {
  state.friends = Array.isArray(friends) ? friends : [];
  state.friendIndex = new Map(state.friends.map((friend) => [friend.id, friend]));
}

function offlineFriendIds() {
  if (!elements.showOffline?.checked || !state.user || !Array.isArray(state.user.offlineFriends)) return [];
  const online = new Set(state.onlineFriends.map(friend => friend.id));
  for (const id of [...(state.user.onlineFriends || []), ...(state.user.activeFriends || [])]) online.add(id);
  return [...new Set(state.user.offlineFriends)].filter(id => typeof id === 'string' && /^usr_[A-Za-z0-9_-]+$/.test(id) && !online.has(id));
}

function cachedOfflineProfile(id) {
  return !repository.disposed && repository.currentUserId === state.user?.id ? repository.cachedUserProfile(id) : null;
}

function isOfflineUnavailable(id) {
  return !repository.disposed && repository.currentUserId === state.user?.id && repository.isOfflineFriendUnavailable(id);
}

function rebuildDisplayedFriends() {
  const offline = offlineFriendIds().filter(id => !isOfflineUnavailable(id) && hasOfflineName(id)).map(id => {
    const profile = state.offlineProfiles.get(id) || cachedOfflineProfile(id);
    return { ...profile, id, displayName: profile?.displayName || (state.offlineNameLoad.failed ? t('名前を取得できませんでした') : t('ユーザー情報を取得中…')),
      status: 'offline', state: 'offline', platform: '', location: 'offline', travelingToLocation: '', isFriend: true };
  });
  setFriendState([...state.onlineFriends, ...offline]);
}

function renderOfflineSearchStatus() {
  const root = elements.offlineSearchStatus;
  if (!root) return;
  const progress = state.offlineNameLoad;
  root.hidden = !elements.showOffline?.checked || !progress.failed;
  root.classList.toggle('error', progress.failed);
  root.textContent = progress.failed
    ? readFailureMessage('offline')
    : '';
}

async function loadOfflineFriendProfiles() {
  const token = ++state.offlineLoadToken;
  const generation = state.loadGeneration;
  const dataRepository = repository;
  if (!elements.showOffline?.checked || !state.user || state.loading || dataRepository.disposed || document.hidden) return;
  if (!Array.isArray(state.user.offlineFriends)) {
    state.offlineNameLoad = { loading: false, failed: true, loaded: 0, total: 0 };
    renderOfflineSearchStatus();
    return;
  }
  const ids = offlineFriendIds();
  const targets = new Set(ids);
  const unavailable = new Set(ids.filter(id => isOfflineUnavailable(id)));
  const missing = new Set(ids.filter(id => (!hasOfflineName(id) || !dataRepository.hasFreshOfflineActivity(id)) && !unavailable.has(id)));
  const current = () => token === state.offlineLoadToken && generation === state.loadGeneration && !dataRepository.disposed && elements.showOffline?.checked && !document.hidden;
  state.offlineNameLoad = { loading: missing.size > 0, failed: false, loaded: ids.length - missing.size - unavailable.size, total: ids.length, unavailable: unavailable.size };
  renderOfflineSearchStatus();
  if (!missing.size) { rebuildDisplayedFriends(); render({ resetScroll: false }); return; }
  // Metadata pages include names and image URLs, never image bodies. Pagination
  // is independent of folded cards so name searches cover all offline friends.
  // Servers may cap a page below the requested size. Advance by the actual
  // count and finish on an empty page, not on a short page.
  const maxPages = Math.max(100, ids.length + 2);
  const seenIds = new Set();
  let offset = 0, pages = 0, lastCount = 0, stopReason = 'page-limit';
  let fallbackAttempted = 0, fallbackRecovered = 0, fallbackUnavailable = 0, fallbackFailed = 0;
  const fallbackStatuses = {};
  const reportIncomplete = (status = null) => {
    if (missing.size) console.warn('[Viewer] Offline metadata incomplete', {
      total: ids.length, loaded: ids.length - missing.size - unavailable.size, unavailable: unavailable.size, pages, offset,
      lastCount, stopReason, status, fallbackAttempted, fallbackRecovered,
      fallbackUnavailable, fallbackFailed, fallbackStatuses
    });
  };
  try {
    for (let page = 0; page < maxPages && missing.size && current(); page += 1) {
      const rows = await dataRepository.fetchOfflineFriendsPage(offset);
      pages += 1; lastCount = rows.length;
      if (!current()) return;
      const profiles = rows.filter(friend => targets.has(friend?.id) && typeof friend.displayName === 'string' && friend.displayName.trim());
      dataRepository.cacheFriendProfiles(profiles);
      for (const friend of profiles) {
        state.offlineProfiles.set(friend.id, dataRepository.cachedUserProfile(friend.id));
        missing.delete(friend.id); unavailable.delete(friend.id);
      }
      state.offlineNameLoad.unavailable = unavailable.size;
      state.offlineNameLoad.loaded = ids.length - missing.size - unavailable.size;
      rebuildDisplayedFriends();
      render({ resetScroll: false });
      if (!rows.length) { stopReason = 'empty-page'; break; }
      offset += rows.length;
      let newIds = 0;
      for (const row of rows) {
        if (typeof row?.id === 'string' && !seenIds.has(row.id)) {
          seenIds.add(row.id); newIds += 1;
        }
      }
      // Stop a server repeating the same page instead of issuing unbounded requests.
      if (!newIds && missing.size) { stopReason = 'repeated-page'; break; }
    }
    if (!current()) return;
    // Lists and auth IDs are separate snapshots. Only repair a small remainder;
    // never turn a broken bulk response into hundreds of profile requests.
    if (missing.size && missing.size <= CONFIG.OFFLINE_PROFILE_FALLBACK_MAX) {
      for (const id of [...missing]) {
        if (!current()) return;
        fallbackAttempted += 1;
        try {
          const profile = await dataRepository.fetchOfflineFriendProfile(id);
          if (!current()) return;
          state.offlineProfiles.set(id, profile);
          missing.delete(id); fallbackRecovered += 1;
          state.offlineNameLoad.loaded = ids.length - missing.size - unavailable.size;
          rebuildDisplayedFriends(); render({ resetScroll: false });
        } catch (error) {
          if (!current() || error?.name === 'AbortError') return;
          if (error?.status === 401) { handleSessionExpired(); return; }
          const status = String(error?.status ?? 'network');
          fallbackStatuses[status] = (fallbackStatuses[status] || 0) + 1;
          if (error?.status === 404) {
            fallbackUnavailable += 1; unavailable.add(id); missing.delete(id);
            state.offlineNameLoad.unavailable = unavailable.size;
            state.offlineNameLoad.loaded = ids.length - missing.size - unavailable.size;
            rebuildDisplayedFriends(); render({ resetScroll: false });
          } else if (error?.status === 403) fallbackUnavailable += 1;
          else { fallbackFailed += 1; break; }
        }
      }
    }
    if (!current()) return;
    state.offlineNameLoad.loading = false;
    // Confirmed 404 IDs are separate from recoverable missing names; retain
    // their Favorite records without presenting them as accessible friends.
    state.offlineNameLoad.failed = missing.size > 0;
    reportIncomplete();
    rebuildDisplayedFriends();
    render({ resetScroll: false });
  } catch (error) {
    if (!current() || error?.name === 'AbortError') return;
    if (error?.status === 401) { handleSessionExpired(); return; }
    state.offlineNameLoad.loading = false;
    state.offlineNameLoad.failed = true;
    stopReason = 'request-error'; reportIncomplete(error?.status ?? null);
    rebuildDisplayedFriends();
    render({ resetScroll: false });
  }
}

function hasOfflineName(id) {
  const profile = state.offlineProfiles.get(id) || cachedOfflineProfile(id);
  return typeof profile?.displayName === 'string' && Boolean(profile.displayName.trim()) && profile.displayName !== id;
}

function setFavoriteGroupState(groups) {
  state.favoriteGroups = Array.isArray(groups) ? groups.slice(0, 3) : [];
  renderFriendFilterOptions();
}

function applyFavoriteState(favoriteState) {
  state.favorites = favoriteState?.ids instanceof Set ? favoriteState.ids : new Set();
  state.favoriteRecords = favoriteState?.records instanceof Map ? favoriteState.records : new Map();
  setFavoriteGroupState(favoriteState?.groups || []);
  rebuildDisplayedFriends();
}

function favoriteGroupForUser(userId) {
  return state.favoriteGroups.find((group) => group?.memberIds?.has(userId))?.name || '';
}

function renderFavoriteActionButton(userId, extraClass = '') {
  if (!userId || !state.friendIndex.has(userId)) return '';
  const isFavorite = state.favorites.has(userId);
  const label = isFavorite ? t('Favoriteを編集') : t('Favoriteに追加');
  return `<button class="favorite-action-button favorite-badge${isFavorite ? ' is-favorite' : ''}${extraClass ? ` ${extraClass}` : ''}" type="button" data-favorite-user-id="${escapeHtml(userId)}" aria-haspopup="menu" aria-expanded="false" aria-controls="favoriteMenu" aria-label="${label}" title="${label}"><span class="favorite-action-symbol" aria-hidden="true">${isFavorite ? '★' : ''}</span></button>`;
}

function renderFriendFilterOptions() {
  if (!elements.friendFilter) return;

  const current = elements.friendFilter.value || state.requestedFriendFilter || 'favorite';
  const groupsByName = new Map(state.favoriteGroups.map((group) => [group.name, group]));
  const groupOptions = ['group_0', 'group_1', 'group_2'].map((name, index) => {
    const group = groupsByName.get(name);
    const label = group?.displayName || `Favorite List ${index + 1}`;
    return `<option value="favorite-group:${escapeHtml(name)}">${escapeHtml(label)}</option>`;
  }).join('');

  elements.friendFilter.innerHTML = lt`
    <option value="all">すべて</option>
    <option value="favorite">Favorite</option>
    ${groupOptions}
    <option value="joinable">Join Friends</option>`;

  const preferred = state.requestedFriendFilter || current;
  const available = [...elements.friendFilter.options].some((option) => option.value === preferred);
  elements.friendFilter.value = available ? preferred : 'favorite';
  state.requestedFriendFilter = elements.friendFilter.value;
}

function getVisibleInstances() {
  return filterAndSortInstances(state.instances, state, friendMap());
}

function setStatus(message, error = false) {
  if (!elements.status) return;
  const text = String(message || '').trim();
  elements.status.textContent = text;
  elements.status.classList.toggle('error', Boolean(error));
  elements.statusRow?.classList.toggle('hidden', !text);
  if(elements.copyStatusDiagnostic)elements.copyStatusDiagnostic.hidden=!error || !diagnosticLog.events.length;
}

const actionToast = new ActionToast(elements.actionToast);
function hideActionToast() { actionToast.dismiss(); state.favoriteUndo = null; }
function diagnosticText() {
  const manifest=globalThis.chrome?.runtime?.getManifest?.() || {};
  const liveness=state.liveConnection && pipeline ? pipeline.liveness() : null;
  return JSON.stringify(diagnosticLog.snapshot({version:manifest.version_name || manifest.version || '1.6.6.3',language:getLocale(),theme:state.theme,view:state.viewMode,counts:{friends:state.friends.length,instances:state.instances.length,notifications:notifications?.rows.length || 0},groups:summarizeGroupInstances(state.instances,{pending:state.instanceRetries,attempts:state.groupDetailAttempts,limit:CONFIG.MAX_GROUP_INSTANCE_DETAILS,listFailed:state.groupLoadFailed}),live:{mode:state.liveConnection?'live':(state.autoRefreshMinutes?'interval':'off'),connection:state.liveConnection?(pipeline?.state || 'idle'):'off',messages:liveness?.messagesReceived ?? 0,lastMessageAgeSec:liveness?.lastMessageAgeMs == null ? null : Math.round(liveness.lastMessageAgeMs / 1000)}}),null,2);
}
async function copyDiagnostics() {
  try { await navigator.clipboard.writeText(diagnosticText()); showActionToast(t('診断情報をコピーしました。')); }
  catch { showActionToast(t('コピーできませんでした。もう一度お試しください。'),{error:false}); }
}
function recordNotificationFailure(operation,error) { diagnosticLog.record('notifications-'+operation,error); }
function showActionToast(message, options = {}) {
  if(options.error && !diagnosticLog.events.length)diagnosticLog.record('ui',{});
  actionToast.show(message, {...options,copyError:options.error?copyDiagnostics:null});
}

function applyMainSortOptions() {
  if (!elements.sort) return;
  elements.sort.hidden = state.viewMode === VIEW_MODES.RECENT || state.viewMode === VIEW_MODES.AVATARS || state.viewMode === VIEW_MODES.CALENDAR;
  if (state.viewMode === VIEW_MODES.FRIENDS) {
    elements.sort.innerHTML = lt`
      <option value="name">名前順</option>
      <option value="location">居場所順</option>`;
    elements.sort.value = Object.values(FRIEND_VIEW_SORTS).includes(state.friendViewSort)
      ? state.friendViewSort
      : FRIEND_VIEW_SORTS.NAME;
    elements.sort.setAttribute('aria-label', t('フレンド表示の並び順'));
  } else {
    elements.sort.innerHTML = lt`
      <option value="friends_desc" title="フレンドが多い順">フレンド順</option>
      <option value="users_desc" title="参加人数が多い順">参加人数順</option>`;
    elements.sort.value = Object.values(SORTS).includes(state.sort)
      ? state.sort
      : SORTS.FRIENDS_DESC;
    elements.sort.setAttribute('aria-label', t('インスタンスの並び順'));
  }
}

// Feature visibility toggles only hide the toolbar icons; every feature
// keeps loading and working internally exactly as before.
function applyFeatureVisibility() {
  if (elements.recentButton) elements.recentButton.hidden = !state.showWorldView;
  if (elements.avatarsButton) elements.avatarsButton.hidden = !state.showAvatarView;
  if (elements.calendarButton) elements.calendarButton.hidden = !state.showCalendarView;
  if (elements.notificationsButton) elements.notificationsButton.hidden = !state.showNotifications;
}

function updateTabButtons() {
  updateNotificationBadge();

  elements.recentButton?.classList.toggle('active', state.viewMode === VIEW_MODES.RECENT);
  elements.recentButton?.setAttribute('aria-pressed', String(state.viewMode === VIEW_MODES.RECENT));
  elements.avatarsButton?.classList.toggle('active', state.viewMode === VIEW_MODES.AVATARS);
  elements.avatarsButton?.setAttribute('aria-pressed', String(state.viewMode === VIEW_MODES.AVATARS));
  elements.calendarButton?.classList.toggle('active', state.viewMode === VIEW_MODES.CALENDAR);
  elements.calendarButton?.setAttribute('aria-pressed', String(state.viewMode === VIEW_MODES.CALENDAR));
  document.querySelectorAll('.tab').forEach((button) => {
    const isFriendView = button.dataset.view === VIEW_MODES.FRIENDS;
    const active = isFriendView
      ? state.viewMode === VIEW_MODES.FRIENDS
      : state.viewMode === VIEW_MODES.INSTANCES && button.dataset.filter === state.tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
  });
}

function instanceIsHighlighted(entry) {
  return Boolean(
    entry?.location
      && state.highlight.location === entry.location
      && Date.now() < state.highlight.until,
  );
}

function clearInstanceHighlight() {
  if (state.highlight.timer) {
    clearTimeout(state.highlight.timer);
    state.highlight.timer = null;
  }
  if (state.highlight.resumeTimer) {
    clearTimeout(state.highlight.resumeTimer);
    state.highlight.resumeTimer = null;
  }
  state.highlight.location = '';
  state.highlight.until = 0;
  document.querySelectorAll('.instance-highlight').forEach((node) => {
    node.classList.remove('instance-highlight');
  });
}

function scheduleHighlightClear(location) {
  state.highlight.timer = setTimeout(() => {
    if (state.highlight.location !== location) return;
    state.highlight.location = '';
    state.highlight.until = 0;
    state.highlight.timer = null;
    // Do not cancel the focus hydration resume timer here. The one-second
    // visual highlight and the post-focus hydration lifecycle are independent.
    // Cancelling resume here leaves the observer disconnected after a friend
    // click, which prevents thumbnails from loading when the user scrolls.
    document.querySelectorAll('.instance-highlight').forEach((node) => {
      node.classList.remove('instance-highlight');
    });
  }, 1000);
}

function friendSortName(friend) {
  return String(friend?.displayName || friend?.username || friend?.id || '');
}

function compareFriendNames(a, b) {
  return friendSortName(a).localeCompare(friendSortName(b), 'ja');
}

function compareOfflineFriends(a, b) {
  if (state.offlineSort === 'name') return 0;
  const onlineA = friendIsOnline(a), onlineB = friendIsOnline(b);
  if (onlineA !== onlineB) return onlineA ? -1 : 1;
  if (onlineA) return 0;
  return activityComparison(a, b, state.offlineSort);
}
function limitedMarkup(rows, key, renderer) {
  const limit = state.displayLimits.get(key) || CONFIG.DISPLAY_BATCH_SIZE;
  const markup = rows.slice(0, limit).map(renderer).join('');
  return markup + (rows.length > limit ? lt`<button type="button" class="load-more" data-load-more="${escapeHtml(key)}">さらに${Math.min(CONFIG.DISPLAY_BATCH_SIZE, rows.length - limit)}人表示（${limit} / ${rows.length}）</button>` : '');
}
function resetDisplayLimits() { state.displayLimits.clear(); }
function getFriendSidebarRows() {
  const filter = elements.friendFilter?.value || 'all';
  const query = normalizeSearch(elements.friendSearch?.value);

  const filtered = state.friends.filter((friend) => {
    if (!sidebarStatusToggleAllows(friend, {
      showOffline: elements.showOffline?.checked,
      showOnWebsite: elements.showOnWebsite?.checked,
    })) return false;

    if (filter.startsWith('favorite-group:')) {
      const groupName = filter.slice('favorite-group:'.length);
      const group = state.favoriteGroups.find((candidate) => candidate.name === groupName);
      if (!group?.memberIds?.has(friend.id)) return false;
    } else {
      switch (filter) {
        case 'favorite':
          if (!state.favorites.has(friend.id)) return false;
          break;
        case 'joinable':
          if (!deriveCanJoin(friend)) return false;
          break;
        default:
          break;
      }
    }

    if (!query) return true;
    return matchesSearch(friendSearchText(friend), query);
  });

  if (state.friendSort === 'favorite_list') {
    const groupsByName = new Map(state.favoriteGroups.map((group) => [group.name, group]));
    const orderedGroups = ['group_0', 'group_1', 'group_2']
      .map((name) => groupsByName.get(name))
      .filter(Boolean);

    const favoriteListRank = (friend) => {
      for (let index = 0; index < orderedGroups.length; index += 1) {
        if (orderedGroups[index]?.memberIds?.has(friend.id)) return index;
      }
      return orderedGroups.length;
    };

    return filtered.sort((a, b) => {
      const rankDifference = favoriteListRank(a) - favoriteListRank(b);
      if (rankDifference) return rankDifference;
      return compareOfflineFriends(a, b) || compareFriendNames(a, b);
    });
  }

  if (filter === 'all' || filter === 'joinable') {
    return filtered.sort((a, b) => {
      const favoriteDifference = Number(state.favorites.has(b.id)) - Number(state.favorites.has(a.id));
      if (favoriteDifference) return favoriteDifference;
      return compareOfflineFriends(a, b) || compareFriendNames(a, b);
    });
  }

  return filtered.sort((a, b) => compareOfflineFriends(a, b) || compareFriendNames(a, b));
}

const imageFallbacks = new Map();
function displayImageUrl(rawUrl, kind = 'avatar') {
  const original = safeImageUrl(rawUrl);
  const sized = sizedImageUrl(original, kind === 'world' ? CONFIG.WORLD_IMAGE_SIZE : CONFIG.USER_IMAGE_SIZE);
  if (sized !== original) {
    if (imageFallbacks.size >= 2000) imageFallbacks.delete(imageFallbacks.keys().next().value);
    imageFallbacks.set(sized, original);
  }
  return sized;
}

const imagePool = new ImagePool({ fallbackFor: url => imageFallbacks.get(url) || '', concurrency: CONFIG.IMAGE_CONCURRENCY,
  timeoutMs: CONFIG.IMAGE_TIMEOUT_MS, minIntervalMs: CONFIG.IMAGE_MIN_INTERVAL_MS,
  getScope: () => state.user?.id || '' });
const imageController = new ImageController(imagePool, document.body, {preloadPx:CONFIG.IMAGE_PRELOAD_PX});
const frameAnimations=new FrameAnimations(document.body);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void ensureIconFrames();});

async function ensureIconFrames(){
  if(!state.showIconFrames||!state.user||state.loading||document.hidden||iconFrames.ready||iconFrames.failed||iconFrames.inflight)return;
  const account=state.user.id,repo=repository;
  try{await iconFrames.load(repo.api,account);if(state.showIconFrames&&state.user?.id===account&&repo===repository){render({resetScroll:false});renderNotificationPanel();if(state.friendPreview.location)renderFriendInstancePreview(getCurrentInstanceEntry(state.friendPreview.location));}}
  catch{if(state.showIconFrames&&state.user?.id===account)showActionToast(t('アイコンフレームを取得できませんでした。'),{error:true});}
}
function renderFramedAvatar(user,markup){
  if(!state.showIconFrames||!user)return markup;
  const known=state.friendIndex.get(user.id)||cachedOfflineProfile(user.id);
  const id=typeof user.iconFrame==='string'?user.iconFrame:known?.iconFrame;
  return framedAvatar(markup,iconFrames.assets(id));
}
function friendAvatarUrl(friend) {
  return displayImageUrl(pickUserIconUrl(friend));
}

function disconnectSidebarHydrationObserver() {
  sidebarHydrationObserver?.disconnect();
  sidebarHydrationObserver = null;
}

function syncSidebarHydration() {
  disconnectSidebarHydrationObserver();
  if (document.hidden || state.sidebarMode !== 'location' || !elements.friendList) return;

  const cards = [...elements.friendList.querySelectorAll('.friend-item[data-location]')];
  if (!cards.length) return;

  const queueCard = (card) => {
    const location = card?.dataset?.location || '';
    if (!location) return;
    const entry = getCurrentInstanceEntry(location);
    if (entry && needsHydration(entry)) hydrationController.enqueue(entry);
  };

  cards.slice(0, Math.min(CONFIG.INITIAL_HYDRATE_COUNT, cards.length)).forEach(queueCard);

  if ('IntersectionObserver' in window) {
    sidebarHydrationObserver = new IntersectionObserver((items) => {
      for (const item of items) {
        if (!item.isIntersecting) continue;
        queueCard(item.target);
        sidebarHydrationObserver?.unobserve(item.target);
      }
    }, {
      root: elements.friendList,
      rootMargin: `${Math.min(CONFIG.HYDRATE_PRELOAD_PX, 320)}px 0px`,
      threshold: 0.01,
    });
    cards.forEach((card) => sidebarHydrationObserver.observe(card));
  }

  const rootRect = elements.friendList.getBoundingClientRect();
  const preload = Math.min(CONFIG.HYDRATE_PRELOAD_PX, 320);
  const preloadTop = rootRect.top - preload;
  const preloadBottom = rootRect.bottom + preload;
  cards.forEach((card) => {
    const rect = card.getBoundingClientRect();
    if (rect.top <= preloadBottom && rect.bottom >= preloadTop) queueCard(card);
  });
}

let sidebarSyncPending = false;
function scheduleSidebarHydrationSync() {
  if (sidebarSyncPending) return;
  sidebarSyncPending = true;
  queueMicrotask(() => { sidebarSyncPending = false; syncSidebarHydration(); });
}

// 「自分の居場所を表示」: the signed-in user as a sidebar row object.
// state.user already carries the friend-shaped fields the row renderer
// reads (name, status, platform, location, avatar URLs). The row is
// offered only while self is online: an offline self has no 居場所 to
// show, so the row stays away instead of pinning an Offline entry.
function selfSidebarFriend() {
  if (!state.showSelfLocation || !state.user?.id) return null;
  return friendIsOnline(state.user) ? state.user : null;
}

// Sidebar rows are keyed by friend id; the pinned self row resolves
// through the same lookups so click / preview / location refresh treat
// it exactly like a friend row.
function sidebarRowFriend(id) {
  const friend = state.friendIndex.get(id);
  if (friend) return friend;
  const self = selfSidebarFriend();
  return self && self.id === id ? self : undefined;
}

function renderFriendSidebar() {
  renderOfflineSearchStatus();
  if (!elements.friendList || !elements.friendCount) return;
  disconnectSidebarHydrationObserver();
  const previousScroll = elements.friendList.scrollTop;
  const rows = getFriendSidebarRows();

  const visibleCount = rows.length;
  const onlineFriendCount = state.onlineFriends.length;
  const offlineCount = state.friends.length - onlineFriendCount;
  const totalCount = onlineFriendCount + offlineCount;
  elements.friendCount.textContent = `${visibleCount} / ${totalCount}`;
  elements.friendCount.setAttribute(
    'aria-label',
    lt`該当 ${visibleCount}人 / オンライン ${onlineFriendCount}人・Offline ${offlineCount}人`,
  );
  elements.friendCount.title = lt`該当人数 / 表示対象総数（オンライン ${onlineFriendCount}人・Offline ${offlineCount}人）`;
  // The self row is pinned above every group (including Favorite
  // List 1) and is not part of the friend rows: it stays out of the
  // counts above and out of the display-limit batching. A name search
  // still applies, so searching for someone else never leaves a
  // mismatched self row behind. The two status toggles (Offline /
  // OtherPlatform) apply to the self row exactly as they do to the
  // friend rows, so an OtherPlatform self follows the OtherPlatform
  // toggle instead of staying pinned while its friends disappear.
  const self = selfSidebarFriend();
  const query = normalizeSearch(elements.friendSearch?.value);
  const selfMarkup = self
    && sidebarStatusToggleAllows(self, {
      showOffline: elements.showOffline?.checked,
      showOnWebsite: elements.showOnWebsite?.checked,
    })
    && (!query || matchesSearch(friendSearchText(self), query))
    ? renderFriendSidebarItem(self)
    : '';
  patchMarkup(elements.friendList, selfMarkup + limitedMarkup(rows, 'sidebar', renderFriendSidebarItem));
  if (state.friendPreview.anchor?.classList.contains('friend-item')) validateFriendInstancePreview();
  elements.friendList.scrollTop = previousScroll;
  syncFavoriteMenuHighlight();
  scheduleSidebarHydrationSync();
}

function replaceSidebarLocationCardsInDom(entry) {
  if (!entry?.location || state.sidebarMode !== 'location' || !elements.friendList) return;
  const nodes = [...elements.friendList.querySelectorAll('.friend-item[data-location]')]
    .filter((node) => node.dataset.location === entry.location);
  if (!nodes.length) return;

  const scrollTop = elements.friendList.scrollTop;
  nodes.forEach((node) => {
    const friend = sidebarRowFriend(node.dataset.friendId);
    if (!friend) return;
    const template = document.createElement('template');
    template.innerHTML = renderFriendSidebarItem(friend).trim();
    const replacement = template.content.firstElementChild;
    if (replacement) patchElement(node, replacement);
  });
  elements.friendList.scrollTop = scrollTop;
  syncFavoriteMenuHighlight();
  scheduleSidebarHydrationSync();
}

function setActiveTab(tab, { resetScroll = true } = {}) {
  state.viewMode = VIEW_MODES.INSTANCES;
  state.tab = Object.values(TABS).includes(tab) ? tab : TABS.FAVORITE_PLUS;
  applyMainSortOptions();
  persistUiPreferences();
  updateTabButtons();
  render({ resetScroll });
}

async function loadRecentWorlds(options = {}) {
  const recent = state.recent;
  if (recent.inflight) return recent.inflight;
  const task = loadRecentWorldsUnshared(options);
  recent.inflight = task;
  try { return await task; }
  finally { if (recent.inflight === task) recent.inflight = null; }
}

async function loadRecentWorldsUnshared({ force = false, onFirstPage = () => {} } = {}) {
  if (!state.user || state.loading || state.favoriteMutationPending) return;
  const recent = state.recent;
  if (recent.loading || (recent.ready && !force)) return;
  const account = state.user.id, generation = state.loadGeneration, token = ++recent.token;
  const api = repository.api;
  const current = () => recent === state.recent && token === recent.token && generation === state.loadGeneration && state.user?.id === account;
  recent.account = account; recent.loading = true; recent.error = null;
  if (state.viewMode === VIEW_MODES.RECENT) render();
  let firstPage = true;
  try {
    const rows = await fetchRecentWorlds(api, {
      account,
      shouldContinue:()=>current() && state.viewMode===VIEW_MODES.RECENT && worldView.selected==='recent',
      onProgress:rows=>{
        if(!current())return;
        recent.rows=rows;
        worldCatalog.seed(rows);
        for(const world of rows)repository.cacheWorld(world);
        if(state.viewMode===VIEW_MODES.RECENT && worldView.selected==='recent')render({resetScroll:false});
        if(firstPage){firstPage=false;onFirstPage();}
      },
    });
    if (!current()) return;
    recent.rows = rows; recent.ready = true;
    // Recent already supplies complete world metadata. Reuse it for list
    // display, and prime only the existing slim instance-display cache.
    worldCatalog.seed(rows);
    for (const world of rows) repository.cacheWorld(world);
  } catch (error) {
    if (!current() || error?.name === 'AbortError') return;
    if (error?.status === 401) { handleSessionExpired(); return; }
    console.warn('Could not load recent worlds:', error);
    recent.error = error;
  } finally {
    if (current()) { recent.loading = false; if (state.viewMode === VIEW_MODES.RECENT) render(); }
  }
}

function setRecentView() {
  state.viewMode = VIEW_MODES.RECENT;
  clearInstanceHighlight(); applyMainSortOptions(); persistUiPreferences();
  render({ resetScroll: true }); void loadWorldView();
}

function setAvatarView() {
  state.viewMode = VIEW_MODES.AVATARS;
  clearInstanceHighlight(); applyMainSortOptions(); persistUiPreferences();
  render({ resetScroll: true }); void loadAvatarView();
}

function calendarMonthKeyOf(date) {
  return `${date.getFullYear()}-${date.getMonth()}`;
}

function setCalendarView() {
  state.viewMode = VIEW_MODES.CALENDAR;
  clearInstanceHighlight(); applyMainSortOptions(); persistUiPreferences();
  render({ resetScroll: true }); void loadCalendarMonth({ ifNeeded: true });
}

async function loadCalendarMonth({ ifNeeded = false } = {}) {
  if (!state.user || calendarView.loading) return;
  const view = calendarView, repo = repository;
  const account = state.user.id;
  const token = (view.token += 1);
  const monthKey = calendarMonthKeyOf(view.cursor);
  if (ifNeeded && view.ready && view.accountId === account && view.monthKey === monthKey) { render(); return; }
  // The calendar is independent of the main friend/instance load cycle, so
  // its validity guard deliberately excludes state.loadGeneration: the main
  // cycle bumps that counter on its own refreshes and would silently abandon
  // in-flight month fetches (events never applied, loading never cleared).
  const current = () => view === calendarView && token === view.token
    && state.user?.id === account && repo === repository;
  view.loading = true; view.error = null;
  render();
  try {
    // Ask for the month via its middle (15th, midday UTC) so the API lands
    // in the intended month no matter which timezone it reads the date in.
    const dateIso = new Date(Date.UTC(view.cursor.getFullYear(), view.cursor.getMonth(), 15, 12)).toISOString();
    const { events, partial, followedIds } = await repo.fetchCalendarMonth(dateIso);
    if (!current()) return;
    view.events = events; view.partial = partial; view.ready = true;
    view.accountId = account; view.monthKey = monthKey;
    void prefetchCalendarGroups(view, current);
    void syncCalendarFollows(view, repo, followedIds, current);
  } catch (error) {
    if (!current()) return;
    if (error?.status === 401) { handleSessionExpired(); return; }
    view.error = error;
  } finally {
    if (token === view.token) {
      view.loading = false;
      if (state.viewMode === VIEW_MODES.CALENDAR) render();
    }
  }
}

// Group names/icons for the day list and the detail popup. Fetched lazily
// after the month renders through the repository, so a group the instance
// or notification passes already fetched (24h cache, single-flight) is
// not requested again; failures keep the generic fallback label.
async function prefetchCalendarGroups(view, current) {
  const ids = [...new Set(view.events.map((event) => event?.ownerId).filter((id) => typeof id === 'string' && id.startsWith('grp_')))];
  let changed = false;
  for (const id of ids) {
    if (!current()) return;
    if (view.groups.has(id) || view.groupPending.has(id)) continue;
    view.groupPending.add(id);
    try {
      const group = await repository.fetchGroup(id);
      if (!current()) return;
      if (group?.id) { view.groups.set(id, { name: group.name || '', iconUrl: group.iconUrl || '', imageUrl: group.imageUrl || group.bannerUrl || '' }); changed = true; }
    } catch { /* keep the fallback label */ } finally { view.groupPending.delete(id); }
  }
  if (changed && current() && state.viewMode === VIEW_MODES.CALENDAR) render({ resetScroll: false });
}

// Personal schedule: the add-on's own local entries, stored only in this
// browser (localStorage) and never sent to VRChat or anywhere else.
const PERSONAL_EVENTS_KEY = 'vrc_viewer_personal_events';

function loadPersonalEvents() {
  const stored = uiStorage.get(PERSONAL_EVENTS_KEY, []);
  calendarView.personalEvents = Array.isArray(stored)
    ? stored.filter((entry) => entry && typeof entry.id === 'string'
      && typeof entry.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(entry.date))
      .map((entry) => ({
        id: entry.id, date: entry.date,
        start: typeof entry.start === 'string' ? entry.start : '',
        end: typeof entry.end === 'string' ? entry.end : '',
        title: typeof entry.title === 'string' ? entry.title : '',
        detail: typeof entry.detail === 'string' ? entry.detail : '',
      }))
    : [];
}

function persistPersonalEvents() {
  uiStorage.set(PERSONAL_EVENTS_KEY, calendarView.personalEvents);
}

// The calendar toolbar button carries a dot on days that have a personal
// entry today, mirroring the notification memo dot.
function updateCalendarTodayDot() {
  const dot = elements.calendarTodayDot;
  if (!dot) return;
  const todayKey = calendarDayKey(new Date());
  dot.hidden = !calendarView.personalEvents.some((entry) => entry.date === todayKey);
}

// Calendar event follows: the ★ on a VRChat event is the official
// "Add to Calendar" state (the event's presence in the /calendar/following
// list), not an add-on-only mark. The server is the source of truth;
// starredEvents is only a local mirror of followed events ({id, start,
// end, official}) so the toolbar badge can light up on the day itself
// without the month being loaded. Mirror rows confirmed against the
// server carry official:true. Rows written by v1.7.0.7 (purely local
// stars) have no flag: the first month load containing such an event
// follows it on the server once, so the marks the user already made
// become real instead of being silently dropped.
const STARRED_EVENTS_KEY = 'vrc_viewer_starred_events';

// The mirror mirrors one account's server-side follow state, so rows are
// kept per account ({userId: rows}) under the same key. Until the
// signed-in account is known the mirror stays empty and the toolbar
// badge stays off; load() activates the current account's rows once the
// user is known. A legacy plain-array value is adopted by the first
// account that activates after the update and rewritten in the map form.
let starredEventsAccountId = '';

function sanitizeStarredRows(stored) {
  return Array.isArray(stored)
    ? stored.filter((row) => row && typeof row.id === 'string'
      && typeof row.start === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.start)
      && typeof row.end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.end))
      .map((row) => ({ id: row.id, start: row.start, end: row.end, official: row.official === true }))
    : [];
}

function activateStarredEvents(accountId) {
  if (!accountId || accountId === starredEventsAccountId) return;
  starredEventsAccountId = accountId;
  const stored = uiStorage.get(STARRED_EVENTS_KEY, null);
  if (Array.isArray(stored)) {
    calendarView.starredEvents = sanitizeStarredRows(stored);
    persistStarredEvents();
  } else {
    const map = stored && typeof stored === 'object' ? stored : {};
    calendarView.starredEvents = sanitizeStarredRows(map[accountId]);
  }
  updateCalendarStarMark();
}

function loadStarredEvents() {
  // Rows load per account in activateStarredEvents() once load() knows
  // the signed-in user; nothing account-specific is read before that.
  calendarView.starredEvents = [];
}

function persistStarredEvents() {
  if (!starredEventsAccountId) return;
  const stored = uiStorage.get(STARRED_EVENTS_KEY, null);
  const map = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  map[starredEventsAccountId] = calendarView.starredEvents;
  uiStorage.set(STARRED_EVENTS_KEY, map);
}

function isStarredEvent(id) {
  return calendarView.starredEvents.some((row) => row.id === id);
}

function upsertStarredEvent(event, official) {
  const span = calendarEventSpan(event);
  if (!span.startKey) return;
  const row = { id: event.id, start: span.startKey, end: span.endKey, official };
  const index = calendarView.starredEvents.findIndex((entry) => entry.id === event.id);
  if (index >= 0) calendarView.starredEvents[index] = row;
  else calendarView.starredEvents.push(row);
}

function removeStarredEvent(id) {
  calendarView.starredEvents = calendarView.starredEvents.filter((row) => row.id !== id);
}

// Reconcile the follow mirror with a month the server just returned.
// followedIds is null when the following list itself failed; the mirror
// then stays untouched rather than un-starring events on partial data.
async function syncCalendarFollows(view, repo, followedIds, current) {
  if (!followedIds) return;
  let changed = false;
  const legacy = [];
  for (const event of view.events) {
    const row = calendarView.starredEvents.find((entry) => entry.id === event.id);
    if (followedIds.has(event.id)) {
      if (!row || !row.official) { upsertStarredEvent(event, true); changed = true; }
    } else if (row?.official) {
      removeStarredEvent(event.id); changed = true;
    } else if (row) {
      legacy.push(event);
    }
  }
  if (changed) { persistStarredEvents(); updateCalendarStarMark(); }
  // One-time migration of v1.7.0.7 local-only stars: follow them on the
  // server so the marks the user already made become the official state.
  // A failed migration is not retried inside this pass; the row stays
  // local-only and a later month load tries again.
  for (const event of legacy) {
    if (!current()) return;
    try {
      await repo.setCalendarEventFollowing(event.ownerId, event.id, true);
    } catch (error) {
      if (error?.status === 401) { handleSessionExpired(); return; }
      continue;
    }
    if (!current()) return;
    upsertStarredEvent(event, true);
    persistStarredEvents(); updateCalendarStarMark(); changed = true;
  }
  if (changed && state.viewMode === VIEW_MODES.CALENDAR) render({ resetScroll: false });
}

async function toggleStarredEvent(id) {
  const event = calendarView.events.find((row) => row.id === id);
  if (!event || calendarView.followPending.has(id)) return;
  const target = !isStarredEvent(id);
  if (typeof event.ownerId !== 'string' || !event.ownerId.startsWith('grp_')) {
    showActionToast(t('カレンダーへの追加に失敗しました'), { error: true, delay: 5600 });
    return;
  }
  calendarView.followPending.add(id);
  try {
    await repository.setCalendarEventFollowing(event.ownerId, id, target);
    // The POST response carries the pre-update userInterest, so apply
    // the state that was asked for instead of reading it back.
    if (target) upsertStarredEvent(event, true);
    else removeStarredEvent(id);
    event.userInterest = { ...(event.userInterest || {}), isFollowing: target };
    persistStarredEvents();
    updateCalendarStarMark();
    render({ resetScroll: false });
  } catch (error) {
    if (error?.status === 401) { handleSessionExpired(); return; }
    // A failed or uncertain write is never resent; the local state stays
    // as it was and the next month load reconciles with the server.
    diagnosticLog.record('calendar', error);
    showActionToast(t(target ? 'カレンダーへの追加に失敗しました' : 'カレンダーからの削除に失敗しました'), { error: true, delay: 5600 });
  } finally {
    calendarView.followPending.delete(id);
  }
}

// Green ★ badge on the calendar toolbar button while a starred event's
// day span covers today.
function updateCalendarStarMark() {
  const mark = elements.calendarStarMark;
  if (!mark) return;
  const todayKey = calendarDayKey(new Date());
  mark.hidden = !calendarView.starredEvents.some((row) => row.start <= todayKey && todayKey <= row.end);
}

function openPersonalEditor({ id = '', dateKey = '', anchor = null } = {}) {
  calendarView.editor = { id, dateKey };
  calendarView.selectedEventId = '';
  calendarView.popupAnchor = anchor;
  const entry = id ? calendarView.personalEvents.find((row) => row.id === id) : null;
  if (entry) calendarView.selectedDay = entry.date;
  else if (dateKey) calendarView.selectedDay = dateKey;
  render({ resetScroll: false });
}

function savePersonalEditor() {
  const panel = elements.calendarPopup;
  const editor = calendarView.editor;
  if (!panel || !editor) return;
  const date = panel.querySelector('#personalDate')?.value || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const entry = {
    id: editor.id || `pe_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    date,
    start: personalTimeGroupValue(panel.querySelector('[data-time-group="start"]')),
    end: personalTimeGroupValue(panel.querySelector('[data-time-group="end"]')),
    title: (panel.querySelector('#personalTitle')?.value || '').trim(),
    detail: (panel.querySelector('#personalDetail')?.value || '').trim(),
  };
  const index = calendarView.personalEvents.findIndex((row) => row.id === entry.id);
  if (index >= 0) calendarView.personalEvents[index] = entry;
  else calendarView.personalEvents.push(entry);
  persistPersonalEvents();
  calendarView.editor = null;
  calendarView.selectedDay = entry.date;
  updateCalendarTodayDot();
  render({ resetScroll: false });
}

function deletePersonalEditorEntry() {
  const editor = calendarView.editor;
  if (!editor?.id) return;
  calendarView.personalEvents = calendarView.personalEvents.filter((row) => row.id !== editor.id);
  persistPersonalEvents();
  calendarView.editor = null;
  updateCalendarTodayDot();
  render({ resetScroll: false });
}

function renderCalendarBelow() {
  return `<div class="calendar-below">${renderCalendarDayList({ view: calendarView, locale: getLocale() })}<p class="calendar-hint">${escapeHtml(t('日をダブルクリックすると自分の予定を追加できます。'))}</p></div>`;
}

// The event detail floats next to the click that opened it, like the
// official calendar's popover; the day list below the grid still updates
// so both stay visible together.
function renderCalendarPopup() {
  const panel = elements.calendarPopup;
  if (!panel) return;
  const view = calendarView;
  if (state.viewMode === VIEW_MODES.CALENDAR && view.editor) {
    const entry = view.editor.id
      ? view.personalEvents.find((row) => row.id === view.editor.id) || null
      : null;
    // Re-rendering the form from stored values would clobber what the user
    // is typing whenever an unrelated render lands (e.g. the month fetch
    // completing), so only rebuild it when the editor target changes.
    const editorKey = `${view.editor.id}|${view.editor.dateKey}`;
    if (view.editorKey !== editorKey) {
      patchMarkup(panel, renderCalendarPersonalEditor({ entry, dateKey: view.editor.dateKey }));
      view.editorKey = editorKey;
    }
    panel.classList.remove('hidden');
    const anchor = view.popupAnchor;
    if (anchor) {
      const width = 320;
      const height = panel.offsetHeight || 380;
      panel.style.left = `${Math.max(8, Math.min(anchor.x + 14, window.innerWidth - width - 8))}px`;
      panel.style.top = `${Math.max(8, Math.min(anchor.y + 10, window.innerHeight - height - 8))}px`;
      panel.style.transform = 'none';
    } else {
      panel.style.left = ''; panel.style.top = ''; panel.style.transform = '';
    }
    return;
  }
  const event = state.viewMode === VIEW_MODES.CALENDAR
    ? view.events.find((row) => row.id === view.selectedEventId) || null
    : null;
  if (!event) {
    view.editorKey = '';
    panel.classList.add('hidden');
    patchMarkup(panel, '');
    return;
  }
  const group = view.groups.get(event.ownerId) || null;
  // Events without their own image fall back to the group's image, then
  // its icon, mirroring the official event detail.
  const rawImage = event.imageUrl || group?.imageUrl || group?.iconUrl || '';
  // The detail replaces whatever the panel showed, so the editor's
  // re-render guard must not survive it: reopening the same editor target
  // afterwards has to rebuild the form.
  view.editorKey = '';
  patchMarkup(panel, renderCalendarEventDetail({
    event,
    group: group ? { name: group.name, iconUrl: group.iconUrl ? displayImageUrl(group.iconUrl, 'avatar') : '' } : null,
    detailImageUrl: rawImage ? displayImageUrl(rawImage, 'world') : '',
    locale: getLocale(),
    starred: isStarredEvent(event.id),
  }));
  panel.classList.remove('hidden');
  const anchor = view.popupAnchor;
  if (anchor) {
    const width = 320;
    const height = panel.offsetHeight || 380;
    panel.style.left = `${Math.max(8, Math.min(anchor.x + 14, window.innerWidth - width - 8))}px`;
    panel.style.top = `${Math.max(8, Math.min(anchor.y + 10, window.innerHeight - height - 8))}px`;
    panel.style.transform = 'none';
  } else {
    panel.style.left = ''; panel.style.top = ''; panel.style.transform = '';
  }
}

function closeCalendarEventPopup() {
  if (!calendarView.selectedEventId && !calendarView.editor) return;
  calendarView.selectedEventId = '';
  calendarView.editor = null;
  calendarView.popupAnchor = null;
  render({ resetScroll: false });
}

function onCalendarViewClick(event) {
  if (state.viewMode !== VIEW_MODES.CALENDAR) return;
  const nav = event.target.closest('[data-calendar-nav]');
  if (nav) {
    const view = calendarView;
    view.token += 1; view.loading = false; view.selectedEventId = ''; view.editor = null;
    if (nav.dataset.calendarNav === 'today') {
      view.cursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    } else {
      view.cursor = new Date(view.cursor.getFullYear(), view.cursor.getMonth() + (nav.dataset.calendarNav === 'next' ? 1 : -1), 1);
    }
    view.selectedDay = '';
    render({ resetScroll: true }); void loadCalendarMonth();
    return;
  }
  if (event.target.closest('[data-calendar-popup-close]')) { closeCalendarEventPopup(); return; }
  const personalRow = event.target.closest('[data-calendar-personal]');
  if (personalRow) {
    openPersonalEditor({
      id: personalRow.dataset.calendarPersonal,
      anchor: { x: event.clientX || 0, y: event.clientY || 0 },
    });
    return;
  }
  const eventRow = event.target.closest('[data-calendar-event]');
  if (eventRow) {
    // Switching to an event detail must drop any open personal editor:
    // renderCalendarPopup prefers the editor whenever one is set, so a
    // stale editor would swallow this click and reopen the form instead.
    calendarView.editor = null;
    calendarView.selectedEventId = eventRow.dataset.calendarEvent;
    calendarView.popupAnchor = { x: event.clientX || 0, y: event.clientY || 0 };
    const picked = calendarView.events.find((row) => row.id === calendarView.selectedEventId);
    if (picked) calendarView.selectedDay = calendarEventDayKey(picked);
    render({ resetScroll: false });
    return;
  }
  const day = event.target.closest('[data-calendar-day]');
  if (day) {
    // Deliberately no scrollIntoView: selecting a day must never move
    // the viewport; the user scrolls to the day list on their own terms.
    calendarView.selectedDay = day.dataset.calendarDay;
    render({ resetScroll: false });
  }
}

// User-detail hover. Clicking a main-area avatar opens a profile card
// at the top-right; data comes from /profile + /profile/private for the
// opened user only, plus the mutual lists. Mutual counts are cached per
// account for the page session (mutualCountsCache). The note editor
// follows the notification memo's discipline: while editing, renders
// are skipped and the draft lives in state, so a background render can
// never clobber typing.
async function ensureProfileEffects(){
  if(!state.showIconFrames||!state.user||profileEffects.ready||profileEffects.failed||profileEffects.inflight)return;
  const account=state.user.id,repo=repository;
  try{await profileEffects.load(repo.api,account);if(state.showIconFrames&&state.user?.id===account&&repo===repository)renderUserDetailPopup();}
  catch{if(state.user?.id===account)showActionToast(t('プロフィールエフェクトを取得できませんでした。'),{error:true});}
}

function userDetailEffectUrl(profile){
  if(!state.showIconFrames||!profile?.profileEffect)return '';
  const assets=profileEffects.assets(profile.profileEffect);
  if(!assets)return '';
  const reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  return (reduce?assets.base:(assets.main||assets.base))||'';
}

function openUserDetail(userId,seed={}){
  if(typeof userId!=='string'||!/^usr_/.test(userId))return;
  setNotificationPanelOpen(false);
  setSettingsPanelOpen(false);
  closeFavoriteMenu();
  hideFriendInstancePreview({immediate:true});
  userDetailState={userId,token:(userDetailState?.token||0)+1,seed,
    profile:null,profileFailed:false,priv:null,privFailed:false,
    mutuals:null,mutualsFailed:false,
    noteEditing:false,noteSaving:false,noteUnknown:false,noteError:'',noteDraft:''};
  renderUserDetailPopup(true);
  void loadUserDetail();
}

function closeUserDetailPopup(){
  if(!userDetailState)return;
  userDetailState=null;
  const panel=elements.userDetailPopup;
  if(panel){panel.classList.add('hidden');patchMarkup(panel,'');}
}

async function loadUserDetail(){
  const view=userDetailState;if(!view)return;
  const repo=repository,account=state.user?.id||'',id=view.userId,token=view.token;
  const current=()=>userDetailState===view&&view.token===token&&repository===repo&&(state.user?.id||'')===account;
  const cached=mutualCountsCache.get(`${account}:${id}`);
  if(cached)view.mutuals=cached;
  const landed=(apply)=>{if(current()){apply();renderUserDetailPopup();}};
  const tasks=[
    repo.api.fetchUserProfile(id).then(
      profile=>{landed(()=>{view.profile=profile&&typeof profile==='object'?profile:null;if(!view.profile)view.profileFailed=true;});},
      ()=>landed(()=>{view.profileFailed=true;})),
    repo.api.fetchUserProfilePrivate(id).then(
      priv=>landed(()=>{view.priv=priv&&typeof priv==='object'?priv:null;if(!view.priv)view.privFailed=true;}),
      ()=>landed(()=>{view.privFailed=true;})),
  ];
  if(!cached)tasks.push(repo.api.fetchMutualCounts(id).then(
    counts=>{mutualCountsCache.set(`${account}:${id}`,counts);landed(()=>{view.mutuals=counts;});},
    ()=>landed(()=>{view.mutualsFailed=true;})));
  if(state.showIconFrames)tasks.push(ensureProfileEffects());
  await Promise.allSettled(tasks);
}

function renderUserDetailPopup(force=false){
  const panel=elements.userDetailPopup;if(!panel)return;
  const view=userDetailState;
  if(!view){panel.classList.add('hidden');return;}
  if(view.noteEditing&&!force)return;
  const profile=view.profile,priv=view.priv;
  const friend=state.friendIndex.get(view.userId)||cachedOfflineProfile(view.userId);
  const displayName=profile?.displayName||friend?.displayName||view.seed.name||view.userId;
  const iconUrl=profile?.iconUrl||friend?.iconUrl||friend?.userIcon||view.seed.icon||'';
  const avatarImg=iconUrl
    ?`<img class="user-detail-avatar avatar-fallback" data-image-src="${escapeHtml(displayImageUrl(iconUrl))}" alt="" decoding="async">`
    :'<img class="user-detail-avatar user-detail-avatar-empty avatar-fallback" src="user-placeholder.svg" alt="" decoding="async">';
  const avatarHtml=renderFramedAvatar({id:view.userId,iconFrame:typeof profile?.iconFrame==='string'?profile.iconFrame:undefined},avatarImg);
  const activity=priv?.activity&&typeof priv.activity==='object'?priv.activity:null;
  const status=onlineStatusInfo({
    status:typeof priv?.status==='string'?priv.status:(friend?.status||''),
    state:friend?.state||'',
    platform:typeof activity?.platform==='string'?activity.platform:(friend?.platform||''),
    location:typeof activity?.location==='string'?activity.location:(friend?.location||''),
  });
  let locationText='',lastActiveText='';
  const activityLocation=typeof activity?.location==='string'?activity.location:'';
  if(activityLocation==='private')locationText='Private';
  else if(activityLocation&&activityLocation!=='offline'){
    const instance=repository.getCachedInstance(activityLocation);
    const worldName=instance?.world?.name||instance?.instanceData?.world?.name
      ||repository.getCachedWorld(instance?.worldId||activityLocation.split(':')[0])?.name||'';
    locationText=worldName||view.seed.locationLabel||'';
  }else{
    locationText=view.seed.locationLabel||'';
    const lastActivity=activity?.last_activity||friend?.last_activity||'';
    if(lastActivity&&(activityLocation==='offline'||status.className==='online-offline'))lastActiveText=formatActivityDateTime(lastActivity);
  }
  const group=profile?.representedGroup;
  const groupChip=group&&typeof group==='object'&&(group.name||group.displayName)
    ?{name:group.name||group.displayName,iconUrl:group.iconUrl?displayImageUrl(group.iconUrl):'',groupUrl:/^grp_[0-9a-f-]+$/i.test(group.id||'')?`https://vrchat.com/home/group/${encodeURIComponent(group.id)}`:''}:null;
  // Badge artwork bypasses the image pool on purpose: it renders as a
  // plain <img> straight from VRChat's asset CDN, so no host
  // permission (required or optional) is involved at all. Only the
  // verified artwork host passes badgeArtworkUrl; anything else, and
  // any image that fails to load, falls back to the text chip.
  const badges=(Array.isArray(profile?.badges)?profile.badges:[])
    .map(badge=>({name:badge?.name||badge?.badgeName||badge?.description||'',imageUrl:badge?.imageUrl||badge?.iconUrl||badge?.badgeImageUrl||''}))
    .filter(badge=>badge.name||badge.imageUrl)
    .map(badge=>({name:badge.name,imageUrl:badgeArtworkUrl(badge.imageUrl)}));
  const isFriend=priv?priv.isFriend===true:false;
  patchMarkup(panel,renderUserDetail({
    profileUrl:buildUserProfileUrl(view.userId),
    displayName,
    pronouns:typeof profile?.pronouns==='string'?profile.pronouns:'',
    rankLabel:trustRankLabel(profile?.trustTags||friend?.tags),
    statusClass:status.className,
    statusLabel:status.label,
    statusDescription:typeof priv?.statusDescription==='string'&&priv.statusDescription?priv.statusDescription:(friend?.statusDescription||''),
    bannerUrl:profile?.bannerUrl?displayImageUrl(profile.bannerUrl,'world'):'',
    avatarHtml,
    groupChip,
    mutuals:view.mutuals,
    mutualsFailed:view.mutualsFailed,
    languages:profileLanguageNames(profile,friend?.tags),
    bio:typeof profile?.bio==='string'?profile.bio:'',
    bioLinks:(Array.isArray(profile?.bioLinks)?profile.bioLinks:[]).map(safeBioLink).filter(Boolean),
    badges,
    locationText,
    lastActiveText,
    profileFailed:view.profileFailed,
    effectUrl:userDetailEffectUrl(profile),
    note:isFriend?{
      editing:view.noteEditing,saving:view.noteSaving,unknown:view.noteUnknown,error:view.noteError,
      value:typeof priv.note==='string'?priv.note:'',draft:view.noteDraft,maxLength:CONFIG.USER_NOTE_MAX_LENGTH,
    }:null,
  }));
  panel.classList.remove('hidden');
  imageController?.sync();
}

async function saveUserNote(){
  const view=userDetailState;
  if(!view||!view.noteEditing||view.noteSaving||view.noteUnknown)return;
  const note=view.noteDraft;
  if(note.length>CONFIG.USER_NOTE_MAX_LENGTH||/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(note)){
    view.noteError='メモは1024文字以内で入力してください。';renderUserDetailPopup(true);return;
  }
  view.noteSaving=true;view.noteError='';renderUserDetailPopup(true);
  const repo=repository,account=state.user?.id||'',id=view.userId;
  const current=()=>userDetailState===view&&repository===repo&&(state.user?.id||'')===account;
  try{
    await repo.api.updateUserNote(id,note);
    if(!current())return;
    view.noteSaving=false;view.noteEditing=false;
    if(view.priv)view.priv={...view.priv,note};
    showActionToast(t('メモを保存しました。'));
    renderUserDetailPopup(true);
  }catch(error){
    if(!current())return;
    view.noteSaving=false;
    diagnosticLog.record('user-note',error);
    view.noteUnknown=Boolean(error?.outcomeUnknown);
    view.noteError=view.noteUnknown
      ?'メモの保存結果を確認できません。再送せず、開き直して状態を確認してください。'
      :'メモを保存できませんでした。';
    showActionToast(t(view.noteUnknown?'操作結果を確認できません。公式ページで確認してください。':'メモを保存できませんでした。'),{error:true,delay:6000});
    renderUserDetailPopup(true);
  }
}

function onUserDetailTriggerClick(event){
  const trigger=event.target.closest('[data-user-detail]');
  if(!trigger)return;
  event.preventDefault();
  openUserDetail(trigger.dataset.userDetail,{
    name:trigger.dataset.userName||'',
    icon:trigger.dataset.userIcon||'',
    locationLabel:trigger.dataset.userLocation||'',
  });
}

function onUserDetailPopupClick(event){
  const view=userDetailState;if(!view)return;
  if(event.target.closest('[data-user-detail-close]')){closeUserDetailPopup();return;}
  if(event.target.closest('[data-user-note-edit]')){
    if(view.noteSaving)return;
    view.noteDraft=typeof view.priv?.note==='string'?view.priv.note:'';
    view.noteEditing=true;view.noteUnknown=false;view.noteError='';
    renderUserDetailPopup(true);
    const input=elements.userDetailPopup.querySelector('[data-user-note-input]');
    input?.focus({preventScroll:true});input?.setSelectionRange(input.value.length,input.value.length);
    return;
  }
  if(event.target.closest('[data-user-note-cancel]')){
    if(view.noteSaving)return;
    view.noteEditing=false;view.noteError='';
    renderUserDetailPopup(true);
    return;
  }
  if(event.target.closest('[data-user-note-save]')){void saveUserNote();}
}

async function loadWorldView({force=false}={}) {
  if(!state.user || state.loading || state.favoriteMutationPending || worldView.loading)return;
  const view=worldView, store=worldFavorites, catalog=worldCatalog, api=repository.api;
  const generation=state.loadGeneration, account=state.user.id, token=++view.token;
  const current=()=>view===worldView && token===view.token && generation===state.loadGeneration && state.user?.id===account && store===worldFavorites;
  view.loading=view.selected!=='recent'; view.error=null;
  if(force && store)store.ready=false;
  render();
  try {
    store.onProgress=()=>{if(current() && state.viewMode===VIEW_MODES.RECENT)paintWorldProgress()};
    if(view.selected==='recent'){
      // Paint the first Recent page before using spare read slots for Favorites.
      let favoriteTask=null;
      const startFavorites=()=>{
        if(favoriteTask || !current() || state.viewMode!==VIEW_MODES.RECENT || view.selected!=='recent')return;
        favoriteTask=store.load(force);
        favoriteTask.catch(()=>{}); // Recent pagination may still be in flight.
        paintWorldProgress();
      };
      await loadRecentWorlds({force,onFirstPage:startFavorites});
      if(!current() || state.viewMode!==VIEW_MODES.RECENT || view.selected!=='recent')return;
      startFavorites();if(favoriteTask)await favoriteTask;
      return;
    }
    let group=store?.groups.find(g=>g.key===view.selected), groupResponse=null;
    const foreground=()=>current() && state.viewMode===VIEW_MODES.RECENT;
    if(group && (force || !store.ready || Date.now()-store.updatedAt>=300000)){
      store.ready=false;
      try { groupResponse=await store.loadSelected(group,foreground); }
      catch(error){
        // An unsupported or partial selected-list response needs the complete
        // membership snapshot. Auth/rate-limit/transient failures never fan out.
        if(!error.selectedListUnsupported && ![400,403,404,405,501].includes(error?.status))throw error;
        await store.load(force);
      }
    } else if(store)await store.load(force);
    if(!foreground())return;
    group=store?.groups.find(g=>g.key===view.selected);
    if(!group){view.selected='recent';view.loading=false;await loadRecentWorlds({force});return}
    let paintQueued=false;
    const onProgress=()=>{
      if(!foreground() || paintQueued)return;
      paintQueued=true;
      requestAnimationFrame(()=>{paintQueued=false;if(foreground())paintWorldProgress()});
    };
    paintWorldProgress();
    await catalog.load(store.members(view.selected),api,{force,group,groupResponse,
      current:()=>catalog===worldCatalog && generation===state.loadGeneration && state.user?.id===account,
      onWorld:world=>repository.cacheWorld(world),
      shouldContinue:foreground,onProgress});
    if(!foreground())return;
    // The chosen list is now browsable. Verify all memberships afterwards;
    // Favorite editing stays disabled until that complete snapshot succeeds.
    view.loading=false;paintWorldProgress();
    if(!store.ready){const task=store.load(force);paintWorldProgress();await task}
  }catch(error){
    if(!current() || error?.name==='AbortError')return;
    if(error?.status===401){handleSessionExpired();return}
    view.error=error;
  }finally{if(current()){view.loading=false;if(state.viewMode===VIEW_MODES.RECENT)paintWorldProgress();else render({resetScroll:false})}}
}
function paintWorldProgress(){
  updateReloadButton();
  const section=elements.list.querySelector('.recent-worlds');if(!section)return;
  const template=document.createElement('template');template.innerHTML=renderRecentWorlds();
  patchElement(section,template.content.firstElementChild);
  syncFavoriteMenuHighlight();updateBackToTop();
}
async function loadAvatarView({force=false}={}) {
  if(!state.user || state.loading || state.favoriteMutationPending || avatarView.loading)return;
  const view=avatarView, store=avatarFavorites, catalog=avatarCatalog, api=repository.api;
  const generation=state.loadGeneration, account=state.user.id, token=++view.token;
  const current=()=>view===avatarView && token===view.token && generation===state.loadGeneration && state.user?.id===account && store===avatarFavorites;
  view.loading=true; view.error=null;
  if(force && store)store.ready=false;
  render();
  try {
    store.onProgress=()=>{if(current() && state.viewMode===VIEW_MODES.AVATARS)paintAvatarProgress()};
    if(!store.groups.length)await store.load(force);
    if(!current())return;
    if(!store.groups.some(g=>g.key===view.selected))view.selected=store.groups[0]?.key||'';
    let group=store.groups.find(g=>g.key===view.selected), groupResponse=null;
    const foreground=()=>current() && state.viewMode===VIEW_MODES.AVATARS;
    if(group && (force || !store.ready || Date.now()-store.updatedAt>=300000)){
      store.ready=false;
      try { groupResponse=await store.loadSelected(group,foreground); }
      catch(error){
        // An unsupported or partial selected-list response needs the complete
        // membership snapshot. Auth/rate-limit/transient failures never fan out.
        if(!error.selectedListUnsupported && ![400,403,404,405,501].includes(error?.status))throw error;
        await store.load(force);
      }
    } else if(store)await store.load(force);
    if(!foreground())return;
    group=store.groups.find(g=>g.key===view.selected);
    if(!group){view.selected='';view.loading=false;return}
    let paintQueued=false;
    const onProgress=()=>{
      if(!foreground() || paintQueued)return;
      paintQueued=true;
      requestAnimationFrame(()=>{paintQueued=false;if(foreground())paintAvatarProgress()});
    };
    paintAvatarProgress();
    await catalog.load(store.members(view.selected),api,{force,group,groupResponse,
      current:()=>catalog===avatarCatalog && generation===state.loadGeneration && state.user?.id===account,
      shouldContinue:foreground,onProgress});
    if(!foreground())return;
    // The chosen list is now browsable. Verify all memberships afterwards;
    // Favorite editing stays disabled until that complete snapshot succeeds.
    view.loading=false;paintAvatarProgress();
    if(!store.ready){const task=store.load(force);paintAvatarProgress();await task}
  }catch(error){
    if(!current() || error?.name==='AbortError')return;
    if(error?.status===401){handleSessionExpired();return}
    view.error=error;
  }finally{if(current()){view.loading=false;if(state.viewMode===VIEW_MODES.AVATARS)paintAvatarProgress();else render({resetScroll:false})}}
}
function paintAvatarProgress(){
  updateReloadButton();
  const section=elements.list.querySelector('.recent-worlds.favorite-avatars');if(!section)return;
  const template=document.createElement('template');template.innerHTML=renderFavoriteAvatars();
  patchElement(section,template.content.firstElementChild);
  syncFavoriteMenuHighlight();updateBackToTop();
}
const notificationProfileReads=new Map(), notificationProfileFailures=new Set();
let notificationProfileFrame=null;
function notificationSenderProfile(row){
  const id=row.senderUserId;
  const known=state.friendIndex.get(id)||state.offlineProfiles.get(id);
  if(known&&friendAvatarUrl(known))return known;
  if(repository.currentUserId===state.user?.id){const cached=repository.cachedUserProfile(id);if(cached)return cached;}
  return known||null;
}
function notificationGroupProfile(row){
  const id=row.data?.groupId;
  if(repository.currentUserId!==state.user?.id||!/^grp_[0-9a-f-]+$/i.test(id||''))return null;
  return repository.groupCache?.getRecord(id,CONFIG.GROUP_CACHE_TTL_MS,CONFIG.GROUP_FAILURE_CACHE_TTL_MS)?.data||null;
}
function scheduleNotificationProfiles(){
  if(notificationProfileFrame!==null)return;
  notificationProfileFrame=requestAnimationFrame(()=>{notificationProfileFrame=null;hydrateNotificationProfiles();});
}
function hydrateNotificationProfiles(){
  const panel=elements.notificationPanel;
  if(panel.classList.contains('hidden')||document.hidden||state.loading||repository.disposed||!state.user||repository.currentUserId!==state.user.id)return;
  const bounds=(panel.querySelector('.notification-view')||panel).getBoundingClientRect();
  for(const tile of panel.querySelectorAll('[data-notification-user-id],[data-notification-group-id]')){
    if(notificationProfileReads.size>=2)break;
    const groupId=tile.dataset.notificationGroupId,id=groupId||tile.dataset.notificationUserId,rect=tile.getBoundingClientRect();
    const valid=groupId?/^grp_[0-9a-f-]+$/i.test(id||''):notificationUserId(id);
    if(rect.bottom<bounds.top||rect.top>bounds.bottom||!valid||notificationProfileReads.has(id)||notificationProfileFailures.has(id))continue;
    const row=notifications?.rows.find(r=>groupId?r.version===2&&r.data?.groupId===id:['friendRequest','invite'].includes(r.type)&&r.senderUserId===id);
    if(!row)continue;
    if(groupId){
      if(repository.groupCache?.getRecord(id,CONFIG.GROUP_CACHE_TTL_MS,CONFIG.GROUP_FAILURE_CACHE_TTL_MS))continue;
    }else if(friendAvatarUrl(notificationSenderProfile(row)||{}))continue;
    const dataRepository=repository,account=state.user.id,entry={};notificationProfileReads.set(id,entry);
    void (groupId?dataRepository.fetchGroup(id):dataRepository.fetchUser(id)).then(profile=>{
      if(dataRepository!==repository||account!==state.user?.id)return;
      if(!profile||!(groupId?safeImageUrl(profile.iconUrl):friendAvatarUrl(profile)))notificationProfileFailures.add(id);
      renderNotificationPanel();
    }).catch(()=>{if(dataRepository===repository&&account===state.user?.id)notificationProfileFailures.add(id);}).finally(()=>{
      if(notificationProfileReads.get(id)===entry)notificationProfileReads.delete(id);scheduleNotificationProfiles();
    });
  }
}

function notificationSnapshotRow(row){
  const group=notificationGroupProfile(row);
  return {...row,data:{...row.data,groupName:row.data?.groupName||group?.name||row.senderDisplayName||row.senderUsername||''},savedImageSource:row.imageUrl||group?.iconUrl||''};
}
const notificationImageSaves=new NotificationImageSaver({local:notificationLocal,pool:imagePool,imageUrl:displayImageUrl,
  onError:()=>showActionToast(t('画像を保存できませんでした。本文は保存されています。'),{error:true}),onChange:()=>renderNotificationPanel()});
function savePinnedNotificationImage(row){notificationImageSaves.save(row);}

function renderNotificationBulk(){
  if(notificationBulk?.running)return `<div class="notification-bulk" role="status">${escapeHtml(t('一括処理中…'))} ${notificationBulk.done} / ${notificationBulk.total}<button type="button" data-notification-stop>${escapeHtml(t('停止'))}</button></div>`;
  if(notificationBulk?.confirm)return `<div class="notification-bulk"><p>${escapeHtml(t('取得済みの通知を既読にします。フレンド申請・Group招待などの承認待ちとピン留めした通知は残します。'))}</p><button type="button" data-notification-bulk-confirm>${escapeHtml(t('一括処理する'))}</button><button type="button" data-notification-bulk-cancel>${escapeHtml(t('キャンセル'))}</button></div>`;
  return `<div class="notification-bulk"><button type="button" data-notification-bulk${notificationBusy||notifications?.loading||state.loading||!notifications?.rows.some(row=>bulkNotificationAction(row)&&!notificationLocal.isPinned(row)&&!notifications.blocked.has(row.id))?' disabled':''}>${escapeHtml(t('すべて既読にする'))}</button></div>`;
}
async function processNotificationBulk(){
  const store=notifications;if(!store||notificationBusy||store.loading||state.loading)return;
  const rows=store.rows.filter(row=>bulkNotificationAction(row)&&!notificationLocal.isPinned(row)&&!store.blocked.has(row.id));notificationBusy=true;notificationReply=null;notificationBulk={running:true,done:0,total:rows.length,stop:false};renderNotificationPanel();
  let failed=0,skipped=0;
  try{for(const row of rows){
    if(store!==notifications||notificationBulk?.stop)break;
    const action=bulkNotificationAction(row);
    if(!action||notificationLocal.isPinned(row)||store.blocked.has(row.id)){skipped++;}else{
      try{await store.bulkAct(row);}catch(error){failed++;recordNotificationFailure('bulk',error);store.failures.set(row.id,'通知を処理できませんでした。更新して状態を確認してください。');if(error.notificationUncertain||error.outcomeUnknown||[401,429].includes(error.status))break;}
    }
    if(store!==notifications)break;notificationBulk.done++;renderNotificationPanel();updateNotificationBadge();
  }}finally{notificationBusy=false;notificationBulk=null;if(store===notifications){renderNotificationPanel();showActionToast(`${t('一括処理が終了しました。')} ${t('失敗')}: ${failed} / ${t('処理不可')}: ${skipped}`,{error:failed>0,delay:6000});void loadNotifications(true).then(completed=>{if(completed&&store===notifications&&!elements.notificationPanel.classList.contains('hidden')&&shouldAutoCloseAfterBulkRead({rowCount:store.rows.length,pinnedCount:notificationLocal.pins.size,loadFailed:Boolean(store.error||store.v2Error)}))setNotificationPanelOpen(false);});resumeAutoRefresh();}}
}

function renderNotificationFooter(){
  const disabled=!notificationLocal.account?' disabled':'';
  const toggle=`<button type="button" class="notification-memo-toggle" data-notification-memo-toggle aria-expanded="${notificationLocal.open}" aria-controls="notificationMemoSection" title="${escapeHtml(t(notificationLocal.open?'メモを閉じる':'メモを開く'))}" aria-label="${escapeHtml(t(notificationLocal.open?'メモを閉じる':'メモを開く'))}"${disabled}><svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7"><path d="${notificationLocal.open?'m5 12 5-5 5 5':'m5 8 5 5 5-5'}"/></svg></button>`;
  const bulk=renderNotificationBulk().replace(/<\/div>$/,toggle+'</div>');
  const memo=notificationLocal.open?`<div id="notificationMemoSection" class="notification-memo"><div class="notification-memo-input"><textarea aria-label="${escapeHtml(t('メモ'))}" id="notificationMemo" spellcheck="false" data-notification-memo data-memo-account="${escapeHtml(notificationLocal.account)}" maxlength="${MEMO_MAX_LENGTH}" placeholder="${escapeHtml(t('メモ帳'))}">${escapeHtml(notificationLocal.memo)}</textarea><span data-notification-memo-length>${notificationLocal.memo.length} / ${MEMO_MAX_LENGTH}</span></div><span class="notification-memo-status" data-notification-memo-status role="status">${notificationLocal.saveError?escapeHtml(t('メモを保存できませんでした。')):''}</span></div>`:'';
  return `<div id="notificationFooter" class="notification-footer">${bulk}${memo}</div>`;
}
function saveNotificationMemo(event){
  const input=event.target;if(!input.matches('[data-notification-memo]')||input.dataset.memoAccount!==notificationLocal.account||notificationLocal.account!==state.user?.id)return;
  notificationLocal.setMemo(input.value);
  if(!event.isComposing&&input.value!==notificationLocal.memo)input.value=notificationLocal.memo;
  elements.notificationPanel.querySelector('[data-notification-memo-length]').textContent=`${notificationLocal.memo.length} / ${MEMO_MAX_LENGTH}`;
  elements.notificationPanel.querySelector('[data-notification-memo-status]').textContent=notificationLocal.saveError?t('メモを保存できませんでした。'):'';
  updateNotificationBadge();
}
function positionNotificationPanel(){
  const panel=elements.notificationPanel,button=elements.notificationsButton;
  if(!panel||panel.classList.contains('hidden'))return;
  const rect=button.getBoundingClientRect(),scale=rect.width/button.offsetWidth||1,margin=12;
  const width=Math.min(420,(innerWidth-margin*2)/scale),right=Math.max(margin,Math.min(innerWidth-rect.right,innerWidth-width*scale-margin));
  const top=Math.max(margin,Math.min(rect.bottom+7*scale,innerHeight-100));
  panel.style.width=width+'px';panel.style.right=right/scale+'px';panel.style.top=top/scale+'px';panel.style.maxHeight=notificationPanelMaxHeight((innerHeight-top-margin)/scale,notificationLocal.open)+'px';
}
function renderNotificationPanel(){
  const panel=elements.notificationPanel;if(!panel||panel.classList.contains('hidden'))return;
  const scroll=panel.querySelector('.notification-view')?.scrollTop||0;
  patchMarkup(panel,`<div class="notification-panel-header"><h2>${escapeHtml(t('通知'))}<span class="notification-header-status" role="status">${notifications?.loading?escapeHtml(t('通知を読み込み中…')):''}</span></h2><div><button type="button" data-notification-refresh title="${escapeHtml(t('最新情報に更新'))}" aria-label="${escapeHtml(t('更新'))}"${notificationBusy||notifications?.loading||state.loading?' disabled':''}>${elements.reloadButton.innerHTML}</button><button type="button" data-notification-close title="${escapeHtml(t('閉じる'))}" aria-label="${escapeHtml(t('閉じる'))}">×</button></div></div>${renderNotifications()}${renderNotificationFooter()}`);
  const memo=panel.querySelector('[data-notification-memo]');if(memo&&!notificationMemoComposing&&memo.value!==notificationLocal.memo){const start=memo.selectionStart,end=memo.selectionEnd;memo.value=notificationLocal.memo;if(document.activeElement===memo)memo.setSelectionRange(Math.min(start,memo.value.length),Math.min(end,memo.value.length));}
  positionNotificationPanel();const view=panel.querySelector('.notification-view');if(view)view.scrollTop=scroll;imageController?.sync();scheduleNotificationProfiles();updateReloadButton();
  for(const row of notificationLocal.saved.values())if((!row.thumbnail||row.thumbnailVersion!==2)&&!elements.notificationPanel.classList.contains('hidden'))savePinnedNotificationImage(row);
}
function setNotificationPanelOpen(open,{restoreFocus=false}={}){
  const panel=elements.notificationPanel;if(!panel)return;
  panel.classList.toggle('hidden',!open);elements.notificationsButton.setAttribute('aria-expanded',String(open));elements.notificationsButton.classList.toggle('active',open);
  if(open){notificationRenderLimit=100;setSettingsPanelOpen(false);closeFavoriteMenu();closeUserDetailPopup();hideFriendInstancePreview({immediate:true});renderNotificationPanel();void loadNotifications(true);panel.querySelector('[data-notification-refresh]')?.focus();}
  else{notificationReply=null;resumeAutoRefresh();if(restoreFocus)elements.notificationsButton.focus();imageController?.sync();}
}
window.addEventListener('resize',positionNotificationPanel);
document.addEventListener('click',event=>{if(!elements.notificationPanel.classList.contains('hidden')&&!event.composedPath().includes(elements.notificationPanel)&&!event.composedPath().includes(elements.notificationsButton))setNotificationPanelOpen(false);});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!elements.notificationPanel.classList.contains('hidden')){event.preventDefault();event.stopImmediatePropagation();setNotificationPanelOpen(false,{restoreFocus:true});}},true);

function updateNotificationBadge(){
  const count=elements.notificationCount,button=elements.notificationsButton;if(!count||!button)return;
  const n=notifications?.rows.length||0;
  const memo=notificationLocal.hasMemo(),saved=notificationLocal.saved.size>0,localContent=memo||saved;count.hidden=!n&&!localContent;count.classList.toggle('is-memo',!n&&localContent);count.textContent=n?(n>99?'99+':String(n)):'';
  button.title=button.ariaLabel=t('未処理の通知')+(notifications?.ready?` (${notifications.more?'≥':''}${n})`:'')+(notifications?.error||notifications?.v2Error?` / ${t('一部の通知を取得できていません。')}`:'')+(memo?` / ${t('メモあり')}`:'')+(saved?` / ${t('保存通知あり')}`:'');
}
async function loadNotifications(force=false,{retryImages=false}={}){
  const store=notifications;if(!store||notificationBusy||state.loading)return false;
  if(force)notificationProfileFailures.clear();
  const task=store.load(force);updateNotificationBadge();renderNotificationPanel();
  await task;if(store!==notifications)return false;if(retryImages)notificationImageSaves.retry();if(!notificationLocal.prune(store.v2.map(notificationSnapshotRow)))showActionToast(t('ピン留めを保存できませんでした。'),{error:true});if(store.error||store.v2Error)recordNotificationFailure('load',store.error||store.v2Error);updateNotificationBadge();renderNotificationPanel();updateReloadButton();
  return true;
}
let notificationRenderLimit=100;
let updateNoticeVersion=null;
function renderUpdateNoticePanel(){
  if(!updateNoticeVersion)return;
  const lines=updateNoticeLines(updateNoticeVersion);
  if(!lines){closeUpdateNotice();return;}
  patchMarkup(elements.updateNotice,renderUpdateNotice({lines}));
}
let updateNoticeShownThisSession=false;
function maybeShowUpdateNotice(){
  // Post-login only, and at most one showing per page session: closing
  // with the box unchecked re-shows at the next launch, not at the next
  // in-session refresh.
  if(updateNoticeShownThisSession)return;
  const manifest=globalThis.chrome?.runtime?.getManifest?.()||{};
  const version=manifest.version_name||manifest.version||'';
  const lines=updateNoticeLines(version);
  if(!shouldShowUpdateNotice({version,dismissedVersion:uiStorage.get(UPDATE_NOTICE_KEY,null),lines,loggedIn:Boolean(state.user)}))return;
  updateNoticeShownThisSession=true;
  updateNoticeVersion=version;
  renderUpdateNoticePanel();
  elements.updateNotice.classList.remove('hidden');
}
function closeUpdateNotice(){
  if(!updateNoticeVersion)return;
  if(elements.updateNotice.querySelector('[data-update-notice-dismiss]')?.checked)uiStorage.set(UPDATE_NOTICE_KEY,updateNoticeVersion);
  updateNoticeVersion=null;
  elements.updateNotice.classList.add('hidden');patchMarkup(elements.updateNotice,'');
}
function renderNotifications(){
  return renderNotificationList({store:notifications,state,notificationBusy,notificationReply,notificationSenderProfile,buildInstanceLaunchUrl,buildUserProfileUrl,displayImageUrl,friendAvatarUrl,renderLimit:notificationRenderLimit,local:notificationLocal,renderFramedAvatar,notificationGroupProfile});
}

async function onNotificationClick(event){
  if(event.target.closest('[data-notification-memo-toggle]')){if(!notificationLocal.account)return;notificationLocal.setOpen(!notificationLocal.open);renderNotificationPanel();if(notificationLocal.open)elements.notificationPanel.querySelector('[data-notification-memo]')?.focus({preventScroll:true});else resumeAutoRefresh();return;}
  const pin=event.target.closest('[data-notification-pin]');
  if(pin){if(notificationBusy||state.loading||notifications?.loading||notificationLocal.account!==notifications?.account)return;const row=notificationLocal.rows(notifications?.rows||[]).find(r=>r.id===pin.dataset.notificationPin);if(row&&canPinNotification(row)){if(!notificationLocal.togglePin(notificationSnapshotRow(row)))showActionToast(t('ピン留めを保存できませんでした。'),{error:true});else if(notificationLocal.isPinned(row))savePinnedNotificationImage(row);updateNotificationBadge();renderNotificationPanel();}return;}

  if(event.target.closest('[data-copy-diagnostics]')){void copyDiagnostics();return;}
  if(event.target.closest('[data-notification-more]')){notificationRenderLimit+=100;renderNotificationPanel();return;}
  if(event.target.closest('[data-notification-stop]')){if(notificationBulk)notificationBulk.stop=true;return;}
  if(event.target.closest('[data-notification-bulk-cancel]')){notificationBulk=null;renderNotificationPanel();return;}
  if(event.target.closest('[data-notification-bulk-confirm]')){void processNotificationBulk();return;}
  if(event.target.closest('[data-notification-bulk]')){if(!notificationBusy){notificationBulk={confirm:true};renderNotificationPanel();}return;}
  if(event.target.closest('[data-notification-close]')){setNotificationPanelOpen(false,{restoreFocus:true});return;}
  if(event.target.closest('[data-notification-refresh]')){if(notificationReply){showActionToast(t('編集を終了してから更新してください。'));return;}void loadNotifications(true,{retryImages:true});return;}
  const button=event.target.closest('[data-notification-action]');if(!button||elements.notificationPanel.classList.contains('hidden')||notificationBusy||notifications?.loading||state.loading||state.favoriteMutationPending)return;
  let refreshAfter=false;
  const store=notifications,row=store?.rows.find(r=>r.id===button.dataset.notificationId);if(!row)return;
  const action=button.dataset.notificationAction;
  if(['read','hide'].includes(action)&&notificationLocal.isPinned(row))return;
  if(action==='cancel-reply'){notificationReply=null;renderNotificationPanel();resumeAutoRefresh();return;}
  const text=button.closest('.notification-card')?.querySelector('[data-notification-text]')?.value||'';
  notificationBusy=true;renderNotificationPanel();
  try{
    if(action==='verify'){const result=await store.verifyOutcome(row);if(store===notifications)showActionToast(t(result.resolved?'通知が一覧に残っていないことを確認しました。':'状態を確認できません。再送せず公式ページで確認してください。'));}
    else if(action==='choose-reply'){const rows=await store.replyMessages(row);if(store===notifications)notificationReply={id:row.id,rows,text:''};}
    else{if(action==='read')await store.readAct(row);else await store.act(row,action,text);store.failures.delete(row.id);refreshAfter=true;if(store===notifications){notificationReply=null;showActionToast(t('通知を処理しました。'));}}
  }catch(error){
    if(store===notifications){recordNotificationFailure(action==='choose-reply'?'messages':action,error);store.failures.set(row.id,'通知を処理できませんでした。更新して状態を確認してください。');}
    if(store===notifications)showActionToast(t(error.notificationUncertain?'操作結果を確認できません。公式ページで確認してください。':error.message==='Reply cooldown'?'変更可能な返信文枠がありません。時間をおいて再試行してください。':error.message==='No current instance'?'招待を送るにはVRChat内の現在地が必要です。':error.status===429?'アクセスが集中しています。少し時間をおいて更新ボタンで再取得してください。':'通知を処理できませんでした。更新して状態を確認してください。'),{error:true,delay:6000});
  }finally{notificationBusy=false;if(store===notifications){renderNotificationPanel();updateNotificationBadge();if(refreshAfter)void loadNotifications(true);resumeAutoRefresh();}}
}

async function saveWorldListName(event) {
  if(!event.target.matches('[data-world-list-editor]'))return;
  event.preventDefault();const editor=worldView.editor,store=worldFavorites,view=worldView;
  if(!editor || editor.saving || editor.unknown || state.loading || state.favoriteMutationPending)return;
  const name=editor.draft.trim();
  if(!name || name.length>20 || /[\r\n\u0000]/.test(name)){editor.error='グループ名は20文字以内で入力してください。';render();return}
  editor.saving=true;editor.error='';state.favoriteMutationPending=true;
  event.target.querySelectorAll('button,input').forEach(control=>{control.disabled=true});
  actionToast.setUndoBusy(true);render({resetScroll:false});
  showActionToast(t('リスト名を保存しています…'),{delay:0});
  try {
    await store.rename(editor.key,name,editor.label);
    if(view!==worldView || store!==worldFavorites)return;
    view.editor=null;showActionToast(t('リスト名を変更しました。'));
  }catch(error){
    if(view!==worldView || store!==worldFavorites)return;
    if(error?.status===401){handleSessionExpired();return}
    diagnosticLog.record('list-rename',error);
    editor.unknown=Boolean(error?.outcomeUnknown);
    editor.error=editor.unknown?'変更結果を確認できませんでした。「更新」で名前を確認してください。':error?.favoriteConflict?'Favoriteが別の画面で変更されたため、操作を中止しました。':'リスト名を変更できませんでした。';
    showActionToast(t(editor.error),{error:true,delay:5600});
  }finally{if(view===worldView){editor.saving=false;state.favoriteMutationPending=false;actionToast.setUndoBusy(false);render({resetScroll:false})}}
}
function onWorldViewClick(event) {
  const tab=event.target.closest('[data-world-tab]');
  if(tab && !state.favoriteMutationPending && !state.loading){worldView.selected=tab.dataset.worldTab;worldView.editor=null;worldView.token++;worldView.loading=false;render({resetScroll:true});void loadWorldView();elements.list.querySelector(`[data-world-tab="${CSS.escape(worldView.selected)}"]`)?.scrollIntoView({block:'nearest',inline:'nearest'});return}
  if(event.target.closest('[data-world-edit]') && !state.favoriteMutationPending){
    const group=worldFavorites?.groups.find(g=>g.key===worldView.selected);if(!group)return;
    worldView.editor=worldView.editor?null:{key:group.key,label:group.label,draft:group.label,saving:false,error:'',unknown:false};render();elements.list.querySelector('.world-list-name')?.focus();return;
  }
  if(event.target.closest('[data-world-edit-cancel]') && !worldView.editor?.saving){worldView.editor=null;render();return}
  const copy=event.target.closest('[data-copy-url]');
  if(copy){void navigator.clipboard.writeText(copy.dataset.copyUrl).then(()=>showActionToast(t('URLをコピーしました。'))).catch(()=>showActionToast(t('URLをコピーできませんでした。'),{error:true}));}
}
async function saveAvatarListName(event) {
  if(!event.target.matches('[data-avatar-list-editor]'))return;
  event.preventDefault();const editor=avatarView.editor,store=avatarFavorites,view=avatarView;
  if(!editor || editor.saving || editor.unknown || state.loading || state.favoriteMutationPending)return;
  const name=editor.draft.trim();
  if(!name || name.length>20 || /[\r\n\u0000]/.test(name)){editor.error='グループ名は20文字以内で入力してください。';render();return}
  editor.saving=true;editor.error='';state.favoriteMutationPending=true;
  event.target.querySelectorAll('button,input').forEach(control=>{control.disabled=true});
  actionToast.setUndoBusy(true);render({resetScroll:false});
  showActionToast(t('リスト名を保存しています…'),{delay:0});
  try {
    await store.rename(editor.key,name,editor.label);
    if(view!==avatarView || store!==avatarFavorites)return;
    view.editor=null;showActionToast(t('リスト名を変更しました。'));
  }catch(error){
    if(view!==avatarView || store!==avatarFavorites)return;
    if(error?.status===401){handleSessionExpired();return}
    diagnosticLog.record('list-rename',error);
    editor.unknown=Boolean(error?.outcomeUnknown);
    editor.error=editor.unknown?'変更結果を確認できませんでした。「更新」で名前を確認してください。':error?.favoriteConflict?'Favoriteが別の画面で変更されたため、操作を中止しました。':'リスト名を変更できませんでした。';
    showActionToast(t(editor.error),{error:true,delay:5600});
  }finally{if(view===avatarView){editor.saving=false;state.favoriteMutationPending=false;actionToast.setUndoBusy(false);render({resetScroll:false})}}
}
function onAvatarViewClick(event) {
  const tab=event.target.closest('[data-avatar-tab]');
  if(tab && !state.favoriteMutationPending && !state.loading){avatarView.selected=tab.dataset.avatarTab;avatarView.editor=null;avatarView.token++;avatarView.loading=false;render({resetScroll:true});void loadAvatarView();elements.list.querySelector(`[data-avatar-tab="${CSS.escape(avatarView.selected)}"]`)?.scrollIntoView({block:'nearest',inline:'nearest'});return}
  if(event.target.closest('[data-avatar-edit]') && !state.favoriteMutationPending){
    const group=avatarFavorites?.groups.find(g=>g.key===avatarView.selected);if(!group)return;
    avatarView.editor=avatarView.editor?null:{key:group.key,label:group.label,draft:group.label,saving:false,error:'',unknown:false};render();elements.list.querySelector('[data-avatar-list-editor] .world-list-name')?.focus();return;
  }
  if(event.target.closest('[data-avatar-edit-cancel]') && !avatarView.editor?.saving){avatarView.editor=null;render();return}
  // URL copy buttons share the generic [data-copy-url] handling in
  // onWorldViewClick; do not handle them here or the copy would run twice.
}

function setFriendView({ resetScroll = true } = {}) {
  state.viewMode = VIEW_MODES.FRIENDS;
  clearInstanceHighlight();
  applyMainSortOptions();
  persistUiPreferences();
  updateTabButtons();
  render({ resetScroll });
}


async function onInviteMeClick(event) {
  const button = event.target.closest('.invite-me-button');
  const inMainList = Boolean(button && elements.list?.contains(button));
  const inPreview = Boolean(button && elements.friendInstancePreview?.contains(button));
  if (!button || (!inMainList && !inPreview)) return;
  event.preventDefault();
  event.stopPropagation();

  const location = button.dataset.location || '';
  const entry = getCurrentInstanceEntry(location);
  if (!entry || !entry.worldId || !entry.instanceId) return;
  if (CONFIG.DEBUG_MODE || entry.debug) {
    showActionToast(t('DEBUG MODE: ダミーインスタンスにはInviteMeを送信しません。'), { delay: 2600 });
    return;
  }
  if (button.disabled || state.loading || state.pendingInvites.has(location)) return;

  const generation = state.loadGeneration;
  state.pendingInvites.add(location);
  button.disabled = true;
  button.classList.add('is-loading');
  button.textContent = t('送信中…');
  try {
    await repository.inviteMyselfTo(location);
    if (generation !== state.loadGeneration) return;
    button.textContent = 'Invited';
    button.classList.add('is-success');
    showActionToast(t('InviteMeを送信しました'), { delay: 2200 });
    window.setTimeout(() => {
      if (!button.isConnected) return;
      button.textContent = 'InviteMe';
      button.classList.remove('is-success', 'is-loading');
      button.disabled = false;
    }, 1800);
  } catch (error) {
    if (generation !== state.loadGeneration || error?.name === 'AbortError') return;
    if (error?.status === 401) handleSessionExpired();
    console.warn('Could not send InviteMe:', location, error);
    button.textContent = 'InviteMe';
    button.classList.remove('is-loading');
    button.disabled = false;
    const message = error?.status === 401
      ? t('VRChatのログインセッションが無効です。')
      : error?.status === 404
        ? t('このインスタンスは存在しないか、InviteMeを送信できません。')
        : error?.outcomeUnknown ? t('送信結果を確認できませんでした。VRChat側の通知を確認してください。')
      : lt`InviteMeの送信に失敗しました${error?.status ? ` (${error.status})` : ''}`;
    diagnosticLog.record('invite-me',error);
    showActionToast(message, { error: true, delay: 5600 });
  } finally {
    state.pendingInvites.delete(location);
    document.querySelectorAll('.invite-me-button').forEach(other => {
      if (other.dataset.location !== location) return;
      other.disabled = false;
      other.classList.remove('is-loading');
      if (other !== button) other.textContent = 'InviteMe';
    });
  }
}

function getCurrentInstanceEntry(location, fallback = null) {
  return state.instances.find((entry) => entry.location === location) || fallback;
}

// Group summaries are expanded only while their card is actually visible.
function instanceIsVisible(location) {
  const panes = [elements.list];
  if (state.sidebarMode === 'location') panes.push(elements.friendList);
  return panes.some(pane => {
    if (!pane || !pane.getClientRects().length) return false;
    const bounds = pane.getBoundingClientRect();
    return [...pane.querySelectorAll('[data-location]')].some(card => {
      if (card.dataset.location !== location) return false;
      const rect = card.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.bottom > bounds.top
        && rect.top < bounds.bottom && rect.right > bounds.left && rect.left < bounds.right;
    });
  });
}

function canRequestGroupDetails(entry, manual = false) {
  return (manual ? (state.groupDetailAttempts.has(entry.location) || state.groupDetailAttempts.size < CONFIG.MAX_GROUP_INSTANCE_DETAILS) : (!state.groupDetailAttempts.has(entry.location) && state.groupDetailAttempts.size < CONFIG.MAX_GROUP_INSTANCE_DETAILS))
    && (manual || instanceIsVisible(entry.location));
}

function needsHydration(entry) {
  if (repository.disposed || state.loading || !entry || entry.debug || entry.permission === PERMISSIONS.PRIVATE) return false;
  const manual=state.instanceRetries.has(entry.location);
  if (instanceNeedsDetails(entry) || (manual && entry.instanceFetchFailed)) {
    if (entry.instanceFetchFailed && !manual) return false;
    return !entry.groupId || canRequestGroupDetails(entry,manual);
  }
  if (manual && entry.worldFetchFailed) return true;
  if ((!entry.world || entry.world.cacheStale) && !entry.worldFetchFailed
    && entry.worldId && entry.worldId !== 'offline' && entry.worldId !== 'private') return true;
  return needsNonFriendOwnerProfile(entry, friendMap(), ownerDisplayState());
}

function scrollInstanceCardIntoView(location, behavior = 'smooth') {
  if (!elements.list || !location) return false;
  const target = [...elements.list.querySelectorAll('[data-location]')]
    .find((node) => node.dataset.location === location);
  if (!target) return false;
  target.scrollIntoView({ behavior, block: 'center' });
  return true;
}

function replaceCardInDom(entry) {
  const currentEntry = getCurrentInstanceEntry(entry?.location, entry);
  if (!currentEntry) return;

  replaceSidebarLocationCardsInDom(currentEntry);
  refreshFriendInstancePreview(currentEntry.location);

  if (state.viewMode === VIEW_MODES.FRIENDS) {
    const nodes = [...elements.list.querySelectorAll('.friend-location-item[data-location]')]
      .filter((candidate) => candidate.dataset.location === currentEntry.location);
    if (!nodes.length) return;
    const scrollTop = elements.list.scrollTop;
    nodes.forEach((node) => {
      const friend = state.friendIndex.get(node.dataset.friendId);
      if (!friend) return;
      hydrationController.unobserveNode(node);
      const template = document.createElement('template');
      template.innerHTML = renderFriendLocationItem(friend).trim();
      const replacement = template.content.firstElementChild;
      if (!replacement) return;
      patchElement(node, replacement);
      if (needsHydration(currentEntry)) hydrationController.observeNode(node);
    });
    elements.list.scrollTop = scrollTop;
    return;
  }

  const node = [...elements.list.querySelectorAll('.card[data-location]')]
    .find((candidate) => candidate.dataset.location === currentEntry.location);
  if (!node) return;

  hydrationController.unobserveNode(node);
  const template = document.createElement('template');
  template.innerHTML = renderInstanceCard(currentEntry).trim();
  const replacement = template.content.firstElementChild;
  if (!replacement) return;
  const scrollTop = elements.list.scrollTop;
  patchElement(node, replacement);
  syncFavoriteMenuHighlight();
  elements.list.scrollTop = scrollTop;
  if (needsHydration(currentEntry)) hydrationController.observeNode(node);

  // Re-center the focused card after asynchronous hydration replaced its DOM
  // node. This neutralizes layout shifts caused by the completed request.
  if (state.highlight.location === currentEntry.location && Date.now() < state.highlight.until) {
    requestAnimationFrame(() => scrollInstanceCardIntoView(currentEntry.location, 'auto'));
  }
}

function requestInstanceRetry(event) {
  const button=event.target.closest('[data-instance-retry]');if(!button)return;
  event.preventDefault();event.stopPropagation();
  if(CONFIG.SCREENSHOT_MODE || state.loading || state.favoriteMutationPending || repository.disposed)return;
  const entry=getCurrentInstanceEntry(button.dataset.instanceRetry);
  if(!entry || (!entry.instanceFetchFailed&&!entry.worldFetchFailed) || state.instanceRetries.has(entry.location)
    || hydrationController.activeLocations.has(entry.location)
    || (state.instanceRetryAttempts.get(entry.location)||0)>=CONFIG.MAX_INSTANCE_MANUAL_RETRIES)return;
  if(entry.instanceFetchFailed && entry.groupId && !canRequestGroupDetails(entry,true))return;
  const snapshot=captureStableView([elements.list],{attribute:'data-instance-retry',value:entry.location,anchor:button});
  snapshot.key=favoriteViewKey();
  state.instanceRetryViews.set(entry.location,snapshot);
  state.instanceRetryAttempts.set(entry.location,(state.instanceRetryAttempts.get(entry.location)||0)+1);
  state.instanceRetries.add(entry.location);
  replaceCardInDom(entry);
  hydrationController.enqueue(entry);
}

async function hydrateInstance(location, fallbackEntry) {
  if (!location || repository.disposed) return;
  const dataRepository = repository;
  const generation = state.loadGeneration;
  const current = () => generation === state.loadGeneration && !dataRepository.disposed;
  let currentEntry = getCurrentInstanceEntry(location, fallbackEntry);
  if (!currentEntry || currentEntry.permission === PERMISSIONS.PRIVATE) return;
  const manual=state.instanceRetries.has(location);
  const retryView=state.instanceRetryViews.get(location);
  const forceInstance=manual&&Boolean(currentEntry.instanceFetchFailed);
  const forceWorld=manual&&Boolean(currentEntry.worldFetchFailed);
  const needsDetails = forceInstance || instanceNeedsDetails(currentEntry);
  if (needsDetails && currentEntry.instanceFetchFailed && !manual) return;
  if (needsDetails && currentEntry.groupId && !canRequestGroupDetails(currentEntry,manual)) return;

  try {
    // Spend a bounded cold-start budget on visible world previews. Distant
    // cards keep Instance-first reads so inline world metadata saves requests.
    if(!currentEntry.world && !currentEntry.worldFetchFailed && !currentEntry.instanceData){
      const bounds=elements.list.getBoundingClientRect();
      const visible=[...elements.list.querySelectorAll('[data-location]')].some(card=>{
        if(card.dataset.location!==location)return false;
        const rect=card.getBoundingClientRect();return rect.bottom>bounds.top && rect.top<bounds.bottom;
      });
      if(visible && !state.initialWorldPreviews.has(currentEntry.worldId)
        && state.initialWorldPreviews.size<CONFIG.INITIAL_WORLD_PREVIEW_COUNT){
        state.initialWorldPreviews.add(currentEntry.worldId);
        try {
          const world=await dataRepository.fetchWorld(currentEntry.worldId);
          if(!current())return;
          currentEntry=getCurrentInstanceEntry(location,currentEntry);
          if(world){currentEntry.world=world;currentEntry.worldFetchFailed=false;replaceCardInDom(currentEntry);}
          else currentEntry.worldFetchFailed=true;
        } catch(error){
          if(!current() || error?.name==='AbortError')return;
          if(error?.status===401){handleSessionExpired();return;}
          // Do not retry this same world again in the Instance-first phase.
          // Inline world metadata from the Instance can still restore its display.
          currentEntry=getCurrentInstanceEntry(location,currentEntry);
          currentEntry.worldFetchFailed=true;
          diagnosticLog.record('instance-world',error,{path:'/worlds/{id}',method:'GET'});
        }
      }
    }
    let data = currentEntry.instanceData;
    if (needsDetails) {
      // The user may have scrolled while a world preview was loading.
      if (currentEntry.groupId) {
        if (!canRequestGroupDetails(currentEntry,manual)) return;
        state.groupDetailAttempts.add(location);
      }
      try {
        data = await dataRepository.fetchInstance(location,{force:forceInstance});
        if (!current()) return;
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid instance details');
      } catch (error) {
        if (!current() || error?.name === 'AbortError') return;
        if (error?.status === 401) { handleSessionExpired(); return; }
        currentEntry = getCurrentInstanceEntry(location, currentEntry);
        currentEntry.instanceFetchFailed = true;
        diagnosticLog.record('instance-details',error,{path:'/instances/{world}/{instance}',method:'GET'});
        replaceCardInDom(currentEntry);
        throw error;
      }
    }

    // Owner information does not require a presence check.
    currentEntry = getCurrentInstanceEntry(location, currentEntry);
    const changed = !currentEntry.instanceData || currentEntry.instanceData !== data;
    currentEntry.instanceFetchFailed = false;
    mergeInstanceData(currentEntry, data);
    if(currentEntry.world && !currentEntry.world.cacheStale && !forceWorld)currentEntry.worldFetchFailed=false;

    if (((!currentEntry.world || currentEntry.world.cacheStale) && !currentEntry.worldFetchFailed || forceWorld)
      && currentEntry.worldId && currentEntry.worldId !== 'offline' && currentEntry.worldId !== 'private') {
      try {
        const world = await dataRepository.fetchWorld(currentEntry.worldId,{force:forceWorld});
        if (!current()) return;
        currentEntry = getCurrentInstanceEntry(location, currentEntry);
        if (world) {
          currentEntry.world = world;
          currentEntry.worldFetchFailed = false;
        } else {
          currentEntry.worldFetchFailed = true;
        }
      } catch (error) {
        if (!current() || error?.name === 'AbortError') return;
        if (error?.status === 401) { handleSessionExpired(); return; }
        currentEntry = getCurrentInstanceEntry(location, currentEntry);
        currentEntry.worldFetchFailed = true;
        diagnosticLog.record('instance-world',error,{path:'/worlds/{id}',method:'GET'});
      }
    }

    // Publish the world and participant information before an optional owner
    // lookup; a slow owner request must not hold the thumbnail back.
    replaceCardInDom(currentEntry);
    startPendingGroupRefresh();
    if (needsNonFriendOwnerProfile(currentEntry, friendMap(), ownerDisplayState())) {
      const ownerId = instanceOwnerId(currentEntry);
      const ownerUser = await dataRepository.fetchUser(ownerId);
      if (!current()) return;
      currentEntry = getCurrentInstanceEntry(location, currentEntry);
      currentEntry.ownerUserLoaded = true;
      if (ownerUser) currentEntry.ownerUser = ownerUser;
    }

    replaceCardInDom(currentEntry);
  } catch (error) {
    if (!current() || error?.name === 'AbortError') return;
    if (error?.status === 401) { handleSessionExpired(); return; }
    console.warn('Could not hydrate instance:', location, error);
  } finally {
    if (current()) {
      if(manual){
        state.instanceRetries.delete(location);
        state.instanceRetryViews.delete(location);
        replaceCardInDom(getCurrentInstanceEntry(location,currentEntry));
        if(retryView?.key===favoriteViewKey())restoreStableView(retryView);
      }
      startPendingGroupRefresh();
    }
    if(manual)retryView?.dispose();
  }
}

const FRIEND_PREVIEW_OPEN_DELAY_MS = 550;
const FRIEND_PREVIEW_CLOSE_DELAY_MS = 180;

function clearFriendPreviewTimer(kind) {
  const key = kind === 'close' ? 'closeTimer' : 'openTimer';
  const timer = state.friendPreview[key];
  if (!timer) return;
  clearTimeout(timer);
  state.friendPreview[key] = null;
}

function hideFriendInstancePreview({ immediate = false } = {}) {
  clearFriendPreviewTimer('open');
  clearFriendPreviewTimer('close');
  const hide = () => {
    if (!elements.friendInstancePreview) return;
    elements.friendInstancePreview.classList.add('hidden');
    elements.friendInstancePreview.innerHTML = '';
    elements.friendInstancePreview.style.left = '';
    elements.friendInstancePreview.style.top = '';
    state.friendPreview.friendId = '';
    state.friendPreview.location = '';
    state.friendPreview.anchor = null;
    state.friendPreview.pointerX = 0;
    state.friendPreview.pointerY = 0;
  };
  if (immediate) {
    hide();
    return;
  }
  state.friendPreview.closeTimer = window.setTimeout(() => {
    state.friendPreview.closeTimer = null;
    hide();
  }, FRIEND_PREVIEW_CLOSE_DELAY_MS);
}

function previewParticipantCount(entry) {
  const participantState = { ...state, tab: TABS.ALL };
  return sortParticipants(
    entry,
    participantsForEntry(entry, participantState, friendMap()),
    state,
  ).length + (nonFriendOwnerForEntry(entry, ownerDisplayState(), friendMap()) ? 1 : 0);
}

function positionFriendInstancePreview() {
  const preview = elements.friendInstancePreview;
  if (!preview || preview.classList.contains('hidden')) return;
  const gap = 14;
  const edge = 8;
  const x = Number(state.friendPreview.pointerX) || edge;
  const y = Number(state.friendPreview.pointerY) || edge;
  const previewRect = preview.getBoundingClientRect();

  let left = x + gap;
  let top = y + gap;
  if (left + previewRect.width > window.innerWidth - edge) left = x - previewRect.width - gap;
  if (top + previewRect.height > window.innerHeight - edge) top = y - previewRect.height - gap;
  left = Math.max(edge, Math.min(left, window.innerWidth - previewRect.width - edge));
  top = Math.max(edge, Math.min(top, window.innerHeight - previewRect.height - edge));

  preview.style.left = `${Math.round(left)}px`;
  preview.style.top = `${Math.round(top)}px`;
}

function renderFriendInstancePreview(entry) {
  const preview = elements.friendInstancePreview;
  if (!preview || !entry) return;
  const participantCount = Math.max(1, previewParticipantCount(entry));
  // Normal mode reserves roughly five participant columns even when only one
  // friend is present, so the world/title/summary area keeps enough room.
  // Simple mode remains compact and uses only the columns it actually needs.
  const columns = state.instanceDisplay === 'normal'
    ? 5
    : Math.min(5, participantCount);
  const avatarSize = { small: 60, medium: 72, large: 88 }[state.instanceSize] || 72;
  // The owner reference occupies one counted slot, plus its dashed frame
  // padding and the outer gap in place of the ordinary 4px grid gap.
  const ownerExtra = nonFriendOwnerForEntry(entry, ownerDisplayState(), friendMap())
    ? (window.innerWidth <= 620 ? 2 : 16) + (state.instanceDisplay === 'normal' ? 10 : 6) - 4 : 0;
  const gridWidth = (columns * avatarSize) + ((columns - 1) * 4) + ownerExtra;
  preview.style.setProperty('--friend-preview-columns', String(columns));
  preview.style.setProperty('--friend-preview-grid-width', `${gridWidth}px`);
  patchMarkup(preview, renderInstanceCard(entry, { preview: true }));
  syncFavoriteMenuHighlight();
  preview.classList.remove('hidden');
  requestAnimationFrame(positionFriendInstancePreview);
}

function refreshFriendInstancePreview(location) {
  if (!location || state.friendPreview.location !== location) return;
  if (!validateFriendInstancePreview()) return;
  const entry = getCurrentInstanceEntry(location);
  if (!entry || !elements.friendInstancePreview || elements.friendInstancePreview.classList.contains('hidden')) return;
  renderFriendInstancePreview(entry);
}

function isValidFriendPreviewAnchor(item) {
  if (!item?.isConnected) return false;
  if (item.classList.contains('friend-location-item')) {
    return state.viewMode === VIEW_MODES.FRIENDS && Boolean(elements.list?.contains(item));
  }
  if (item.classList.contains('friend-item')) {
    return state.sidebarMode !== 'hidden' && Boolean(elements.friendList?.contains(item));
  }
  return false;
}

function friendPreviewEntry(item) {
  if (!isValidFriendPreviewAnchor(item)) return null;
  const friend = state.friendIndex.get(item.dataset.friendId);
  if (!friend || onlineStatusInfo(friend).className === 'online-website') return null;
  const location = resolveFriendLocation(friend);
  if (classifyPermission(location) === PERMISSIONS.PRIVATE || location === 'private') return null;
  return reverseEntryForFriend(friend);
}

function validateFriendInstancePreview() {
  const entry = friendPreviewEntry(state.friendPreview.anchor);
  if (!entry || entry.location !== state.friendPreview.location) {
    hideFriendInstancePreview({ immediate: true });
    return false;
  }
  return true;
}

function scheduleFriendInstancePreview(item, pointerX, pointerY) {
  if (!isValidFriendPreviewAnchor(item)) { hideFriendInstancePreview({ immediate: true }); return; }
  if (
    item.classList.contains('friend-item')
    && state.friendPreview.sidebarSuppressedFriendId
    && item.dataset.friendId === state.friendPreview.sidebarSuppressedFriendId
  ) { hideFriendInstancePreview({ immediate: true }); return; }
  if (elements.favoriteMenu && !elements.favoriteMenu.classList.contains('hidden')) return;
  const entry = friendPreviewEntry(item);
  // Ineligible rows must close the old preview rather than cancel its close timer.
  if (!entry) { hideFriendInstancePreview({ immediate: true }); return; }
  clearFriendPreviewTimer('open');
  clearFriendPreviewTimer('close');

  const friend = sidebarRowFriend(item.dataset.friendId);
  if (!friend) { hideFriendInstancePreview({ immediate: true }); return; }
  state.friendPreview.pointerX = Number(pointerX) || 0;
  state.friendPreview.pointerY = Number(pointerY) || 0;

  state.friendPreview.openTimer = window.setTimeout(() => {
    state.friendPreview.openTimer = null;
    const currentEntry = friendPreviewEntry(item);
    if (!currentEntry || currentEntry.location !== entry.location) {
      hideFriendInstancePreview({ immediate: true });
      return;
    }
    state.friendPreview.friendId = friend.id;
    state.friendPreview.location = currentEntry.location;
    state.friendPreview.anchor = item;
    renderFriendInstancePreview(currentEntry);

    // Reuse the existing bounded hydration pipeline. If the details are already
    // cached this is a no-op; otherwise only this visible instance is queued.
    if (needsHydration(currentEntry)) hydrationController.enqueue(currentEntry);
  }, FRIEND_PREVIEW_OPEN_DELAY_MS);
}

function onFriendLocationMouseOver(event) {
  if (state.viewMode !== VIEW_MODES.FRIENDS) return;
  const item = event.target.closest('.friend-location-item');
  if (!item || !elements.list?.contains(item)) return;
  if (event.target.closest('[data-favorite-user-id]')) {
    hideFriendInstancePreview({ immediate: true });
    return;
  }
  if (event.relatedTarget && item.contains(event.relatedTarget)
    && !event.relatedTarget.closest?.('[data-favorite-user-id]')) return;
  scheduleFriendInstancePreview(item, event.clientX, event.clientY);
}

function onFriendLocationMouseMove(event) {
  if (!state.friendPreview.openTimer) return;
  const item = event.target.closest('.friend-location-item');
  if (!item || !elements.list?.contains(item)) return;
  state.friendPreview.pointerX = event.clientX;
  state.friendPreview.pointerY = event.clientY;
}

function onFriendLocationMouseOut(event) {
  const item = event.target.closest('.friend-location-item');
  if (!item || !elements.list?.contains(item)) return;
  if (event.relatedTarget && item.contains(event.relatedTarget)) return;
  clearFriendPreviewTimer('open');
  hideFriendInstancePreview();
}

function clearSidebarFriendPreviewSuppression() {
  state.friendPreview.sidebarSuppressedFriendId = '';
}

function suppressSidebarFriendPreviewUntilLeave(friendId) {
  state.friendPreview.sidebarSuppressedFriendId = friendId || '';
  hideFriendInstancePreview({ immediate: true });
}

function onFriendSidebarMouseOver(event) {
  const item = event.target.closest('.friend-item');
  if (!item || !elements.friendList?.contains(item)) return;
  if (event.target.closest('[data-favorite-user-id]')) {
    hideFriendInstancePreview({ immediate: true });
    return;
  }
  if (event.relatedTarget && item.contains(event.relatedTarget)
    && !event.relatedTarget.closest?.('[data-favorite-user-id]')) return;

  const suppressedFriendId = state.friendPreview.sidebarSuppressedFriendId;
  if (suppressedFriendId) {
    if (item.dataset.friendId === suppressedFriendId) return;
    clearSidebarFriendPreviewSuppression();
  }

  scheduleFriendInstancePreview(item, event.clientX, event.clientY);
}

function onFriendSidebarMouseMove(event) {
  const item = event.target.closest('.friend-item');

  if (state.friendPreview.sidebarSuppressedFriendId) {
    if (!item || item.dataset.friendId !== state.friendPreview.sidebarSuppressedFriendId) {
      clearSidebarFriendPreviewSuppression();
    } else {
      return;
    }
  }

  if (!state.friendPreview.openTimer) return;
  if (!item || !elements.friendList?.contains(item)) return;
  state.friendPreview.pointerX = event.clientX;
  state.friendPreview.pointerY = event.clientY;
}

function onFriendSidebarMouseOut(event) {
  const item = event.target.closest('.friend-item');
  if (!item || !elements.friendList?.contains(item)) return;
  if (event.relatedTarget && item.contains(event.relatedTarget)) return;
  clearFriendPreviewTimer('open');
  hideFriendInstancePreview();
}

function onFriendSidebarMouseLeave() {
  clearSidebarFriendPreviewSuppression();
  hideFriendInstancePreview();
}

function toggleFriendLocationGroup(groupId) {
  if (!groupId) return;
  if (state.collapsedFriendGroups.has(groupId)) state.collapsedFriendGroups.delete(groupId);
  else state.collapsedFriendGroups.add(groupId);
  hideFriendInstancePreview({ immediate: true });
  render({ resetScroll: false });
}

function onFriendViewControlClick(event) {
  const editButton = event.target.closest('[data-group-edit]');
  if (editButton && elements.list?.contains(editButton)) {
    event.preventDefault();
    if (state.loading || state.favoriteMutationPending || state.pendingInvites.size || notificationBusy) return;
    const groupName = editButton.dataset.groupEdit;
    const group = state.favoriteGroups.find(group => group.name === groupName);
    if (!FAVORITE_GROUP_NAMES.includes(groupName)) return;
    if (state.favoriteGroupEditor?.groupName === groupName) {
      closeFavoriteGroupEditor(); return;
    }
    if (state.favoriteGroupEditor?.groupName !== groupName) {
      state.favoriteGroupEditor = { groupName, draft: group?.displayName || `Favorite List ${FAVORITE_GROUP_NAMES.indexOf(groupName) + 1}`, saving: false, error: '', outcomeUnknown: false };
    }
    render({ resetScroll: false });
    const input = elements.list.querySelector('.favorite-group-name-input');
    input?.focus(); input?.select();
    return;
  }
  if (event.target.closest('[data-group-edit-cancel]')) {
    event.preventDefault();
    if (state.favoriteGroupEditor?.saving) return;
    closeFavoriteGroupEditor(); return;
  }
  if (event.target.closest('[data-group-editor]')) return;
  const privateToggle = event.target.closest('[data-private-toggle]');
  if (privateToggle && elements.list?.contains(privateToggle)) {
    event.preventDefault(); state.privateCollapsed = !state.privateCollapsed;
    render({ resetScroll: false }); return;
  }
  const toggle = event.target.closest('[data-friend-group-toggle]');
  if (!toggle || !elements.list?.contains(toggle)) return;
  event.preventDefault();
  toggleFriendLocationGroup(toggle.dataset.friendGroupToggle || '');
}

function closeFavoriteGroupEditor({ restoreFocus = true } = {}) {
  const groupName = state.favoriteGroupEditor?.groupName;
  state.favoriteGroupEditor = null;
  render({ resetScroll: false });
  if (restoreFocus) elements.list.querySelector(`[data-group-edit="${groupName}"]`)?.focus();
}

async function saveFavoriteGroupName(event) {
  if (!event.target.matches('[data-group-editor]')) return;
  event.preventDefault();
  const editor = state.favoriteGroupEditor;
  if (!editor || editor.saving || editor.outcomeUnknown || state.loading || state.favoriteMutationPending || state.pendingInvites.size) return;
  const name = editor.draft.trim();
  if (!name || name.length > CONFIG.FAVORITE_GROUP_NAME_MAX_LENGTH || /[\r\n\u0000]/.test(name)) {
    editor.error = name.length > CONFIG.FAVORITE_GROUP_NAME_MAX_LENGTH ? t('グループ名は20文字以内で入力してください。') : t('グループ名を入力してください。'); render({ resetScroll: false });
    elements.list.querySelector('.favorite-group-name-input')?.focus(); return;
  }
  const group = state.favoriteGroups.find(group => group.name === editor.groupName);
  if (name === group?.displayName) { closeFavoriteGroupEditor(); return; }
  if (CONFIG.DEBUG_MODE) { showActionToast(t('DEBUG MODE: グループ名は変更しません。')); return; }
  const generation = state.loadGeneration;
  const dataRepository = repository;
  editor.saving = true; editor.error = '';
  state.favoriteMutationPending = true;
  actionToast.setUndoBusy(true);
  render({ resetScroll: false });
  showActionToast(t('リスト名を保存しています…'), { delay: 0 });
  try {
    const result = await dataRepository.renameFriendFavoriteGroup(editor.groupName, name);
    if (generation !== state.loadGeneration || dataRepository.disposed) return;
    if (result.syncError?.status === 401) { handleSessionExpired(); return; }
    applyFavoriteState(result.favoriteState);
    state.favoriteGroupEditor = null;
    render({ resetScroll: false });
    elements.list.querySelector(`[data-group-edit="${editor.groupName}"]`)?.focus();
    showActionToast(result.syncFailed ? t('グループ名を保存しました（再確認に失敗しました。次回更新時に確認します）。') : t('グループ名を変更しました。'), { delay: 4000 });
  } catch (error) {
    if (generation !== state.loadGeneration || error?.name === 'AbortError') return;
    if (error?.status === 401) { handleSessionExpired(); return; }
    editor.saving = false;
    diagnosticLog.record('list-rename',error);
    editor.outcomeUnknown = Boolean(error?.outcomeUnknown);
    editor.error = editor.outcomeUnknown
      ? t('変更結果を確認できませんでした。「更新」で名前を確認してください。')
      : error?.status === 400
        ? t('名前が受け付けられませんでした。文字数や内容を変更して再試行してください。')
        : lt`グループ名の保存に失敗しました${error?.status ? ` (${error.status})` : ''}。再試行できます。`;
    render({ resetScroll: false });
    elements.list.querySelector('.favorite-group-name-input')?.focus();
    showActionToast(editor.error, { error: true, delay: 5600 });
  } finally {
    if (state.favoriteGroupEditor === editor) editor.saving = false;
    if (generation === state.loadGeneration) { state.favoriteMutationPending = false; actionToast.setUndoBusy(false); }
  }
}

const FAVORITE_GROUP_NAMES = Object.freeze(['group_0', 'group_1', 'group_2']);

// Highlight only the invoking control, even if the same user/world appears elsewhere.
const FAVORITE_TARGET_SELECTOR='.friend-location-item,.friend-item,.participant,.private-user,.recent-world-card';
function setFavoriteMenuAnchor(anchor) {
  const previous=state.favoriteMenu.anchor;
  state.favoriteMenu.targetCard?.classList.remove('is-favorite-target');
  if(previous && previous!==anchor){
    previous.classList.remove('is-favorite-menu-open');
    previous.setAttribute('aria-expanded','false');
  }
  state.favoriteMenu.anchor=anchor;
  state.favoriteMenu.targetCard=anchor?.closest(FAVORITE_TARGET_SELECTOR)||null;
  if(anchor){
    anchor.classList.add('is-favorite-menu-open');
    anchor.setAttribute('aria-expanded','true');
    state.favoriteMenu.targetCard?.classList.add('is-favorite-target');
  }
}
function syncFavoriteMenuHighlight() {
  const anchor=state.favoriteMenu.anchor;
  if(!anchor)return;
  const matches=state.favoriteMenu.worldId?anchor.dataset.worldFavoriteId===state.favoriteMenu.worldId:state.favoriteMenu.avatarId?anchor.dataset.avatarFavoriteId===state.favoriteMenu.avatarId:anchor.dataset.favoriteUserId===state.favoriteMenu.userId;
  if(!anchor.isConnected || !matches){closeFavoriteMenu();return;}
  setFavoriteMenuAnchor(anchor);
}

function closeFavoriteMenu({ restoreFocus = false } = {}) {
  const anchor = state.favoriteMenu.anchor;
  setFavoriteMenuAnchor(null);
  if (elements.favoriteMenu) {
    elements.favoriteMenu.classList.add('hidden');
    elements.favoriteMenu.innerHTML = '';
    elements.favoriteMenu.style.left = '';
    elements.favoriteMenu.style.top = '';
  }
  state.favoriteMenu.userId = '';
  state.favoriteMenu.worldId = '';
  state.favoriteMenu.avatarId = '';
  state.favoriteMenu.anchor = null;
  state.favoriteMenu.busy = false;
  state.favoriteMenu.fromFriendPreview = false;
  if (restoreFocus && anchor?.isConnected) anchor.focus();
}

function positionFavoriteMenu(anchor) {
  const menu = elements.favoriteMenu;
  if (!menu || !anchor?.isConnected || menu.classList.contains('hidden')) return;
  const edge = 8;
  const gap = 5;
  const scale = menu.getBoundingClientRect().width / menu.offsetWidth || 1;
  const availableWidth = Math.max(1, (window.innerWidth - edge * 2) / scale);
  menu.style.minWidth = `${Math.min(188, availableWidth)}px`;
  menu.style.maxWidth = `${Math.min(280, availableWidth)}px`;
  menu.style.maxHeight = `${Math.max(1, (window.innerHeight - edge * 2) / scale)}px`;
  const rect = anchor.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  let left = rect.right + gap;
  let top = rect.bottom + gap;
  if (left + menuRect.width > window.innerWidth - edge) left = rect.left - menuRect.width - gap;
  left = Math.min(left, window.innerWidth - menuRect.width - edge);
  if (top + menuRect.height > window.innerHeight - edge) top = rect.top - menuRect.height - gap;
  menu.style.left = `${Math.max(edge, Math.round(left)) / scale}px`;
  menu.style.top = `${Math.max(edge, Math.round(top)) / scale}px`;
}

function renderFavoriteMenu(userId, anchor) {
  const menu = elements.favoriteMenu;
  if (!menu || !userId || !anchor) return;
  const isFavorite = state.favorites.has(userId);
  const currentGroup = favoriteGroupForUser(userId);
  const groupsByName = new Map(state.favoriteGroups.map((group) => [group.name, group]));
  const groupRows = FAVORITE_GROUP_NAMES.map((name, index) => {
    const label = groupsByName.get(name)?.displayName || `Favorite List ${index + 1}`;
    const active = isFavorite && currentGroup === name;
    return `<button class="favorite-menu-item${active ? ' is-current' : ''}" type="button" role="menuitemradio" aria-checked="${String(active)}" data-favorite-group="${name}" data-favorite-user-id="${escapeHtml(userId)}"><span class="favorite-menu-check" aria-hidden="true">${active ? '✓' : ''}</span><span class="favorite-menu-label">${escapeHtml(label)}</span></button>`;
  }).join('');
  const removeRow = isFavorite
    ? lt`<div class="favorite-menu-separator" role="separator"></div><button class="favorite-menu-item favorite-menu-remove" type="button" role="menuitem" data-favorite-remove="true" data-favorite-user-id="${escapeHtml(userId)}"><span class="favorite-menu-check" aria-hidden="true"></span><span class="favorite-menu-label">Favoriteを外す</span></button>`
    : '';
  menu.innerHTML = `${groupRows}${removeRow}`;
  menu.classList.remove('hidden');
  state.favoriteMenu.userId = userId;
  state.favoriteMenu.worldId = '';
  state.favoriteMenu.avatarId = '';
  setFavoriteMenuAnchor(anchor);
  state.favoriteMenu.fromFriendPreview = Boolean(elements.friendInstancePreview?.contains(anchor));
  if (state.favoriteMenu.fromFriendPreview) clearFriendPreviewTimer('close');
  requestAnimationFrame(() => positionFavoriteMenu(anchor));
}

function onFavoriteMenuMouseEnter() {
  if (!state.favoriteMenu.fromFriendPreview) return;
  clearFriendPreviewTimer('close');
}

function onFavoriteMenuMouseLeave() {
  if (!state.favoriteMenu.fromFriendPreview) return;
  hideFriendInstancePreview();
}

let favoritePositionSerial=0;
function favoriteViewKey(){return [state.viewMode,state.tab,state.sidebarMode,worldView.selected,avatarView.selected,state.loadGeneration].join('|');}
function captureFavoritePosition(userId='',worldId='',avatarId=''){
  const origin=state.favoriteMenu.fromFriendPreview?state.friendPreview.anchor:state.favoriteMenu.anchor;
  const view=captureStableView([elements.friendList,elements.list],{attribute:worldId?'data-world-favorite-id':avatarId?'data-avatar-favorite-id':'data-favorite-user-id',value:worldId||avatarId||userId,anchor:origin});
  view.key=favoriteViewKey();view.serial=++favoritePositionSerial;return view;
}
function restoreFavoritePosition(view){if(view?.key===favoriteViewKey()&&view.serial===favoritePositionSerial)restoreStableView(view);}

async function applyFavoriteMutation({ userId, groupName = '', remove = false } = {}) {
  if (!userId || state.favoriteMutationPending || state.loading) return;
  if (CONFIG.DEBUG_MODE) {
    showActionToast(t('DEBUG MODE: Favorite情報はVRChatへ変更しません。'), { delay: 2600 });
    closeFavoriteMenu();
    return;
  }
  const currentRecord = state.favoriteRecords.get(userId) || null;
  const previousTags = [...(currentRecord?.tags || [])];
  const currentGroup = favoriteGroupForUser(userId);
  if (!remove && currentGroup === groupName && state.favorites.has(userId)) {
    closeFavoriteMenu();
    return;
  }

  const position=captureFavoritePosition(userId);
  actionToast.clearUndo(); state.favoriteUndo = null;
  state.favoriteMutationPending = true;
  state.favoriteMenu.busy = true;
  const generation = state.loadGeneration;
  const dataRepository = repository;
  elements.favoriteMenu?.querySelectorAll('button').forEach((button) => { button.disabled = true; });
  showActionToast(remove ? t('Favoriteを外しています…') : t('Favoriteを更新中…'), { delay: 0 });
  try {
    const result = remove
      ? await dataRepository.removeFriendFavorite(currentRecord)
      : await dataRepository.setFriendFavoriteGroup(userId, groupName, currentRecord);
    if (generation !== state.loadGeneration) return;
    applyFavoriteState(result.favoriteState);
    closeFavoriteMenu();
    render({ resetScroll: false });
    void loadOfflineFriendProfiles();
    if (result.syncFailed) {
      if (result.syncError?.status === 401) { handleSessionExpired(); return; }
      offerFavoriteUndo(userId, previousTags, remove ? [] : [groupName], generation);
      const action = remove ? t('Favoriteを外しました') : t('Favoriteを更新しました');
      showActionToast(lt`${action}（再同期に失敗しました。次回更新時に再確認します）`, { delay: 5200 });
    } else {
      offerFavoriteUndo(userId, previousTags, [...(state.favoriteRecords.get(userId)?.tags || [])], generation);
    }
  } catch (error) {
    if (generation !== state.loadGeneration || error?.name === 'AbortError') return;
    if (error?.status === 401) handleSessionExpired();
    console.warn('Could not update Favorite:', userId, error);
    state.favoriteMenu.busy = false;
    elements.favoriteMenu?.querySelectorAll('button').forEach((button) => { button.disabled = false; });
    const rollback = error?.favoriteRollbackFailed ? t('（元のFavorite Listへの復元にも失敗しました）') : '';
    const message = error?.status === 401
      ? t('VRChatのログインセッションが無効です。')
      : error?.status === 403
        ? t('このフレンドのFavoriteを変更できません。')
        : error?.favoriteOutcomeUnknown || error?.outcomeUnknown
        ? t('変更結果を確認できませんでした。更新してFavoriteの状態を確認してください。')
      : lt`Favoriteの更新に失敗しました${error?.status ? ` (${error.status})` : ''}${rollback}`;
    showActionToast(message, { error: true, delay: 5600 });
  } finally {
    if (generation === state.loadGeneration) {
      state.favoriteMutationPending = false;
      if(elements.favoriteMenu.classList.contains('hidden')){render({resetScroll:false});restoreFavoritePosition(position);}
    }
    position.dispose();
  }
}

function offerFavoriteUndo(userId, previousTags, expectedTags, generation) {
  const ticket = { userId, previousTags, expectedTags, generation, account: state.user?.id };
  state.favoriteUndo = ticket;
  actionToast.setUndo(t('Favoriteを更新しました。'), () => void undoFavorite(ticket), () => {
    if (state.favoriteUndo === ticket) state.favoriteUndo = null;
  });
}

async function undoFavorite(ticket) {
  if (state.favoriteUndo !== ticket || state.favoriteMutationPending || state.loading) return;
  if (ticket.account !== state.user?.id) {
    actionToast.clearUndo(); state.favoriteUndo = null; return;
  }
  const dataRepository = repository;
  const generation = state.loadGeneration;
  const position=captureFavoritePosition(ticket.userId);
  state.favoriteMutationPending = true;
  actionToast.setUndoBusy(true);
  closeFavoriteMenu();
  try {
    const result = await dataRepository.restoreFriendFavorite(ticket.userId, ticket.previousTags, ticket.expectedTags);
    if (generation !== state.loadGeneration) return;
    if (result.syncError?.status === 401) { handleSessionExpired(); return; }
    applyFavoriteState(result.favoriteState);
    render({ resetScroll: false });
    showActionToast(result.syncFailed
      ? t('Favoriteを元に戻しました。（再同期に失敗しました。更新で再確認してください）')
      : t('Favoriteを元に戻しました。'), { delay: result.syncFailed ? 5200 : 2800 });
  } catch (error) {
    if (generation !== state.loadGeneration || error?.name === 'AbortError') return;
    if (error?.status === 401) { handleSessionExpired(); return; }
    // Reconcile once after a failed write; never blindly retry an uncertain one.
    let live = error.favoriteState;
    if (!live) {
      try { live = await dataRepository.fetchFavoritesStrict(); }
      catch (syncError) { if (syncError?.status === 401) { handleSessionExpired(); return; } }
    }
    if (generation !== state.loadGeneration) return;
    if (live) { applyFavoriteState(live); render({ resetScroll: false }); }
    showActionToast(error.favoriteConflict
      ? t('Favoriteが別の画面で変更されたため、戻せませんでした。')
      : t('Favoriteを元に戻せませんでした。') + (live ? t('現在の登録状態を表示しています。') : t('更新して登録状態を確認してください。')), { error: true, delay: 6500 });
  } finally {
    if (generation === state.loadGeneration) {
      state.favoriteMutationPending = false;
      state.favoriteUndo = null;
      actionToast.clearUndo();
      render({resetScroll:false});restoreFavoritePosition(position);
    }
    position.dispose();
  }
}

function initializeDemoWorldFavorites(instances) {
  worldFavorites = new WorldFavorites(repository.api);
  worldFavorites.ready = true; worldFavorites.updatedAt = Date.now();
  worldFavorites.groups = [1,2,3,4].map(n=>({type:'world',name:`worlds${n}`,key:`world:worlds${n}`,label:['Chill Worlds','Event Worlds','Explore','Favorite Worlds'][n-1]}));
  const ids=[...new Set(instances.map(e=>e.worldId).filter(Boolean))].slice(0,2);
  ids.forEach((id,i)=>worldFavorites.records.set(id,[{id:`fvrt_demo_world_${i}`,type:'world',tags:[`worlds${i+1}`]}]));
}
function initializeDemoAvatarFavorites() {
  avatarFavorites = new AvatarFavorites(repository.api);
  avatarFavorites.ready = true; avatarFavorites.updatedAt = Date.now();
  avatarFavorites.groups = [1,2,3].map(n=>({type:'avatar',name:`avatars${n}`,key:`avatar:avatars${n}`,label:`Favorite Avatars ${n}`}));
  avatarView.selected = 'avatar:avatars1';
  const demo=[
    {id:'avtr_00000000-0000-0000-0000-000000000001',name:'Demo Avatar Alpha',authorName:'Demo Creator',thumbnailImageUrl:'',unityPackages:[{platform:'standalonewindows'},{platform:'android'}]},
    {id:'avtr_00000000-0000-0000-0000-000000000002',name:'Demo Avatar Beta',authorName:'Demo Creator',thumbnailImageUrl:'',unityPackages:[{platform:'standalonewindows'}]},
  ];
  avatarCatalog.seed(demo);
  demo.forEach((avatar,i)=>avatarFavorites.records.set(avatar.id,[{id:`fvrt_demo_avatar_${i}`,type:'avatar',tags:[`avatars${i+1}`]}]));
}
function renderWorldFavoriteButton(worldId) {
  if (!/^wrld_[A-Za-z0-9_-]+$/.test(worldId || '')) return '';
  const pending = !worldFavorites?.ready;
  const number = worldFavorites?.displayNumber(worldId) || 0;
  const active = number > 0;
  const label = worldFavorites?.ready
    ? t(active ? 'ワールドFavoriteを変更' : 'ワールドをFavoriteに登録')
    : t('ワールドFavoriteを確認中…');
  return `<button type="button" class="world-favorite-button favorite-badge${pending ? ' is-pending' : ''}${active ? ' is-favorite' : ''}" data-world-favorite-id="${escapeHtml(worldId)}" aria-haspopup="menu" aria-expanded="false" aria-controls="favoriteMenu" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"${pending ? ' aria-busy="true"' : ''}${pending || state.favoriteMutationPending || state.loading ? ' disabled' : ''}><span aria-hidden="true">${active ? `★${number}` : pending ? '…' : ''}</span></button>`;
}
function unavailableFavoriteWorld(worldId) {
  const world=worldCatalog.worlds.get(worldId) || state.recent.rows.find(w=>w.id===worldId);
  return Boolean(world && worldIsUnavailable(world));
}
function renderWorldFavoriteMenu(worldId, anchor) {
  const menu=elements.favoriteMenu;
  if (!menu || !anchor?.isConnected) return;
  const current=worldFavorites?.current(worldId)||[];
  const groups=worldFavorites?.groups||[];
  const unavailable=unavailableFavoriteWorld(worldId);
  menu.innerHTML=(worldFavorites?.ready
    ? (unavailable ? `<div class="favorite-menu-world-heading" role="note">${escapeHtml(t('取得不可のワールドは移動・再登録できません。Favoriteの解除は元に戻せない可能性があります。'))}</div>` : groups.map(g=>{
      const active=current.some(r=>r.type===g.type && r.tags.includes(g.name));
      const label=`★${groups.indexOf(g)+1} ${g.label}${g.type==='vrcPlusWorld'?' (VRC+)':''}`;
      return `<button type="button" class="favorite-menu-item${active?' is-current':''}" role="menuitemradio" aria-checked="${active}" data-world-favorite-id="${escapeHtml(worldId)}" data-world-favorite-group="${escapeHtml(g.key)}"><span class="favorite-menu-check" aria-hidden="true">${active?'✓':''}</span><span class="favorite-menu-label">${escapeHtml(label)}</span></button>`;
    }).join('')) + (current.length ? `<div class="favorite-menu-separator" role="separator"></div><button type="button" class="favorite-menu-item favorite-menu-remove" data-world-favorite-id="${escapeHtml(worldId)}" data-world-favorite-remove role="menuitem"><span class="favorite-menu-check" aria-hidden="true"></span><span class="favorite-menu-label">${escapeHtml(t('Favoriteを外す'))}</span></button>`:'')
    : `<button type="button" class="favorite-menu-item" data-world-favorite-retry="${escapeHtml(worldId)}">${escapeHtml(t('ワールドFavoriteを再取得'))}</button>`);
  state.favoriteMenu.worldId=worldId;state.favoriteMenu.userId='';state.favoriteMenu.avatarId='';setFavoriteMenuAnchor(anchor);
  state.favoriteMenu.fromFriendPreview=Boolean(elements.friendInstancePreview?.contains(anchor));
  if(state.favoriteMenu.fromFriendPreview)clearFriendPreviewTimer('close');
  menu.classList.remove('hidden');requestAnimationFrame(()=>positionFavoriteMenu(anchor));
}
async function openWorldFavoriteMenu(worldId, anchor) {
  if(state.loading || state.favoriteMutationPending)return;
  const store=worldFavorites;const generation=state.loadGeneration;
  if(CONFIG.DEBUG_MODE || CONFIG.SCREENSHOT_MODE){closeFavoriteMenu();renderWorldFavoriteMenu(worldId,anchor);return}
  if(!store)return;
  closeFavoriteMenu();renderWorldFavoriteMenu(worldId,anchor);
  try{
    if(!store.ready){elements.favoriteMenu.innerHTML=`<div class="favorite-menu-world-heading">${escapeHtml(t('ワールドFavoriteを確認中…'))}</div>`;await store.load(true)}
    if(generation!==state.loadGeneration||store!==worldFavorites||state.favoriteMenu.worldId!==worldId)return;
    renderWorldFavoriteMenu(worldId,anchor);
  }catch(error){
    if(generation!==state.loadGeneration||error?.name==='AbortError')return;
    if(error?.status===401){handleSessionExpired();return}
    if(state.favoriteMenu.worldId===worldId)renderWorldFavoriteMenu(worldId,anchor);
    showActionToast(readFailureMessage('worldFavorites',error),{error:true,delay:5200});
  }
}
async function changeWorldFavorite(worldId, desired, expected, undo=false) {
  if(CONFIG.DEBUG_MODE || CONFIG.SCREENSHOT_MODE){showActionToast(t('撮影用モード: ワールドFavoriteは変更しません。'),{delay:2600});closeFavoriteMenu();return}
  if(state.loading || state.favoriteMutationPending || !worldFavorites)return;
  const store=worldFavorites,generation=state.loadGeneration,account=state.user?.id;
  let deferWorldReload=false;
  const position=captureFavoritePosition('',worldId);
  actionToast.clearUndo();state.favoriteUndo=null;state.favoriteMutationPending=true;state.favoriteMenu.busy=true;
  elements.favoriteMenu?.querySelectorAll('button').forEach(b=>{b.disabled=true});
  showActionToast(t('Favoriteを更新中…'),{delay:0});
  try{
    const unavailable=unavailableFavoriteWorld(worldId);
    if(unavailable && desired.length){const e=new Error('Unavailable world');e.favoriteWorldUnavailable=true;e.favoriteNoMutation=true;throw e}
    const result=await store.change(worldId,desired,expected);
    if(generation!==state.loadGeneration||store!==worldFavorites)return;
    if(result.syncError?.status===401){handleSessionExpired();return}
    closeFavoriteMenu();render({resetScroll:false});
    if(undo)showActionToast(t('Favoriteを元に戻しました。'),{delay:2800});
    else if(unavailable && !desired.length)showActionToast(t('取得不可のワールドのFavoriteを解除しました。元に戻すことはできません。'),{delay:6000});
    else{
      const ticket={worldId,previous:result.previous,expected:result.expected,generation,account};state.favoriteUndo=ticket;
      actionToast.setUndo(t('ワールドFavoriteを更新しました。'),()=>{
        if(state.favoriteUndo!==ticket||state.user?.id!==ticket.account)return;
        void changeWorldFavorite(worldId,ticket.previous,ticket.expected,true);
      },()=>{if(state.favoriteUndo===ticket)state.favoriteUndo=null});
    }
    if(result.syncFailed)showActionToast(t('Favoriteを更新しました（再同期に失敗しました。更新で再確認してください）。'),{delay:5200});
  }catch(error){
    if(generation!==state.loadGeneration||error?.name==='AbortError')return;
    if(error?.status===401){handleSessionExpired();return}
    deferWorldReload=Boolean(error?.apiOriginRejected || error?.apiHeadersUnavailable || error?.status===429);
    // Reconcile a failed or uncertain write once; no blind write retry.
    if(!error?.favoriteNoMutation && !error?.apiOriginRejected && !error?.apiHeadersUnavailable && error?.status!==429)try{await store.load(true)}catch{store.ready=false}
    if(generation!==state.loadGeneration||store!==worldFavorites)return;
    closeFavoriteMenu();render({resetScroll:false});
    const message=error?.status===429 ? t('VRChatの通信制限に達しました。時間をおいて更新し、Favoriteの登録状態を確認してください。')
      : error?.apiHeadersUnavailable ? t('通信設定を準備できませんでした。拡張機能を再読み込みしてください。詳細:')+' '+(error.diagnostic || error.code || 'API_HEADERS_UNAVAILABLE')
      : error?.apiOriginRejected ? t('VRChatへの変更要求を送信できませんでした。拡張機能を再読み込みしてください。移動途中の場合は、時間をおいて更新し、公式ページで登録状態を確認してください。')
      : error?.favoriteWorldUnavailable ? t('取得不可または再登録できないワールドのため、登録を変更せずに中止しました。Favoriteの解除のみ可能です。')
      : error?.favoriteNoMutation ? t('ワールド情報を確認できませんでした。Favoriteの登録は変更していません。時間をおいて再試行してください。')
      : error?.favoriteConflict ? t('Favoriteが別の画面で変更されたため、操作を中止しました。')
      : error?.outcomeUnknown ? t('変更結果を確認できませんでした。更新してFavoriteの状態を確認してください。')
      : error?.favoriteRollbackFailed ? t('ワールドFavoriteの変更に失敗し、元の登録も復元できませんでした。更新で確認してください。')
      : error?.favoriteListSetupSuggested ? t('空リストの登録に失敗しました。改善しない場合は、公式ページから各リストへ最低ひとつ以上のワールドをお気に入り登録した後、この拡張機能の更新ボタンで再取得してください。')
      : t('ワールドFavoriteを変更できませんでした。登録上限やアクセス権を確認してください。');
    showActionToast(message,{error:true,delay:error?.favoriteListSetupSuggested?15000:6000});
  }finally{
    if(generation===state.loadGeneration){
      state.favoriteMutationPending=false;state.favoriteMenu.busy=false;render({resetScroll:false});restoreFavoritePosition(position);
      if(!deferWorldReload&&state.viewMode===VIEW_MODES.RECENT&&worldView.selected!=='recent'){
        void loadWorldView().finally(()=>{if(generation===state.loadGeneration)restoreFavoritePosition(position);position.dispose();});
      }else position.dispose();
    }else position.dispose();
  }
}
function onWorldFavoriteClick(event) {
  const button=event.target.closest('.world-favorite-button');
  const choice=event.target.closest('[data-world-favorite-group], [data-world-favorite-remove], [data-world-favorite-retry]');
  if(!button && !(choice&&elements.favoriteMenu?.contains(choice)))return false;
  event.preventDefault();event.stopPropagation();
  if(state.favoriteMutationPending||state.loading)return true;
  if(button){
    const id=button.dataset.worldFavoriteId;
    if(state.favoriteMenu.worldId===id&&state.favoriteMenu.anchor===button){closeFavoriteMenu({restoreFocus:true});return true}
    clearFriendPreviewTimer('open');clearFriendPreviewTimer('close');
    if(!elements.friendInstancePreview?.contains(button))hideFriendInstancePreview({immediate:true});
    void openWorldFavoriteMenu(id,button);return true;
  }
  if(choice.hasAttribute('data-world-favorite-retry')){void openWorldFavoriteMenu(choice.dataset.worldFavoriteRetry,state.favoriteMenu.anchor);return true}
  const id=choice.dataset.worldFavoriteId,current=worldFavorites?.current(id)||[];
  const group=worldFavorites?.groups.find(g=>g.key===choice.dataset.worldFavoriteGroup);
  if(!choice.hasAttribute('data-world-favorite-remove')&&!group)return true;
  void changeWorldFavorite(id,group?[{type:group.type,tags:[group.name]}]:[],current);return true;
}

function renderAvatarFavoriteButton(avatarId) {
  if (!/^avtr_[A-Za-z0-9_-]+$/.test(avatarId || '')) return '';
  const pending = !avatarFavorites?.ready;
  const number = avatarFavorites?.displayNumber(avatarId) || 0;
  const active = number > 0;
  const label = avatarFavorites?.ready
    ? t(active ? 'アバターFavoriteを変更' : 'アバターをFavoriteに登録')
    : t('アバターFavoriteを確認中…');
  return `<button type="button" class="world-favorite-button avatar-favorite-button favorite-badge${pending ? ' is-pending' : ''}${active ? ' is-favorite' : ''}" data-avatar-favorite-id="${escapeHtml(avatarId)}" aria-haspopup="menu" aria-expanded="false" aria-controls="favoriteMenu" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}"${pending ? ' aria-busy="true"' : ''}${pending || state.favoriteMutationPending || state.loading ? ' disabled' : ''}><span aria-hidden="true">${active ? `★${number}` : pending ? '…' : ''}</span></button>`;
}
function unavailableFavoriteAvatar(avatarId) {
  const avatar=avatarCatalog.avatars.get(avatarId);
  return Boolean(avatar && avatarIsUnavailable(avatar));
}
function renderAvatarFavoriteMenu(avatarId, anchor) {
  const menu=elements.favoriteMenu;
  if (!menu || !anchor?.isConnected) return;
  const current=avatarFavorites?.current(avatarId)||[];
  const groups=avatarFavorites?.groups||[];
  const unavailable=unavailableFavoriteAvatar(avatarId);
  menu.innerHTML=(avatarFavorites?.ready
    ? (unavailable ? `<div class="favorite-menu-world-heading" role="note">${escapeHtml(t('取得不可のアバターは移動・再登録できません。Favoriteの解除は元に戻せない可能性があります。'))}</div>` : groups.map(g=>{
      const active=current.some(r=>r.type===g.type && r.tags.includes(g.name));
      const label=`★${groups.indexOf(g)+1} ${g.label}`;
      return `<button type="button" class="favorite-menu-item${active?' is-current':''}" role="menuitemradio" aria-checked="${active}" data-avatar-favorite-id="${escapeHtml(avatarId)}" data-avatar-favorite-group="${escapeHtml(g.key)}"><span class="favorite-menu-check" aria-hidden="true">${active?'✓':''}</span><span class="favorite-menu-label">${escapeHtml(label)}</span></button>`;
    }).join('')) + (current.length ? `<div class="favorite-menu-separator" role="separator"></div><button type="button" class="favorite-menu-item favorite-menu-remove" data-avatar-favorite-id="${escapeHtml(avatarId)}" data-avatar-favorite-remove role="menuitem"><span class="favorite-menu-check" aria-hidden="true"></span><span class="favorite-menu-label">${escapeHtml(t('Favoriteを外す'))}</span></button>`:'')
    : `<button type="button" class="favorite-menu-item" data-avatar-favorite-retry="${escapeHtml(avatarId)}">${escapeHtml(t('アバターFavoriteを再取得'))}</button>`);
  state.favoriteMenu.avatarId=avatarId;state.favoriteMenu.userId='';state.favoriteMenu.worldId='';setFavoriteMenuAnchor(anchor);
  state.favoriteMenu.fromFriendPreview=Boolean(elements.friendInstancePreview?.contains(anchor));
  if(state.favoriteMenu.fromFriendPreview)clearFriendPreviewTimer('close');
  menu.classList.remove('hidden');requestAnimationFrame(()=>positionFavoriteMenu(anchor));
}
async function openAvatarFavoriteMenu(avatarId, anchor) {
  if(state.loading || state.favoriteMutationPending)return;
  const store=avatarFavorites;const generation=state.loadGeneration;
  if(CONFIG.DEBUG_MODE || CONFIG.SCREENSHOT_MODE){closeFavoriteMenu();renderAvatarFavoriteMenu(avatarId,anchor);return}
  if(!store)return;
  closeFavoriteMenu();renderAvatarFavoriteMenu(avatarId,anchor);
  try{
    if(!store.ready){elements.favoriteMenu.innerHTML=`<div class="favorite-menu-world-heading">${escapeHtml(t('アバターFavoriteを確認中…'))}</div>`;await store.load(true)}
    if(generation!==state.loadGeneration||store!==avatarFavorites||state.favoriteMenu.avatarId!==avatarId)return;
    renderAvatarFavoriteMenu(avatarId,anchor);
  }catch(error){
    if(generation!==state.loadGeneration||error?.name==='AbortError')return;
    if(error?.status===401){handleSessionExpired();return}
    if(state.favoriteMenu.avatarId===avatarId)renderAvatarFavoriteMenu(avatarId,anchor);
    showActionToast(readFailureMessage('avatarFavorites',error),{error:true,delay:5200});
  }
}
async function changeAvatarFavorite(avatarId, desired, expected, undo=false) {
  if(CONFIG.DEBUG_MODE || CONFIG.SCREENSHOT_MODE){showActionToast(t('撮影用モード: アバターFavoriteは変更しません。'),{delay:2600});closeFavoriteMenu();return}
  if(state.loading || state.favoriteMutationPending || !avatarFavorites)return;
  const store=avatarFavorites,generation=state.loadGeneration,account=state.user?.id;
  let deferAvatarReload=false;
  const position=captureFavoritePosition('','',avatarId);
  actionToast.clearUndo();state.favoriteUndo=null;state.favoriteMutationPending=true;state.favoriteMenu.busy=true;
  elements.favoriteMenu?.querySelectorAll('button').forEach(b=>{b.disabled=true});
  showActionToast(t('Favoriteを更新中…'),{delay:0});
  try{
    const unavailable=unavailableFavoriteAvatar(avatarId);
    if(unavailable && desired.length){const e=new Error('Unavailable avatar');e.favoriteAvatarUnavailable=true;e.favoriteNoMutation=true;throw e}
    const result=await store.change(avatarId,desired,expected);
    if(generation!==state.loadGeneration||store!==avatarFavorites)return;
    if(result.syncError?.status===401){handleSessionExpired();return}
    closeFavoriteMenu();render({resetScroll:false});
    if(undo)showActionToast(t('Favoriteを元に戻しました。'),{delay:2800});
    else if(unavailable && !desired.length)showActionToast(t('取得不可のアバターのFavoriteを解除しました。元に戻すことはできません。'),{delay:6000});
    else{
      const ticket={avatarId,previous:result.previous,expected:result.expected,generation,account};state.favoriteUndo=ticket;
      actionToast.setUndo(t('アバターFavoriteを更新しました。'),()=>{
        if(state.favoriteUndo!==ticket||state.user?.id!==ticket.account)return;
        void changeAvatarFavorite(avatarId,ticket.previous,ticket.expected,true);
      },()=>{if(state.favoriteUndo===ticket)state.favoriteUndo=null});
    }
    if(result.syncFailed)showActionToast(t('Favoriteを更新しました（再同期に失敗しました。更新で再確認してください）。'),{delay:5200});
  }catch(error){
    if(generation!==state.loadGeneration||error?.name==='AbortError')return;
    if(error?.status===401){handleSessionExpired();return}
    deferAvatarReload=Boolean(error?.apiOriginRejected || error?.apiHeadersUnavailable || error?.status===429);
    // Reconcile a failed or uncertain write once; no blind write retry.
    if(!error?.favoriteNoMutation && !error?.apiOriginRejected && !error?.apiHeadersUnavailable && error?.status!==429)try{await store.load(true)}catch{store.ready=false}
    if(generation!==state.loadGeneration||store!==avatarFavorites)return;
    closeFavoriteMenu();render({resetScroll:false});
    const message=error?.status===429 ? t('VRChatの通信制限に達しました。時間をおいて更新し、Favoriteの登録状態を確認してください。')
      : error?.apiHeadersUnavailable ? t('通信設定を準備できませんでした。拡張機能を再読み込みしてください。詳細:')+' '+(error.diagnostic || error.code || 'API_HEADERS_UNAVAILABLE')
      : error?.apiOriginRejected ? t('VRChatへの変更要求を送信できませんでした。拡張機能を再読み込みしてください。移動途中の場合は、時間をおいて更新し、公式ページで登録状態を確認してください。')
      : error?.favoriteAvatarUnavailable ? t('取得不可または再登録できないアバターのため、登録を変更せずに中止しました。Favoriteの解除のみ可能です。')
      : error?.favoriteNoMutation ? t('アバター情報を確認できませんでした。Favoriteの登録は変更していません。時間をおいて再試行してください。')
      : error?.favoriteConflict ? t('Favoriteが別の画面で変更されたため、操作を中止しました。')
      : error?.outcomeUnknown ? t('変更結果を確認できませんでした。更新してFavoriteの状態を確認してください。')
      : error?.favoriteRollbackFailed ? t('アバターFavoriteの変更に失敗し、元の登録も復元できませんでした。更新で確認してください。')
      : error?.favoriteListSetupSuggested ? t('空リストの登録に失敗しました。改善しない場合は、公式ページから各リストへ最低ひとつ以上のアバターをお気に入り登録した後、この拡張機能の更新ボタンで再取得してください。')
      : t('アバターFavoriteを変更できませんでした。登録上限やアクセス権を確認してください。');
    showActionToast(message,{error:true,delay:error?.favoriteListSetupSuggested?15000:6000});
  }finally{
    if(generation===state.loadGeneration){
      state.favoriteMutationPending=false;state.favoriteMenu.busy=false;render({resetScroll:false});restoreFavoritePosition(position);
      if(!deferAvatarReload&&state.viewMode===VIEW_MODES.AVATARS){
        void loadAvatarView().finally(()=>{if(generation===state.loadGeneration)restoreFavoritePosition(position);position.dispose();});
      }else position.dispose();
    }else position.dispose();
  }
}
function onAvatarFavoriteClick(event) {
  const button=event.target.closest('.avatar-favorite-button');
  const choice=event.target.closest('[data-avatar-favorite-group], [data-avatar-favorite-remove], [data-avatar-favorite-retry]');
  if(!button && !(choice&&elements.favoriteMenu?.contains(choice)))return false;
  event.preventDefault();event.stopPropagation();
  if(state.favoriteMutationPending||state.loading)return true;
  if(button){
    const id=button.dataset.avatarFavoriteId;
    if(state.favoriteMenu.avatarId===id&&state.favoriteMenu.anchor===button){closeFavoriteMenu({restoreFocus:true});return true}
    clearFriendPreviewTimer('open');clearFriendPreviewTimer('close');
    if(!elements.friendInstancePreview?.contains(button))hideFriendInstancePreview({immediate:true});
    void openAvatarFavoriteMenu(id,button);return true;
  }
  if(choice.hasAttribute('data-avatar-favorite-retry')){void openAvatarFavoriteMenu(choice.dataset.avatarFavoriteRetry,state.favoriteMenu.anchor);return true}
  const id=choice.dataset.avatarFavoriteId,current=avatarFavorites?.current(id)||[];
  const group=avatarFavorites?.groups.find(g=>g.key===choice.dataset.avatarFavoriteGroup);
  if(!choice.hasAttribute('data-avatar-favorite-remove')&&!group)return true;
  void changeAvatarFavorite(id,group?[{type:group.type,tags:[group.name]}]:[],current);return true;
}

function onFavoriteUiClick(event) {
  if (onAvatarFavoriteClick(event)) return;
  if (onWorldFavoriteClick(event)) return;
  const actionButton = event.target.closest('.favorite-action-button');
  if (actionButton) {
    event.preventDefault();
    event.stopPropagation();
    clearFriendPreviewTimer('open');
    clearFriendPreviewTimer('close');
    if (!elements.friendInstancePreview?.contains(actionButton)) {
      hideFriendInstancePreview({ immediate: true });
    }
    const userId = actionButton.dataset.favoriteUserId || '';
    if (!userId) return;
    if (!elements.favoriteMenu?.classList.contains('hidden') && state.favoriteMenu.userId === userId && state.favoriteMenu.anchor === actionButton) {
      closeFavoriteMenu({ restoreFocus: true });
      return;
    }
    closeFavoriteMenu();
    renderFavoriteMenu(userId, actionButton);
    return;
  }

  const menuItem = event.target.closest('.favorite-menu-item');
  if (menuItem && elements.favoriteMenu?.contains(menuItem)) {
    event.preventDefault();
    event.stopPropagation();
    const userId = menuItem.dataset.favoriteUserId || state.favoriteMenu.userId;
    if (menuItem.dataset.favoriteRemove === 'true') {
      void applyFavoriteMutation({ userId, remove: true });
    } else {
      void applyFavoriteMutation({ userId, groupName: menuItem.dataset.favoriteGroup || '' });
    }
    return;
  }

  if (!elements.favoriteMenu?.classList.contains('hidden') && !event.target.closest('#favoriteMenu')) {
    closeFavoriteMenu();
  }
}

let pendingGroupRefresh = null;

function startPendingGroupRefresh() {
  const pending = pendingGroupRefresh;
  if (!pending) return;
  const {userId, dataRepository, generation} = pending;
  if (generation !== state.loadGeneration || dataRepository.disposed) {
    pendingGroupRefresh = null;
    return;
  }
  if (state.loading || document.hidden || state.viewMode === VIEW_MODES.RECENT) return;
  // The Group tab needs its own primary list immediately. Other views first
  // finish the visible cards, not the entire preload queue or optional Owner.
  if (!(state.viewMode === VIEW_MODES.INSTANCES && state.tab === TABS.GROUPS)) {
    const bounds = elements.list.getBoundingClientRect();
    const locations = new Set([...elements.list.querySelectorAll('.card[data-location], .friend-location-item[data-location]')]
      .filter(card => {
        const rect = card.getBoundingClientRect();
        return rect.height > 0 && rect.bottom > bounds.top && rect.top < bounds.bottom;
      }).map(card => card.dataset.location));
    const unfinished = state.instances.some(entry => locations.has(entry.location)
      && entry.permission !== PERMISSIONS.PRIVATE
      && ((!entry.instanceData && !entry.instanceFetchFailed)
        || (entry.instanceData && !entry.world && !entry.worldFetchFailed)));
    if (unfinished) return;
  }
  pendingGroupRefresh = null;
  void refreshGroupDataInBackground(userId, dataRepository, generation).catch(error => {
    if (generation === state.loadGeneration && !dataRepository.disposed && error?.status === 401) handleSessionExpired();
  });
}

// Rebuild the instance entries from the current friend snapshot and the
// cached Group instance summaries, preserving details already fetched
// for surviving entries (the same merge refreshGroupDataInBackground
// applies after its own rebuild). This rebuild only runs on live paths
// (the live flush and the reconnect re-read), where no load() refreshes
// the 30-second Group summary cache; it therefore reads the last
// fetched summaries (getLastGroupInstances) instead of the strict
// fresh-only read, so a friendless Group card cannot vanish purely
// because the cache aged out — the same lifecycle the other modes get
// from every load refetching the summaries.
function rebuildInstancesFromCurrentData() {
  if (!state.user) return;
  const groupInstances = repository.getLastGroupInstances(state.user.id);
  const previous = new Map(state.instances.map(entry => [entry.location, entry]));
  const built = buildLocations(
    createFriendLocationMap(state.friends),
    groupInstances,
    locationCacheReader,
  );
  state.instances = built.map(entry => {
    const old = previous.get(entry.location);
    if (!old) return entry;
    if (old.instanceData && old.instanceDetailsLoaded !== false) mergeInstanceData(entry, old.instanceData);
    return { ...entry, world: old.world || entry.world,
      ownerUser: old.ownerUser, ownerUserLoaded: old.ownerUserLoaded,
      instanceFetchFailed: old.instanceFetchFailed, worldFetchFailed: old.worldFetchFailed,
      groupName: old.groupName || entry.groupName };
  });
}

// Live pipeline: one WebSocket per browser (Web Lock), owned by this
// page and bound to the current load generation + repository. Events
// update the current in-memory state only; nothing is logged or kept
// as history. Any failure degrades silently to the fetch-only
// behaviour (see pipeline.js). The token lives inside the client
// instance's memory and nowhere else.
let pipeline = null;
let pipelineSession = null;
// Debounced instance-detail refresher for live mode (created with the
// pipeline session, disposed with it). Instance details are otherwise
// fetched exactly once, so a friend event touching an instance is the
// only signal that its occupant snapshot went stale.
let liveInstanceRefresher = null;
// Group-name resolution for live mode. The load-time pass only runs
// when load() runs, which a healthy live session never does again, so
// Group cards born from friend events kept the グループ名取得中…
// placeholder until the next manual refresh. Live rebuilds schedule
// the same pass through a trailing scheduler (a burst of moves
// coalesces into one pass), gated per group by the retry bookkeeping
// below. Created and disposed with the pipeline session, so the other
// modes never see it.
let liveGroupNameScheduler = null;
let liveGroupNameRetryTimer = null;
// groupId -> { failures, nextRetryAt } for lookups that failed under
// live mode. Success deletes the record; failures retry with
// exponential backoff up to a bounded attempt count, then leave the
// group to a future load() pass like every other mode.
const liveGroupNameAttempts = new Map();
const LIVE_GROUP_NAME_KEY = 'group-names';
let pipelineNotificationTimer = null;
let liveFlushTimer = null;
let liveFlushPending = false;
// Friend changes applied since the last live flush, for the animator:
// userId -> { kind }. The friend rows glow from this set; the location
// glow is decided on the display side in flushLiveRender (rendered
// participant sets before/after, liveChangedLocationKeys), so no
// before/after location pair is kept here. Consumed (and cleared) by
// flushLiveRender.
const pendingLiveChanges = new Map();
const liveAnimator = createLiveAnimator({ containers: [elements.list, elements.friendList] });
// While the pipeline is degraded (another tab owns the connection, or
// contention halted it), ライブ更新 has no interval timer of its own,
// so a gentle fallback poll keeps the display moving — the "従来の
// 取得方式" SECURITY.md promises. It stops the moment the connection
// recovers or the mode is left.
let liveFallbackTimer = null;
const LIVE_FALLBACK_MS = 5 * 60000;

function stopLiveFallback() {
  if (liveFallbackTimer) { clearInterval(liveFallbackTimer); liveFallbackTimer = null; }
}

function startLiveFallback() {
  if (liveFallbackTimer) return;
  const tick = () => {
    if (document.hidden || state.loading || automaticRefreshBlocked()) return;
    void load({ reason: 'automatic' });
  };
  // One immediate catch-up refresh (the gap since the socket dropped
  // is unknown), then the slowest existing interval cadence. The
  // catch-up is skipped when a load just completed: load() restarts
  // the pipeline at its end, and a client that re-degrades at once
  // (the Web Lock is held by another dashboard tab, or contention
  // keeps killing the socket) re-enters this function with the
  // fallback timer already cleared by that load's stopPipeline().
  // An unconditional catch-up would then fire the next load in the
  // same second, spinning loads back to back for as long as the
  // degraded condition lasts — and the "auto-updating" toast each
  // load raises (delay: 0) would never be replaced for long enough
  // to disappear. Fresh data needs no catch-up; the interval below
  // still polls at the fallback cadence.
  if (!state.lastLoadedAt || Date.now() - state.lastLoadedAt >= LIVE_FALLBACK_MS) tick();
  liveFallbackTimer = setInterval(tick, LIVE_FALLBACK_MS);
}

function handlePipelineStateChange(session, next) {
  if (!pipelineSessionIsCurrent(session)) return;
  if (next === 'degraded') startLiveFallback();
  else stopLiveFallback();
  updateLoadedAtLabel();
}

function stopPipeline() {
  if (pipelineNotificationTimer) { clearTimeout(pipelineNotificationTimer); pipelineNotificationTimer = null; }
  if (liveFlushTimer) { clearTimeout(liveFlushTimer); liveFlushTimer = null; }
  liveFlushPending = false;
  pendingLiveChanges.clear();
  stopLiveFallback();
  if (liveInstanceRefresher) { liveInstanceRefresher.dispose(); liveInstanceRefresher = null; }
  if (liveGroupNameScheduler) { liveGroupNameScheduler.dispose(); liveGroupNameScheduler = null; }
  if (liveGroupNameRetryTimer) { clearTimeout(liveGroupNameRetryTimer); liveGroupNameRetryTimer = null; }
  liveGroupNameAttempts.clear();
  pipelineSession = null;
  if (pipeline) { pipeline.close(); pipeline = null; }
}

function startPipeline() {
  stopPipeline();
  if (!state.liveConnection || !state.user || CONFIG.DEBUG_MODE) return;
  const dataRepository = repository;
  const session = { generation: state.loadGeneration, dataRepository };
  const client = new PipelineClient({
    fetchToken: () => dataRepository.api.fetchAuthToken(),
    lockManager: createWebLockManager(),
    onEvent: (type, content) => handlePipelineEvent(session, type, content),
    onOpen: (reconnected) => { void refreshFriendsAfterPipelineOpen(session); },
    onStateChange: (next) => handlePipelineStateChange(session, next),
  });
  pipeline = client;
  pipelineSession = session;
  liveInstanceRefresher = createTrailingScheduler({
    run: (location) => { void refreshLiveInstanceDetails(session, location); },
    debounceMs: CONFIG.LIVE_INSTANCE_REFRESH_DEBOUNCE_MS,
    minIntervalMs: CONFIG.LIVE_INSTANCE_REFRESH_MIN_INTERVAL_MS,
    maxWaitMs: CONFIG.LIVE_INSTANCE_REFRESH_MAX_WAIT_MS,
  });
  liveGroupNameScheduler = createTrailingScheduler({
    run: () => { void runLiveGroupNamePass(session); },
    debounceMs: CONFIG.LIVE_GROUP_NAME_DEBOUNCE_MS,
    minIntervalMs: CONFIG.LIVE_GROUP_NAME_MIN_INTERVAL_MS,
    maxWaitMs: CONFIG.LIVE_GROUP_NAME_MAX_WAIT_MS,
  });
  client.connect();
}

function pipelineSessionIsCurrent(session) {
  return Boolean(pipelineSession) && session === pipelineSession
    && session.generation === state.loadGeneration
    && session.dataRepository === repository
    && !session.dataRepository.disposed;
}

function handlePipelineEvent(session, type, content) {
  if (!pipelineSessionIsCurrent(session)) return;
  if (isPipelineNotificationEvent(type)) { scheduleNotificationReload(); return; }
  // The instance the friend is leaving is only knowable before the
  // event is applied; capture it so its detail snapshot (occupant
  // list + reported count) can be refreshed too, not just the one
  // being joined.
  const parsedEvent = pipelineEventUser(content);
  const beforeRow = parsedEvent
    ? state.onlineFriends.find((friend) => friend?.id === parsedEvent.userId)
    : null;
  const beforeLocation = beforeRow ? resolveFriendLocation(beforeRow) : '';
  const result = applyPipelineFriendEvent({
    onlineFriends: state.onlineFriends,
    offlineFriendIds: Array.isArray(state.user?.offlineFriends) ? state.user.offlineFriends : [],
  }, type, content);
  if (!result.changed) return;
  touchLiveInstance(beforeLocation);
  const afterLocation = result.user ? resolveFriendLocation(result.user) : '';
  if (afterLocation !== beforeLocation) touchLiveInstance(afterLocation);
  state.onlineFriends = result.onlineFriends;
  if (state.user && Array.isArray(state.user.offlineFriends)) state.user.offlineFriends = result.offlineFriendIds;
  if (result.user && result.kind !== 'delete') {
    // Keep the profile cache in step: for a friend who just went
    // offline this is also what lets the Offline section render the
    // row without an extra fetch.
    try { session.dataRepository.cacheFriendProfiles([result.user]); } catch {}
  }
  if (result.kind === 'delete') state.offlineProfiles.delete(result.userId);
  // Animator bookkeeping: the flush only needs to know WHICH friends
  // changed (their rows glow). The location glow is decided on the
  // display side in flushLiveRender from the rendered participant
  // sets, so no before/after location pair is kept here.
  const pending = pendingLiveChanges.get(result.userId);
  if (pending) pending.kind = result.kind;
  else pendingLiveChanges.set(result.userId, { kind: result.kind });
  scheduleLiveRender();
}

// Instance details are fetched once (hydration) and never refreshed,
// so without this the occupant list and reported count on a card
// freeze at first fetch: a departed friend's icon lingers and the
// count never drops until a manual reload. A friend event touching
// the instance is the signal to refetch just that instance's details
// (forced, bypassing the 30-second instance cache), debounced and
// spaced by the trailing scheduler created with the pipeline session.
// Only locations that resolve to a real instance are eligible.
function touchLiveInstance(location) {
  if (!liveInstanceRefresher || !location) return;
  if (location === 'offline' || location === 'private') return;
  liveInstanceRefresher.request(location);
}

async function refreshLiveInstanceDetails(session, location) {
  if (!pipelineSessionIsCurrent(session)) return;
  if (state.loading || repository.disposed) return;
  const entry = getCurrentInstanceEntry(location);
  // Only refresh details hydration already loaded: the first fetch
  // (and its visibility/budget discipline for Group instances) stays
  // hydration's job, and Private entries are never fetched at all.
  if (!entry || entry.permission === PERMISSIONS.PRIVATE || !entry.instanceDetailsLoaded) return;
  const dataRepository = repository;
  const generation = state.loadGeneration;
  let data;
  try {
    data = await dataRepository.fetchInstance(location, { force: true });
  } catch (error) {
    if (!pipelineSessionIsCurrent(session) || error?.name === 'AbortError') return;
    if (error?.status === 401) { handleSessionExpired(); return; }
    // A failed refetch keeps the old details untouched (no blanking).
    diagnosticLog.record('instance-details', error, { path: '/instances/{world}/{instance}', method: 'GET' });
    return;
  }
  if (!pipelineSessionIsCurrent(session) || generation !== state.loadGeneration) return;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const currentEntry = getCurrentInstanceEntry(location);
  if (!currentEntry) return;
  mergeInstanceData(currentEntry, data);
  currentEntry.instanceFetchFailed = false;
  replaceCardInDom(currentEntry);
}

// Called after every live-triggered rebuild (the event flush and the
// reconnect re-read). Schedules the shared name-resolution pass only
// when some entry still lacks its group name; resolved names are
// preserved by the rebuilds themselves, so in the steady state this
// never even reaches the scheduler.
function scheduleLiveGroupNameResolution() {
  if (!liveGroupNameScheduler) return;
  if (!state.instances.some((entry) => entry.groupId && !entry.groupName)) return;
  liveGroupNameScheduler.request(LIVE_GROUP_NAME_KEY);
}

function liveGroupNameWorkPending() {
  return state.instances.some((entry) => {
    if (!entry.groupId || entry.groupName) return false;
    const record = liveGroupNameAttempts.get(entry.groupId);
    return !record || record.failures < CONFIG.LIVE_GROUP_NAME_MAX_ATTEMPTS;
  });
}

async function runLiveGroupNamePass(session) {
  if (!pipelineSessionIsCurrent(session)) return;
  if (state.loading || repository.disposed) return;
  if (document.hidden) {
    // Lookups wait for a visible tab, like the load-time pass; the
    // wake-up keeps the retry alive across the hidden period.
    scheduleLiveGroupNameRetry(session, CONFIG.LIVE_GROUP_NAME_RETRY_BASE_MS);
    return;
  }
  const dataRepository = repository;
  const generation = state.loadGeneration;
  const isCurrent = () => pipelineSessionIsCurrent(session) && generation === state.loadGeneration;
  const now = Date.now();
  const unresolved = new Set(
    state.instances
      .filter((entry) => entry.groupId && !entry.groupName)
      .map((entry) => entry.groupId),
  );
  // Groups resolved elsewhere meanwhile (a load() pass, an instance
  // payload) or whose cards are gone no longer need bookkeeping.
  for (const groupId of [...liveGroupNameAttempts.keys()]) {
    if (!unresolved.has(groupId)) liveGroupNameAttempts.delete(groupId);
  }
  const due = new Set([...unresolved].filter((groupId) => {
    const record = liveGroupNameAttempts.get(groupId);
    return !record || (record.failures < CONFIG.LIVE_GROUP_NAME_MAX_ATTEMPTS && record.nextRetryAt <= now);
  }));
  if (due.size) {
    await resolveMissingGroupNames(dataRepository, isCurrent, {
      onlyGroupIds: due,
      onOutcome: (groupId, resolved) => {
        if (resolved) { liveGroupNameAttempts.delete(groupId); return; }
        const record = liveGroupNameAttempts.get(groupId) || { failures: 0, nextRetryAt: 0 };
        record.failures += 1;
        record.nextRetryAt = Date.now() + Math.min(
          CONFIG.LIVE_GROUP_NAME_RETRY_BASE_MS * 2 ** (record.failures - 1),
          CONFIG.LIVE_GROUP_NAME_RETRY_MAX_MS,
        );
        liveGroupNameAttempts.set(groupId, record);
      },
    });
  }
  if (!isCurrent()) return;
  scheduleLiveGroupNameRetry(session);
}

// Wake the scheduler when the earliest backed-off group becomes due,
// so a failed lookup is retried even if no further friend event ever
// touches the card. Passes are spaced by the scheduler and per-group
// by the backoff, and attempts are capped, so this can never spin.
function scheduleLiveGroupNameRetry(session, delayOverrideMs = null) {
  if (liveGroupNameRetryTimer) { clearTimeout(liveGroupNameRetryTimer); liveGroupNameRetryTimer = null; }
  if (!pipelineSessionIsCurrent(session)) return;
  if (!liveGroupNameWorkPending()) return;
  let delay = delayOverrideMs;
  if (delay === null) {
    const now = Date.now();
    let earliest = Infinity;
    for (const [groupId, record] of liveGroupNameAttempts) {
      if (record.failures >= CONFIG.LIVE_GROUP_NAME_MAX_ATTEMPTS) continue;
      const stillUnresolved = state.instances.some((entry) => entry.groupId === groupId && !entry.groupName);
      if (stillUnresolved) earliest = Math.min(earliest, record.nextRetryAt);
    }
    if (!Number.isFinite(earliest)) return;
    delay = Math.max(0, earliest - now);
  }
  liveGroupNameRetryTimer = setTimeout(() => {
    liveGroupNameRetryTimer = null;
    if (!pipelineSessionIsCurrent(session)) return;
    liveGroupNameScheduler?.request(LIVE_GROUP_NAME_KEY);
  }, delay);
}

// Events during a burst coalesce into one rebuild + render. While the
// tab is hidden the state still updates, but the render waits for the
// tab to become visible again.
function scheduleLiveRender() {
  liveFlushPending = true;
  if (liveFlushTimer) return;
  liveFlushTimer = setTimeout(flushLiveRender, 50);
}

// The participant sets the current view actually renders, keyed by
// location: for every rendered location element, the user ids whose
// faces are on screen inside it (their profile buttons carry
// data-user-detail). Nested elements for the same location (the
// Private section and its card) merge into one set. This is the
// display-side input for the location glow (2.1.0.14): flushLiveRender
// diffs the sets from before and after its re-render, so an entry
// glows exactly when the faces it shows changed — a change filtered
// out of the current tab never reaches the screen and never glows.
function renderedLocationUserSets() {
  const sets = new Map();
  for (const root of [elements.list, elements.friendList]) {
    if (!root) continue;
    for (const el of root.querySelectorAll('[data-location]')) {
      const location = el.dataset?.location || '';
      if (!location) continue;
      let set = sets.get(location);
      if (!set) { set = new Set(); sets.set(location, set); }
      for (const button of el.querySelectorAll('[data-user-detail]')) {
        const id = button.dataset?.userDetail;
        if (id) set.add(id);
      }
    }
  }
  return sets;
}

function flushLiveRender() {
  liveFlushTimer = null;
  if (!liveFlushPending) return;
  if (document.hidden) { liveFlushTimer = setTimeout(flushLiveRender, 1000); return; }
  liveFlushPending = false;
  if (!state.user || state.loading) { pendingLiveChanges.clear(); return; }
  const changes = [...pendingLiveChanges.entries()];
  pendingLiveChanges.clear();
  const renderedBefore = renderedLocationUserSets();
  liveAnimator.capture();
  rebuildDisplayedFriends();
  rebuildInstancesFromCurrentData();
  scheduleLiveGroupNameResolution();
  render({ resetScroll: false });
  const highlightKeys = [];
  for (const [userId, change] of changes) {
    if (change.kind === 'delete') continue;
    highlightKeys.push('friend:' + userId);
  }
  for (const location of liveChangedLocationKeys(renderedBefore, renderedLocationUserSets())) {
    highlightKeys.push('location:' + location);
  }
  liveAnimator.play({ highlightKeys });
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && liveFlushPending && !liveFlushTimer) flushLiveRender();
});

// Events missed while the socket was down are never replayed, so a
// (re)connect re-reads the friend list once and rebuilds from it — the
// same snapshot the official home page works from.
async function refreshFriendsAfterPipelineOpen(session) {
  if (!pipelineSessionIsCurrent(session)) return;
  if (state.loading || !state.user) return;
  try {
    const friends = await session.dataRepository.fetchFriends();
    if (!pipelineSessionIsCurrent(session)) return;
    // A load that started while this refetch was in flight renders a
    // snapshot at least as fresh; do not overwrite it with this one.
    if (state.loading) return;
    state.onlineFriends = normalizeFriends(friends);
    state.lastLoadedAt = session.dataRepository.primaryDataUpdatedAt || Date.now();
    state.dataFromCache = Boolean(session.dataRepository.usedStaleFallback);
    rebuildDisplayedFriends();
    rebuildInstancesFromCurrentData();
    scheduleLiveGroupNameResolution();
    render({ resetScroll: false });
    updateLoadedAtLabel();
  } catch (error) {
    if (!pipelineSessionIsCurrent(session) || error?.name === 'AbortError') return;
    if (error?.status === 401) { handleSessionExpired(); return; }
    diagnosticLog.record('friends', error);
  }
}

function scheduleNotificationReload() {
  if (!state.showNotifications || !notifications || pipelineNotificationTimer) return;
  pipelineNotificationTimer = setTimeout(() => {
    pipelineNotificationTimer = null;
    if (!notifications || state.loading) return;
    void loadNotifications(true);
  }, 1500);
}

const hydrationController = new InstanceHydrationController({
  root: elements.list,
  getEntries: () => state.instances,
  getSupplementalLocations: () => {
    if (state.sidebarMode !== 'location' || !elements.friendList) return [...state.instanceRetries];
    const bounds = elements.friendList.getBoundingClientRect();
    const preload = Math.min(CONFIG.HYDRATE_PRELOAD_PX, 320);
    return [...state.instanceRetries,...[...elements.friendList.querySelectorAll('.friend-item[data-location]')]
      .filter(card => {
        const rect = card.getBoundingClientRect();
        return rect.height > 0 && rect.bottom >= bounds.top - preload && rect.top <= bounds.bottom + preload;
      }).map(card => card.dataset.location).filter(Boolean)];
  },
  needsHydration,
  hydrate: hydrateInstance,
  concurrency: CONFIG.HYDRATE_CONCURRENCY,
  preloadPx: CONFIG.HYDRATE_PRELOAD_PX,
  initialCount: CONFIG.INITIAL_HYDRATE_COUNT,
});

function render({ resetScroll = false, hydrationMode = 'normal', priorityLocation = '' } = {}) {
  floatingMemo.sync();
  void ensureIconFrames();
  updateReloadButton();
  resumeAutoRefresh();
  renderNotificationPanel();
  renderCalendarPopup();
  renderUserDetailPopup();
  hideFriendInstancePreview({ immediate: true });
  closeFavoriteMenu();
  const friendScroll = elements.friendList?.scrollTop || 0;
  const rightScroll = resetScroll ? 0 : elements.list?.scrollTop || 0;
  hydrationController.disconnect();

  updateTabButtons();
  elements.list.classList.toggle('world-view', state.viewMode === VIEW_MODES.RECENT || state.viewMode === VIEW_MODES.AVATARS);
  elements.list.classList.toggle('calendar-view', state.viewMode === VIEW_MODES.CALENDAR);
  renderFriendSidebar();

  const manifest = globalThis.chrome?.runtime?.getManifest?.();
  const appVersion = manifest?.version_name || manifest?.version || '1.6.6.3';
  const credit = `<div class="app-credit">VRChat Dashboard Addon v${escapeHtml(appVersion)} created by <a href="https://x.com/mos_vrc" target="_blank" rel="noopener noreferrer">@mos_vrc</a></div>`;
  if (state.viewMode === VIEW_MODES.RECENT) {
    patchMarkup(elements.list, `${renderRecentWorlds()}${credit}`);
  } else if (state.viewMode === VIEW_MODES.AVATARS) {
    patchMarkup(elements.list, `${renderFavoriteAvatars()}${credit}`);
  } else if (state.viewMode === VIEW_MODES.CALENDAR) {
    patchMarkup(elements.list, `${renderCalendarMonth({ view: calendarView, locale: getLocale() })}${renderCalendarBelow()}${credit}`);
  } else if (state.viewMode === VIEW_MODES.FRIENDS) {
    patchMarkup(elements.list, `${renderFriendLocationView()}${credit}`);
  } else {
    const data = getVisibleInstances();
    if (!data.length) {
      patchMarkup(elements.list, lt`<div class="empty">表示できるインスタンスはありません。</div>${credit}`);
    } else if (state.instanceDisplay === 'minimal') {
      // Tile layout: the instance cards live in their own grid wrapper
      // so the Private entry sits outside the grid tracks as a
      // full-width block row — the same structure as Simple (2.1.0.15).
      // As a grid child its width stopped at the track area and its
      // tiles wrapped in track-sized steps instead of one by one.
      const cards = data.filter((entry) => entry.permission !== PERMISSIONS.PRIVATE);
      const privates = data.filter((entry) => entry.permission === PERMISSIONS.PRIVATE);
      const grid = cards.length ? `<div class="instance-card-grid">${cards.map(renderInstanceCard).join('')}</div>` : '';
      patchMarkup(elements.list, `${grid}${privates.map(renderInstanceCard).join('')}${credit}`);
    } else {
      patchMarkup(elements.list, `${data.map(renderInstanceCard).join('')}${credit}`);
    }
  }

  elements.friendList.scrollTop = friendScroll;
  elements.list.scrollTop = rightScroll;
  updateBackToTop();
  startPendingGroupRefresh();
  if (state.viewMode === VIEW_MODES.RECENT || state.viewMode === VIEW_MODES.AVATARS) {
    // Stop unstarted instance work from the previous view. The visible left
    // location pane can still use the shared hydration queue.
    hydrationController.sync();
    return;
  }
  hydrationController.sync({
    mode: hydrationMode,
    priorityLocations: priorityLocation ? [priorityLocation] : [],
  });
}

function focusFriendInstance(friend) {
  // The click rules (inert rows, target tab) live in domain.js
  // (friendFocusTarget) so the pinned self row follows exactly the
  // same rules as a friend row; the entry lookup additionally matches
  // self against the shared Private entry by permission
  // (focusEntryMatches).
  const target = friendFocusTarget(friend, state);
  if (!target) return;
  const { tab: targetTab, location } = target;
  state.viewMode = VIEW_MODES.INSTANCES;
  state.tab = targetTab;
  applyMainSortOptions();
  persistUiPreferences();
  updateTabButtons();
  const targetEntry = filterAndSortInstances(state.instances, state, friendMap())
    .find((entry) => focusEntryMatches(entry, friend, state));

  clearInstanceHighlight();
  if (!targetEntry) {
    render({ resetScroll: false });
    showActionToast(
      targetTab === TABS.FAVORITE_PLUS
        ? t('このフレンドのインスタンスはFavorite+には表示されません')
        : t('このフレンドのインスタンスは「すべて」には表示されません'),
      { delay: 3200 },
    );
    return;
  }

  // Mark the target before rendering so the card is painted with the
  // highlight from its first frame. Bulk hydration is suppressed for this
  // focus transition; only the target instance may issue a detail request.
  state.highlight.location = location;
  state.highlight.until = Date.now() + 1000;
  render({
    resetScroll: false,
    hydrationMode: 'focus',
    priorityLocation: location,
  });

  // Deterministic positioning after the DOM is committed. Use an immediate
  // center first, then one more frame in case the browser has not completed
  // layout yet. The highlighted card itself re-centers again if its async
  // hydration replaces the DOM node.
  requestAnimationFrame(() => {
    scrollInstanceCardIntoView(location, 'auto');
    requestAnimationFrame(() => scrollInstanceCardIntoView(location, 'auto'));
  });

  scheduleHighlightClear(location);

  // Resume ordinary lazy hydration only after the one-second highlight has
  // finished, so the focus operation cannot be destabilized by a bulk burst
  // of requests. This does not refetch friends/favorites/groups.
  if (state.highlight.resumeTimer) clearTimeout(state.highlight.resumeTimer);
  state.highlight.resumeTimer = setTimeout(() => {
    state.highlight.resumeTimer = null;
    hydrationController.sync();
  }, CONFIG.FOCUS_HYDRATION_DELAY_MS);
}

let updatedAtClock=null;
function stopUpdatedAtClock(){clearInterval(updatedAtClock);updatedAtClock=null;}
function startUpdatedAtClock(){
  stopUpdatedAtClock();updateLoadedAtLabel();
  if(!document.hidden)updatedAtClock=setInterval(updateLoadedAtLabel,15000);
}
function updateLoadedAtLabel() {
  const control=elements.updatedAt;if(!control)return;
  control.disabled=!state.lastLoadedAt;
  control.setAttribute('aria-pressed',String(state.updatedTimeMode==='exact'));
  if(!state.lastLoadedAt){
    const text=t('更新: --:--:--');if(control.textContent!==text)control.textContent=text;
    control.title=t('最終更新');control.setAttribute('aria-label',text);delete control.dataset.dataState;return;
  }
  const date=new Date(state.lastLoadedAt);
  const time=[date.getHours(),date.getMinutes(),date.getSeconds()].map(v=>String(v).padStart(2,'0')).join(':');
  const full=formatActivityDateTime(date.toISOString());
  const value=state.updatedTimeMode==='exact'?time:elapsedUpdateLabel(state.lastLoadedAt,Date.now(),getLocale());
  // While the live connection is open, events keep the display
  // current without a full refetch, so an elapsed clock would read as
  // stale data. Name the mode instead; the exact refetch time stays
  // one click away (exact mode) and in the tooltip below.
  const liveOpen=state.liveConnection&&state.updatedTimeMode!=='exact'&&pipeline?.state==='open';
  const label=liveOpen?t('ライブ更新中'):t('更新: ')+value;
  const stale=state.loadFailed||state.dataFromCache;
  const text=label+(stale?' / '+t('前回の情報'):'');
  if(control.textContent!==text)control.textContent=text;
  control.dataset.dataState=stale?'previous':'current';
  const hint=t(state.updatedTimeMode==='exact'?'クリックで経過時間を表示':'クリックで更新時刻を表示');
  control.title=t('最終更新')+': '+full+' / '+hint+(stale?' / '+t('前回取得した情報を表示しています。'):'');
  control.setAttribute('aria-label',text+' / '+hint);
  elements.reloadButton.title=t('最新情報に更新')+' / '+full;
}
function updateBackToTop(){
  const button=elements.backToTop;if(!button)return;
  button.hidden=elements.list.scrollTop<Math.max(200,elements.list.clientHeight/2);
}

// The one pass that turns groupIds on instance entries into names
// (GET /groups/{id} through the repository, fanned out to every entry
// of the group). load() runs it at the end of
// refreshGroupDataInBackground; ライブ更新 runs it through the live
// scheduler further up for entries a live rebuild left unresolved.
// A group is only fetched while some entry still lacks its name —
// resolved names ride along on every rebuild — so lookups scale with
// distinct groups, never with friend moves. `onlyGroupIds` (a Set)
// restricts the pass to a subset (the live backoff gate) and
// `onOutcome(groupId, resolved)` reports each lookup for the live
// retry bookkeeping; both default to the plain load behaviour.
async function resolveMissingGroupNames(dataRepository, isCurrent, {onlyGroupIds = null, onOutcome = null} = {}) {
  const missingGroupIds = [...new Set(
    state.instances
      .filter((entry) => entry.groupId && !entry.groupName)
      .map((entry) => entry.groupId),
  )]
    .filter((groupId) => !onlyGroupIds || onlyGroupIds.has(groupId))
    .slice(0, CONFIG.MAX_GROUP_LOOKUPS);

  // Group name lookups are deliberately fire-and-update. Do not keep the
  // whole UI in a loading state while up to 100 group requests run.
  await mapWithConcurrency(
    missingGroupIds,
    async (groupId) => {
      if (!isCurrent()) return;
      const group = await dataRepository.fetchGroup(groupId);
      if (!isCurrent()) return;
      const id = group?.groupId || group?.id;
      const name = group?.name || group?.shortCode || '';
      if (!id || !name) { onOutcome?.(groupId, false); return; }

      // A single VRChat Group can have multiple active instances. The lookup
      // is deduplicated by groupId, so fan the resolved name out to every
      // matching instance instead of updating only the first card.
      const matchingEntries = state.instances.filter((candidate) => candidate.groupId === id);
      matchingEntries.forEach((entry) => {
        entry.groupName = name;
        replaceCardInDom(entry);
      });
      onOutcome?.(groupId, true);
    },
    CONFIG.GROUP_LOOKUP_CONCURRENCY,
  );
}

async function refreshGroupDataInBackground(userId, dataRepository, generation) {
  const current = () => generation === state.loadGeneration && !dataRepository.disposed;
  try {
    // This pass is deferred until the visible cards finish hydrating, so the
    // friend list from the start of load() can be far older than the group
    // instances fetched here. Joining those two snapshots left friends who
    // had just joined a Group instance unattached (the card showed the fresh
    // user count with zero friends) until the next full reload. Re-read the
    // friends back-to-back with the group instances so the join below uses
    // two snapshots taken seconds apart. A failed re-read keeps the existing
    // snapshot and continues; only a 401 aborts the pass. When hydration
    // finished quickly the load() snapshot is still only seconds old and
    // already meets that requirement, so the duplicate full re-read (one
    // request per friends page) is skipped while it is that fresh.
    if (Date.now() - (dataRepository.primaryDataUpdatedAt || 0) > CONFIG.FRIEND_CACHE_TTL_MS) {
      try {
        const friends = await dataRepository.fetchFriends();
        if (!current()) return;
        state.onlineFriends = normalizeFriends(friends);
        rebuildDisplayedFriends();
      } catch (error) {
        if (!current() || error?.name === 'AbortError') return;
        if (error?.status === 401) throw error;
        diagnosticLog.record('friends', error);
        console.warn('Could not refresh friends before group instances:', error);
      }
    }
    const groupInstances = await dataRepository.fetchGroupInstances(userId);
    if (!current()) return;
    state.groupLoadFailed = Boolean(dataRepository.groupInstancesError);
    if (state.groupLoadFailed) {diagnosticLog.record('groups',dataRepository.groupInstancesError);setStatus(readFailureMessage('groups', dataRepository.groupInstancesError), true);}
    const previous = new Map(state.instances.map(entry => [entry.location, entry]));
    state.instances = buildLocations(
      createFriendLocationMap(state.friends),
      groupInstances,
      locationCacheReader,
    );
    state.instances = state.instances.map(entry => {
      const old = previous.get(entry.location);
      if (!old) return entry;
      if (old.instanceData && old.instanceDetailsLoaded !== false) mergeInstanceData(entry, old.instanceData);
      return { ...entry, world: old.world || entry.world,
        ownerUser: old.ownerUser, ownerUserLoaded: old.ownerUserLoaded,
        instanceFetchFailed: old.instanceFetchFailed, worldFetchFailed: old.worldFetchFailed,
        groupName: old.groupName || entry.groupName };
    });
    const focusRemaining = Math.max(0, state.highlight.until - Date.now());
    if (state.highlight.location && focusRemaining > 0) {
      setTimeout(() => {
        if (current() && state.highlight.location) render();
      }, focusRemaining + 16);
    } else {
      render();
    }
    state.dataFromCache = Boolean(dataRepository.usedStaleFallback);
    updateLoadedAtLabel();

    await resolveMissingGroupNames(dataRepository, current);
  } catch (error) {
    if (!current() || error?.name === 'AbortError') return;
    if (error?.status === 401) throw error;
    state.groupLoadFailed = true;
    setStatus(readFailureMessage('groups', error), true);
    console.warn('Could not refresh group instances:', error);
  }
}

function createDebugData() {
  const count = Math.max(1, Math.floor(Number(CONFIG.DEBUG_FRIEND_COUNT) || 20));
  const favoriteCount = Math.min(count, Math.max(0, Math.floor(Number(CONFIG.DEBUG_FAVORITE_COUNT) || 2)));
  const specs = [
    { kind: 'public', count, worldNumber: 1, region: 'jp', name: `Debug Public World (${count} Friends)` },
    { kind: 'group', count, worldNumber: 2, region: 'us', name: 'Debug Group World' },
    { kind: 'private', count, worldNumber: 3, region: 'jp', name: 'Private' },
  ];
  let nextFriendNumber = 0;
  const favorites = new Set();
  const favoriteGroupMembers = [new Set(), new Set(), new Set()];
  const friends = [];
  const instances = specs.map((spec, specIndex) => {
    const worldId = `wrld_00000000-0000-0000-0000-${String(spec.worldNumber).padStart(12, '0')}`;
    const ownerNumber = nextFriendNumber + 1;
    const ownerId = `usr_00000000-0000-0000-0000-${String(ownerNumber).padStart(12, '0')}`;
    const groupId = 'grp_00000000-0000-0000-0000-000000000001';
    const instanceId = spec.kind === 'group'
      ? `debug-group-002~group(${groupId})~groupAccessType(public)~region(${spec.region})`
      : `debug-${String(spec.worldNumber).padStart(3, '0')}~region(${spec.region})`;
    const location = spec.kind === 'private' ? 'private' : `${worldId}:${instanceId}`;
    const members = Array.from({ length: spec.count }, (_, offset) => {
      const number = ++nextFriendNumber;
      const friend = {
        id: `usr_00000000-0000-0000-0000-${String(number).padStart(12, '0')}`,
        displayName: `Debug Friend ${String(number).padStart(2, '0')}`,
        username: `debug_friend_${String(number).padStart(2, '0')}`,
        status: number % 11 === 0 ? 'join me' : number % 7 === 0 ? 'busy' : 'active',
        location,
      };
      // Keep Favorite counts deterministic for layout/filter testing.
      if (offset < favoriteCount) {
        favorites.add(friend.id);
        favoriteGroupMembers[specIndex]?.add(friend.id);
      }
      friends.push(friend);
      return friend;
    });
    if (spec.kind === 'private') {
      return {
        debug: true, location, source: 'friend', friends: members,
        worldId: 'private', permission: PERMISSIONS.PRIVATE,
        permissionLabel: permissionLabel(PERMISSIONS.PRIVATE),
      };
    }
    const capacity = Math.max(80, spec.count);
    const instanceData = {
      id: instanceId, instanceId, worldId,
      ownerId: spec.kind === 'group' ? groupId : ownerId,
      photonRegion: spec.region, n_users: spec.count, capacity,
      users: members,
    };
    if (spec.kind === 'group') {
      instanceData.type = 'group';
      instanceData.groupAccessType = 'public';
      instanceData.groupName = 'Debug Group';
    }
    return {
      debug: true, location, source: 'friend', friends: members,
      worldId, instanceId, region: spec.region,
      permission: spec.kind === 'group' ? PERMISSIONS.GROUP_PUBLIC : PERMISSIONS.PUBLIC,
      permissionLabel: permissionLabel(spec.kind === 'group' ? PERMISSIONS.GROUP_PUBLIC : PERMISSIONS.PUBLIC),
      ownerId: spec.kind === 'group' ? undefined : ownerId,
      groupId: spec.kind === 'group' ? groupId : undefined,
      groupName: spec.kind === 'group' ? 'Debug Group' : '',
      groupAccessType: spec.kind === 'group' ? 'public' : undefined,
      users: spec.count, capacity, instanceData,
      world: {
        id: worldId, name: spec.name, capacity, hardCapacity: capacity,
        thumbnailImageUrl: '',
      },
    };
  });
  const favoriteGroups = ['group_0', 'group_1', 'group_2'].map((name, index) => ({
    name,
    displayName: `Favorite List ${index + 1}`,
    memberIds: favoriteGroupMembers[index],
  }));
  return { friends, favorites, favoriteGroups, instances };
}

function loadDebugData() {
  const debug = createDebugData();
  state.user = {
    id: 'usr_00000000-0000-0000-0000-999999999999',
    displayName: 'Debug Mode',
    username: 'debug_mode',
  };
  state.onlineFriends = debug.friends;
  setFriendState(debug.friends);
  state.favorites = debug.favorites;
  state.favoriteRecords = new Map();
  setFavoriteGroupState(debug.favoriteGroups);
  state.instances = debug.instances;
  initializeDemoWorldFavorites(debug.instances);
  initializeDemoAvatarFavorites();
  state.lastLoadedAt = Date.now();
  state.dataFromCache = false;
  elements.login?.classList.add('hidden');
  render();
  maybeShowUpdateNotice();
  updateLoadedAtLabel();
  setStatus(lt`DEBUG MODE: 各${Math.max(1, Math.floor(Number(CONFIG.DEBUG_FRIEND_COUNT) || 20))}人・Favorite ${CONFIG.DEBUG_FAVORITE_COUNT}人 / 3インスタンス（Public・Group・Private）`);
}

function clearInstanceRetries(){
  for(const view of state.instanceRetryViews.values())view.dispose();
  state.instanceRetryViews.clear();state.instanceRetries.clear();state.instanceRetryAttempts.clear();
}

function clearDisplayedData() {
  floatingMemo.select('');
  clearInstanceRetries();state.groupDetailAttempts.clear();
  diagnosticLog.clear();
  notificationProfileReads.clear();notificationProfileFailures.clear();
  if(notificationBulk)notificationBulk.stop=true;notificationBulk=null;
  notifications?.dispose();notifications=null;notificationReply=null;notificationMemoComposing=false;iconFrames.reset();profileEffects.reset();closeUserDetailPopup();mutualCountsCache.clear();notificationLocal.select('');notificationImageSaves.clear();setNotificationPanelOpen(false);updateNotificationBadge();
  state.recent = { account: '', rows: [], ready: false, loading: false, error: false, token: state.recent.token + 1 };
  worldFavorites = null;
  worldCatalog=new WorldCatalog(); worldView={selected:'recent',loading:false,error:false,token:worldView.token+1,editor:null};
  avatarFavorites = null;
  avatarCatalog=new AvatarCatalog(); avatarView={selected:'',loading:false,error:false,token:avatarView.token+1,editor:null};
  state.favoriteGroupEditor = null;
  state.favoriteMutationPending = false;
  actionToast.clearUndo(); state.favoriteUndo = null;
  state.offlineLoadToken += 1;
  state.offlineProfiles.clear();
  state.offlineNameLoad = { loading: false, failed: false, loaded: 0, total: 0 };
  state.collapsedFriendGroups.add('ungrouped-offline');
  renderOfflineSearchStatus();
  state.onlineFriends = [];
  state.privateCollapsed = true;
  hideFriendInstancePreview({ immediate: true });
  closeFavoriteMenu();
  clearInstanceHighlight();
  hydrationController.reset();
  disconnectSidebarHydrationObserver();
  state.instances = [];
  setFriendState([]);
  state.favorites = new Set();
  state.favoriteRecords = new Map();
  setFavoriteGroupState([]);
  state.lastLoadedAt = 0;
  state.user = null;
  elements.list.replaceChildren();
  elements.friendList.replaceChildren();
  imageController.reset(); imageFallbacks.clear();
  elements.friendCount.textContent = '0 / 0';
  elements.friendCount.title = t('表示中 / 表示対象総数');
  elements.friendCount.setAttribute('aria-label', t('表示中 0人 / 表示対象総数 0人'));
  updateLoadedAtLabel();
  updateBackToTop();
}

function handleAccountChanged() {
  stopPipeline();
  state.loadGeneration++; repository.dispose(); state.loading=false;
  clearDisplayedData(); updateReloadButton();
  setStatus(t('アカウントが変わりました。更新して最新情報を取得してください。'),true);
}

function handleSessionExpired() {
  stopPipeline();
  hideActionToast();
  diagnosticLog.clear();
  state.loadGeneration += 1;
  repository.dispose();
  state.loading = false;
  if (elements.reloadButton) elements.reloadButton.disabled = false;
  clearDisplayedData();
  elements.login?.classList.remove('hidden');
  diagnosticLog.record('friends',{status:401});
  setStatus(t('VRChatのログインセッションが無効です。VRChat公式サイトで再ログインしてください。'), true);
}

async function load({ reason = 'initial', preserveToast = false } = {}) {
  const notify = reason !== 'initial';
  if (CONFIG.DEBUG_MODE) {
    loadDebugData();
    return;
  }
  if (state.loading || state.favoriteMutationPending || state.pendingInvites.size || notificationBusy) return;
  if(reason==='automatic' && automaticRefreshBlocked())return;
  state.favoriteGroupEditor = null;
  actionToast.setUndoBusy(true);
  state.offlineLoadToken += 1;
  stopPipeline();
  repository.dispose();
  repository = new DataRepository(new VrchatApiClient(CONFIG.API_BASE,{onAccountChanged:handleAccountChanged}), uiStorage);
  const dataRepository = repository;
  const generation = ++state.loadGeneration;
  state.initialWorldPreviews.clear();
  state.groupDetailAttempts.clear();
  clearInstanceRetries();
  const current = () => generation === state.loadGeneration && !dataRepository.disposed;
  hydrationController.reset();
  state.recent.token += 1; state.recent.loading = false; worldView.token++; worldView.loading=false;
  state.loading = true;
  state.loadFailed = false;
  state.groupLoadFailed = false;
  updateReloadButton();
  if (['manual', 'cache', 'restore'].includes(reason)) scheduleAutoRefresh();
  state.dataFromCache = false;
  dataRepository.usedStaleFallback = false;
  elements.login?.classList.add('hidden');
  if (notify) {
    setStatus('');
    if (!preserveToast) showActionToast(reason === 'automatic'
      ? t('自動更新しています…') : t('情報を更新しています…'), { delay: 0 });
  } else {
    setStatus(t('VRChatログインセッションを確認中…'));
  }

  try {
    // Authentication must complete before any account-scoped cache can be used.
    const user = await dataRepository.fetchMe();
    if (!current()) return;
    if (state.user?.id && state.user.id !== user.id) clearDisplayedData();
    const previousWorlds = worldFavorites;
    state.recent.token += 1; state.recent.loading = false; worldView.token++; worldView.loading=false;
    state.user = user;
    activateStarredEvents(user.id);
    floatingMemo.sync();
    if(notifications?.account!==user.id){notifications?.dispose();notifications=new NotificationStore(dataRepository.api,user.id);}else {await notifications.inflight;if(!current())return;notifications.disposed=false;notifications.api=dataRepository.api;}
    if(notificationLocal.account!==user.id){notificationImageSaves.clear();notificationLocal.select(user.id);}
    if(iconFrames.account!==user.id)iconFrames.reset(user.id);
    worldFavorites = new WorldFavorites(dataRepository.api, user);
    worldFavorites.account = user.id;
    if (previousWorlds?.account === user.id && previousWorlds.hasVrcPlus === worldFavorites.hasVrcPlus) {
      worldFavorites.groups = previousWorlds.groups; worldFavorites.records = previousWorlds.records;
      worldFavorites.ready = previousWorlds.ready; worldFavorites.updatedAt = previousWorlds.updatedAt;
    }
    const previousAvatars = avatarFavorites;
    avatarFavorites = new AvatarFavorites(dataRepository.api, user);
    avatarFavorites.account = user.id;
    if (previousAvatars?.account === user.id) {
      avatarFavorites.groups = previousAvatars.groups; avatarFavorites.records = previousAvatars.records;
      avatarFavorites.ready = previousAvatars.ready; avatarFavorites.updatedAt = previousAvatars.updatedAt;
    }

    // Do not paint stale cached lists first. Fetch the time-sensitive primary
    // datasets first so the first interactive render reflects current data (or
    // a same-account fallback only when the live request fails).
    if (!notify) setStatus(t('フレンド情報を更新中…'));
    const [friends, favoriteState] = await Promise.all([
      dataRepository.fetchFriends(),
      dataRepository.fetchFavorites(),
    ]);

    if (!current()) return;
    state.onlineFriends = normalizeFriends(friends);
    state.offlineProfiles.clear();
    applyFavoriteState(favoriteState);
    // World Favorites are used only in World management. Keep initial
    // instance hydration ahead of those potentially large list reads.
    if (state.viewMode !== VIEW_MODES.RECENT) worldFavorites.ready = false;
    state.instances = buildLocations(
      createFriendLocationMap(state.friends),
      [],
      locationCacheReader,
    );

    state.lastLoadedAt = dataRepository.primaryDataUpdatedAt || Date.now();
    // Repository exposes whether a primary dataset had to fall back to stale
    // same-account data. Keep that information visible without blocking the UI.
    state.dataFromCache = Boolean(dataRepository.usedStaleFallback);
    state.loading = false;
    render();
    maybeShowUpdateNotice();
    if (state.viewMode === VIEW_MODES.RECENT) void loadWorldView({ force: reason !== 'initial' });
    if (state.viewMode === VIEW_MODES.AVATARS) void loadAvatarView({ force: reason !== 'initial' });
    // The calendar only fetches from its own entry points (toolbar button,
    // month navigation, refresh). When the popup reopens with the calendar
    // view restored from preferences, this dispatch is what loads the month;
    // without it the restored calendar stayed empty until the user clicked.
    if (state.viewMode === VIEW_MODES.CALENDAR) void loadCalendarMonth({ ifNeeded: true });
    void loadNotifications(reason!=='initial');
    updateLoadedAtLabel();
    setStatus('');
    if (notify) {
      const message = reason === 'automatic' ? t('フレンド情報を自動更新しました') : t('フレンド情報を更新しました');
      showActionToast(message + (state.dataFromCache ? t('（一部キャッシュ）。') : '。'), { delay: 2800 });
    }

    void loadOfflineFriendProfiles();

    // Defer secondary Group reads until the actual visible instance details
    // have settled. Render/hydration/visibility changes wake this once, without
    // a timer, and World management does not start unrelated Group traffic.
    pendingGroupRefresh = {userId: user.id, dataRepository, generation};
    startPendingGroupRefresh();
    startPipeline();
  } catch (error) {
    if (!current() || error?.name === 'AbortError') return;
    if (error?.status === 401) handleSessionExpired();
    else {
      state.loadFailed = true;
      updateLoadedAtLabel();
      const message = readFailureMessage('friends', error);
      setStatus(message, true);
      if (notify) showActionToast(message, { error: true, delay: 5600 });
      console.warn('Could not load primary data:', error);
    }
  } finally {
    if (generation === state.loadGeneration) { state.loading = false; actionToast.setUndoBusy(false); }
    updateReloadButton();
  }
}

async function mapWithConcurrency(items, worker, concurrency = 2) {
  const output = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);

  async function run() {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      try {
        output[index] = await worker(items[index], index);
      } catch {
        output[index] = null;
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, run));
  return output;
}

function onFriendListClick(event) {
  if (event.target.closest('.favorite-action-button')) return;
  const item = event.target.closest('.friend-item');
  if (!item || !elements.friendList.contains(item)) return;
  suppressSidebarFriendPreviewUntilLeave(item.dataset.friendId);
  focusFriendInstance(sidebarRowFriend(item.dataset.friendId));
}

function onFriendListKeydown(event) {
  if (event.target.closest('.favorite-action-button')) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const item = event.target.closest('.friend-item');
  if (!item) return;
  event.preventDefault();
  focusFriendInstance(sidebarRowFriend(item.dataset.friendId));
}

document.querySelectorAll('.tab').forEach((button) => {
  button.addEventListener('click', () => {
    clearInstanceHighlight();
    if (button.dataset.view === VIEW_MODES.FRIENDS) {
      setFriendView();
      return;
    }
    setActiveTab(button.dataset.filter || TABS.FAVORITE_PLUS);
  });
});

elements.sort?.addEventListener('change', () => {
  if (state.viewMode === VIEW_MODES.FRIENDS) {
    state.friendViewSort = Object.values(FRIEND_VIEW_SORTS).includes(elements.sort.value)
      ? elements.sort.value
      : FRIEND_VIEW_SORTS.NAME;
  } else {
    state.sort = Object.values(SORTS).includes(elements.sort.value)
      ? elements.sort.value
      : SORTS.FRIENDS_DESC;
  }
  persistUiPreferences();
  render();
});

document.querySelectorAll('.instance-size-button').forEach((button) => {
  button.addEventListener('click', () => {
    const size = button.dataset.instanceSize;
    if (!['small', 'medium', 'large'].includes(size) || size === state.instanceSize) return;
    state.instanceSize = size;
    applyInstanceSize();
    persistUiPreferences();
    render({ resetScroll: false });
  });
});

elements.instanceDisplay?.addEventListener('change', () => {
  state.instanceDisplay = ['minimal', 'simple', 'normal'].includes(elements.instanceDisplay.value)
    ? elements.instanceDisplay.value
    : 'normal';
  applyInstanceDisplay();
  persistUiPreferences();
  // The DOM composition depends on the format (tile wraps the cards
  // in .instance-card-grid, the other formats emit them flat), so a
  // switch must re-render immediately: with only the body dataset
  // flipped, the previous format's DOM wears the new format's CSS —
  // Simple's flat cards under the tile rules render at full list
  // width until the next live flush happens to re-render (2.1.0.16).
  render({ resetScroll: false });
});

elements.friendDisplay?.addEventListener('change', () => {
  state.friendDisplay = ['minimal', 'simple', 'normal'].includes(elements.friendDisplay.value)
    ? elements.friendDisplay.value
    : 'normal';
  applyFriendDisplay();
  persistUiPreferences();
});

document.querySelectorAll('.theme-button').forEach((button) => {
  button.addEventListener('click', () => {
    const theme = button.dataset.theme;
    if (!['light', 'sand', 'mist', 'ash', 'dark-blue', 'dark'].includes(theme) || theme === state.theme) return;
    state.theme = theme;
    applyTheme();
    persistUiPreferences();
  });
});

elements.friendSort?.addEventListener('change', () => {
  state.friendSort = ['name', 'favorite_list'].includes(elements.friendSort.value)
    ? elements.friendSort.value
    : 'name';
  persistUiPreferences();
  renderFriendSidebar();
});

elements.autoRefresh?.addEventListener('change', () => {
  if (elements.autoRefresh.value === 'live') {
    // ライブ更新 supersedes interval polling while it is selected:
    // minutes stays 0, so scheduleAutoRefresh leaves no timer behind.
    state.liveConnection = true;
    state.autoRefreshMinutes = 0;
    persistUiPreferences();
    scheduleAutoRefresh();
    startPipeline();
    updateLoadedAtLabel();
    return;
  }
  const minutes = Number(elements.autoRefresh.value);
  state.autoRefreshMinutes = [5, 10, 30].includes(minutes) ? minutes : 0;
  const wasLive = state.liveConnection;
  state.liveConnection = false;
  persistUiPreferences();
  scheduleAutoRefresh();
  // Leaving ライブ更新 closes the socket and drops the token from
  // memory immediately (PipelineClient.close).
  if (wasLive) stopPipeline();
  updateLoadedAtLabel();
});

elements.settingsMore?.addEventListener('click',()=>{
  setSettingsAdvanced(elements.settingsAdvanced.hidden);persistUiPreferences();positionSettingsPanel();
});
elements.updatedAt?.addEventListener('click',()=>{
  if(!state.lastLoadedAt)return;
  state.updatedTimeMode=state.updatedTimeMode==='relative'?'exact':'relative';persistUiPreferences();updateLoadedAtLabel();
});
elements.backToTop?.addEventListener('click',()=>{
  const reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  elements.list.scrollTo({top:0,behavior:reduce?'auto':'smooth'});
  elements.list.focus({preventScroll:true});
});
elements.list?.addEventListener('scroll',updateBackToTop,{passive:true});
window.addEventListener('resize',updateBackToTop);
elements.settingsButton?.addEventListener('click', () => {
  toggleSettingsPanel();
});

elements.sidebarToggle?.addEventListener('click', () => {
  toggleFriendSidebar();
});

document.addEventListener('click', onFavoriteUiClick, true);

// Let the original click finish before rendering removes the editor's DOM.
// This preserves the clicked control's action and focus.
document.addEventListener('click', (event) => {
  const editor = state.favoriteGroupEditor;
  if (!editor || editor.saving || event.target.closest('[data-group-editor], [data-group-edit]')) return;
  queueMicrotask(() => {
    if (state.favoriteGroupEditor === editor && !editor.saving) {
      closeFavoriteGroupEditor({ restoreFocus: false });
    }
  });
}, true);

document.addEventListener('click', (event) => {
  if (elements.settingsPanel?.classList.contains('hidden')) return;
  if (event.target.closest('.toolbar-options') || elements.settingsPanel.contains(event.target)) return;
  setSettingsPanelOpen(false);
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (!elements.favoriteMenu?.classList.contains('hidden')) {
    closeFavoriteMenu({ restoreFocus: true });
    return;
  }
  if (elements.settingsPanel?.classList.contains('hidden')) return;
  setSettingsPanelOpen(false);
  elements.settingsButton?.focus();
});

function bindSearch(input, callback) {
  let composing = false;
  input?.addEventListener('compositionstart', () => { composing = true; });
  input?.addEventListener('compositionend', () => { composing = false; resetDisplayLimits(); callback(); });
  input?.addEventListener('input', event => { if (!composing && !event.isComposing) { resetDisplayLimits(); callback(); } });
}
bindSearch(elements.friendSearch, renderFriendSidebar);
elements.showIconFrames.addEventListener('change',()=>{state.showIconFrames=elements.showIconFrames.checked;if(state.showIconFrames)iconFrames.failed=false;persistUiPreferences();render({resetScroll:false});renderNotificationPanel();if(state.friendPreview.location)renderFriendInstancePreview(getCurrentInstanceEntry(state.friendPreview.location));});
elements.showNonFriendOwners?.addEventListener('change', () => {
  state.showNonFriendOwners = elements.showNonFriendOwners.checked;
  persistUiPreferences(); render({resetScroll:false});
  if (state.friendPreview.location) renderFriendInstancePreview(getCurrentInstanceEntry(state.friendPreview.location));
});
elements.showSelfLocation?.addEventListener('change', () => {
  state.showSelfLocation = elements.showSelfLocation.checked;
  persistUiPreferences(); render({resetScroll:false}); renderFriendSidebar();
  if (state.friendPreview.location) renderFriendInstancePreview(getCurrentInstanceEntry(state.friendPreview.location));
});
elements.showFloatingMemo?.addEventListener('change',()=>{state.showFloatingMemo=elements.showFloatingMemo.checked;persistUiPreferences();floatingMemo.sync();resumeAutoRefresh();});
for (const [element, key] of [[elements.showWorldView, 'showWorldView'], [elements.showAvatarView, 'showAvatarView'], [elements.showCalendarView, 'showCalendarView'], [elements.showNotifications, 'showNotifications']]) {
  element?.addEventListener('change', () => { state[key] = element.checked; persistUiPreferences(); applyFeatureVisibility(); });
}
elements.offlineSort?.addEventListener('change', () => {
  state.offlineSort = elements.offlineSort.value;
  resetDisplayLimits(); persistUiPreferences(); render();
});
for (const root of [elements.friendList, elements.list]) {
  root?.addEventListener('click', event => {
    const button = event.target.closest('[data-load-more]');
    if (!button) return;
    const key = button.dataset.loadMore;
    const previous = state.displayLimits.get(key) || CONFIG.DISPLAY_BATCH_SIZE;
    state.displayLimits.set(key, previous + CONFIG.DISPLAY_BATCH_SIZE);
    if (key === 'sidebar') renderFriendSidebar(); else render();
    // Keep keyboard navigation at the beginning of the newly revealed batch.
    const items = key === 'sidebar' ? root.querySelectorAll('.friend-item:not([data-self-user])')
      : (root.querySelector(key === 'ungrouped-offline' ? '[data-offline-section]' : `[data-favorite-group="${key}"]`)?.querySelectorAll('.friend-location-item') || []);
    const focusTarget = items[previous]?.matches('.friend-item') ? items[previous] : items[previous]?.querySelector('a, button');
    focusTarget?.focus({ preventScroll: true });
  });
}
elements.friendFilter?.addEventListener('change', () => {
  resetDisplayLimits();
  state.requestedFriendFilter = elements.friendFilter.value || 'favorite';
  persistUiPreferences();
  renderFriendSidebar();
});
elements.showOnWebsite?.addEventListener('change', () => {
  persistUiPreferences();
  renderFriendSidebar();
  if (state.viewMode === VIEW_MODES.FRIENDS) render({ resetScroll: false });
});
elements.showOffline?.addEventListener('change', () => {
  state.offlineLoadToken += 1;
  state.offlineNameLoad.loading = false;
  if (elements.showOffline.checked) state.collapsedFriendGroups.add('ungrouped-offline');
  persistUiPreferences();
  rebuildDisplayedFriends();
  hideFriendInstancePreview({ immediate: true });
  render({ resetScroll: false });
  void loadOfflineFriendProfiles();
});
elements.clearFriendSearch?.addEventListener('click', () => {
  if (!elements.friendSearch) return;
  resetDisplayLimits();
  elements.friendSearch.value = '';
  elements.friendSearch.focus();
  renderFriendSidebar();
});
elements.friendList?.addEventListener('click', onFriendListClick);
elements.friendList?.addEventListener('mouseover', onFriendSidebarMouseOver);
elements.friendList?.addEventListener('mousemove', onFriendSidebarMouseMove, { passive: true });
elements.friendList?.addEventListener('mouseout', onFriendSidebarMouseOut);
elements.friendList?.addEventListener('mouseleave', onFriendSidebarMouseLeave);
elements.friendList?.addEventListener('scroll', () => {
  hideFriendInstancePreview({ immediate: true });
  if (state.sidebarMode === 'location') scheduleSidebarHydrationSync();
}, { passive: true });
elements.list?.addEventListener('keydown',event=>{
  const tab=event.target.closest('[data-world-tab]');if(!tab || !['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  const tabs=[...elements.list.querySelectorAll('[data-world-tab]')],i=tabs.indexOf(tab);
  const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
  event.preventDefault();tabs[next].focus();tabs[next].click();
});
elements.list?.addEventListener('click', onWorldViewClick);
elements.list?.addEventListener('click', onCalendarViewClick);
elements.list?.addEventListener('dblclick', (event) => {
  if (state.viewMode !== VIEW_MODES.CALENDAR) return;
  const day = event.target.closest('[data-calendar-day]');
  if (!day) return;
  openPersonalEditor({
    dateKey: day.dataset.calendarDay,
    anchor: { x: event.clientX || 0, y: event.clientY || 0 },
  });
});
elements.friendInstancePreview?.addEventListener('click', onWorldViewClick);
elements.list?.addEventListener('click', onAvatarViewClick);
elements.list?.addEventListener('submit', event=>{void saveWorldListName(event)});
elements.list?.addEventListener('submit', event=>{void saveAvatarListName(event)});
elements.list?.addEventListener('input', event=>{if(event.target.matches('.world-list-name') && worldView.editor && !worldView.editor.saving && event.target.closest('[data-world-list-editor]')){worldView.editor.draft=event.target.value;event.target.closest('form').querySelector('.world-name-count').textContent=`${event.target.value.length} / 20`;}});
elements.list?.addEventListener('input', event=>{if(event.target.matches('.world-list-name') && avatarView.editor && !avatarView.editor.saving && event.target.closest('[data-avatar-list-editor]')){avatarView.editor.draft=event.target.value;event.target.closest('form').querySelector('.world-name-count').textContent=`${event.target.value.length} / 20`;}});
elements.list?.addEventListener('keydown',event=>{if(event.target.closest('[data-world-list-editor]')){if(event.key==='Escape'&&!event.isComposing&&!worldView.editor?.saving){event.preventDefault();worldView.editor=null;render();}if(event.key==='Enter'&&event.isComposing)event.preventDefault();}});
elements.list?.addEventListener('keydown',event=>{if(event.target.closest('[data-avatar-list-editor]')){if(event.key==='Escape'&&!event.isComposing&&!avatarView.editor?.saving){event.preventDefault();avatarView.editor=null;render();}if(event.key==='Enter'&&event.isComposing)event.preventDefault();}});
document.addEventListener('click',event=>{const editor=worldView.editor;if(!editor||editor.saving||event.target.closest('[data-world-list-editor],[data-world-edit]'))return;queueMicrotask(()=>{if(editor===worldView.editor){worldView.editor=null;render()}})},true);
document.addEventListener('click',event=>{const editor=avatarView.editor;if(!editor||editor.saving||event.target.closest('[data-avatar-list-editor],[data-avatar-edit]'))return;queueMicrotask(()=>{if(editor===avatarView.editor){avatarView.editor=null;render()}})},true);
elements.list?.addEventListener('click', onFriendViewControlClick);
elements.list?.addEventListener('submit', event => { void saveFavoriteGroupName(event); });
elements.list?.addEventListener('input', event => {
  if (!event.target.matches('.favorite-group-name-input') || !state.favoriteGroupEditor || state.favoriteGroupEditor.saving) return;
  state.favoriteGroupEditor.draft = event.target.value;
  const form = event.target.closest('[data-group-editor]');
  form.querySelector('.favorite-group-name-count').textContent = `${event.target.value.length} / ${CONFIG.FAVORITE_GROUP_NAME_MAX_LENGTH}`;
  if (!state.favoriteGroupEditor.outcomeUnknown) {
    state.favoriteGroupEditor.error = ''; form.querySelector('.favorite-group-editor-error').hidden = true;
  }
});
elements.list?.addEventListener('keydown', event => {
  if (!event.target.closest('[data-group-editor]')) return;
  if (event.key === 'Escape' && !event.isComposing && !state.favoriteGroupEditor?.saving) {
    event.preventDefault(); event.stopPropagation(); closeFavoriteGroupEditor();
  }
  if (event.key === 'Enter' && event.isComposing) event.preventDefault();
});
elements.list?.addEventListener('click', requestInstanceRetry, true);
elements.list?.addEventListener('click', onInviteMeClick);
elements.list?.addEventListener('mouseover', onFriendLocationMouseOver);
elements.list?.addEventListener('mousemove', onFriendLocationMouseMove, { passive: true });
elements.list?.addEventListener('mouseout', onFriendLocationMouseOut);
elements.list?.addEventListener('scroll', () => hideFriendInstancePreview({ immediate: true }), { passive: true });
elements.friendInstancePreview?.addEventListener('mouseenter', () => clearFriendPreviewTimer('close'));
elements.friendInstancePreview?.addEventListener('mouseleave', () => hideFriendInstancePreview());
elements.friendInstancePreview?.addEventListener('click', onInviteMeClick);
elements.favoriteMenu?.addEventListener('mouseenter', onFavoriteMenuMouseEnter);
elements.favoriteMenu?.addEventListener('mouseleave', onFavoriteMenuMouseLeave);
window.addEventListener('resize', () => {
  hideFriendInstancePreview({ immediate: true });
  closeFavoriteMenu();
});
elements.friendList?.addEventListener('keydown', onFriendListKeydown);
elements.loginButton?.addEventListener('click', () => {
  window.open(CONFIG.LOGIN_URL, '_blank', 'noopener,noreferrer');
});

elements.copyDiagnosticButton?.addEventListener('click',copyDiagnostics);
elements.copyStatusDiagnostic?.addEventListener('click',copyDiagnostics);
elements.recentButton?.addEventListener('click', setRecentView);
elements.avatarsButton?.addEventListener('click', setAvatarView);
elements.calendarButton?.addEventListener('click', setCalendarView);
elements.calendarPopup?.addEventListener('click', (event) => {
  const star = event.target.closest('[data-calendar-star]');
  if (star) { void toggleStarredEvent(star.dataset.calendarStar); return; }
  if (event.target.closest('[data-calendar-popup-close]')) { closeCalendarEventPopup(); return; }
  if (event.target.closest('[data-personal-save]')) { savePersonalEditor(); return; }
  if (event.target.closest('[data-personal-delete]')) deletePersonalEditorEntry();
});
// Segmented time entry for the personal editor (see
// wirePersonalEditorTimeSegments in calendar-view.js).
wirePersonalEditorTimeSegments(elements.calendarPopup);
document.addEventListener('click', (event) => {
  if (!calendarView.selectedEventId && !calendarView.editor) return;
  if (event.target.closest('#calendarPopup') || event.target.closest('[data-calendar-event]') || event.target.closest('[data-calendar-personal]')) return;
  closeCalendarEventPopup();
});

elements.list?.addEventListener('click', onUserDetailTriggerClick);
elements.friendInstancePreview?.addEventListener('click', onUserDetailTriggerClick);
elements.userDetailPopup?.addEventListener('click', onUserDetailPopupClick);
elements.updateNotice?.addEventListener('click', event => { if (event.target.closest('[data-update-notice-close]')) closeUpdateNotice(); });
elements.userDetailPopup?.addEventListener('input', (event) => {
  if (!event.target.matches('[data-user-note-input]') || !userDetailState) return;
  userDetailState.noteDraft = event.target.value;
  const count = elements.userDetailPopup.querySelector('.user-detail-note-count');
  if (count) count.textContent = `${event.target.value.length} / ${CONFIG.USER_NOTE_MAX_LENGTH}`;
});
elements.userDetailPopup?.addEventListener('compositionstart', (event) => {
  if (event.target.matches('[data-user-note-input]')) userDetailNoteComposing = true;
});
elements.userDetailPopup?.addEventListener('compositionend', (event) => {
  if (!event.target.matches('[data-user-note-input]')) return;
  userDetailNoteComposing = false;
  if (userDetailState) userDetailState.noteDraft = event.target.value;
});
// Badge artwork is a plain <img> (no image pool, no permission), so a
// failed load is handled here: swap the image for the text chip that
// carries the same badge name. Error events do not bubble, hence the
// capture phase — the same pattern as the avatar fallback in
// images.js.
elements.userDetailPopup?.addEventListener('error', (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.classList.contains('user-detail-badge')) return;
  const chip = document.createElement('span');
  chip.className = 'user-detail-badge-name';
  chip.textContent = image.alt || '';
  image.replaceWith(chip);
}, true);
document.addEventListener('click', (event) => {
  if (!userDetailState) return;
  // composedPath, not closest: a click inside the popup can re-render
  // it mid-dispatch (e.g. opening the note editor), detaching the
  // clicked node before this handler runs. The dispatch-time path
  // still shows where the click actually started (the notification
  // panel's outside-click handler works the same way).
  const path = event.composedPath();
  if (path.includes(elements.userDetailPopup)) return;
  if (path.some(node => node instanceof Element && node.hasAttribute('data-user-detail'))) return;
  closeUserDetailPopup();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && userDetailState && !event.isComposing) {
    event.preventDefault(); event.stopImmediatePropagation(); closeUserDetailPopup();
  }
}, true);
elements.showIconFrames.addEventListener('change', () => {
  if (!userDetailState) return;
  if (state.showIconFrames) void ensureProfileEffects();
  renderUserDetailPopup();
});

elements.notificationsButton?.addEventListener('click',()=>setNotificationPanelOpen(elements.notificationPanel.classList.contains('hidden')));
elements.notificationPanel.addEventListener('click',onNotificationClick);
elements.notificationPanel.addEventListener('scroll',scheduleNotificationProfiles,{passive:true,capture:true});
elements.notificationPanel.addEventListener('input',saveNotificationMemo);
elements.notificationPanel.addEventListener('compositionstart',event=>{if(event.target.matches('[data-notification-memo]'))notificationMemoComposing=true;});
elements.notificationPanel.addEventListener('compositionend',event=>{if(event.target.matches('[data-notification-memo]'))notificationMemoComposing=false;saveNotificationMemo(event);});
elements.notificationPanel.addEventListener('focusout',event=>{if(event.target.matches('[data-notification-memo]'))queueMicrotask(resumeAutoRefresh);});
elements.notificationPanel.addEventListener('input',event=>{
  if(!event.target.matches('[data-notification-text]')||!notificationReply)return;
  notificationReply.text=event.target.value;
  const panel=event.target.closest('.notification-reply');panel.querySelector('[data-notification-length]').textContent=`${event.target.value.length} / ${REPLY_MAX_LENGTH}`;
  panel.querySelector('[data-notification-action="reply"]').disabled=notificationBusy||!event.target.value.trim();
  const choice=replySlot(notificationReply.rows,event.target.value);panel.querySelector('.notification-reply-note').textContent=t(choice?.update?'入力文をVRChatの返信文枠へ保存して送信します。変更後は約1時間再変更できません。':'返信は最大64文字です。変更可能な返信文枠が必要です。');
});

function updateReloadButton() {
  const loading=Boolean(state.loading || worldView.loading || avatarView.loading || state.recent.loading || (state.viewMode===VIEW_MODES.RECENT&&worldFavorites?.inflight) || (state.viewMode===VIEW_MODES.AVATARS&&avatarFavorites?.inflight));
  elements.reloadButton?.setAttribute('aria-busy',String(loading));
  if (elements.reloadButton) elements.reloadButton.disabled = Boolean(state.loading || worldView.loading || avatarView.loading || state.recent.loading || notificationBusy);
}

async function refreshCurrentView() {
  if (state.loading || worldView.loading || avatarView.loading || state.recent.loading) return;
  if (state.favoriteMutationPending || state.pendingInvites.size || notificationBusy) {
    showActionToast(t('操作の完了後に更新してください。'));
    return;
  }
  if(notificationReply || (state.favoriteGroupEditor&&!state.favoriteGroupEditor.outcomeUnknown) || (worldView.editor&&!worldView.editor.unknown) || (avatarView.editor&&!avatarView.editor.unknown)){showActionToast(t('編集を終了してから更新してください。'));return;}
  const needsPrimaryRetry = !state.user || state.loadFailed || state.groupLoadFailed
    || (elements.showOffline?.checked && state.offlineNameLoad.failed);
  if (!needsPrimaryRetry && state.viewMode === VIEW_MODES.RECENT) { worldView.editor=null; await loadWorldView({ force: true }); return; }
  if (!needsPrimaryRetry && state.viewMode === VIEW_MODES.AVATARS) { avatarView.editor=null; await loadAvatarView({ force: true }); return; }
  if (!needsPrimaryRetry && state.viewMode === VIEW_MODES.CALENDAR) { await loadCalendarMonth(); return; }
  await load({ reason: 'manual' });
}
elements.reloadButton?.addEventListener('click', refreshCurrentView);
elements.clearCacheButton?.addEventListener('click', async () => {
  if (state.favoriteMutationPending || state.pendingInvites.size || notificationBusy) {
    showActionToast(t('操作の完了後にキャッシュを削除してください。'));
    return;
  }
  state.loadGeneration += 1;
  repository.dispose();
  state.loading = false;
  clearDisplayedData();
  imageController.reset();
  const cleared = uiStorage.clearDataCaches();
  const imagesCleared = await imagePool.persistent.clear();
  // Notify other open Viewer tabs before rebuilding this tab's caches.
  uiStorage.set('vrc_viewer_cache_clear_event', { at: Date.now(), nonce: Math.random() });
  setSettingsPanelOpen(false);
  showActionToast(cleared && imagesCleared ? t('キャッシュを削除しました。最新情報を取得します。') : t('一部のキャッシュを削除できませんでした。'), { error: !cleared || !imagesCleared });
  await load({ reason: 'cache', preserveToast: true });
});
window.addEventListener('storage', event => {
  if(event.key&&event.key===CONFIG.UI_PREFERENCES_KEY){noteExternalUiPreferences();return;}
  if(event.key&&event.key===notificationLocal.memoKey){notificationLocal.reloadMemo();updateNotificationBadge();renderNotificationPanel();return;}
  if(event.key&&(event.key===notificationLocal.key||event.key===notificationLocal.key+':image-event')){notificationLocal.reload();updateNotificationBadge();renderNotificationPanel();return;}
  if (event.key !== 'vrc_viewer_cache_clear_event') return;
  hideActionToast();
  state.loadGeneration += 1;
  // Cancel pending saves before disposing; do not resurrect cleared records.
  uiStorage.objectCaches.forEach(cache => cache.clearMemory());
  repository.dispose();
  state.loading = false;
  clearDisplayedData();
  if (elements.reloadButton) elements.reloadButton.disabled = false;
  setStatus('');
  showActionToast(t('別の画面でキャッシュが削除されました。「更新」で最新情報を取得してください。'), { delay: 8000 });
});
window.addEventListener('pagehide', () => {
  stopUpdatedAtClock();
  if(notificationBulk)notificationBulk.stop=true;
  notificationBusy=false;notificationReply=null;
  elements.notificationPanel.classList.add('hidden');elements.notificationsButton.setAttribute('aria-expanded','false');elements.notificationsButton.classList.remove('active');
  notifications?.dispose();
  // Invalidate hydration callbacks before aborting their requests. A closing
  // document may still be visible while its abort reactions run.
  hydrationController.stop();
  disconnectSidebarHydrationObserver();
  uiStorage.flush();
  state.loadGeneration += 1;
  repository.dispose();
  imagePool.clear();
  clearAutoRefreshTimer();
  state.loading = false;
  state.favoriteMutationPending = false;
  state.pendingInvites.clear();
  closeFavoriteMenu();
  state.recent.token += 1; state.recent.loading = false;
  worldView.token++; worldView.loading = false;
  avatarView.token++; avatarView.loading = false;
});
window.addEventListener('pageshow', event => { startUpdatedAtClock(); if (event.persisted) { imageController.reset(); void load({ reason: 'restore' }); } });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopUpdatedAtClock();
    clearAutoRefreshTimer();
    state.offlineLoadToken += 1;
    state.offlineNameLoad.loading = false;
    renderOfflineSearchStatus();
    uiStorage.flush();
    hydrationController.pause();
    disconnectSidebarHydrationObserver();
    hideFriendInstancePreview({ immediate: true });
  } else {
    startUpdatedAtClock();
    scheduleAutoRefresh({ preserveDue: true });
    if (!state.loading && !repository.disposed) {
      hydrationController.sync();
      syncSidebarHydration();
      startPendingGroupRefresh();
      void loadOfflineFriendProfiles();
    }
  }
});

// Keep the fixed settings dialog outside backdrop-filter containing blocks.
document.body.append(elements.settingsPanel,elements.notificationPanel,elements.updateNotice);
captureStaticLabels();
new ToolbarLayout(document.querySelector('.toolbar'), { onLayout: ()=>{positionSettingsPanel();positionNotificationPanel();} });
document.getElementById('language').addEventListener('change', event => {
  setLocale(event.target.value);
  persistUiPreferences();
  applyMainSortOptions();
  applySidebarMode();
  renderOfflineSearchStatus();
  updateLoadedAtLabel();
  setSettingsAdvanced(!elements.settingsAdvanced.hidden);
  renderFriendFilterOptions();
  if (state.favoriteGroupEditor?.error) state.favoriteGroupEditor.error = relocalize(state.favoriteGroupEditor.error);
  setStatus(relocalize(elements.status.textContent), elements.status.classList.contains('error'));
  actionToast.message = relocalize(actionToast.message);
  if (actionToast.undo) actionToast.undo.message = relocalize(actionToast.undo.message);
  actionToast.render();
  render({ resetScroll: false });
  renderUpdateNoticePanel();
  positionSettingsPanel();
});
restoreUiPreferences();
applyFeatureVisibility();
loadPersonalEvents();
updateCalendarTodayDot();
loadStarredEvents();
updateCalendarStarMark();
persistUiPreferences();
applyMainSortOptions();
updateTabButtons();
scheduleAutoRefresh();
startUpdatedAtClock();
maybeShowUpdateNotice();
void load();
