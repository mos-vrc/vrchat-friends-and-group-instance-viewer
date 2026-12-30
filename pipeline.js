import { CONFIG } from './config.js';

// Live pipeline (WebSocket) client. Design constraints, from SECURITY.md:
//
// - The auth token comes from GET /api/1/auth (the session holder only),
//   is kept in a page-memory variable of this module's client instance,
//   and is used solely as the pipeline connection credential. It is
//   never written to localStorage, sessionStorage, IndexedDB,
//   chrome.storage or any file, never put into diagnostics, and never
//   logged (the connection URL embeds it, so the URL is never logged
//   either). It is dropped on close, on toggle-off and on reconnect.
// - Events update the CURRENT in-memory state only. No event history,
//   activity log or timestamped record is kept anywhere.
// - Exactly one connection per browser: a Web Lock serializes dashboard
//   tabs, and the visible page owns the socket. Closing the page (or
//   disposing the client) closes the connection.
// - Failure is silent: contention or repeated fast closes degrade the
//   client to the fetch-only behaviour instead of looping or nagging.

const BACKOFF_DELAYS_MS = Object.freeze([2000, 5000, 10000, 20000, 40000, 60000]);
const USER_ID_PATTERN = /^usr_[A-Za-z0-9_-]+$/;

export function parsePipelineMessage(data) {
  if (typeof data !== 'string') return null;
  let message;
  try { message = JSON.parse(data); } catch { return null; }
  if (!message || typeof message.type !== 'string' || !message.type) return null;
  let content = message.content;
  if (typeof content === 'string') {
    const text = content.trim();
    if (text.startsWith('{') || text.startsWith('[')) {
      try { content = JSON.parse(text); } catch { /* keep the raw string */ }
    }
  }
  return { type: message.type, content };
}

export function isPipelineNotificationEvent(type) {
  return type === 'notification' || type === 'notification-v2';
}

// Friend events arrive in two shapes: the user object itself
// (friend-online / friend-active / friend-location / friend-offline) and
// a {userId, user} envelope (friend-add / friend-delete / friend-update).
//
// Some envelopes carry presence fields next to the nested user object
// (the documented friend-active shape puts `platform` only on the
// envelope; friend-online also carries `location` there). A row built
// from the event alone — a friend who was offline at fetch time has no
// stored row to inherit from — would otherwise miss the very inputs a
// REST-built row always carries, so a website arrival escaped the
// website classification and rendered as Unknown. Fill only the fields
// the user object itself lacks; its own values always win, and the
// payload object is never mutated.
const ENVELOPE_PRESENCE_FIELDS = Object.freeze(['platform', 'location', 'travelingToLocation']);

function backfillEnvelopePresence(content, user) {
  if (!user || content === user) return user;
  let filled = null;
  for (const field of ENVELOPE_PRESENCE_FIELDS) {
    if (user[field] === undefined && content[field] !== undefined) {
      if (!filled) filled = { ...user };
      filled[field] = content[field];
    }
  }
  return filled || user;
}

export function pipelineEventUser(content) {
  if (!content || typeof content !== 'object') return null;
  const rawUser = content.user && typeof content.user === 'object'
    ? content.user
    : (typeof content.id === 'string' ? content : null);
  const userId = typeof content.userId === 'string' ? content.userId : (rawUser?.id || '');
  if (!USER_ID_PATTERN.test(userId)) return null;
  const user = rawUser && rawUser.id === userId ? backfillEnvelopePresence(content, rawUser) : null;
  return { userId, user };
}

// Overlay an event's user object onto the stored friend row. Only fields
// the event actually carries are replaced; the traveling indirection is
// resolved the same way normalizeFriends resolves it for list rows.
export function mergePipelineUser(existing, user) {
  const merged = { ...(existing || {}) };
  for (const [key, value] of Object.entries(user || {})) {
    if (value !== undefined) merged[key] = value;
  }
  if (merged.location === 'traveling') merged.location = merged.travelingToLocation || '';
  return merged;
}

function unchanged(lists, userId = '', user = null) {
  return {
    onlineFriends: lists.onlineFriends,
    offlineFriendIds: lists.offlineFriendIds,
    changed: false, kind: 'ignore', userId, user,
  };
}

// Pure list surgery for one friend event. Inputs are the current online
// friend rows and the offline friend ID list; the result carries the
// replacement lists plus what happened, so the caller can rebuild the
// displayed state. Nothing is recorded or persisted here.
export function applyPipelineFriendEvent(lists, type, content) {
  const onlineFriends = Array.isArray(lists?.onlineFriends) ? lists.onlineFriends : [];
  const offlineFriendIds = Array.isArray(lists?.offlineFriendIds) ? lists.offlineFriendIds : [];
  const current = { onlineFriends, offlineFriendIds };
  const parsed = pipelineEventUser(content);
  if (!parsed) return unchanged(current);
  const { userId, user } = parsed;
  const index = onlineFriends.findIndex((friend) => friend?.id === userId);
  const isOnline = index >= 0;
  const isOfflineListed = offlineFriendIds.includes(userId);

  const goOnline = (row) => {
    const next = onlineFriends.slice();
    if (isOnline) next[index] = row; else next.push(row);
    return { onlineFriends: next, offlineFriendIds, changed: true, kind: 'online', userId, user: row };
  };
  const goOffline = () => {
    const next = onlineFriends.slice();
    if (isOnline) next.splice(index, 1);
    const nextOffline = isOfflineListed ? offlineFriendIds : [...offlineFriendIds, userId];
    return {
      onlineFriends: next, offlineFriendIds: nextOffline,
      changed: isOnline || nextOffline !== offlineFriendIds,
      kind: 'offline', userId, user,
    };
  };

  switch (type) {
    case 'friend-online':
    case 'friend-active':
    case 'friend-location': {
      if (!user) return unchanged(current, userId);
      return goOnline(mergePipelineUser(isOnline ? onlineFriends[index] : null, user));
    }
    case 'friend-offline':
      return goOffline();
    case 'friend-add': {
      if (user && typeof user.location === 'string' && user.location !== 'offline' && user.state !== 'offline') {
        return goOnline(mergePipelineUser(isOnline ? onlineFriends[index] : null, user));
      }
      return goOffline();
    }
    case 'friend-delete': {
      const next = onlineFriends.slice();
      if (isOnline) next.splice(index, 1);
      const nextOffline = isOfflineListed ? offlineFriendIds.filter((id) => id !== userId) : offlineFriendIds;
      return {
        onlineFriends: next, offlineFriendIds: nextOffline,
        changed: isOnline || isOfflineListed,
        kind: 'delete', userId, user,
      };
    }
    case 'friend-update': {
      if (!user) return unchanged(current, userId);
      if (isOnline) {
        const next = onlineFriends.slice();
        next[index] = mergePipelineUser(onlineFriends[index], user);
        return { onlineFriends: next, offlineFriendIds, changed: true, kind: 'update', userId, user: next[index] };
      }
      // An offline friend's profile changed: the lists do not move, but
      // the caller refreshes the cached profile so the row re-renders.
      if (isOfflineListed) return { onlineFriends, offlineFriendIds, changed: true, kind: 'update', userId, user };
      return unchanged(current, userId, user);
    }
    default:
      return unchanged(current, userId, user);
  }
}

// Which location entries glow in the live animator. Since 2.1.0.14
// the decision sits on the display side, as the user directed: the
// flush captures the participant sets the CURRENT view actually
// renders for each location (before and after the re-render), and an
// entry glows only when its displayed faces changed — a member shown
// on screen arrived or left. A change that only happens in another
// tab's filtering (a non-Favorite friend moving into Private while
// the Favorite+ tab is up, where the Private entry renders Favorite
// faces only) leaves the rendered set untouched and does not glow,
// even though the underlying friend state really moved. The
// 'offline' pseudo-location never glows (the pre-existing
// exclusion); '' (no location) does not either. Inputs are
// Map<location, Set<userId>>; anything else reads as an empty map.
export function liveChangedLocationKeys(beforeSets, afterSets) {
  const before = beforeSets instanceof Map ? beforeSets : new Map();
  const after = afterSets instanceof Map ? afterSets : new Map();
  const changed = [];
  for (const location of new Set([...before.keys(), ...after.keys()])) {
    if (!location || location === 'offline') continue;
    const a = before.get(location);
    const b = after.get(location);
    const aSize = a && typeof a.size === 'number' ? a.size : 0;
    const bSize = b && typeof b.size === 'number' ? b.size : 0;
    if (aSize !== bSize) { changed.push(location); continue; }
    if (!a || !b) continue;
    for (const id of a) {
      if (!b.has(id)) { changed.push(location); break; }
    }
  }
  return changed;
}

// Web Locks-backed lock manager: one dashboard tab owns the pipeline.
// tryAcquire resolves to a release function, or null when another tab
// already holds the lock. Returns null (the manager) when the browser
// has no Web Locks API; the client then connects without the lock.
export function createWebLockManager(name = 'vrc-dashboard-addon-pipeline') {
  const locks = globalThis.navigator?.locks;
  if (!locks || typeof locks.request !== 'function') return null;
  return {
    async tryAcquire() {
      let releaseGate;
      const gate = new Promise((resolve) => { releaseGate = resolve; });
      let markStarted;
      const started = new Promise((resolve) => { markStarted = resolve; });
      let granted = false;
      const request = locks.request(name, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          markStarted();
          return;
        }
        granted = true;
        markStarted();
        await gate;
      });
      // The request promise settles only after the callback returns,
      // which for a held lock is the page session, so it is never
      // awaited; a rejection still unblocks the wait below.
      Promise.resolve(request).catch(() => { markStarted(); });
      // Wait for the callback to START instead of racing a timer: on a
      // busy page the callback can arrive several tasks late, and a
      // timer race would both miss the grant and leak the lock to a
      // callback nobody can release any more (the client then degrades
      // for the whole page session without ever connecting).
      await started;
      if (!granted) return null;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        releaseGate();
      };
    },
  };
}

// Trailing scheduler for event-driven follow-up work (used by the app
// to refresh instance details a friend event touched). Requests for
// the same key coalesce: a burst settles into one run after
// `debounceMs` of quiet, runs for a key are spaced at least
// `minIntervalMs` apart (a request inside the spacing is deferred to
// the spacing boundary, never dropped), and a continuous burst cannot
// defer a run past `maxWaitMs` from its first request. Timing is
// injected so tests can drive it with fake timers.
export function createTrailingScheduler({
  run,
  debounceMs = 2500,
  minIntervalMs = 15000,
  maxWaitMs = 10000,
  setTimeoutFn = (fn, ms) => setTimeout(fn, ms),
  clearTimeoutFn = (id) => clearTimeout(id),
  now = () => Date.now(),
} = {}) {
  if (typeof run !== 'function') throw new Error('A run callback is required.');
  const entries = new Map();
  const entryFor = (key) => {
    let entry = entries.get(key);
    if (!entry) {
      entry = { firstAt: 0, lastRunAt: Number.NEGATIVE_INFINITY, timer: null };
      entries.set(key, entry);
    }
    return entry;
  };
  return {
    request(key) {
      if (typeof key !== 'string' || !key) return;
      const entry = entryFor(key);
      const t = now();
      if (!entry.firstAt) entry.firstAt = t;
      const fireAt = Math.max(
        Math.min(t + debounceMs, entry.firstAt + maxWaitMs),
        entry.lastRunAt + minIntervalMs,
      );
      if (entry.timer !== null) clearTimeoutFn(entry.timer);
      entry.timer = setTimeoutFn(() => {
        entry.timer = null;
        entry.firstAt = 0;
        entry.lastRunAt = now();
        run(key);
      }, Math.max(0, fireAt - t));
    },
    dispose() {
      for (const entry of entries.values()) {
        if (entry.timer !== null) clearTimeoutFn(entry.timer);
      }
      entries.clear();
    },
  };
}

export class PipelineClient {
  constructor({
    fetchToken,
    onEvent = () => {},
    onOpen = () => {},
    onStateChange = () => {},
    createWebSocket = (url) => new WebSocket(url),
    lockManager = null,
    setTimeoutFn = (fn, ms) => setTimeout(fn, ms),
    clearTimeoutFn = (id) => clearTimeout(id),
    now = () => Date.now(),
  } = {}) {
    if (typeof fetchToken !== 'function') throw new Error('A fetchToken callback is required.');
    this.fetchToken = fetchToken;
    this.onEvent = onEvent;
    this.onOpen = onOpen;
    this.onStateChange = onStateChange;
    this.createWebSocket = createWebSocket;
    this.lockManager = lockManager;
    this.setTimeoutFn = setTimeoutFn;
    this.clearTimeoutFn = clearTimeoutFn;
    this.now = now;
    this.state = 'idle';
    this.token = null;
    this.socket = null;
    // Liveness bookkeeping for diagnostics: the WebSocket protocol
    // gives page code no ping/pong visibility, so the only signal
    // that an `open` socket is actually alive is messages arriving.
    // These counters are how "open but silent for a long time" is
    // told apart from "open and flowing". Counts and timestamps only;
    // never message content.
    this.messagesReceived = 0;
    this.lastMessageAt = null;
    this.running = false;
    this.failures = 0;
    this.fastFailures = 0;
    this.openedAt = 0;
    this.openedOnce = false;
    this.timer = null;
    this.handshakeTimer = null;
    this.lockRelease = null;
  }

  hasToken() { return typeof this.token === 'string' && this.token.length > 0; }

  // Snapshot for diagnostics: how many messages this client has
  // received, and how long since the most recent one (stamped at
  // open, so the age is defined even before the first message).
  // null age means the socket has never opened.
  liveness() {
    return {
      messagesReceived: this.messagesReceived,
      lastMessageAgeMs: this.lastMessageAt !== null ? Math.max(0, this.now() - this.lastMessageAt) : null,
    };
  }

  setState(next) {
    if (this.state === next) return;
    this.state = next;
    this.onStateChange(next);
  }

  schedule(fn, ms) {
    this.cancelTimer();
    this.timer = this.setTimeoutFn(() => { this.timer = null; fn(); }, ms);
  }

  cancelTimer() {
    if (this.timer !== null) { this.clearTimeoutFn(this.timer); this.timer = null; }
  }

  cancelHandshakeTimer() {
    if (this.handshakeTimer !== null) { this.clearTimeoutFn(this.handshakeTimer); this.handshakeTimer = null; }
  }

  // Counts one connection attempt that never reached a stable open —
  // a failed token fetch, a socket that could not be constructed, a
  // handshake that never completed, or a close before the stable
  // mark. Exhausting the same consecutive-failure budget as fast
  // closes degrades the client, so the app's fetch fallback takes
  // over instead of the client retrying forever in backoff.
  // Returns true when the client degraded (the caller must stop).
  noteFailedAttempt() {
    this.fastFailures += 1;
    if (this.fastFailures >= CONFIG.PIPELINE_MAX_FAST_FAILURES) { this.halt('degraded'); return true; }
    return false;
  }

  armHandshakeWatchdog(socket) {
    this.cancelHandshakeTimer();
    this.handshakeTimer = this.setTimeoutFn(() => {
      this.handshakeTimer = null;
      if (!this.running || this.socket !== socket) return;
      // The handshake neither completed nor failed within the bound.
      // Force the close path so this attempt is accounted exactly
      // like a connection that died before it could stabilise.
      try { socket.close(); } catch {}
    }, CONFIG.PIPELINE_HANDSHAKE_TIMEOUT_MS);
  }

  connect() {
    if (this.running) return;
    this.running = true;
    this.failures = 0;
    this.fastFailures = 0;
    void this.acquireAndConnect();
  }

  async acquireAndConnect() {
    if (this.lockManager && !this.lockRelease) {
      this.setState('connecting');
      let release = null;
      try { release = await this.lockManager.tryAcquire(); } catch { release = null; }
      if (!this.running) { release?.(); return; }
      if (!release) {
        // Another dashboard tab owns the live connection. Stay in the
        // fetch-only mode and re-check on a slow interval; if that tab
        // goes away this one takes over.
        this.setState('degraded');
        this.schedule(() => { void this.acquireAndConnect(); }, CONFIG.PIPELINE_LOCK_RETRY_MS);
        return;
      }
      this.lockRelease = release;
    }
    await this.openConnection();
  }

  async openConnection() {
    if (!this.running) return;
    this.setState('connecting');
    let token;
    try {
      token = await this.fetchToken();
    } catch (error) {
      if (!this.running) return;
      // A disposed repository aborts quietly; an expired session will
      // not heal by retrying, so degrade instead of looping.
      if (error?.name === 'AbortError') { this.halt('closed'); return; }
      if (error?.status === 401) { this.halt('degraded'); return; }
      if (this.noteFailedAttempt()) return;
      this.retryAfterFailure();
      return;
    }
    if (!this.running) return;
    if (typeof token !== 'string' || !token) {
      if (this.noteFailedAttempt()) return;
      this.retryAfterFailure();
      return;
    }
    this.token = token;
    let socket;
    try {
      socket = this.createWebSocket(`${CONFIG.PIPELINE_URL}?authToken=${encodeURIComponent(token)}`);
    } catch {
      this.token = null;
      if (this.noteFailedAttempt()) return;
      this.retryAfterFailure();
      return;
    }
    this.socket = socket;
    this.armHandshakeWatchdog(socket);
    socket.onopen = () => {
      if (!this.running || this.socket !== socket) return;
      this.cancelHandshakeTimer();
      this.openedAt = this.now();
      this.lastMessageAt = this.openedAt;
      this.setState('open');
      const reconnected = this.openedOnce;
      this.openedOnce = true;
      this.onOpen(reconnected);
    };
    socket.onmessage = (event) => {
      if (!this.running || this.socket !== socket) return;
      this.messagesReceived += 1;
      this.lastMessageAt = this.now();
      const message = parsePipelineMessage(event?.data);
      if (message) this.onEvent(message.type, message.content);
    };
    socket.onclose = () => {
      if (this.socket === socket) { this.socket = null; this.cancelHandshakeTimer(); }
      this.token = null;
      if (!this.running) return;
      const lived = this.openedAt ? this.now() - this.openedAt : 0;
      this.openedAt = 0;
      if (lived >= CONFIG.PIPELINE_STABLE_MS) {
        this.fastFailures = 0;
        this.failures = 0;
      } else if (this.noteFailedAttempt()) {
        // Repeated near-instant closes are the contention signature
        // (the official site or another client holding the same
        // session). Stop quietly; the fetch-only behaviour continues
        // underneath.
        return;
      }
      this.retryAfterFailure();
    };
    // An error event is always followed by close; nothing to do here.
    socket.onerror = () => {};
  }

  retryAfterFailure() {
    if (!this.running) return;
    const delay = BACKOFF_DELAYS_MS[Math.min(this.failures, BACKOFF_DELAYS_MS.length - 1)];
    this.failures += 1;
    this.setState('backoff');
    this.schedule(() => { void this.openConnection(); }, delay);
  }

  halt(state) {
    this.running = false;
    this.cancelTimer();
    this.cancelHandshakeTimer();
    this.token = null;
    this.openedAt = 0;
    const socket = this.socket;
    this.socket = null;
    if (socket) { try { socket.close(); } catch {} }
    const release = this.lockRelease;
    this.lockRelease = null;
    release?.();
    this.setState(state);
  }

  close() { this.halt('closed'); }
}
