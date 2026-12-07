// Optional host permission for VRChat's asset CDN (assets.vrchat.com),
// which serves the official badge artwork shown in the user-detail
// hover. The host is declared under optional_host_permissions, NOT
// host_permissions: Chrome disables an extension for every installed
// user when an update ADDS a required host permission, until each user
// re-approves it (that is what v2.0.1.6 did to updating users). An
// optional permission never triggers that disable, and a grant made
// while the host was still a required permission persists, so users
// who already approved it keep badge images with no prompt.
//
// Flow: the page checks chrome.permissions.contains() when a hover
// opens. If the permission is missing and the opened hover actually
// has badge images to render, chrome.permissions.request() fires from
// that click-initiated flow, at most once per page session. While the
// permission is not granted, asset-CDN URLs are blanked out before
// they reach the image pool, so no load is attempted (and no console
// error is produced); badges render as the text chips instead.

export const ASSETS_HOST_ORIGIN = 'https://assets.vrchat.com/*';
export const ASSETS_HOSTNAME = 'assets.vrchat.com';

export function isAssetsHostUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try { return new URL(rawUrl).hostname.toLowerCase() === ASSETS_HOSTNAME; }
  catch { return false; }
}

// Return '' for asset-CDN URLs while the permission is not granted;
// every other URL passes through untouched.
export function gateAssetsUrl(rawUrl, granted) {
  if (granted || !rawUrl) return rawUrl || '';
  return isAssetsHostUrl(rawUrl) ? '' : rawUrl;
}

// chrome.permissions predates promise-style APIs in some Chrome
// versions; accept either the promise or the callback form.
function invokePermissions(fn) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (value) => { if (!settled) { settled = true; resolve(value); } };
    try {
      const result = fn(done);
      if (result && typeof result.then === 'function') result.then(done, reject);
    } catch (error) { reject(error); }
  });
}

export class AssetsPermissionGate {
  // api defaults to chrome.permissions; tests inject a stub.
  constructor(api = globalThis.chrome?.permissions) {
    this.api = api || null;
    this.known = null;       // null = not checked yet; otherwise the last known grant state
    this.requested = false;  // the prompt fires at most once per page session
    this.checking = null;    // in-flight contains() promise, deduped
  }

  grantedSync() { return this.known === true; }

  async check() {
    if (!this.api) { this.known = false; return false; }
    if (!this.checking) {
      this.checking = (async () => {
        try {
          this.known = Boolean(await invokePermissions(cb => this.api.contains({ origins: [ASSETS_HOST_ORIGIN] }, cb)));
        } catch { this.known = false; }
        this.checking = null;
        return this.known;
      })();
    }
    return this.checking;
  }

  async requestOnce() {
    if (this.known === true) return true;
    if (this.requested) return this.known === true;
    this.requested = true;
    if (!this.api) { this.known = false; return false; }
    try {
      this.known = Boolean(await invokePermissions(cb => this.api.request({ origins: [ASSETS_HOST_ORIGIN] }, cb)));
    } catch {
      // The prompt could not be shown (e.g. no user activation left);
      // fall back to the silent state so the UI stays consistent.
      try {
        this.known = Boolean(await invokePermissions(cb => this.api.contains({ origins: [ASSETS_HOST_ORIGIN] }, cb)));
      } catch { this.known = false; }
    }
    return this.known === true;
  }
}
