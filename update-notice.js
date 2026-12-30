import { escapeHtml } from './domain.js';
import { t } from './i18n.js';

// One storage key holds the version whose announcement the user closed
// with 再表示しない checked. Nothing account-specific is stored.
export const UPDATE_NOTICE_KEY = 'vrc_viewer_update_notice_v1';

// Announcement lines per version. A version with no entry never shows
// a window. Lines are UI source text: they render through t(), so the
// English wording lives in i18n.js next to the other UI strings.
// The whole 2.1.0.x line is one unreleased cumulative set, so every
// version in it carries the same frozen lines via one shared constant
// instead of a copy per version.
const CUMULATIVE_NOTICE_LINES = Object.freeze([
  '表示形式に「タイル」「コンパクト」を追加しました。',
  '自動更新に「ライブ更新」を追加しました。',
  'グループインスタンスが正しく表示されない不具合を改修しました。',
]);

const UPDATE_NOTICES = Object.freeze({
  '2.1.0.1': CUMULATIVE_NOTICE_LINES,
  '2.1.0.2': CUMULATIVE_NOTICE_LINES,
  '2.1.0.3': CUMULATIVE_NOTICE_LINES,
  '2.1.0.4': CUMULATIVE_NOTICE_LINES,
  '2.1.0.5': CUMULATIVE_NOTICE_LINES,
  '2.1.0.6': CUMULATIVE_NOTICE_LINES,
  '2.1.0.7': CUMULATIVE_NOTICE_LINES,
  '2.1.0.8': CUMULATIVE_NOTICE_LINES,
  '2.1.0.9': CUMULATIVE_NOTICE_LINES,
  '2.1.0.10': CUMULATIVE_NOTICE_LINES,
  '2.1.0.11': CUMULATIVE_NOTICE_LINES,
  '2.1.0.12': CUMULATIVE_NOTICE_LINES,
});

export function updateNoticeLines(version) {
  return UPDATE_NOTICES[version] || null;
}

// Shown once per version: a stored dismissal for any other version (or
// none at all, e.g. a fresh install) still shows this version's window.
// The notice is post-login only: without an authenticated user it never
// shows, so the pre-login screen stays clean.
export function shouldShowUpdateNotice({ version, dismissedVersion, lines, loggedIn }) {
  return Boolean(loggedIn) && Boolean(version) && Array.isArray(lines) && lines.length > 0 && dismissedVersion !== version;
}

// Pure markup, the same split as notification-view.js: window lifetime
// and storage stay with the application.
export function renderUpdateNotice({ lines }) {
  const items = lines.map(line => `<li>${escapeHtml(t(line))}</li>`).join('');
  return `<div class="update-notice-card"><div class="update-notice-header"><h2>${escapeHtml(t('更新のお知らせ'))}</h2><button type="button" data-update-notice-close title="${escapeHtml(t('閉じる'))}" aria-label="${escapeHtml(t('閉じる'))}">×</button></div><ul class="update-notice-list">${items}</ul><div class="update-notice-footer"><label class="update-notice-dismiss"><input type="checkbox" data-update-notice-dismiss checked><span>${escapeHtml(t('再表示しない'))}</span></label><button type="button" data-update-notice-close>${escapeHtml(t('閉じる'))}</button></div></div>`;
}
