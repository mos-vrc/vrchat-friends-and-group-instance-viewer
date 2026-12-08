// User-detail hover: pure helpers and render for the profile popup.
// No DOM access and no fetching here; app.js owns state and passes a
// plain view model in, mirroring calendar-view.js.
import { CONFIG } from './config.js';
import { escapeHtml } from './domain.js';
import { t } from './i18n.js';
import { uiText, normalizeFractionGlyphs } from './ui-format.js';

// Verified against official profile pages on 2026-12-07 (two users per
// tier, one for veteran): the highest system_trust_* tier tag decides
// the label; non-tier tags (e.g. system_trust_intermediate) are ignored.
// Labels are the official English strings the profile page itself shows.
const TRUST_TIERS = [
  ['system_trust_veteran', 'Trusted user'],
  ['system_trust_trusted', 'Known user'],
  ['system_trust_known', 'User'],
  ['system_trust_basic', 'New user'],
];

export function trustRankLabel(tags) {
  const set = new Set(Array.isArray(tags) ? tags.filter(tag => typeof tag === 'string') : []);
  for (const [tag, label] of TRUST_TIERS) if (set.has(tag)) return label;
  return 'Visitor';
}

const LANGUAGE_NAMES = {
  jpn: '日本語', eng: 'English', kor: '한국어', zho: '中文', chi: '中文',
  spa: 'Español', fra: 'Français', deu: 'Deutsch', rus: 'Русский',
  por: 'Português', ita: 'Italiano', nld: 'Nederlands', pol: 'Polski',
  tha: 'ไทย', vie: 'Tiếng Việt', ind: 'Bahasa Indonesia', ukr: 'Українська',
  tur: 'Türkçe', ara: 'العربية', hin: 'हिन्दी', fil: 'Filipino',
  msa: 'Bahasa Melayu', swe: 'Svenska', nor: 'Norsk', dan: 'Dansk',
  fin: 'Suomi', ces: 'Čeština', hun: 'Magyar', ron: 'Română',
  ell: 'Ελληνικά', heb: 'עברית', fas: 'فارسی',
  ase: 'American Sign Language', bfi: 'British Sign Language',
};

// The /profile languages field is an array of language codes (strings);
// object rows with a code-like field are tolerated. When the field is
// absent, the language_* tags carried by every user object are the
// fallback (verified live 2026-12-07: language_jpn renders as 日本語 on
// the official profile).
export function profileLanguageNames(profile, tags) {
  const names = [];
  const push = (code) => {
    const normalized = String(code || '').trim().toLowerCase();
    if (!normalized) return;
    const name = LANGUAGE_NAMES[normalized] || normalized;
    if (!names.includes(name)) names.push(name);
  };
  const rows = Array.isArray(profile?.languages) ? profile.languages : [];
  for (const row of rows) {
    if (typeof row === 'string') push(row);
    else if (row && typeof row === 'object') push(row.code || row.language || row.key || row.id);
  }
  if (!names.length && Array.isArray(tags)) {
    for (const tag of tags) {
      if (typeof tag === 'string' && tag.startsWith('language_')) push(tag.slice('language_'.length));
    }
  }
  return names;
}

// Only https links are rendered as anchors; anything else in bioLinks
// is dropped rather than linked.
export function safeBioLink(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  try {
    const url = new URL(rawUrl.trim());
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}

export function bioLinkLabel(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname}${parsed.pathname === '/' ? '' : parsed.pathname}`;
  } catch { return url; }
}

// Badge artwork (badgeImageUrl in /profile) is served from VRChat's
// asset CDN. It renders as a plain <img> with the URL as the direct
// src: no fetch, no image pool, and no host permission of any kind —
// Chrome needs no permission to display an image, only to fetch one
// from an extension page, and the v2.0.1.6/v2.0.1.7 permission routes
// (required, then optional-with-prompt) both risked making users
// distrust the add-on, which the user ruled out (2026-12-08). Only
// the verified artwork host over https is accepted; anything else
// falls back to the text chip, as does an image that fails to load
// (app.js swaps the <img> for the chip on error).
const BADGE_ARTWORK_HOSTNAME = 'assets.vrchat.com';
export function badgeArtworkUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  try {
    const url = new URL(rawUrl.trim());
    return url.protocol === 'https:' && url.hostname.toLowerCase() === BADGE_ARTWORK_HOSTNAME ? url.href : '';
  } catch { return ''; }
}

function renderNoteSection(note) {
  if (!note) return '';
  if (!note.editing) {
    return `<div class="user-detail-note">
      <div class="user-detail-note-head"><span>${escapeHtml(t('メモ'))}</span><button type="button" class="user-detail-note-edit" data-user-note-edit>${escapeHtml(t('編集'))}</button></div>
      ${note.value ? `<p class="user-detail-note-text">${escapeHtml(normalizeFractionGlyphs(note.value))}</p>` : ''}
    </div>`;
  }
  return `<div class="user-detail-note">
    <div class="user-detail-note-head"><span>${escapeHtml(t('メモ'))}</span></div>
    <textarea class="user-detail-note-input" data-user-note-input rows="4" maxlength="${note.maxLength}" ${note.saving ? 'disabled' : ''} aria-label="${escapeHtml(t('メモ'))}">${escapeHtml(note.draft)}</textarea>
    <div class="user-detail-note-actions">
      <span class="user-detail-note-count">${note.draft.length} / ${note.maxLength}</span>
      ${note.error ? `<span class="user-detail-note-error" role="alert">${escapeHtml(t(note.error))}</span>` : ''}
      <button type="button" class="user-detail-note-cancel" data-user-note-cancel ${note.saving ? 'disabled' : ''}>${escapeHtml(t('キャンセル'))}</button>
      <button type="button" class="user-detail-note-save" data-user-note-save ${note.saving || note.unknown ? 'disabled' : ''}>${escapeHtml(t(note.saving ? '保存しています…' : '保存'))}</button>
    </div>
  </div>`;
}

// view fields are pre-computed by app.js (URLs already passed through
// displayImageUrl / safeImageUrl, avatar markup already framed).
export function renderUserDetail(view) {
  if (!view) return '';
  const profileLink = (inner, className) => view.profileUrl
    ? `<a class="${className}" href="${escapeHtml(view.profileUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(t('公式プロフィールを開く'))}">${inner}</a>`
    : `<span class="${className}">${inner}</span>`;
  const banner = view.bannerUrl
    ? `<img class="user-detail-banner" data-image-src="${escapeHtml(view.bannerUrl)}" alt="" decoding="async">`
    : '<span class="user-detail-banner user-detail-banner-empty"></span>';
  const mutuals = view.mutuals
    ? `<div class="user-detail-mutuals"><span>${escapeHtml(t('相互フレンド'))} ${view.mutuals.friends}人</span><span>${escapeHtml(t('相互グループ'))} ${view.mutuals.groups}</span></div>`
    : view.mutualsFailed
      ? ''
      : `<div class="user-detail-mutuals"><span>${escapeHtml(t('取得中…'))}</span></div>`;
  const languages = view.languages?.length
    ? `<div class="user-detail-block"><h4>${escapeHtml(t('言語'))}</h4><p>${view.languages.map(name => escapeHtml(name)).join('、')}</p></div>`
    : '';
  const bio = view.bio
    ? `<div class="user-detail-block"><h4>${escapeHtml(t('自己紹介'))}</h4><p class="user-detail-bio">${escapeHtml(normalizeFractionGlyphs(view.bio))}</p></div>`
    : '';
  const links = view.bioLinks?.length
    ? `<div class="user-detail-block"><h4>${escapeHtml(t('リンク'))}</h4><ul class="user-detail-links">${view.bioLinks.map(url => `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(bioLinkLabel(url))}</a></li>`).join('')}</ul></div>`
    : '';
  const groupChipInner = view.groupChip
    ? `${view.groupChip.iconUrl ? `<img data-image-src="${escapeHtml(view.groupChip.iconUrl)}" alt="" decoding="async">` : ''}<span>${escapeHtml(normalizeFractionGlyphs(view.groupChip.name))}</span>`
    : '';
  const groupChip = view.groupChip
    ? view.groupChip.groupUrl
      ? `<a class="user-detail-group-chip" href="${escapeHtml(view.groupChip.groupUrl)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(t('公式グループページを開く'))}">${groupChipInner}</a>`
      : `<span class="user-detail-group-chip">${groupChipInner}</span>`
    : '';
  const badges = view.badges?.length
    ? `<div class="user-detail-block"><h4>${escapeHtml(t('バッジ'))}</h4><div class="user-detail-badges">${view.badges.map(badge => badge.imageUrl
        ? `<img class="user-detail-badge" src="${escapeHtml(badge.imageUrl)}" alt="${escapeHtml(normalizeFractionGlyphs(badge.name))}" title="${escapeHtml(normalizeFractionGlyphs(badge.name))}" decoding="async">`
        : `<span class="user-detail-badge-name">${escapeHtml(normalizeFractionGlyphs(badge.name))}</span>`).join('')}</div></div>`
    : '';
  return `<section class="user-detail" aria-label="${escapeHtml(t('ユーザー詳細'))}">
    <div class="user-detail-media">
      ${profileLink(banner, 'user-detail-banner-link')}
    </div>
    <div class="user-detail-body">
      <div class="user-detail-identity">
        ${profileLink(view.avatarHtml, 'user-detail-icon-link')}
        <div class="user-detail-identity-text">
          <div class="user-detail-name-row"><h3 class="user-detail-name">${escapeHtml(normalizeFractionGlyphs(view.displayName))}</h3>${groupChip}</div>
          <div class="user-detail-status"><span class="online-dot ${escapeHtml(view.statusClass)}" aria-hidden="true">●</span><span>${escapeHtml(view.statusLabel)}</span>${view.pronouns ? `<span class="user-detail-pronouns">${escapeHtml(normalizeFractionGlyphs(view.pronouns))}</span>` : ''}</div>
          <div class="user-detail-rank">${escapeHtml(view.rankLabel)}</div>
        </div>
      </div>
      ${view.statusDescription ? `<p class="user-detail-status-text">${escapeHtml(normalizeFractionGlyphs(view.statusDescription))}</p>` : ''}
      ${view.locationText ? `<div class="user-detail-location">${escapeHtml(normalizeFractionGlyphs(view.locationText))}</div>` : ''}
      ${view.lastActiveText ? `<div class="user-detail-location">${escapeHtml(uiText('lastActivity'))} ${escapeHtml(view.lastActiveText)}</div>` : ''}
      ${mutuals}
      ${languages}
      ${bio}
      ${links}
      ${badges}
      ${renderNoteSection(view.note)}
      ${view.profileFailed ? `<p class="user-detail-error">${escapeHtml(t('詳細を取得できませんでした。'))}</p>` : ''}
    </div>
    ${view.effectUrl ? `<img class="user-detail-effect" data-image-src="${escapeHtml(view.effectUrl)}" data-image-max-bytes="${CONFIG.PROFILE_EFFECT_IMAGE_MAX_BYTES}" alt="" aria-hidden="true" decoding="async">` : ''}
    <button type="button" class="user-detail-close" data-user-detail-close aria-label="${escapeHtml(t('閉じる'))}">×</button>
  </section>`;
}
