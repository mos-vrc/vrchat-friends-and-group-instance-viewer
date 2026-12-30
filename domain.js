import { PERMISSIONS, TABS } from './config.js';

export const PERMISSION_LABELS = Object.freeze({
  [PERMISSIONS.PUBLIC]: 'Public',
  [PERMISSIONS.FRIENDS]: 'Friends',
  [PERMISSIONS.FRIEND_PLUS]: 'Friends+',
  [PERMISSIONS.INVITE]: 'Invite',
  [PERMISSIONS.INVITE_PLUS]: 'Invite+',
  [PERMISSIONS.GROUP]: 'Group',
  [PERMISSIONS.GROUP_PLUS]: 'Group+',
  [PERMISSIONS.GROUP_PUBLIC]: 'GroupPublic',
  [PERMISSIONS.PRIVATE]: 'Private',
  [PERMISSIONS.OFFLINE]: 'Offline',
  [PERMISSIONS.UNKNOWN]: 'Unknown',
});

const ONLINE_STATUS = Object.freeze({
  JOIN_ME: { className: 'online-join-me', label: 'Join Me' },
  ONLINE: { className: 'online-active', label: 'Online' },
  ASK_ME: { className: 'online-ask-me', label: 'Ask Me' },
  DND: { className: 'online-dnd', label: 'Do Not Disturb' },
  WEBSITE: { className: 'online-website', label: 'OtherPlatform' },
  OFFLINE: { className: 'online-offline', label: 'Offline' },
});

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const ALLOWED_IMAGE_HOSTS = Object.freeze(new Set([
  'vrchat.com',
  'api.vrchat.cloud',
  'files.vrchat.cloud',
  // assets.vrchat.com (badge artwork) is deliberately NOT here: the
  // pool fetches through this list, and fetching that host from the
  // extension page would need a host permission. Badges render as
  // plain <img> elements instead (see badgeArtworkUrl in
  // user-detail.js), which needs no permission at all.
]));

/**
 * Only allow images served by VRChat-controlled hosts. Dynamic image URLs
 * come from API responses, so they are validated before entering an <img> src.
 */
export function safeImageUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const url = new URL(rawUrl, 'https://vrchat.com/');
    if (url.protocol !== 'https:') return '';
    const host = url.hostname.toLowerCase();
    if (!ALLOWED_IMAGE_HOSTS.has(host)) return '';
    return url.href;
  } catch {
    return '';
  }
}

// Resize only recognized, unsigned VRChat image endpoints. Preserve all other
// URLs exactly, including signed URLs and local screenshot assets.
export function sizedImageUrl(rawUrl, requestedSize = 256) {
  const safe = safeImageUrl(rawUrl);
  if (!safe) return '';
  const url = new URL(safe);
  if (!['vrchat.com', 'api.vrchat.cloud'].includes(url.hostname)
    || url.search || url.hash || url.username || url.password) return safe;
  const match = url.pathname.match(/^\/api\/1\/(?:image|file)\/(file_[0-9a-f-]+)\/(\d+)\/(?:file|\d+)$/i);
  if (!match) return safe;
  const size = [128, 256, 512].find(value => value >= requestedSize) || 512;
  return `https://vrchat.com/api/1/image/${match[1]}/${match[2]}/${size}`;
}

// The one icon priority for every user-shaped object: the set icon
// (profilePicOverride), then the current avatar thumbnail, then
// userIcon, then iconUrl. Friend rows (app.js friendAvatarUrl) and
// participant icons (views.js) both resolve through here so the two
// call sites can never drift apart. A caller whose historical chain
// had an extra fallback past iconUrl (participants fell back to
// imageUrl) keeps that fallback on its own side of this call.
export function pickUserIconUrl(user) {
  if (!user || typeof user !== 'object') return '';
  return user.profilePicOverride
    || user.currentAvatarThumbnailImageUrl
    || user.userIcon
    || user.iconUrl
    || '';
}

export function parseLocation(location) {
  if (!location || typeof location !== 'string') return null;
  if (location === 'private') return { worldId: 'private', instanceId: 'private' };
  if (location === 'offline') return { worldId: 'offline', instanceId: 'offline' };
  const separator = location.indexOf(':');
  if (separator < 0) return null;
  return {
    worldId: location.slice(0, separator),
    instanceId: location.slice(separator + 1),
  };
}

export function parseGroupId(location) {
  const match = /~group\(([^)]+)\)/.exec(location || '');
  return match?.[1] || undefined;
}

export function parseGroupAccessType(location) {
  const match = /~groupAccessType\((members|plus|public)\)/.exec(location || '');
  return match?.[1] || 'members';
}

export function parseRegion(location) {
  const match = /~region\(([^)]+)\)/.exec(location || '');
  return match?.[1] || undefined;
}

export function regionLabel(region) {
  if (!region) return '';
  return region === 'use' ? 'USE' : region === 'usw' ? 'USW' : String(region).toUpperCase();
}

export function resolveFriendLocation(friend) {
  if (!friend) return '';
  if (friend.location === 'traveling') return friend.travelingToLocation || '';
  return friend.location || '';
}

// GET /api/1/auth/user does not carry the friend-shaped fields the
// friend entries have, so the signed-in user's intake normalization
// synthesizes them here, at the one place the /auth/user result enters
// state.user. Friend objects never pass through here. Three gaps are
// covered:
// - `location`: self's whereabouts live in the nested `presence`
//   object (`world` + `instance`, or `travelingToWorld` +
//   `travelingToInstance` while travelling); the top-level field the
//   location consumers read does not exist.
// - `platform`: the current platform likewise rides in
//   `presence.platform`; without it the status classification never
//   reaches OtherPlatform for self (`last_platform` is a different,
//   stale signal and stays ignored).
// - the effective icon: /auth/user carries the user's set icon as
//   `iconUrl`, but the shared icon priority (pickUserIconUrl:
//   profilePicOverride, then the avatar thumbnail, then userIcon,
//   then iconUrl) never reaches
//   it because the avatar thumbnail shadows it. The friend-list shape
//   carries only `iconUrl`, so friends show their set icon. When self
//   has no profilePicOverride / userIcon, the avatar thumbnail is
//   dropped from the normalized copy so `iconUrl` becomes the
//   effective icon, exactly like the friend shape. The shared
//   priority itself is not changed.
// Existing top-level values always win; the API object is never
// mutated.
export function selfUserWithPresenceLocation(user) {
  if (!user || typeof user !== 'object') return user;
  const presence = user.presence && typeof user.presence === 'object' ? user.presence : null;
  let result = user;

  if (presence
    && !(typeof result.platform === 'string' && result.platform)
    && typeof presence.platform === 'string' && presence.platform) {
    result = { ...result, platform: presence.platform };
  }

  if (!(typeof result.profilePicOverride === 'string' && result.profilePicOverride)
    && !(typeof result.userIcon === 'string' && result.userIcon)
    && typeof result.iconUrl === 'string' && result.iconUrl
    && typeof result.currentAvatarThumbnailImageUrl === 'string' && result.currentAvatarThumbnailImageUrl) {
    result = { ...result, currentAvatarThumbnailImageUrl: '' };
  }

  if (typeof result.location === 'string' && result.location) return result;
  if (!presence) return result;
  const travelingWorld = typeof presence.travelingToWorld === 'string' ? presence.travelingToWorld : '';
  const travelingInstance = typeof presence.travelingToInstance === 'string' ? presence.travelingToInstance : '';
  if (travelingWorld && travelingInstance) {
    return { ...result, location: 'traveling', travelingToLocation: `${travelingWorld}:${travelingInstance}` };
  }
  const world = typeof presence.world === 'string' ? presence.world : '';
  const instance = typeof presence.instance === 'string' ? presence.instance : '';
  if (world && instance) return { ...result, location: `${world}:${instance}` };
  return result;
}

export function normalizeFriends(friends) {
  const seen = new Set();
  return (Array.isArray(friends) ? friends : []).filter((friend) => {
    if (!friend?.id || seen.has(friend.id)) return false;
    seen.add(friend.id);
    return true;
  }).map((friend) => {
    if (friend.location !== 'traveling') return friend;
    return { ...friend, location: friend.travelingToLocation || '' };
  });
}

export function deriveCanJoin(friend) {
  const location = resolveFriendLocation(friend);
  return Boolean(location && location !== 'offline' && location !== 'private');
}

export function parseUserOwnerId(location) {
  const match = /(hidden|friends|private)\(([^)]+)\)/.exec(location || '');
  const id = match?.[2];
  return typeof id === 'string' && id.startsWith('usr_') ? id : undefined;
}

export function extractHumanOwnerId(instanceData, location = '') {
  const candidates = [
    instanceData?.ownerId,
    instanceData?.creatorId,
    instanceData?.owner?.id,
    instanceData?.creator?.id,
    instanceData?.hidden,
    instanceData?.friends,
    instanceData?.private,
    parseUserOwnerId(location),
  ];
  return candidates.find((value) => typeof value === 'string' && value.startsWith('usr_'));
}

export function classifyPermission(location, instanceData = null) {
  const parsed = parseLocation(location);
  if (!parsed) return PERMISSIONS.UNKNOWN;
  if (parsed.worldId === 'private') return PERMISSIONS.PRIVATE;
  if (parsed.worldId === 'offline' || !parsed.instanceId) return PERMISSIONS.OFFLINE;

  const groupId = instanceData?.ownerId?.startsWith?.('grp_') ? instanceData.ownerId : parseGroupId(location);
  const groupAccess = instanceData?.groupAccessType || (groupId ? parseGroupAccessType(location) : undefined);
  if (instanceData?.type === 'group' || groupId || groupAccess) {
    if (groupAccess === 'public') return PERMISSIONS.GROUP_PUBLIC;
    if (groupAccess === 'plus') return PERMISSIONS.GROUP_PLUS;
    return PERMISSIONS.GROUP;
  }

  const instanceId = parsed.instanceId;
  if (instanceId.includes('hidden')) return PERMISSIONS.FRIEND_PLUS;
  if (instanceId.includes('friends')) return PERMISSIONS.FRIENDS;
  if (instanceId.includes('private')) {
    return instanceId.includes('canRequestInvite') ? PERMISSIONS.INVITE_PLUS : PERMISSIONS.INVITE;
  }
  if (instanceId.includes('public') || !instanceId.includes('~')) return PERMISSIONS.PUBLIC;
  if (/~region\((?:jp|us|use|usw|eu)\)/.test(instanceId)) return PERMISSIONS.PUBLIC;
  return PERMISSIONS.UNKNOWN;
}

export function permissionLabel(permission) {
  return PERMISSION_LABELS[permission] || permission || 'Unknown';
}

export function permissionBadgeClass(permission) {
  const normalized = permission || PERMISSIONS.UNKNOWN;
  return `perm-${normalized.replace(/_/g, '-').replace(/\+/g, '-plus')}`;
}

export function onlineStatusInfo(friend) {
  const rawStatus = String(friend?.status || friend?.state || '').trim().toLowerCase();
  const platform = String(friend?.platform || '').trim().toLowerCase();

  // `platform: "web"` is the current-platform signal we can use for the
  // website activity state. `last_platform` is intentionally ignored because
  // it describes the last platform used, not necessarily the current one.
  if (platform === 'web'
    || rawStatus === 'on website' || rawStatus === 'on_website' || rawStatus === 'web') {
    return ONLINE_STATUS.WEBSITE;
  }

  switch (rawStatus) {
    case 'active':
    case 'online':
      return ONLINE_STATUS.ONLINE;
    case 'join me':
    case 'join_me':
      return ONLINE_STATUS.JOIN_ME;
    case 'ask me':
    case 'ask_me':
      return ONLINE_STATUS.ASK_ME;
    case 'busy':
    case 'do not disturb':
    case 'do_not_disturb':
      return ONLINE_STATUS.DND;
    case 'offline':
    case '':
      return ONLINE_STATUS.OFFLINE;
    default:
      return ONLINE_STATUS.OFFLINE;
  }
}

export function friendStateText(friend) {
  // `location: "offline"` is also used when a friend is active on the
  // VRChat website. In that case the visible secondary label should describe
  // the actual activity state instead of the location-derived permission.
  if (onlineStatusInfo(friend).className === ONLINE_STATUS.WEBSITE.className) {
    return ONLINE_STATUS.WEBSITE.label;
  }
  const permission = classifyPermission(resolveFriendLocation(friend));
  // The same location shape is reported for friends who are active
  // outside a world on other platforms (e.g. the mobile app): the status
  // says online while the location stays "offline". Showing the
  // location-derived "Offline" next to a green dot contradicts the
  // status, so use the activity-state label, like the website case.
  if (permission === PERMISSIONS.OFFLINE && friendIsOnline(friend)) {
    return onlineStatusInfo(friend).label;
  }
  return permissionLabel(permission);
}

export function friendIsOnline(friend) {
  return onlineStatusInfo(friend).className !== ONLINE_STATUS.OFFLINE.className;
}

// The sidebar's two status toggles (Offline を表示 / OtherPlatform
// を表示) as one predicate. The friend rows and the pinned self row
// share it, so the signed-in user is filtered exactly like a friend:
// an OtherPlatform self disappears with the OtherPlatform toggle off
// and comes back with it on. The toggles arrive as the raw checkbox
// states, so an absent checkbox (undefined) reads as off, matching
// the sidebar's existing inline checks.
export function sidebarStatusToggleAllows(user, { showOffline, showOnWebsite } = {}) {
  if (!friendIsOnline(user) && !showOffline) return false;
  if (!showOnWebsite && onlineStatusInfo(user).className === ONLINE_STATUS.WEBSITE.className) return false;
  return true;
}

export function normalizeUser(user, friendMap = null) {
  if (!user) return null;
  if (typeof user === 'string') {
    const friend = friendMap?.get(user);
    return friend || { id: user, displayName: user };
  }
  return user;
}

export function uniqueUsers(users) {
  const seen = new Set();
  return (users || []).filter((user) => {
    if (!user?.id || seen.has(user.id)) return false;
    seen.add(user.id);
    return true;
  });
}

// Whether the signed-in user themself is present at an entry's location.
// Self's own location comes from /auth/user and is never masked, while a
// friend in an invite-only instance reports the literal location
// 'private' and all such friends share the single Private entry. An
// invite / invite-plus self location therefore matches that entry by
// permission rather than by string equality — the same bucket the
// friends themselves are already merged into.
export function selfUserAtEntry(selfUser, entry) {
  if (!selfUser?.id || !entry?.location) return false;
  const location = resolveFriendLocation(selfUser);
  if (!location || location === 'offline') return false;
  if (location === entry.location) return true;
  if (entry.location !== 'private') return false;
  const permission = classifyPermission(location);
  return permission === PERMISSIONS.INVITE || permission === PERMISSIONS.INVITE_PLUS;
}

// Where a sidebar-row click should focus: the target tab and the
// location to look up there, or null when the click must do nothing.
// These are the rules the click handler has always applied to friend
// rows (offline or location-less rows are inert; a favorite friend
// focuses through Favorite+, everyone else through All). Two branches
// exist only for the signed-in user's own row, whose data arrives in
// the /auth/user shape and who is never in the favorites set:
// - Self active on another platform reports the offline-shaped
//   location ('offline:offline' after the presence synthesis) where a
//   website friend reports plain 'offline'. There is no instance to
//   focus, so the click does nothing, exactly as it does for a
//   website friend whose 'offline' location returns null above.
// - Without the Favorite+ branch self would always land on All (self
//   is not a favorite). Per the user's instruction (2026-12-30), self
//   in a Friends+ / Private instance focuses through the Favorite+
//   tab instead; every other state follows the friend rule unchanged.
export function friendFocusTarget(user, state) {
  if (!user || !friendIsOnline(user)) return null;
  const location = resolveFriendLocation(user);
  if (!location || location === 'offline') return null;
  const isSelf = Boolean(state?.user?.id) && user.id === state.user.id;
  const permission = classifyPermission(location);
  if (isSelf && permission === PERMISSIONS.OFFLINE) return null;
  const selfFavoritePlus = isSelf && (permission === PERMISSIONS.FRIEND_PLUS
    || permission === PERMISSIONS.INVITE
    || permission === PERMISSIONS.INVITE_PLUS);
  const tab = selfFavoritePlus || state?.favorites?.has(user.id)
    ? TABS.FAVORITE_PLUS
    : TABS.ALL;
  return { tab, location };
}

// Whether an instance entry is the one a row click should focus.
// String equality covers friends (including the shared 'private'
// entry, whose location is the masked literal friends report). Self's
// own location is never masked, so against that shared entry equality
// can never hold; self matches by permission instead, the same rule
// the participant list uses (selfUserAtEntry).
export function focusEntryMatches(entry, user, state) {
  if (!entry || !user) return false;
  if (entry.location === resolveFriendLocation(user)) return true;
  return Boolean(state?.user?.id) && user.id === state.user.id && selfUserAtEntry(user, entry);
}

export function effectiveInstanceUserCount(entry, friendMap = new Map(), selfUser = null) {
  if (!entry) return 0;

  const reportedCounts = [
    entry.users,
    entry.instanceData?.n_users,
    entry.instanceData?.userCount,
  ]
    .filter(Number.isFinite)
    .map((value) => Math.max(0, Math.trunc(value)));

  const apiUsers = Array.isArray(entry.instanceData?.users)
    ? entry.instanceData.users
      .map((user) => normalizeUser(user, friendMap))
      .filter(Boolean)
    : [];

  // Friends grouped into `entry.friends` come from the current friend-location
  // list, so they are known to be present at this exact location. An Instance
  // `users` list, when available, is also explicit presence data. The total
  // user count must never be lower than this deduplicated known-present set.
  // The signed-in user themself joins the known-present set when they are
  // at this location: the deduplication keeps the count exact when an
  // Instance `users` list already names them, and the reported totals
  // (server-side occupancy, which includes self) stay in the max() below,
  // so self is never counted twice.
  const knownPresent = [
    ...(entry.friends || []),
    ...apiUsers,
  ];
  if (selfUser && selfUserAtEntry(selfUser, entry)) knownPresent.push(selfUser);
  const knownPresentCount = uniqueUsers(knownPresent).length;

  return Math.max(knownPresentCount, ...reportedCounts, 0);
}

export function slimWorld(world) {
  if (!world || typeof world !== 'object') return null;
  return {
    id: world.id,
    name: world.name || world.id,
    authorName: typeof world.authorName === 'string' ? world.authorName : '',
    thumbnailImageUrl: world.thumbnailImageUrl || world.imageUrl || '',
    capacity: Number.isFinite(world.capacity) ? world.capacity : undefined,
    hardCapacity: deriveHardCapacity(world.capacity),
  };
}

export function deriveHardCapacity(capacity) {
  if (!Number.isFinite(capacity)) return undefined;
  return capacity === 1 ? 1 : 2 * capacity;
}

export function buildLocations(friendMap, groupInstances, cacheReader = {}) {
  const byLocation = new Map();
  const getCachedInstance = typeof cacheReader.getCachedInstance === 'function'
    ? cacheReader.getCachedInstance.bind(cacheReader)
    : () => null;
  const getCachedWorld = typeof cacheReader.getCachedWorld === 'function'
    ? cacheReader.getCachedWorld.bind(cacheReader)
    : () => null;

  for (const [location, friends] of friendMap.entries()) {
    const parsed = parseLocation(location) || {};
    const cachedInstance = getCachedInstance(location);
    byLocation.set(location, {
      location,
      source: 'friend',
      friends: [...friends],
      instanceData: cachedInstance,
      instanceDetailsLoaded: cachedInstance ? true : undefined,
      world: parsed.worldId ? getCachedWorld(parsed.worldId) : null,
    });
  }

  for (const raw of Array.isArray(groupInstances) ? groupInstances : []) {
    const location = raw?.location || raw?.instanceId;
    if (!location) continue;
    const current = byLocation.get(location);
    const cachedInstance = current?.instanceDetailsLoaded ? current.instanceData : getCachedInstance(location);
    const instanceData = cachedInstance || raw;
    const parsed = parseLocation(location) || {};
    byLocation.set(location, {
      location,
      source: current ? 'friend+group' : 'group',
      friends: current?.friends || [],
      instanceData,
      // Group-list rows are summaries, even if they happen to include users.
      instanceDetailsLoaded: Boolean(cachedInstance),
      world: current?.world || getCachedWorld(parsed.worldId) || slimWorld(raw?.world),
    });
  }

  return [...byLocation.values()].map((entry) => {
    const parsed = parseLocation(entry.location) || {};
    const data = entry.instanceData || {};
    const groupId = data.ownerId?.startsWith?.('grp_') ? data.ownerId : parseGroupId(entry.location);
    const ownerId = extractHumanOwnerId(data, entry.location);
    const groupAccessType = data.groupAccessType || (groupId ? parseGroupAccessType(entry.location) : undefined);
    const permission = classifyPermission(entry.location, { ...data, ownerId: groupId || ownerId || data.ownerId, groupAccessType });
    const userCount = Number.isFinite(data.n_users) ? data.n_users : Number.isFinite(data.userCount) ? data.userCount : undefined;
    const normalized = {
      ...entry,
      worldId: parsed.worldId,
      instanceId: parsed.instanceId,
      instanceName: data.displayName || data.name || '',
      region: data.photonRegion || data.region || parseRegion(entry.location),
      permission,
      permissionLabel: permissionLabel(permission),
      groupId,
      ownerId,
      groupName: data.groupName || data.group?.name || '',
      groupAccessType,
      users: userCount,
      capacity: Number.isFinite(data.capacity) ? data.capacity : entry.world?.capacity,
      world: entry.world || slimWorld(data.world),
    };
    normalized.users = effectiveInstanceUserCount(normalized);
    return normalized;
  });
}

export function instanceNeedsDetails(entry) {
  return Boolean(entry && (!entry.instanceData || entry.instanceDetailsLoaded === false));
}

export function mergeInstanceData(entry, data) {
  if (!entry || !data) return false;
  const parsed = parseLocation(entry.location) || {};
  entry.instanceData = data;
  entry.instanceDetailsLoaded = true;
  entry.worldId = data.worldId || parsed.worldId;
  entry.instanceId = data.instanceId || data.id || parsed.instanceId;
  entry.instanceName = data.displayName || data.name || entry.instanceName || '';
  entry.region = data.photonRegion || data.region || parseRegion(entry.location);
  entry.permission = classifyPermission(entry.location, data);
  entry.permissionLabel = permissionLabel(entry.permission);
  entry.groupId = data.ownerId?.startsWith?.('grp_') ? data.ownerId : (parseGroupId(entry.location) || entry.groupId);
  entry.ownerId = extractHumanOwnerId(data, entry.location) || entry.ownerId;
  entry.groupName = data.groupName || data.group?.name || entry.groupName || '';
  entry.groupAccessType = data.groupAccessType || (entry.groupId ? parseGroupAccessType(entry.location) : entry.groupAccessType);
  entry.users = Number.isFinite(data.n_users) ? data.n_users : Number.isFinite(data.userCount) ? data.userCount : entry.users;
  entry.users = effectiveInstanceUserCount(entry);
  entry.capacity = Number.isFinite(data.capacity) ? data.capacity : entry.capacity;
  if (data.world) entry.world = slimWorld(data.world) || entry.world;
  return true;
}

export function instanceOwnerId(entry) {
  const ownerId = entry?.ownerId;
  return typeof ownerId === 'string' && ownerId.startsWith('usr_')
    ? ownerId : extractHumanOwnerId(entry?.instanceData, entry?.location);
}

export function isFavoriteUser(user, favorites) {
  return Boolean(user?.id && favorites?.has(user.id));
}

export function instanceHasFavorite(entry, favorites, friendMap = new Map()) {
  if (!entry?.location) return false;
  const currentFriends = friendMap ? [...friendMap.values()] : [];

  // Favorite+ is based on a Favorite friend who is currently at this exact
  // location. The instance owner is deliberately NOT an eligibility signal: 
  // an instance owner remains the creator of the instance even after leaving
  // it, so ownerId alone can point at a Favorite friend who is now elsewhere.
  return currentFriends.some((friend) => (
    friend?.id
    && favorites?.has(friend.id)
    && resolveFriendLocation(friend) === entry.location
  ));
}

export function currentFriendParticipants(entry, friendMap = new Map()) {
  const apiUsers = Array.isArray(entry?.instanceData?.users)
    ? entry.instanceData.users.map((user) => normalizeUser(user, friendMap)).filter(Boolean)
    : [];
  const combined = uniqueUsers([...(entry?.friends || []), ...apiUsers]);
  const friendIds = new Set(friendMap ? friendMap.keys() : []);
  return combined.filter((user) => friendIds.has(user?.id));
}

export function instanceUserCountForSort(entry, friendMap = new Map()) {
  return effectiveInstanceUserCount(entry, friendMap);
}

export function friendsCountForEntry(entry, state, friendMap = new Map()) {
  let friends = currentFriendParticipants(entry, friendMap);
  if (state.tab === TABS.FAVORITE_ONLY || state.tab === TABS.FAVORITE_PLUS) {
    if (state.tab === TABS.FAVORITE_ONLY) {
      friends = friends.filter((friend) => state.favorites.has(friend.id));
    }
  }
  return uniqueUsers(friends).length;
}

// Owner information is independent of online status and Instance users.
export function needsNonFriendOwnerProfile(entry, friendMap = new Map(), state = {}) {
  if (!entry || state.showNonFriendOwners === false || state.tab === TABS.FAVORITE_ONLY) return false;
  const ownerId = instanceOwnerId(entry);
  // Self needs no profile fetch: while 「自分の居場所を表示」 is on, an
  // owner who is the signed-in user appears in the participant list.
  if (state.showSelfLocation && ownerId && ownerId === state.user?.id) return false;
  return Boolean(ownerId && !friendMap.has(ownerId) && !entry.ownerUser && !entry.ownerUserLoaded);
}

export function nonFriendOwnerForEntry(entry, state, friendMap = new Map()) {
  if (!entry || state.showNonFriendOwners === false || state.tab === TABS.FAVORITE_ONLY) return null;
  const id = instanceOwnerId(entry);
  if (!id || friendMap.has(id)) return null;
  // While 「自分の居場所を表示」 is on, self is never framed as a
  // non-friend owner: they are already in the participant list.
  if (state.showSelfLocation && id === state.user?.id) return null;
  const known = [entry.ownerUser, entry.instanceData?.owner, entry.instanceData?.creator,
    ...(Array.isArray(entry.instanceData?.users) ? entry.instanceData.users : [])]
    .find(user => user && typeof user === 'object' && user.id === id);
  return known || {id, displayName:id};
}

export function participantsForEntry(entry, state, friendMap) {
  if ((state.tab === TABS.FAVORITE_PLUS || state.tab === TABS.FAVORITE_ONLY)
    && !instanceHasFavorite(entry, state.favorites, friendMap)) {
    return [];
  }

  const apiUsers = Array.isArray(entry?.instanceData?.users)
    ? entry.instanceData.users.map((user) => normalizeUser(user, friendMap))
    : [];
  // With 「自分の居場所を表示」 on, the signed-in user joins the
  // participants of the instance they are in. uniqueUsers deduplicates
  // against an Instance `users` list that already names them. The
  // Favorite-tab filtering below keeps self as the one non-friend
  // exception (2.1.0.6; see the branch comment).
  const present = [...(entry?.friends || []), ...apiUsers];
  if (state.showSelfLocation && state.user && selfUserAtEntry(state.user, entry)) {
    present.push(state.user);
  }
  const combined = uniqueUsers(present);
  const ownerId = instanceOwnerId(entry);
  if (state.tab === TABS.FAVORITE_PLUS || state.tab === TABS.FAVORITE_ONLY) {
    const friendIds = new Set(state.friends.map((friend) => friend.id).filter(Boolean));
    // 「自分の居場所を表示」 on: self joins the Favorite tabs too, under
    // the same conditions as the All tab (2.1.0.6 — the 2.1.0.4
    // friends-only decision for these tabs was superseded by the
    // user's 2026-12-30 report). Self reaches `combined` only when the
    // toggle is on and self is at this entry, so this exception cannot
    // leak self into the list while the toggle is off.
    const isSelf = (user) => Boolean(state.showSelfLocation && state.user?.id && user.id === state.user.id);
    const selectedFriends = combined
      .filter((user) => friendIds.has(user.id) || isSelf(user))
      .filter((user) => state.tab !== TABS.FAVORITE_ONLY || state.favorites.has(user.id) || isSelf(user));

    return uniqueUsers(selectedFriends);
  }

  // Non-friend owners belong in a separate information frame, never in the
  // normal participant list, even when users explicitly includes the owner.
  // The signed-in user is the one exception while 「自分の居場所を表示」
  // is on: self stays in the participant list even as the owner, and the
  // owner frame below stays empty for self instead of duplicating them.
  return combined.filter(user => user.id !== ownerId || friendMap.has(user.id)
    || (state.showSelfLocation && user.id === state.user?.id));
}

export function sortParticipants(entry, participants, state) {
  const ownerId = instanceOwnerId(entry);
  const friendIds = new Set(state.friends.map((friend) => friend.id).filter(Boolean));
  const rank = (user) => {
    if (ownerId && user?.id === ownerId) return 0;
    if (isFavoriteUser(user, state.favorites)) return 1;
    if (user?.id && friendIds.has(user.id)) return 2;
    return 3;
  };

  return [...(participants || [])].sort((a, b) => {
    const rankDiff = rank(a) - rank(b);
    if (rankDiff) return rankDiff;
    return String(a?.displayName || a?.username || a?.id || '').localeCompare(
      String(b?.displayName || b?.username || b?.id || ''),
      'ja',
    );
  });
}

export function filterAndSortInstances(instances, state, friendMap) {
  let data = [...(instances || [])];
  if (state.tab === TABS.FAVORITE_PLUS || state.tab === TABS.FAVORITE_ONLY) {
    data = data.filter((entry) => instanceHasFavorite(entry, state.favorites, friendMap));
  } else if (state.tab === TABS.GROUPS) {
    data = data.filter((entry) => Boolean(entry.groupId));
  }

  const privateInstances = data.filter((entry) => entry.permission === PERMISSIONS.PRIVATE);
  const sortable = data.filter((entry) => entry.permission !== PERMISSIONS.PRIVATE);

  // Precompute all comparator inputs once. The previous implementation called
  // friendsCountForEntry()/instanceUserCountForSort() repeatedly from Array.sort
  // comparators; with many instances that becomes unnecessarily expensive.
  const decorated = sortable.map((entry, index) => ({
    entry,
    index,
    friendCount: friendsCountForEntry(entry, state, friendMap),
    userCount: instanceUserCountForSort(entry, friendMap),
  }));

  const byNameThenOrder = (a, b) => {
    const nameDiff = String(a.entry.world?.name || a.entry.worldId || '').localeCompare(
      String(b.entry.world?.name || b.entry.worldId || ''),
      'ja',
    );
    return nameDiff || a.index - b.index;
  };

  if (state.sort === 'users_desc') {
    decorated.sort((a, b) => (
      b.userCount - a.userCount
      || b.friendCount - a.friendCount
      || byNameThenOrder(a, b)
    ));
  } else {
    const friendVisibilityRank = (item) => item.friendCount > 0 ? 0 : 1;
    decorated.sort((a, b) => (
      friendVisibilityRank(a) - friendVisibilityRank(b)
      || b.friendCount - a.friendCount
      || b.userCount - a.userCount
      || byNameThenOrder(a, b)
    ));
  }

  return decorated.map((item) => item.entry).concat(privateInstances);
}

export function createFriendLocationMap(friends) {
  const map = new Map();
  for (const friend of friends || []) {
    const location = resolveFriendLocation(friend);
    if (!location || location === 'offline') continue;
    const current = map.get(location);
    if (current) current.push(friend);
    else map.set(location, [friend]);
  }
  return map;
}
