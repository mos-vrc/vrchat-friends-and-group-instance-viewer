import { assertAccount } from './account-session.js';
import { diagnosticLog } from './diagnostics.js';
import { t } from './i18n.js';
import { abortError, combineSignals, waitUntil, waitForVisible } from './request-policy.js';
import { CONFIG } from './config.js';
import { ObjectCache, ValueCache, accountCacheKey } from './storage.js';
import { selfUserWithPresenceLocation, slimWorld } from './domain.js';
import { fetchUsingVrchatSession } from './session.js';

export class ApiError extends Error {
  constructor(status, message = `VRChat API ${status}`) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export class VrchatApiClient {
  constructor(baseUrl = CONFIG.API_BASE, {onAccountChanged = () => {}} = {}) {
    this.expectedAccount = null; this.onAccountChanged = onAccountChanged;
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.controller = new AbortController();
    this.reads = new Map();
  }

  abort() { this.controller.abort(); this.reads.clear(); }

  async fetchJson(path, options = {}) {
    if (this.controller.signal.aborted) throw abortError();
    // Callers pass API-relative paths only; the base URL is fixed here and
    // the transport re-validates the final URL, so an absolute URL at this
    // entry point is always a programming error.
    if (typeof path !== 'string' || /^https?:\/\//i.test(path)) {
      const error = new Error('Invalid API path');
      error.code = 'INVALID_URL';
      throw error;
    }
    const method = (options.method || 'GET').toUpperCase();
    if (method !== 'GET' || options.signal) {
      // Never share mutations, or let their verification join a pre-write GET.
      // A caller-owned signal also opts out of sharing: aborting one consumer
      // must not cancel a request another consumer is waiting on.
      this.reads.clear();
      try { return await this.fetchJsonUnshared(path, options); }
      finally { this.reads.clear(); }
    }
    const url = `${this.baseUrl}${path}`;
    const key = JSON.stringify([url, Object.entries(options.headers || {}).sort()]);
    let task = this.reads.get(key);
    if (!task) {
      task = this.fetchJsonUnshared(path, options).finally(() => {
        if (this.reads.get(key) === task) this.reads.delete(key);
      });
      this.reads.set(key, task);
    }
    const result = await task;
    // Each consumer owns its JSON. Keep only the pending request, never a
    // completed response or a cache shared between accounts/documents.
    return result === null ? null : JSON.parse(JSON.stringify(result));
  }

  async fetchJsonUnshared(path, options = {}) {
    try { return await this.fetchJsonRequest(path, options); }
    catch (error) { diagnosticLog.record('api', error, {path, method: (options.method || 'GET').toUpperCase()}); throw error; }
  }

  async fetchJsonRequest(path, options = {}) {
    const url = `${this.baseUrl}${path}`;
    const method = (options.method || 'GET').toUpperCase();
    // Honor a caller-owned signal (e.g. NotificationStore.dispose) alongside
    // the client-wide abort.
    const signal = options.signal
      ? combineSignals([this.controller.signal, options.signal])
      : this.controller.signal;
    let attempt = 0;
    let transportRetry = false;
    let deferredSince = 0;
    while (true) {
      if (signal.aborted) throw abortError();
      if (method === 'GET') await waitForVisible(signal);
      else if (this.expectedAccount) await this.verifyAccount();
      let response;
      try { response = await fetchUsingVrchatSession(url, {
        method, headers: options.headers,
        body: typeof options.body === 'string' ? options.body : undefined,
        signal,
      }); } catch (error) {
        if (signal.aborted) throw abortError();
        if (method === 'GET' && !transportRetry && ['RUNTIME_ERROR', 'RUNTIME_TIMEOUT'].includes(error?.code)) {
          transportRetry = true;
          await waitUntil(Date.now() + 1000, signal);
          continue;
        }
        error.outcomeUnknown = method !== 'GET' && error?.code !== 'INVALID_URL';
        throw error;
      }
      if (signal.aborted) throw abortError();
      if (response.deferred) {
        // Deferrals do not consume retry attempts, so bound the total wait:
        // a long cooldown set by another tab must not park this request
        // forever. Failing here lets callers fall back or report as usual.
        if (!deferredSince) deferredSince = Date.now();
        if (Date.now() - deferredSince >= CONFIG.API_DEFERRED_MAX_WAIT_MS) {
          const error = new ApiError(0, 'VRChat API request deferred too long');
          error.code = 'DEFERRED_TIMEOUT';
          error.outcomeUnknown = method !== 'GET';
          throw error;
        }
        await waitUntil(Math.max(Date.now() + 25, response.retryAt), signal);
        continue;
      }
      if (method === 'GET' && !transportRetry && response.status === 0
        && ['TIMEOUT', 'NETWORK_ERROR', 'READ_CANCELLED'].includes(response.code)) {
        transportRetry = true;
        await waitUntil(Date.now() + 1000, signal);
        continue;
      }
      if (response.ok) {
        if (response.status === 204 || !response.text.trim()) return null;
        try { return JSON.parse(response.text); }
        catch {
          const error = new ApiError(response.status, 'VRChat API returned invalid JSON');
          error.outcomeUnknown = method !== 'GET';
          throw error;
        }
      }
      // Retry rejected writes only for 429. Never replay an uncertain write.
      const canRetry = response.status === 429 || (method === 'GET' && response.status >= 500);
      if (canRetry && attempt < CONFIG.API_MAX_RETRIES) {
        const fallback = Date.now() + 1000 * (2 ** attempt);
        attempt += 1;
        await waitUntil(Math.max(fallback, response.retryAt), signal);
        continue;
      }
      const error = new ApiError(response.status, response.code === 'TIMEOUT'
        ? t('通信がタイムアウトしました。時間をおいて再試行してください。')
        : `VRChat API ${response.status}`);
      let rejection = '';
      try { rejection = JSON.parse(response.text)?.error?.message || ''; } catch {}
      error.apiMessage = String(rejection).slice(0,300);
      error.apiOriginRejected = response.status === 403 && /^Origin .+ not acceptable$/i.test(rejection.trim());
      error.apiHeadersUnavailable = response.code === 'API_HEADERS_UNAVAILABLE';
      error.code = response.code;
      error.diagnostic = response.diagnostic || "";
      error.outcomeUnknown = method !== 'GET' && !error.apiHeadersUnavailable && (response.outcomeUnknown || response.status === 0 || response.status >= 500);
      throw error;
    }
  }

  async verifyAccount(expected = this.expectedAccount) {
    try { return assertAccount(await this.fetchMe(), expected); }
    catch (error) { if (error.code === 'ACCOUNT_CHANGED') this.onAccountChanged(error); throw error; }
  }

  fetchMe() {
    return this.fetchJson('/auth/user');
  }

  // GET /auth answers the current session's auth token to the session
  // holder only. The value is the pipeline connection credential: the
  // caller (pipeline.js) keeps it in a page-memory variable, uses it
  // solely to open the WebSocket, and never stores or logs it. This
  // method returns the bare string so the token never rides along in a
  // retained response object.
  async fetchAuthToken() {
    const data = await this.fetchJson('/auth');
    const token = data?.token;
    if (typeof token !== 'string' || !token) throw new ApiError(200, 'VRChat API did not return an auth token');
    return token;
  }

  fetchFriendsPage(offset, offline = false) {
    return this.fetchJson(`/auth/user/friends?n=${CONFIG.API_PAGE_SIZE}&offset=${offset}&offline=${offline ? 'true' : 'false'}${offline ? '' : '&v=2'}`);
  }

  // Reject partial results: callers may retain a same-account cache, while
  // Favorite writes must only use a complete, validated live snapshot.
  async fetchListPages(fetchPage, limit, validRow, keyFor, onProgress = null) {
    const result = [], seen = new Set();
    let offset = 0;
    for (let pageNumber = 0; pageNumber <= limit; pageNumber += 1) {
      if (this.controller.signal.aborted) throw abortError();
      const rows = await fetchPage(offset);
      if (!Array.isArray(rows) || rows.some(row => !validRow(row))) {
        throw new ApiError(200, t('一覧APIの応答形式が不正です。'));
      }
      if (!rows.length) return result;
      let added = 0;
      for (const row of rows) {
        const key = keyFor(row);
        if (!seen.has(key)) { seen.add(key); result.push(row); added += 1; }
      }
      if (!added) throw new ApiError(200, t('一覧APIが同じページを繰り返したため取得を停止しました。'));
      if (result.length > limit) throw new ApiError(200, t('一覧取得の安全上限に達しました。'));
      if (onProgress) onProgress([...result]);
      offset += rows.length;
    }
    throw new ApiError(200, t('一覧取得のページ上限に達しました。'));
  }

  async fetchFriends() {
    return this.fetchListPages(offset => this.fetchFriendsPage(offset), CONFIG.MAX_FRIENDS,
      row => row && typeof row.id === 'string' && row.id.startsWith('usr_')
        && typeof row.displayName === 'string' && Boolean(row.displayName.trim()), row => row.id);
  }

  async fetchFavorites() {
    const favorites = await this.fetchListPages(
      offset => this.fetchJson(`/favorites?type=friend&n=${CONFIG.API_PAGE_SIZE}&offset=${offset}`),
      CONFIG.MAX_FAVORITES,
      row => row && typeof row.id === 'string' && row.id.startsWith('fvrt_')
        && typeof row.favoriteId === 'string' && row.favoriteId.startsWith('usr_')
        && Array.isArray(row.tags) && row.tags.every(tag => typeof tag === 'string'), row => row.id);

    const byFavoriteId = new Map();
    for (const item of favorites) {
      const favoriteId = item?.favoriteId;
      if (!favoriteId) continue;
      const current = byFavoriteId.get(favoriteId) || { favoriteId, tags: [], recordIds: [] };
      const tags = Array.isArray(item?.tags) ? item.tags.filter((tag) => typeof tag === 'string') : [];
      const recordId = typeof item?.id === 'string' && item.id.startsWith('fvrt_') ? item.id : '';
      current.tags = [...new Set([...current.tags, ...tags])];
      if (recordId) current.recordIds = [...new Set([...current.recordIds, recordId])];
      byFavoriteId.set(favoriteId, current);
    }
    return [...byFavoriteId.values()].slice(0, CONFIG.MAX_FAVORITES);
  }

  fetchFavoriteGroups() {
    return this.fetchJson('/favorite/groups?type=friend&n=100&offset=0');
  }

  renameFriendFavoriteGroup(userId, groupName, displayName) {
    if (!/^usr_[A-Za-z0-9_-]+$/.test(userId) || !FRIEND_FAVORITE_GROUP_SLOTS.includes(groupName)) throw new Error('Invalid Favorite List.');
    if (typeof displayName !== 'string' || !displayName.trim() || displayName.trim().length > CONFIG.FAVORITE_GROUP_NAME_MAX_LENGTH || /[\r\n\u0000]/.test(displayName)) throw new Error('Invalid Favorite List name.');
    return this.fetchJson(`/favorite/group/friend/${groupName}/${encodeURIComponent(userId)}`, {
      method: 'PUT', body: JSON.stringify({ displayName: displayName.trim() }),
    });
  }

  addFriendFavorite(userId, tags) {
    if (typeof userId !== 'string' || !userId.startsWith('usr_')) throw new Error('Invalid friend user ID.');
    const normalizedTags = [...new Set((Array.isArray(tags) ? tags : []).filter((tag) => FRIEND_FAVORITE_GROUP_SLOTS.includes(tag)))];
    if (!normalizedTags.length) throw new Error('A Favorite List is required.');
    return this.fetchJson('/favorites', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'friend', favoriteId: userId, tags: normalizedTags }),
    });
  }

  removeFavoriteRecord(favoriteRecordId) {
    if (typeof favoriteRecordId !== 'string' || !favoriteRecordId.startsWith('fvrt_')) {
      throw new Error('Invalid Favorite record ID.');
    }
    return this.fetchJson(`/favorites/${encodeURIComponent(favoriteRecordId)}`, { method: 'DELETE' });
  }

  fetchGroupInstances(userId) {
    return this.fetchJson(`/users/${encodeURIComponent(userId)}/instances/groups`);
  }

  inviteMyselfTo(location) {
    const encodedPath = encodeInstancePath(location);
    return this.fetchJson(`/invite/myself/to/${encodedPath}`, { method: 'POST' });
  }

  fetchGroup(groupId) {
    return this.fetchJson(`/groups/${encodeURIComponent(groupId)}`);
  }

  // The official "Add to Calendar" toggle. One endpoint both ways; the
  // response carries the pre-update userInterest, so callers must apply
  // the state they asked for instead of reading it back (verified live
  // 2026-11-17 against the official event page).
  setCalendarEventFollowing(ownerId, eventId, isFollowing) {
    if (typeof ownerId !== 'string' || !/^grp_[A-Za-z0-9_-]+$/.test(ownerId)
      || typeof eventId !== 'string' || !/^cal_[A-Za-z0-9_-]+$/.test(eventId)) {
      throw new Error('Invalid calendar event.');
    }
    return this.fetchJson(`/calendar/${encodeURIComponent(ownerId)}/${encodeURIComponent(eventId)}/follow`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isFollowing: Boolean(isFollowing) }),
    });
  }

  fetchInstance(location) {
    const encodedPath = encodeInstancePath(location);
    return this.fetchJson(`/instances/${encodedPath}`);
  }

  fetchWorld(worldId) {
    return this.fetchJson(`/worlds/${encodeURIComponent(worldId)}`);
  }

  fetchAvatar(avatarId) {
    return this.fetchJson(`/avatars/${encodeURIComponent(avatarId)}`);
  }

  fetchUser(userId) {
    return this.fetchJson(`/users/${encodeURIComponent(userId)}`);
  }

  // Public profile payload for the user-detail hover: bio, bioLinks,
  // badges, languages, representedGroup, trustTags, profileEffect.
  fetchUserProfile(userId) {
    return this.fetchJson(`/profile/${encodeURIComponent(userId)}`);
  }

  // Private profile payload: note, status and activity. Friends get the
  // full shape; non-friends may be rejected or restricted by the API.
  fetchUserProfilePrivate(userId) {
    return this.fetchJson(`/profile/${encodeURIComponent(userId)}/private`);
  }

  // Mutual lists answer bare arrays with no total field, so count every
  // row by paging until a short page arrives (100 pages is a safety cap,
  // far beyond any real mutual list).
  async fetchMutualCount(userId, kind) {
    let offset = 0, total = 0;
    for (let page = 0; page < 100; page += 1) {
      if (this.controller.signal.aborted) throw abortError();
      const rows = await this.fetchJson(`/users/${encodeURIComponent(userId)}/mutuals/${kind}?n=${CONFIG.API_PAGE_SIZE}&offset=${offset}`);
      if (!Array.isArray(rows)) throw new ApiError(200, t('一覧APIの応答形式が不正です。'));
      total += rows.length;
      if (rows.length < CONFIG.API_PAGE_SIZE) return total;
      offset += rows.length;
    }
    return total;
  }

  async fetchMutualCounts(userId) {
    const [friends, groups] = await Promise.all([
      this.fetchMutualCount(userId, 'friends'),
      this.fetchMutualCount(userId, 'groups'),
    ]);
    return { friends, groups };
  }

  // Friend note save. The body is exactly one field; the shared write
  // allowlist (request-policy.js) enforces the same shape again before
  // anything is sent. Validation mirrors the allowlist so a programming
  // error fails locally instead of becoming a rejected request.
  // Friend notes live behind the userNotes collection, not the user
  // resource: PUT /users/{id} is rejected for anyone but oneself
  // (403 "You can only edit yourself, not other users.", verified live
  // 2026-12-07). The official profile page saves with
  // POST /userNotes {targetUserId, note}; an empty note clears it.
  updateUserNote(userId, note) {
    if (typeof userId !== 'string' || !/^usr_[A-Za-z0-9_-]+$/.test(userId)) throw new Error('Invalid user ID.');
    if (typeof note !== 'string' || note.length > CONFIG.USER_NOTE_MAX_LENGTH
      || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(note)) throw new Error('Invalid note.');
    return this.fetchJson('/userNotes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetUserId: userId, note }),
    });
  }

  // Calendar list endpoints answer an offset-paginated object
  // ({results, hasNext, totalCount}), not a bare array, so they cannot use
  // fetchListPages. kind is '', 'following' or 'featured'; dateIso selects
  // the month (the API reads the month out of the date-time value).
  async fetchCalendarEvents(kind, dateIso) {
    const base = kind ? `/calendar/${kind}` : '/calendar';
    const rows = [];
    const seenIds = new Set();
    let offset = 0;
    for (let page = 0; page < 50; page += 1) {
      const data = await this.fetchJson(`${base}?date=${encodeURIComponent(dateIso)}&n=100&offset=${offset}`);
      const results = Array.isArray(data?.results) ? data.results : [];
      // A server that ignores offset would otherwise page until the cap,
      // returning the same events again and again. Treat an all-duplicate
      // page as a failed list (fetchCalendarMonth degrades it to partial).
      let fresh = 0;
      for (const row of results) {
        if (row && typeof row.id === 'string' && !seenIds.has(row.id)) { seenIds.add(row.id); fresh += 1; }
      }
      if (results.length && !fresh) throw new Error('Repeated calendar page');
      rows.push(...results);
      if (!data?.hasNext || !results.length) break;
      offset += results.length;
    }
    return rows;
  }
}

function isValidInviteLocation(location) {
  if (typeof location !== 'string' || !location) return false;
  const separator = location.indexOf(':');
  if (separator <= 0 || separator === location.length - 1) return false;
  const worldId = location.slice(0, separator);
  return worldId.startsWith('wrld_') && location !== 'private' && location !== 'offline';
}

const FRIEND_FAVORITE_GROUP_SLOTS = Object.freeze(['group_0', 'group_1', 'group_2']);

function normalizeFavoriteCacheData(items, rawGroups, fallbackGroups = []) {
  const favoriteItems = Array.isArray(items)
    ? items
      .filter((item) => item?.favoriteId)
      .map((item) => ({
        favoriteId: item.favoriteId,
        tags: Array.isArray(item.tags) ? item.tags.filter((tag) => typeof tag === 'string') : [],
        recordIds: Array.isArray(item.recordIds)
          ? item.recordIds.filter((id) => typeof id === 'string' && id.startsWith('fvrt_'))
          : (typeof item.id === 'string' && item.id.startsWith('fvrt_') ? [item.id] : []),
      }))
    : [];

  const groupsByName = new Map(
    (Array.isArray(rawGroups) ? rawGroups : [])
      .filter((group) => group && (group.type === 'friend' || !group.type))
      .map((group) => [group.name, group]),
  );
  const fallbackGroupsByName = new Map(
    (Array.isArray(fallbackGroups) ? fallbackGroups : [])
      .filter((group) => group?.name)
      .map((group) => [group.name, group]),
  );

  const groups = FRIEND_FAVORITE_GROUP_SLOTS.map((name, index) => {
    const source = groupsByName.get(name) || {};
    const fallback = fallbackGroupsByName.get(name) || {};
    const displayName = source.displayName
      || source.display_name
      || fallback.displayName
      || fallback.display_name
      || `Favorite List ${index + 1}`;
    const memberIds = favoriteItems
      .filter((item) => item.tags.includes(name))
      .map((item) => item.favoriteId);
    return { name, displayName, memberIds: [...new Set(memberIds)] };
  });

  return {
    ids: [...new Set(favoriteItems.map((item) => item.favoriteId))],
    groups,
    records: favoriteItems.map((item) => ({
      favoriteId: item.favoriteId,
      tags: [...new Set(item.tags)],
      recordIds: [...new Set(item.recordIds)],
    })),
  };
}

function favoriteStateFromCachedData(cached) {
  if (Array.isArray(cached)) {
    return {
      ids: new Set(cached.filter(Boolean)),
      groups: FRIEND_FAVORITE_GROUP_SLOTS.map((name, index) => ({
        name,
        displayName: `Favorite List ${index + 1}`,
        memberIds: new Set(),
      })),
      records: new Map(),
    };
  }

  const ids = Array.isArray(cached?.ids) ? cached.ids.filter(Boolean) : [];
  const cachedGroups = Array.isArray(cached?.groups) ? cached.groups : [];
  const groupsByName = new Map(cachedGroups.map((group) => [group?.name, group]));
  const groups = FRIEND_FAVORITE_GROUP_SLOTS.map((name, index) => {
    const source = groupsByName.get(name) || {};
    return {
      name,
      displayName: source.displayName || `Favorite List ${index + 1}`,
      memberIds: new Set(Array.isArray(source.memberIds) ? source.memberIds.filter(Boolean) : []),
    };
  });
  const rawRecords = Array.isArray(cached?.records) ? cached.records : [];
  const records = new Map(rawRecords
    .filter((item) => item?.favoriteId)
    .map((item) => [item.favoriteId, {
      favoriteId: item.favoriteId,
      tags: [...new Set(Array.isArray(item.tags) ? item.tags.filter((tag) => typeof tag === 'string') : [])],
      recordIds: [...new Set(Array.isArray(item.recordIds) ? item.recordIds.filter((id) => typeof id === 'string' && id.startsWith('fvrt_')) : [])],
    }]));
  return { ids: new Set(ids), groups, records };
}

function favoriteCacheDataFromState(state) {
  return {
    ids: [...state.ids],
    groups: state.groups.map((group) => ({
      name: group.name,
      displayName: group.displayName,
      memberIds: [...group.memberIds],
    })),
    records: [...state.records.values()].map((record) => ({
      favoriteId: record.favoriteId,
      tags: [...new Set(record.tags || [])],
      recordIds: [...new Set(record.recordIds || [])],
    })),
  };
}

function applyLocalFavoriteMutation(cached, { userId, groupName = '', tags: localTags = null, remove = false, createdRecord = null } = {}) {
  const state = favoriteStateFromCachedData(cached);
  if (!userId) return state;

  state.ids.delete(userId);
  state.records.delete(userId);
  state.groups.forEach((group) => group.memberIds.delete(userId));

  if (!remove) {
    state.ids.add(userId);
    const recordId = typeof createdRecord?.id === 'string' && createdRecord.id.startsWith('fvrt_')
      ? createdRecord.id
      : '';
    const tags = Array.isArray(createdRecord?.tags)
      ? createdRecord.tags.filter((tag) => FRIEND_FAVORITE_GROUP_SLOTS.includes(tag))
      : (localTags || [groupName]);
    const normalizedTags = tags.length ? [...new Set(tags)] : (localTags || [groupName]);
    state.records.set(userId, {
      favoriteId: userId,
      tags: normalizedTags,
      recordIds: recordId ? [recordId] : [],
    });
    state.groups.forEach(group => { if (normalizedTags.includes(group.name)) group.memberIds.add(userId); });
  }
  return state;
}

export class DataRepository {
  constructor(api, storage) {
    this.epoch = 0;
    this.disposed = false;
    this.inflight = new Map();
    this.offlinePages = new Map();
    this.rawApi = api;
    this.api = new Proxy(api, {
      get: (target, name) => typeof target[name] === 'function' ? async (...args) => {
        const epoch = this.epoch;
        this.assertActive(epoch);
        try {
          const result = await target[name](...args);
          this.assertActive(epoch);
          return result;
        } catch (error) {
          this.assertActive(epoch);
          throw error;
        }
      } : target[name],
    });
    this.storage = storage;
    this.userDetailCache = null;
    this.instanceCache = null;
    this.worldCache = null;
    this.groupCache = null;
    this.currentUserId = null;
    this.friendCache = null;
    this.favoriteCache = null;
    this.groupInstancesCache = null;
    this.usedStaleFallback = false;
    this.groupInstancesError = null;
    this.primaryDataUpdatedAt = 0;
  }

  assertActive(epoch = this.epoch) {
    if (this.disposed || epoch !== this.epoch) throw abortError();
  }

  dispose() {
    this.disposed = true;
    this.epoch += 1;
    this.rawApi.abort?.();
    this.inflight.clear();
    this.offlinePages.clear();
    for (const cache of [this.userDetailCache, this.instanceCache, this.worldCache, this.groupCache]) cache?.dispose();
  }

  singleFlight(key, loader) {
    if (this.inflight.has(key)) return this.inflight.get(key);
    const epoch = this.epoch;
    const task = Promise.resolve().then(() => { this.assertActive(epoch); return loader(); })
      .finally(() => { if (this.inflight.get(key) === task) this.inflight.delete(key); });
    this.inflight.set(key, task);
    return task;
  }

  setCurrentUser(userId) {
    if (!userId || typeof userId !== 'string') throw new Error('A VRChat user ID is required.');
    this.assertActive();
    this.epoch += 1;
    this.inflight.clear();
    this.offlinePages.clear();
    for (const cache of [this.userDetailCache, this.instanceCache, this.worldCache, this.groupCache]) cache?.dispose();
    this.currentUserId = userId;
    this.rawApi.expectedAccount = userId;
    this.userDetailCache = new ObjectCache(this.storage, accountCacheKey(CONFIG.USER_DETAIL_CACHE_KEY, userId), CONFIG.USER_DETAIL_CACHE_MAX_ENTRIES);
    this.instanceCache = new ObjectCache(this.storage, accountCacheKey(CONFIG.INSTANCE_CACHE_KEY, userId), 200);
    this.worldCache = new ObjectCache(this.storage, accountCacheKey(CONFIG.WORLD_CACHE_KEY, userId), 500);
    this.groupCache = new ObjectCache(this.storage, accountCacheKey(CONFIG.GROUP_CACHE_KEY, userId), 300);
    // Older unscoped detail records cannot be attributed to a logged-in account.
    for (const key of [CONFIG.USER_DETAIL_CACHE_KEY, CONFIG.INSTANCE_CACHE_KEY, CONFIG.WORLD_CACHE_KEY, CONFIG.GROUP_CACHE_KEY]) this.storage.remove?.(key);
    // A login/account switch starts a new primary-data lifecycle. Do not carry
    // stale-fallback state or a previous account's timestamp into the new one.
    this.usedStaleFallback = false;
    this.groupInstancesError = null;
    this.primaryDataUpdatedAt = 0;
    this.friendCache = new ValueCache(
      this.storage,
      accountCacheKey(CONFIG.FRIEND_CACHE_KEY, userId),
      CONFIG.FRIEND_CACHE_TTL_MS,
    );
    this.favoriteCache = new ValueCache(
      this.storage,
      accountCacheKey(CONFIG.FAVORITE_CACHE_KEY, userId),
      CONFIG.FAVORITE_CACHE_TTL_MS,
    );
    this.groupInstancesCache = new ValueCache(
      this.storage,
      accountCacheKey(CONFIG.GROUP_INSTANCES_CACHE_KEY, userId),
      CONFIG.GROUP_INSTANCES_CACHE_TTL_MS,
    );
  }

  requireCurrentUser() {
    this.assertActive();
    if (!this.currentUserId || !this.friendCache || !this.favoriteCache || !this.groupInstancesCache) {
      throw new Error('Current VRChat user is not initialized.');
    }
  }

  fetchUser(userId) {
    this.requireCurrentUser();
    return this.singleFlight('fetchUser:' + userId, () => this.fetchUserUncached(userId));
  }

  async fetchUserUncached(userId) {
    if (!userId) return null;
    const cached = this.userDetailCache.getRecord(userId, CONFIG.USER_DETAIL_CACHE_TTL_MS, CONFIG.GROUP_FAILURE_CACHE_TTL_MS);
    if (cached) return cached.data;

    try {
      const data = await this.api.fetchUser(userId);
      const normalized = {
        id: data?.id || userId,
        displayName: data?.displayName || data?.username || userId,
        username: data?.username || '',
        iconFrame: typeof data?.iconFrame==='string'?data.iconFrame:'',
        iconUrl: data?.iconUrl || '',
        userIcon: data?.userIcon || '',
        currentAvatarThumbnailImageUrl: data?.currentAvatarThumbnailImageUrl || '',
        profilePicOverride: data?.profilePicOverride || '',
        imageUrl: data?.imageUrl || '',
        isFriend: Boolean(data?.isFriend),
        location: data?.location || '',
        travelingToLocation: data?.travelingToLocation || '',
        status: data?.status || '',
        statusDescription: data?.statusDescription || '',
        state: data?.state || '',
        platform: data?.platform || '',
        last_platform: data?.last_platform || '',
        last_activity: typeof data?.last_activity === 'string' ? data.last_activity : '',
        lastActivityCheckedAt: Date.now(),
      };
      this.userDetailCache.set(userId, normalized);
      return normalized;
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if ([403, 404].includes(error?.status)) {
        this.userDetailCache.setRecord(userId, null, { status: error.status });
      }
      if (error?.status === 401) throw error;
      return null;
    }
  }

  getCachedFriends() {
    return this.friendCache?.get() || null;
  }

  getCachedFavorites() {
    return this.favoriteCache?.get() || null;
  }

  getCachedGroupInstances(userId) {
    if (!userId || userId !== this.currentUserId || !this.groupInstancesCache) return [];
    const data = this.groupInstancesCache.get();
    if (!data || data.userId !== userId) return [];
    return Array.isArray(data.items) ? data.items : [];
  }

  // The last successfully fetched Group instance summaries, including
  // an expired cache record (bounded by the primary stale cap). The
  // live rebuild reads through this: in live mode no load() runs to
  // refresh the 30-second cache, so the strict read above starts
  // returning [] half a minute after the last fetch and a Group card
  // with no friends on it would vanish purely because the cache aged
  // out. In the interval/off modes every load refetches the summaries,
  // so a card's lifecycle there never depends on that TTL; this read
  // gives live mode the same lifecycle.
  getLastGroupInstances(userId) {
    if (!userId || userId !== this.currentUserId || !this.groupInstancesCache) return [];
    const data = this.groupInstancesCache.get()
      ?? this.groupInstancesCache.getStale(CONFIG.PRIMARY_STALE_MAX_AGE_MS);
    if (!data || data.userId !== userId) return [];
    return Array.isArray(data.items) ? data.items : [];
  }

  getCachedInstance(location) {
    return this.instanceCache?.get(location, CONFIG.INSTANCE_CACHE_TTL_MS) ?? null;
  }

  getCachedWorld(worldId) {
    const fresh = this.worldCache?.get(worldId, CONFIG.WORLD_CACHE_TTL_MS, { preserveExpired: true });
    if (fresh) return fresh;
    const stale = this.worldCache?.getStale(worldId, CONFIG.WORLD_STALE_MAX_AGE_MS);
    return stale ? { ...stale, cacheStale: true } : null;
  }

  cacheWorld(world) {
    this.requireCurrentUser();
    if (!/^wrld_[A-Za-z0-9_-]+$/.test(world?.id || '') || typeof world.name !== 'string'
      || !world.name.trim() || /^[?？]+$/.test(world.name.trim())
      || /^World Currently Unavailable$/i.test(world.name.trim()) || world.unavailable) return;
    this.worldCache.set(world.id, slimWorld(world));
  }

  async fetchMe() {
    const user = await this.api.fetchMe();
    if (!user?.id) throw new ApiError(200, 'VRChat account information did not include a user ID');
    this.setCurrentUser(user.id);
    // /auth/user lacks the friend-shaped fields (top-level `location`
    // and `platform` ride in `presence`, and the set icon is shadowed
    // by the avatar thumbnail). Synthesize them here, at the one
    // intake point for the signed-in user, so state.user behaves like
    // a friend entry for location, status and icon purposes.
    return selfUserWithPresenceLocation(user);
  }

  async fetchFriends() {
    this.requireCurrentUser();
    // Friend status is time-sensitive (including `OtherPlatform`). Always ask
    // VRChat for the current friend list on a normal load/reload. Keep the
    // same-account cache only as a transient-error fallback.
    try {
      const friends = await this.api.fetchFriends();
      this.friendCache.set(friends);
      this.cacheFriendProfiles(friends);
      this.primaryDataUpdatedAt = Math.max(this.primaryDataUpdatedAt, Date.now());
      return friends;
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if (error?.status === 401) throw error;
      const record = this.friendCache.getStaleRecord(CONFIG.PRIMARY_STALE_MAX_AGE_MS);
      const cached = record?.data;
      if (Array.isArray(cached)) {
        this.usedStaleFallback = true;
        if (Number.isFinite(record?.cachedAt)) this.primaryDataUpdatedAt = Math.max(this.primaryDataUpdatedAt, record.cachedAt);
        return cached;
      }
      throw error;
    }
  }

  // The official calendar mixes events from the user's groups, events the
  // user follows, and featured events. Fetch all three month lists and merge
  // them by event id; a single failing list degrades to a partial result
  // instead of failing the whole month.
  async fetchCalendarMonth(dateIso) {
    this.requireCurrentUser();
    const kinds = ['', 'following', 'featured'];
    const lists = [];
    let failures = 0;
    let firstError = null;
    // The 'following' list is exactly the events the user has added to
    // their calendar (verified live 2026-11-17), so its ids are the
    // official follow state for the month. Null when that list failed:
    // callers must not reconcile follow state from partial data.
    let followedIds = null;
    for (const kind of kinds) {
      try {
        const rows = await this.api.fetchCalendarEvents(kind, dateIso);
        lists.push(rows);
        if (kind === 'following') {
          followedIds = new Set(rows.filter((row) => row && typeof row.id === 'string').map((row) => row.id));
        }
      } catch (error) {
        if (error?.name === 'AbortError' || error?.status === 401) throw error;
        failures += 1;
        if (!firstError) firstError = error;
      }
    }
    if (failures === kinds.length) throw firstError;
    const events = dedupeById(lists.flat().filter((event) => (
      event && typeof event.id === 'string' && typeof event.startsAt === 'string' && !event.deletedAt
    )));
    events.sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)));
    return { events, partial: failures > 0, followedIds };
  }

  setCalendarEventFollowing(ownerId, eventId, isFollowing) {
    this.requireCurrentUser();
    return this.api.setCalendarEventFollowing(ownerId, eventId, isFollowing);
  }

  cacheFriendProfiles(friends) {
    this.requireCurrentUser();
    for (const friend of friends) {
      if (!friend?.id || typeof friend.displayName !== 'string' || !friend.displayName.trim()) continue;
      const previous = this.cachedUserProfile(friend.id);
      const profile = { ...previous, id: friend.id, displayName: friend.displayName, isFriend: true };
      for (const key of ['username', 'iconUrl', 'userIcon', 'currentAvatarThumbnailImageUrl', 'profilePicOverride', 'imageUrl']) profile[key] = friend[key] || '';
      if(Object.hasOwn(friend,'iconFrame'))profile.iconFrame=typeof friend.iconFrame==='string'?friend.iconFrame:'';
      profile.last_activity = typeof friend.last_activity === 'string' ? friend.last_activity : '';
      profile.lastActivityCheckedAt = Date.now();
      // Timestamp is display metadata. Current presence still comes from live IDs.
      this.userDetailCache.set(friend.id, profile);
    }
  }

  fetchOfflineFriendsPage(offset) {
    this.requireCurrentUser();
    if (!Number.isInteger(offset) || offset < 0) throw new Error('Invalid friend offset.');
    return this.singleFlight('offlineFriendPage:' + offset, async () => {
      const cached = this.offlinePages.get(offset);
      if (cached && Date.now() - cached.at < CONFIG.OFFLINE_PAGE_CACHE_TTL_MS) return cached.rows;
      const rows = await this.api.fetchFriendsPage(offset, true);
      if (!Array.isArray(rows) || rows.some(row => !row || typeof row.id !== 'string' || !row.id.startsWith('usr_') || typeof row.displayName !== 'string' || !row.displayName.trim())) throw new ApiError(200, 'Invalid offline friend list');
      this.offlinePages.delete(offset);
      this.offlinePages.set(offset, { at: Date.now(), rows });
      // Short-lived, bounded memory only. A refresh/account change/dispose
      // creates a new snapshot and cannot reuse these pages.
      while (this.offlinePages.size > 100) this.offlinePages.delete(this.offlinePages.keys().next().value);
      return rows;
    });
  }

  hasFreshOfflineActivity(userId) {
    const profile = this.cachedUserProfile(userId);
    return typeof profile?.last_activity === 'string' && Number.isFinite(profile.lastActivityCheckedAt)
      && Date.now() - profile.lastActivityCheckedAt < CONFIG.OFFLINE_ACTIVITY_CACHE_TTL_MS;
  }

  isOfflineFriendUnavailable(userId) {
    this.requireCurrentUser();
    const record = this.userDetailCache.getRecord(userId, CONFIG.USER_DETAIL_CACHE_TTL_MS, CONFIG.OFFLINE_UNAVAILABLE_CACHE_TTL_MS);
    return record?.status === 404 && record.data === null;
  }

  fetchOfflineFriendProfile(userId) {
    this.requireCurrentUser();
    if (typeof userId !== 'string' || !/^usr_[A-Za-z0-9_-]+$/.test(userId)) throw new Error('Invalid user ID.');
    return this.singleFlight('offlineFriendProfile:' + userId, async () => {
      if (this.isOfflineFriendUnavailable(userId)) throw new ApiError(404, 'Offline profile unavailable');
      const cached = this.cachedUserProfile(userId);
      if (typeof cached?.displayName === 'string' && cached.displayName.trim() && cached.displayName !== userId && this.hasFreshOfflineActivity(userId)) return cached;
      let data;
      try { data = await this.api.fetchUser(userId); }
      catch (error) {
        if (error?.status === 404) this.userDetailCache.setRecord(userId, null, { status: 404 });
        throw error;
      }
      if (data?.id !== userId || typeof data.displayName !== 'string' || !data.displayName.trim() || data.displayName === userId) {
        throw new ApiError(200, 'Invalid offline friend profile');
      }
      // Store only the same display metadata as the bulk list, never the full response.
      this.cacheFriendProfiles([data]);
      return this.cachedUserProfile(userId);
    });
  }

  async fetchFavoritesStrict() {
    this.requireCurrentUser();
    const items = await this.api.fetchFavorites();
    let rawGroups = [];
    let fallbackGroups = [];
    try {
      rawGroups = await this.api.fetchFavoriteGroups();
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if (error?.status === 401) throw error;
      const cached = this.favoriteCache.getStaleRecord()?.data;
      fallbackGroups = Array.isArray(cached?.groups) ? cached.groups : [];
    }
    const cachedData = normalizeFavoriteCacheData(items, rawGroups, fallbackGroups);
    this.favoriteCache.set(cachedData);
    this.primaryDataUpdatedAt = Math.max(this.primaryDataUpdatedAt, Date.now());
    return favoriteStateFromCachedData(cachedData);
  }

  async fetchFavorites() {
    this.requireCurrentUser();
    // Fetch both friend favorites and their editable Favorite List metadata.
    // Favorites carry internal list tags (group_0..), while /favorite/groups
    // provides the user-edited display names for those lists.
    try {
      return await this.fetchFavoritesStrict();
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if (error?.status === 401) throw error;
      const record = this.favoriteCache.getStaleRecord(CONFIG.PRIMARY_STALE_MAX_AGE_MS);
      const cached = record?.data;
      if (cached != null) {
        this.usedStaleFallback = true;
        if (Number.isFinite(record?.cachedAt)) this.primaryDataUpdatedAt = Math.max(this.primaryDataUpdatedAt, record.cachedAt);
        return favoriteStateFromCachedData(cached);
      }
      // With no same-account cache to fall back to, surface the failure like
      // fetchFriends does. Returning an empty Favorite state here would
      // silently present "nothing is favorited" as if it were live data.
      throw error;
    }
  }

  async syncFavoritesAfterMutation(localMutation) {
    try {
      return { favoriteState: await this.fetchFavoritesStrict(), syncFailed: false, syncError: null };
    } catch (syncError) {
      if (syncError?.name === 'AbortError') throw syncError;
      const cached = this.favoriteCache.getStaleRecord()?.data;
      const favoriteState = applyLocalFavoriteMutation(cached, localMutation);
      this.favoriteCache.set(favoriteCacheDataFromState(favoriteState));
      return { favoriteState, syncFailed: true, syncError };
    }
  }

  async renameFriendFavoriteGroup(groupName, displayName) {
    this.requireCurrentUser();
    const account = this.currentUserId;
    const epoch = this.epoch;
    const result = await this.api.renameFriendFavoriteGroup(account, groupName, displayName);
    this.assertActive();
    if (account !== this.currentUserId || epoch !== this.epoch) throw abortError();
    let name = typeof result?.displayName === 'string' && result.displayName.trim()
      ? result.displayName : displayName.trim();
    let syncError = null;
    try {
      const groups = await this.api.fetchFavoriteGroups();
      const group = Array.isArray(groups) ? groups.find(group => group.name === groupName && group.type === 'friend') : null;
      if (typeof group?.displayName === 'string' && group.displayName.trim()) name = group.displayName;
    } catch (error) { syncError = error; }
    this.assertActive(epoch);
    if (account !== this.currentUserId) throw abortError();
    const favoriteState = favoriteStateFromCachedData(this.favoriteCache.getStaleRecord()?.data);
    favoriteState.groups = favoriteState.groups.map(group => group.name === groupName ? { ...group, displayName: name } : group);
    this.favoriteCache.set(favoriteCacheDataFromState(favoriteState));
    return { favoriteState, syncFailed: Boolean(syncError), syncError };
  }

  setFriendFavoriteGroup(userId, groupName, currentRecord = null) {
    if (!FRIEND_FAVORITE_GROUP_SLOTS.includes(groupName)) throw new Error('Invalid Favorite List.');
    return this.setFriendFavoriteTags(userId, [groupName], currentRecord);
  }

  async setFriendFavoriteTags(userId, tags, currentRecord = null) {
    this.requireCurrentUser();
    const targetTags = [...new Set(tags)];
    if (!targetTags.length || targetTags.some(tag => !FRIEND_FAVORITE_GROUP_SLOTS.includes(tag))) throw new Error('Invalid Favorite List.');
    const groupName = targetTags[0];
    const oldRecordIds = [...new Set(Array.isArray(currentRecord?.recordIds) ? currentRecord.recordIds : [])];
    const oldTags = [...new Set(Array.isArray(currentRecord?.tags)
      ? currentRecord.tags.filter((tag) => FRIEND_FAVORITE_GROUP_SLOTS.includes(tag))
      : [])];
    if (sameFavoriteTags(oldTags, targetTags) && oldRecordIds.length) {
      return { favoriteState: await this.fetchFavoritesStrict(), syncFailed: false, syncError: null };
    }

    const deletedIds = [];
    try {
      for (const recordId of oldRecordIds) {
        await this.api.removeFavoriteRecord(recordId);
        deletedIds.push(recordId);
      }
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if (error?.apiOriginRejected || error?.apiHeadersUnavailable) { error.favoriteNeedsManualRefresh=deletedIds.length>0; throw error; }
      if (error?.outcomeUnknown) { error.favoriteOutcomeUnknown = true; throw error; }
      // A partial delete is rare, but if it occurs, try to restore the old list.
      if (deletedIds.length && oldTags.length) {
        try {
          await this.api.addFriendFavorite(userId, oldTags);
          await this.fetchFavoritesStrict().catch(() => null);
        } catch (rollbackError) {
          error.favoriteRollbackFailed = true;
          console.warn('Could not restore previous Favorite after delete failure:', rollbackError);
        }
      }
      throw error;
    }

    let createdRecord = null;
    try {
      createdRecord = await this.api.addFriendFavorite(userId, targetTags);
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if (error?.apiOriginRejected || error?.apiHeadersUnavailable) { error.favoriteNeedsManualRefresh=deletedIds.length>0; throw error; }
      if (error?.outcomeUnknown) { error.favoriteOutcomeUnknown = true; throw error; }
      // Only an actual write failure triggers rollback. A later refresh failure
      // must never undo an already-successful Favorite move.
      if (deletedIds.length && oldTags.length) {
        try {
          await this.api.addFriendFavorite(userId, oldTags);
          await this.fetchFavoritesStrict().catch(() => null);
        } catch (rollbackError) {
          error.favoriteRollbackFailed = true;
          console.warn('Could not restore previous Favorite after move failure:', rollbackError);
        }
      }
      throw error;
    }

    return this.syncFavoritesAfterMutation({
      userId,
      groupName,
      tags: targetTags,
      remove: false,
      createdRecord,
    });
  }

  async removeFriendFavorite(currentRecord) {
    this.requireCurrentUser();
    const recordIds = [...new Set(Array.isArray(currentRecord?.recordIds) ? currentRecord.recordIds : [])];
    if (!recordIds.length) throw new Error('Favorite record ID is unavailable. Refresh and try again.');
    const userId = currentRecord?.favoriteId || '';
    for (const recordId of recordIds) await this.api.removeFavoriteRecord(recordId);
    return this.syncFavoritesAfterMutation({ userId, remove: true });
  }

  async restoreFriendFavorite(userId, previousTags, expectedTags) {
    this.requireCurrentUser();
    // Read live membership before writing: another Viewer or the official site
    // may have changed this friend after the action offered for undo.
    const live = await this.fetchFavoritesStrict();
    const current = live.records.get(userId) || null;
    if (!sameFavoriteTags(current?.tags || [], expectedTags)) {
      const error = new Error('Favorite was changed elsewhere.');
      error.favoriteConflict = true;
      error.favoriteState = live;
      throw error;
    }
    if (!previousTags.length) return current
      ? this.removeFriendFavorite(current)
      : { favoriteState: live, syncFailed: false, syncError: null };
    return this.setFriendFavoriteTags(userId, previousTags, current);
  }

  cachedUserProfile(userId) {
    this.requireCurrentUser();
    return this.userDetailCache.getRecord(userId, CONFIG.USER_DETAIL_CACHE_TTL_MS, CONFIG.GROUP_FAILURE_CACHE_TTL_MS)?.data || null;
  }

  async inviteMyselfTo(location) {
    this.requireCurrentUser();
    if (!isValidInviteLocation(location)) {
      throw new Error('Invalid instance location.');
    }
    return this.api.inviteMyselfTo(location);
  }

  async fetchGroupInstances(userId) {
    this.groupInstancesError = null;
    this.requireCurrentUser();
    if (userId !== this.currentUserId) throw new Error('Group instance request account mismatch.');
    try {
      const raw = await this.api.fetchGroupInstances(userId);
      if (!Array.isArray(raw) && !Array.isArray(raw?.instances)) throw new ApiError(200, 'Invalid group instances');
      const items = Array.isArray(raw) ? raw : raw.instances;
      for (const item of items) if (item?.world) this.cacheWorld(item.world);
      this.groupInstancesCache.set({ userId, items });
      return items;
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if (error?.status === 401) throw error;
      this.groupInstancesError = error;
      const cached = this.groupInstancesCache.getStale(CONFIG.PRIMARY_STALE_MAX_AGE_MS);
      if (cached?.userId === userId && Array.isArray(cached.items)) {
        this.usedStaleFallback = true;
        return cached.items;
      }
      return [];
    }
  }

  fetchGroup(groupId) {
    this.requireCurrentUser();
    return this.singleFlight('fetchGroup:' + groupId, () => this.fetchGroupUncached(groupId));
  }

  async fetchGroupUncached(groupId) {
    if (!groupId) return null;
    const cached = this.groupCache.getRecord(groupId, CONFIG.GROUP_CACHE_TTL_MS, CONFIG.GROUP_FAILURE_CACHE_TTL_MS);
    if (cached) return cached.data;

    try {
      const data = await this.api.fetchGroup(groupId);
      const normalized = {
        id: data?.id || groupId,
        groupId: data?.id || groupId,
        name: data?.name || data?.displayName || '',
        shortCode: data?.shortCode || '',
        iconUrl: data?.iconUrl || '',
        imageUrl: data?.imageUrl || data?.bannerUrl || '',
      };
      this.groupCache.set(groupId, normalized);
      return normalized;
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      if ([403, 404].includes(error?.status)) {
        this.groupCache.setRecord(groupId, null, { status: error.status });
      }
      if (error?.status === 401) throw error;
      return null;
    }
  }

  fetchInstance(location, {force = false} = {}) {
    this.requireCurrentUser();
    return this.singleFlight('fetchInstance:' + location, () => this.fetchInstanceUncached(location, {force}));
  }

  async fetchInstanceUncached(location, {force = false} = {}) {
    const cached = this.instanceCache.get(location, CONFIG.INSTANCE_CACHE_TTL_MS);
    if (!force && cached !== null) return cached;
    const data = await this.api.fetchInstance(location);
    if (data?.world?.id === location.split(':')[0]) this.cacheWorld(data.world);
    this.instanceCache.set(location, data);
    return data;
  }

  fetchWorld(worldId, {force = false} = {}) {
    this.requireCurrentUser();
    return this.singleFlight('fetchWorld:' + worldId, () => this.fetchWorldUncached(worldId, {force}));
  }

  async fetchWorldUncached(worldId, {force = false} = {}) {
    if (!worldId || worldId === 'offline' || worldId === 'private') return null;
    const cached = this.worldCache.get(worldId, CONFIG.WORLD_CACHE_TTL_MS, { preserveExpired: true });
    if (!force && cached !== null) return cached;
    const data = await this.api.fetchWorld(worldId);
    const normalized = slimWorld(data);
    if (this.disposed) throw new DOMException('Repository disposed', 'AbortError');
    this.worldCache.set(worldId, normalized);
    return normalized;
  }
}

export function encodeInstancePath(location) {
  if (!location || typeof location !== 'string') throw new Error('Invalid instance location');
  const separator = location.indexOf(':');
  if (separator < 0) throw new Error('Invalid instance location');
  const worldId = location.slice(0, separator);
  const instanceId = location.slice(separator + 1);
  return `${encodeURIComponent(worldId)}:${encodeURIComponent(instanceId)}`;
}

function dedupeById(items) {
  const seen = new Set();
  return items.filter((item) => {
    const id = item?.id;
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function sameFavoriteTags(a, b) {
  const left = [...new Set(a)].sort();
  const right = [...new Set(b)].sort();
  return left.length === right.length && left.every((tag, index) => tag === right[index]);
}
