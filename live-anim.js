// Motion for ライブ更新 (live pipeline) re-renders. When a friend event
// changes the displayed lists, the render itself stays the ordinary
// keyed patchMarkup pass — this module only wraps it: capture() runs
// immediately before the patch, play() immediately after, and the
// in-between DOM diff is turned into short transform/opacity motion.
//
// - A keyed card that kept its node but changed position glides there
//   (FLIP: invert the delta as a transform, then transition it out).
// - A keyed card that is new to the container fades/slides in.
// - A card named by the caller (the friend who changed, and the
//   instance card they joined) gets a brief highlight pulse.
// - Cards that leave are NOT animated: patchMarkup removes their
//   nodes in the same pass, and deferring removal would mean
//   restructuring the patch flow. They simply disappear, exactly as
//   they did before this module existed.
//
// Safety rails: only transform, opacity and box-shadow are touched —
// never image sources or data-image-src, so the icon-frame blink fix
// (dom.js) and the ImageController swap timing are unaffected. Any
// later render strips the transient inline styles/classes again via
// patchElement's attribute sync, so nothing can get stuck. When the
// user prefers reduced motion the animator is a complete no-op.

const KEYED_SELECTOR = '[data-friend-id], [data-location], [data-friend-group]';
const FLIP_MS = 240;
const ENTER_MS = 220;
const FLASH_MS = 900;

// The elements whose positions FLIP tracks: a container's direct
// children, plus the instance cards inside a tile-layout grid
// wrapper (.instance-card-grid, 2.1.0.15) — the wrapper itself
// carries no key; its cards are the moving parts, one level down.
function flipChildren(root) {
  const out = [];
  for (const child of root.children) {
    out.push(child);
    if (child.classList?.contains('instance-card-grid')) out.push(...child.children);
  }
  return out;
}

// The card keys dom.js patchChildren uses, restricted to the card
// kinds this animator handles (world / notification rows stay still).
function cardKey(node) {
  if (!node || node.nodeType !== 1) return '';
  const data = node.dataset || {};
  const raw = (data.friendId ? 'friend:' + data.friendId : '')
    || (data.location ? 'location:' + data.location : '')
    || (data.friendGroup ? 'group:' + data.friendGroup : '');
  return raw || '';
}

export function createLiveAnimator({
  containers = [],
  setTimeoutFn = (fn, ms) => setTimeout(fn, ms),
  clearTimeoutFn = (id) => clearTimeout(id),
  reducedMotion = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
} = {}) {
  const roots = containers.filter(Boolean);
  // Cleanup timers per element, one slot per animation kind, so a
  // highlight landing on a card that is also gliding never cancels
  // the glide's cleanup (or the other way round).
  const timers = new Map();
  let snapshot = null;

  function track(el, kind, ms, done) {
    let slots = timers.get(el);
    if (!slots) { slots = new Map(); timers.set(el, slots); }
    const previous = slots.get(kind);
    if (previous !== undefined) clearTimeoutFn(previous);
    const id = setTimeoutFn(() => {
      slots.delete(kind);
      if (!slots.size) timers.delete(el);
      done();
    }, ms);
    slots.set(kind, id);
  }

  // Force every in-flight animation to its end state. Called before a
  // new capture so a burst of flushes never stacks transforms.
  function settle() {
    for (const [el, slots] of [...timers]) {
      for (const id of slots.values()) clearTimeoutFn(id);
      el.style.transition = '';
      el.style.transform = '';
      el.classList.remove('live-flip-active', 'live-enter', 'live-change');
    }
    timers.clear();
  }

  function capture() {
    settle();
    snapshot = roots.map((root) => {
      const keys = new Set();
      for (const el of root.querySelectorAll(KEYED_SELECTOR)) {
        const k = cardKey(el);
        if (k) keys.add(k);
      }
      const flip = new Map();
      for (const child of flipChildren(root)) {
        const k = cardKey(child);
        if (!k) continue;
        const rect = child.getBoundingClientRect();
        flip.set(k, { el: child, top: rect.top, left: rect.left });
      }
      return { root, flip, keys };
    });
  }

  function flipElement(el, dx, dy) {
    el.classList.add('live-flip-active');
    el.style.transition = 'none';
    el.style.transform = `translate(${dx}px, ${dy}px)`;
    void el.offsetWidth;
    el.style.transition = `transform ${FLIP_MS}ms ease`;
    el.style.transform = '';
    track(el, 'flip', FLIP_MS + 80, () => {
      el.style.transition = '';
      el.style.transform = '';
      el.classList.remove('live-flip-active');
    });
  }

  function enterElement(el) {
    el.classList.remove('live-enter');
    void el.offsetWidth;
    el.classList.add('live-enter');
    track(el, 'enter', ENTER_MS + 80, () => el.classList.remove('live-enter'));
  }

  function flashElement(el) {
    el.classList.remove('live-change');
    void el.offsetWidth;
    el.classList.add('live-change');
    track(el, 'change', FLASH_MS + 80, () => el.classList.remove('live-change'));
  }

  function play({ highlightKeys = [] } = {}) {
    const snaps = snapshot;
    snapshot = null;
    if (!snaps || reducedMotion()) return;
    const wanted = new Set(highlightKeys.filter(Boolean));
    for (const { root, flip, keys } of snaps) {
      const handled = new Set();
      for (const child of flipChildren(root)) {
        const k = cardKey(child);
        if (!k) continue;
        handled.add(child);
        const prev = flip.get(k);
        if (prev && prev.el === child) {
          const rect = child.getBoundingClientRect();
          const dx = prev.left - rect.left;
          const dy = prev.top - rect.top;
          if (Math.abs(dx) > 1 || Math.abs(dy) > 1) flipElement(child, dx, dy);
        } else if (!keys.has(k)) {
          enterElement(child);
        }
      }
      // Friend rows nested inside location sections are new nodes
      // after a cross-section move; they only get the enter fade.
      for (const el of root.querySelectorAll(KEYED_SELECTOR)) {
        if (handled.has(el)) continue;
        const k = cardKey(el);
        if (k && !keys.has(k)) enterElement(el);
      }
      if (wanted.size) {
        for (const el of root.querySelectorAll(KEYED_SELECTOR)) {
          if (wanted.has(cardKey(el))) flashElement(el);
        }
      }
    }
  }

  return { capture, play, settle };
}
