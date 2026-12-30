import {t, setLocale, getLocale, initialLanguage} from "./i18n.js";
import {CONFIG, SORTS, TABS} from "./config.js";

// Preference persistence, visual settings and options-panel positioning.
export function createSettings({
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
  uiStorage
}) {
  function readUiPreferences() {
    const prefs = uiStorage.get(CONFIG.UI_PREFERENCES_KEY, {});
    return prefs && typeof prefs === 'object' && !Array.isArray(prefs) ? prefs : {};
  }

  // Snapshot of the preferences as this window last read or wrote them.
  // persistUiPreferences compares the stored value against this snapshot:
  // a key whose stored value moved since the snapshot was changed by
  // another open Viewer window, and that newer value wins over this
  // window's stale in-memory state.
  let syncedPrefs = null;

  function persistUiPreferences() {
    const stored = readUiPreferences();
    const next = {
      language: getLocale(),
      updatedTimeMode: state.updatedTimeMode,
      settingsAdvancedExpanded: state.settingsAdvancedExpanded,
      viewMode: state.viewMode,
      tab: state.tab,
      sort: state.sort,
      friendViewSort: state.friendViewSort,
      instanceSize: state.instanceSize,
      instanceDisplay: state.instanceDisplay,
      friendDisplay: state.friendDisplay,
      friendSort: state.friendSort,
      offlineSort: state.offlineSort,
      showIconFrames: state.showIconFrames,
      showNonFriendOwners: state.showNonFriendOwners,
      showSelfLocation: state.showSelfLocation,
      showFloatingMemo: state.showFloatingMemo,
      showWorldView: state.showWorldView,
      showAvatarView: state.showAvatarView,
      showCalendarView: state.showCalendarView,
      showNotifications: state.showNotifications,
      theme: state.theme,
      // ライブ更新 is stored as 'live' in the same key as the interval
      // minutes, so the single 自動更新 select round-trips through one
      // preference value.
      autoRefreshMinutes: state.liveConnection ? 'live' : state.autoRefreshMinutes,
      sidebarWidths: sidebarResizer.preferences(),
      sidebarMode: state.sidebarMode,
      sidebarFooterExpanded: state.sidebarFooterExpanded,
      sidebarCollapsed: state.sidebarMode === 'hidden',
      // Element-backed fields keep their stored value when the element is
      // absent, instead of writing a default that restore reads differently.
      friendFilter: elements.friendFilter?.value
        || (typeof stored.friendFilter === 'string' ? stored.friendFilter : 'all'),
      showOnWebsite: elements.showOnWebsite ? elements.showOnWebsite.checked
        : (typeof stored.showOnWebsite === 'boolean' ? stored.showOnWebsite : false),
      showOffline: elements.showOffline ? elements.showOffline.checked
        : (typeof stored.showOffline === 'boolean' ? stored.showOffline : false),
    };
    if (syncedPrefs) {
      for (const key of Object.keys(next)) {
        // Only keys the snapshot actually holds can be judged: a key the
        // snapshot lacks has no baseline (e.g. first run), so this
        // window's value wins for it.
        if (key in stored && key in syncedPrefs
          && JSON.stringify(stored[key]) !== JSON.stringify(syncedPrefs[key])
          && JSON.stringify(stored[key]) !== JSON.stringify(next[key])) {
          next[key] = stored[key];
        }
      }
    }
    uiStorage.set(CONFIG.UI_PREFERENCES_KEY, next);
    syncedPrefs = next;
  }

  // Called when another window writes the preferences key: this window's
  // next persist must treat those values as the current stored state.
  function noteExternalUiPreferences() {
    syncedPrefs = readUiPreferences();
  }

  function restoreUiPreferences() {
    const prefs = readUiPreferences();
    syncedPrefs = JSON.parse(JSON.stringify(prefs));
    setLocale(initialLanguage(prefs.language));
    state.updatedTimeMode=prefs.updatedTimeMode==='exact'?'exact':'relative';
    setSettingsAdvanced(prefs.settingsAdvancedExpanded===true);
    sidebarResizer.restore(prefs.sidebarWidths);
    document.getElementById('language').value = getLocale();
    state.viewMode = Object.values(VIEW_MODES).includes(prefs.viewMode)
      ? prefs.viewMode
      : VIEW_MODES.INSTANCES;
    state.tab = Object.values(TABS).includes(prefs.tab) ? prefs.tab : TABS.FAVORITE_PLUS;
    state.sort = Object.values(SORTS).includes(prefs.sort) ? prefs.sort : SORTS.FRIENDS_DESC;
    state.friendViewSort = Object.values(FRIEND_VIEW_SORTS).includes(prefs.friendViewSort)
      ? prefs.friendViewSort
      : FRIEND_VIEW_SORTS.NAME;
    state.instanceSize = ['small', 'medium', 'large'].includes(prefs.instanceSize)
      ? prefs.instanceSize
      : 'medium';
    state.instanceDisplay = ['minimal', 'simple', 'normal'].includes(prefs.instanceDisplay)
      ? prefs.instanceDisplay
      : 'normal';
    // フレンド表示形式 was split out of the single 表示形式 setting:
    // profiles saved before the split hold only the legacy
    // instanceDisplay key, so an unsaved friendDisplay inherits that
    // value (already validated above) instead of resetting the friend
    // tab to the default. The legacy key itself stays as the instance
    // tabs' key; nothing is deleted.
    state.friendDisplay = ['minimal', 'simple', 'normal'].includes(prefs.friendDisplay)
      ? prefs.friendDisplay
      : state.instanceDisplay;
    state.friendSort = ['name', 'favorite_list'].includes(prefs.friendSort)
      ? prefs.friendSort
      : 'favorite_list';
    if (prefs.theme === 'sage') prefs.theme = 'mist';
    state.theme = ['light', 'sand', 'mist', 'ash', 'dark-blue', 'dark'].includes(prefs.theme)
      ? prefs.theme
      : 'ash';
    // 自動更新 is a single select: なし / ライブ更新 / 5分 / 10分 / 30分.
    // The stored autoRefreshMinutes holds the interval in minutes, or
    // 'live' for ライブ更新 (which supersedes interval polling while
    // selected). Unreleased dev builds stored a separate liveConnection
    // boolean instead; honour it when present so those profiles keep
    // the mode they picked (a stored interval wins, as the select is
    // now the single control). With neither key stored (fresh install)
    // the default is ライブ更新.
    const storedInterval = [5, 10, 30].includes(Number(prefs.autoRefreshMinutes))
      ? Number(prefs.autoRefreshMinutes)
      : 0;
    state.liveConnection = prefs.autoRefreshMinutes === 'live'
      || (storedInterval === 0 && prefs.liveConnection === true)
      || (!('autoRefreshMinutes' in prefs) && !('liveConnection' in prefs));
    state.autoRefreshMinutes = state.liveConnection ? 0 : storedInterval;
    state.sidebarMode = ['normal', 'location', 'hidden'].includes(prefs.sidebarMode)
      ? prefs.sidebarMode
      : prefs.sidebarCollapsed === true
        ? 'hidden'
        : 'normal';
    state.sidebarFooterExpanded = prefs.sidebarFooterExpanded === true;
    state.offlineSort = ['name', 'recent', 'oldest'].includes(prefs.offlineSort) ? prefs.offlineSort : 'name';
    if (elements.offlineSort) elements.offlineSort.value = state.offlineSort;
    state.showIconFrames=prefs.showIconFrames===true;elements.showIconFrames.checked=state.showIconFrames;
    state.showFloatingMemo = prefs.showFloatingMemo !== false;
    if(elements.showFloatingMemo)elements.showFloatingMemo.checked=state.showFloatingMemo;
    state.showWorldView = prefs.showWorldView !== false;
    if (elements.showWorldView) elements.showWorldView.checked = state.showWorldView;
    state.showAvatarView = prefs.showAvatarView !== false;
    if (elements.showAvatarView) elements.showAvatarView.checked = state.showAvatarView;
    state.showCalendarView = prefs.showCalendarView !== false;
    if (elements.showCalendarView) elements.showCalendarView.checked = state.showCalendarView;
    state.showNotifications = prefs.showNotifications !== false;
    if (elements.showNotifications) elements.showNotifications.checked = state.showNotifications;
    state.showNonFriendOwners = prefs.showNonFriendOwners === true;
    if (elements.showNonFriendOwners) elements.showNonFriendOwners.checked = state.showNonFriendOwners;
    state.showSelfLocation = prefs.showSelfLocation === true;
    if (elements.showSelfLocation) elements.showSelfLocation.checked = state.showSelfLocation;
    applyInstanceSize();
    applyInstanceDisplay();
    applyFriendDisplay();
    applyTheme();
    applySidebarMode();
    if (elements.friendSort) elements.friendSort.value = state.friendSort;
    if (elements.instanceDisplay) elements.instanceDisplay.value = state.instanceDisplay;
    if (elements.friendDisplay) elements.friendDisplay.value = state.friendDisplay;
    if (elements.autoRefresh) elements.autoRefresh.value = state.liveConnection ? 'live' : String(state.autoRefreshMinutes);
    if (elements.friendFilter) {
      const requestedFilter = ['all', 'favorite', 'joinable'].includes(prefs.friendFilter)
        || (typeof prefs.friendFilter === 'string' && prefs.friendFilter.startsWith('favorite-group:'))
        ? prefs.friendFilter
        : 'favorite';
      state.requestedFriendFilter = requestedFilter;
      if ([...elements.friendFilter.options].some((option) => option.value === requestedFilter)) {
        elements.friendFilter.value = requestedFilter;
      } else {
        elements.friendFilter.value = 'favorite';
      }
    }
    if (elements.showOnWebsite) {
      elements.showOnWebsite.checked = typeof prefs.showOnWebsite === 'boolean'
        ? prefs.showOnWebsite
        : false;
    }
    if (elements.showOffline) elements.showOffline.checked = typeof prefs.showOffline === 'boolean' ? prefs.showOffline : prefs.showOfflineFavorites === true;
    applyMainSortOptions();
  }

  function updateInstanceSizeButtons() {
    document.querySelectorAll('.instance-size-button').forEach((button) => {
      const active = button.dataset.instanceSize === state.instanceSize;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function applyInstanceSize() {
    const size = ['small', 'medium', 'large'].includes(state.instanceSize)
      ? state.instanceSize
      : 'medium';
    state.instanceSize = size;
    document.body.dataset.instanceSize = size;
    updateInstanceSizeButtons();
  }

  function applyInstanceDisplay() {
    const display = ['minimal', 'simple', 'normal'].includes(state.instanceDisplay)
      ? state.instanceDisplay
      : 'normal';
    state.instanceDisplay = display;
    document.body.dataset.instanceDisplay = display;
    if (elements.instanceDisplay) elements.instanceDisplay.value = display;
  }

  function applyFriendDisplay() {
    const display = ['minimal', 'simple', 'normal'].includes(state.friendDisplay)
      ? state.friendDisplay
      : 'normal';
    state.friendDisplay = display;
    document.body.dataset.friendDisplay = display;
    if (elements.friendDisplay) elements.friendDisplay.value = display;
    syncFriendLocationTips();
  }

  function syncFriendLocationTips() {
    elements.list?.querySelectorAll('.friend-location-item [data-friend-tip]').forEach(element => {
      if (state.friendDisplay === 'simple') element.removeAttribute('title');
      else element.setAttribute('title', element.dataset.friendTip);
    });
  }

  function updateThemeButtons() {
    document.querySelectorAll('.theme-button').forEach((button) => {
      const active = button.dataset.theme === state.theme;
      button.classList.toggle('active', active);
      button.setAttribute('aria-checked', String(active));
    });
  }

  function applyTheme() {
    const theme = ['light', 'sand', 'mist', 'ash', 'dark-blue', 'dark'].includes(state.theme)
      ? state.theme
      : 'ash';
    state.theme = theme;
    document.documentElement.dataset.theme = theme;
    document.body.dataset.theme = theme;
    document.documentElement.style.colorScheme = ['light', 'sand', 'mist'].includes(theme) ? 'light' : 'dark';
    updateThemeButtons();
  }

  function applySidebarFooter() {
    const button=elements.sidebarFooterToggle,controls=elements.sidebarVisibilityControls;
    if(!button||!controls)return;
    const open=state.sidebarFooterExpanded;
    const footer=button.closest('.friend-sidebar-footer');
    footer.classList.toggle('is-expanded',open);footer.hidden=state.sidebarMode==='hidden';
    controls.hidden=!open;button.setAttribute('aria-expanded',String(open));
    button.title=button.ariaLabel=t(open?'OtherPlatform・Offlineの設定を閉じる':'OtherPlatform・Offlineの設定を開く');
    button.querySelector('path').setAttribute('d',open?'m5 8 5 5 5-5':'m5 12 5-5 5 5');
  }
  elements.sidebarFooterToggle?.addEventListener('click',()=>{
    state.sidebarFooterExpanded=!state.sidebarFooterExpanded;applySidebarFooter();persistUiPreferences();
  });

  document.addEventListener('click',event=>{
    const footer=elements.sidebarFooterToggle?.closest('.friend-sidebar-footer');
    if(state.sidebarFooterExpanded&&footer&&!footer.contains(event.target)){
      state.sidebarFooterExpanded=false;applySidebarFooter();persistUiPreferences();
    }
  });
  elements.sidebarFooterToggle?.closest('.friend-sidebar-footer')?.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!event.isComposing&&state.sidebarFooterExpanded){
      event.preventDefault();state.sidebarFooterExpanded=false;applySidebarFooter();persistUiPreferences();elements.sidebarFooterToggle.focus({preventScroll:true});
    }
  });

  function applySidebarMode() {
    applySidebarFooter();
    const mode = ['normal', 'location', 'hidden'].includes(state.sidebarMode)
      ? state.sidebarMode
      : 'normal';
    state.sidebarMode = mode;
    const hidden = mode === 'hidden';
    const location = mode === 'location';
    document.body.classList.toggle('sidebar-collapsed', hidden);
    document.body.classList.toggle('sidebar-location-mode', location);
    sidebarResizer.apply();
    if (!elements.sidebarToggle) return;
    elements.sidebarToggle.textContent = hidden ? '›' : location ? '‹' : '»';
    elements.sidebarToggle.setAttribute('aria-expanded', String(!hidden));
    const label = hidden
      ? t('フレンド一覧を表示')
      : location
        ? t('フレンド一覧を隠す')
        : t('今居るインスタンスも表示');
    elements.sidebarToggle.setAttribute('aria-label', label);
    elements.sidebarToggle.title = label;
    elements.sidebarToggle.dataset.sidebarMode = mode;
  }

  function toggleFriendSidebar() {
    state.sidebarMode = state.sidebarMode === 'normal'
      ? 'location'
      : state.sidebarMode === 'location'
        ? 'hidden'
        : 'normal';
    hideFriendInstancePreview({ immediate: true });
    closeFavoriteMenu();
    applySidebarMode();
    renderFriendSidebar();
    persistUiPreferences();
  }

  function positionSettingsPanel() {
    if (!elements.settingsPanel || elements.settingsPanel.classList.contains('hidden')) return;
    const button = elements.settingsButton.getBoundingClientRect();
    const scale = button.width / elements.settingsButton.offsetWidth || 1;
    const margin = 12;
    elements.settingsPanel.style.width = `${Math.min(350, (window.innerWidth - margin * 2) / scale)}px`;
    elements.settingsPanel.style.right = `${margin / scale}px`;
    const top = Math.min(button.bottom + 7 * scale, window.innerHeight - 80);
    elements.settingsPanel.style.top = `${Math.max(margin, top) / scale}px`;
    elements.settingsPanel.style.maxHeight = `${(window.innerHeight - Math.max(margin, top) - margin) / scale}px`;
  }

  function setSettingsAdvanced(expanded) {
    expanded=Boolean(expanded);
    state.settingsAdvancedExpanded=expanded;
    elements.settingsAdvanced.hidden=!expanded;
    elements.settingsMore.setAttribute('aria-expanded',String(expanded));
    elements.settingsMore.textContent=t(expanded?'少なく表示':'さらに表示');
  }

  function setSettingsPanelOpen(open) {
    if (!elements.settingsPanel || !elements.settingsButton) return;
    elements.settingsPanel.classList.toggle('hidden', !open);
    elements.settingsButton.setAttribute('aria-expanded', String(open));
    if (open) {setSettingsAdvanced(state.settingsAdvancedExpanded);elements.settingsPanel.scrollTop=0;setNotificationPanelOpen(false);positionSettingsPanel();}
  }

  function toggleSettingsPanel() {
    const open = elements.settingsPanel?.classList.contains('hidden') !== false;
    setSettingsPanelOpen(open);
  }

  return {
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
  };
}
