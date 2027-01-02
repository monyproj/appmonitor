(() => {
  'use strict';

  const CONFIG = {
    sheetId: '1sZslS9WHRnNcm5kOkH54eYqVjM9gPbUx33UPV-0RSr4',
    sheetTab: '評論明細',
    appOrder: ['行動銀行', 'Richart', 'Richart Life'],
    platformOptions: [
      { value: 'iOS', label: 'iOS' },
      { value: 'Android', label: 'Android' },
    ],
    specialKeywords: ['金管會', '銀行局', '主管機關'],
    storeUrls: {
      '行動銀行': {
        iOS: 'https://apps.apple.com/tw/app/%E5%8F%B0%E6%96%B0%E9%8A%80%E8%A1%8C-%E8%A1%8C%E5%8B%95%E9%8A%80%E8%A1%8C/id388917170',
        Android: 'https://play.google.com/store/apps/details?id=tw.com.taishinbank.mobile&hl=zh_TW',
      },
      'Richart': {
        iOS: 'https://apps.apple.com/tw/app/richart/id1079733142',
        Android: 'https://play.google.com/store/apps/details?id=tw.com.taishinbank.richart&hl=zh_TW',
      },
      'Richart Life': {
        iOS: 'https://apps.apple.com/tw/app/richart-life/id1185371908',
        Android: 'https://play.google.com/store/apps/details?id=tw.com.taishinbank.ccapp&hl=zh_TW',
      },
    },
    weekdayNames: ['日', '一', '二', '三', '四', '五', '六'],
    cacheKey: 'review_monitor_cache_v1',
    dashboardOpenKey: 'review_monitor_dashboard_open_v1',
    monitorStartDate: '2026-12-28',
    screenshotUploadUrl: 'https://script.google.com/macros/s/AKfycbyemtmWX1Rpg6weT1c_OoaZ0QhnXTi4-s_4OUhPBJzjeKNHQ-M29DGUpAJKp3lbcEE7/exec',
    maxUploadFiles: 10,
    uploadMaxDim: 1600,
    uploadJpegQuality: 0.82,
  };

  const FILTER_META = {
    date: { defaultLabel: '全部日期' },
    category: { defaultLabel: '全部問題類型' },
    platform: { defaultLabel: 'All（雙平台）' },
    app: { defaultLabel: '全部 App' },
  };

  const state = {
    headers: [],
    rows: [],
    filteredRows: [],
    viewMode: window.innerWidth >= 768 ? 'table' : 'card',
    hasInitializedDateFilter: false,
    dashboardExpanded: true,
    uploadFiles: [],
    isUploading: false,
    options: {
      date: [],
      category: [],
      platform: CONFIG.platformOptions.slice(),
      app: CONFIG.appOrder.map((a) => ({ value: a, label: a })),
    },
    // Empty Set means "all / no filter applied"
    filters: {
      date: new Set(),
      category: new Set(),
      platform: new Set(),
      app: new Set(),
    },
    openDropdown: null,
  };

  const el = {
    syncStatus: document.getElementById('syncStatus'),
    errorBanner: document.getElementById('errorBanner'),
    errorText: document.getElementById('errorText'),
    errorRetryBtn: document.getElementById('errorRetryBtn'),
    filterSummary: document.getElementById('filterSummary'),
    resetFiltersBtn: document.getElementById('resetFiltersBtn'),
    refreshBtn: document.getElementById('refreshBtn'),
    refreshIcon: document.getElementById('refreshIcon'),
    copyBtn: document.getElementById('copyBtn'),
    copyBtnLabel: document.getElementById('copyBtnLabel'),
    reportScopeBadge: document.getElementById('reportScopeBadge'),
    reportText: document.getElementById('reportText'),
    uploadCountLabel: document.getElementById('uploadCountLabel'),
    uploadAppSelect: document.getElementById('uploadAppSelect'),
    uploadPlatformSelect: document.getElementById('uploadPlatformSelect'),
    uploadFileInput: document.getElementById('uploadFileInput'),
    uploadPreviewGrid: document.getElementById('uploadPreviewGrid'),
    uploadStatus: document.getElementById('uploadStatus'),
    uploadClearBtn: document.getElementById('uploadClearBtn'),
    uploadSubmitBtn: document.getElementById('uploadSubmitBtn'),
    uploadConfirmModal: document.getElementById('uploadConfirmModal'),
    uploadConfirmMsg: document.getElementById('uploadConfirmMsg'),
    uploadConfirmCancelBtn: document.getElementById('uploadConfirmCancelBtn'),
    uploadConfirmOkBtn: document.getElementById('uploadConfirmOkBtn'),
    dashboardCard: document.getElementById('dashboardCard'),
    dashboardToggleBtn: document.getElementById('dashboardToggleBtn'),
    dashboardBody: document.getElementById('dashboardBody'),
    dashboardKpi: document.getElementById('dashboardKpi'),
    dashboardList: document.getElementById('dashboardList'),
    rawdataCount: document.getElementById('rawdataCount'),
    viewCardBtn: document.getElementById('viewCardBtn'),
    viewTableBtn: document.getElementById('viewTableBtn'),
    exportBtn: document.getElementById('exportBtn'),
    rawCards: document.getElementById('rawCards'),
    rawTableWrap: document.getElementById('rawTableWrap'),
    rawTableHead: document.getElementById('rawTableHead'),
    rawTableBody: document.getElementById('rawTableBody'),
    lastFetchedAt: document.getElementById('lastFetchedAt'),
    toast: document.getElementById('toast'),
    ms: {
      date: {
        root: document.getElementById('msDate'),
        btn: document.getElementById('msDateBtn'),
        val: document.getElementById('msDateVal'),
        panel: document.getElementById('msDatePanel'),
        options: document.getElementById('msDateOptions'),
      },
      category: {
        root: document.getElementById('msCategory'),
        btn: document.getElementById('msCategoryBtn'),
        val: document.getElementById('msCategoryVal'),
        panel: document.getElementById('msCategoryPanel'),
        options: document.getElementById('msCategoryOptions'),
      },
      platform: {
        root: document.getElementById('msPlatform'),
        btn: document.getElementById('msPlatformBtn'),
        val: document.getElementById('msPlatformVal'),
        panel: document.getElementById('msPlatformPanel'),
        options: document.getElementById('msPlatformOptions'),
      },
      app: {
        root: document.getElementById('msApp'),
        btn: document.getElementById('msAppBtn'),
        val: document.getElementById('msAppVal'),
        panel: document.getElementById('msAppPanel'),
        options: document.getElementById('msAppOptions'),
      },
    },
  };

  let toastTimer = null;

  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, 2200);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // RFC 4180 CSV parser (handles quoted newlines, commas, escaped quotes)
  function parseCSV(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          row.push(field);
          field = '';
        } else if (ch === '\r' && next === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
          i++;
        } else if (ch === '\n' || ch === '\r') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
  }

  function getHeaderIndex(headers, candidates) {
    for (const c of candidates) {
      const idx = headers.findIndex((h) => h.trim() === c);
      if (idx !== -1) return idx;
    }
    for (const c of candidates) {
      const idx = headers.findIndex((h) => h.includes(c));
      if (idx !== -1) return idx;
    }
    return -1;
  }

  function normalizeDateKey(val) {
    if (!val) return '';
    const m = String(val).trim().match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (!m) return String(val).trim();
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }

  function formatDateWithWeekday(dateKey) {
    const m = String(dateKey).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return dateKey;
    const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    const w = CONFIG.weekdayNames[dt.getDay()];
    return `${dateKey}（${w}）`;
  }

  function parseReviewDateTime(raw) {
    if (!raw) return null;
    const s = String(raw).trim();
    const m = s.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hasTime = m[4] !== undefined && m[5] !== undefined;
    const hour = hasTime ? Number(m[4]) : 0;
    const minute = hasTime ? Number(m[5]) : 0;
    const dt = new Date(year, month - 1, day, hour, minute);
    return {
      ts: dt.getTime(),
      year,
      month,
      day,
      hour,
      minute,
      hasTime,
      weekday: CONFIG.weekdayNames[dt.getDay()],
    };
  }

  function formatReportTime(dtInfo) {
    if (!dtInfo) return '無資料';
    const base = `${dtInfo.year}/${dtInfo.month}/${dtInfo.day}(${dtInfo.weekday})`;
    if (dtInfo.hasTime) {
      return `${base} ${String(dtInfo.hour).padStart(2, '0')}:${String(dtInfo.minute).padStart(2, '0')}`;
    }
    return base;
  }

  function formatFullDateTime(dtInfo) {
    if (!dtInfo) return '無資料';
    const base = `${dtInfo.year}/${String(dtInfo.month).padStart(2, '0')}/${String(dtInfo.day).padStart(2, '0')}(${dtInfo.weekday})`;
    if (dtInfo.hasTime) {
      return `${base} ${String(dtInfo.hour).padStart(2, '0')}:${String(dtInfo.minute).padStart(2, '0')}`;
    }
    return base;
  }

  function getCurrentTaipeiDateTime() {
    const now = new Date();
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Taipei',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      weekday: 'short',
    }).formatToParts(now);

    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }

    const weekdayMap = { Sun: '日', Mon: '一', Tue: '二', Wed: '三', Thu: '四', Fri: '五', Sat: '六' };
    const hourNum = Number(map.hour) === 24 ? 0 : Number(map.hour);

    return {
      ts: now.getTime(),
      year: Number(map.year),
      month: Number(map.month),
      day: Number(map.day),
      hour: hourNum,
      minute: Number(map.minute),
      hasTime: true,
      weekday: weekdayMap[map.weekday] || CONFIG.weekdayNames[now.getDay()],
    };
  }

  function getTodayTaipeiDateKey() {
    const dt = getCurrentTaipeiDateTime();
    return `${dt.year}-${String(dt.month).padStart(2, '0')}-${String(dt.day).padStart(2, '0')}`;
  }

  function formatShortDateWithWeekday(dateKey) {
    const m = String(dateKey).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return dateKey;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const dt = new Date(year, month - 1, day);
    const w = CONFIG.weekdayNames[dt.getDay()];
    return `${year}/${month}/${day}(${w})`;
  }

  function isConsecutiveDateKeys(sortedAscKeys) {
    if (sortedAscKeys.length < 2) return true;
    const dayMs = 24 * 60 * 60 * 1000;
    for (let i = 1; i < sortedAscKeys.length; i++) {
      const prev = sortedAscKeys[i - 1].match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const curr = sortedAscKeys[i].match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!prev || !curr) return false;
      const t1 = Date.UTC(Number(prev[1]), Number(prev[2]) - 1, Number(prev[3]));
      const t2 = Date.UTC(Number(curr[1]), Number(curr[2]) - 1, Number(curr[3]));
      if (t2 - t1 !== dayMs) return false;
    }
    return true;
  }

  function formatDateRangeLabel(selectedSet, allDateKeys) {
    if (!selectedSet || selectedSet.size === 0) {
      return { text: '全部日期（累積）', isAll: true };
    }
    if (allDateKeys.length > 1 && selectedSet.size === allDateKeys.length) {
      return { text: '全部日期（累積）', isAll: true };
    }
    const sorted = [...selectedSet].sort();
    if (sorted.length === 1) {
      return { text: formatShortDateWithWeekday(sorted[0]), isAll: false };
    }
    if (sorted.length === 2) {
      return {
        text: `${formatShortDateWithWeekday(sorted[0])}、${formatShortDateWithWeekday(sorted[1])}`,
        isAll: false,
      };
    }
    if (isConsecutiveDateKeys(sorted)) {
      return {
        text: `${formatShortDateWithWeekday(sorted[0])}～${formatShortDateWithWeekday(sorted[sorted.length - 1])}（共 ${sorted.length} 天）`,
        isAll: false,
      };
    }
    if (sorted.length === 3) {
      return {
        text: sorted.map(formatShortDateWithWeekday).join('、'),
        isAll: false,
      };
    }
    return {
      text: `${formatShortDateWithWeekday(sorted[0])}～${formatShortDateWithWeekday(sorted[sorted.length - 1])}（選取 ${sorted.length} 天）`,
      isAll: false,
    };
  }

  function isOnlyTodaySelected() {
    const todayKey = getTodayTaipeiDateKey();
    return state.filters.date.size === 1 && state.filters.date.has(todayKey);
  }

  function isTruthyFlag(val) {
    const s = String(val ?? '').trim().toLowerCase();
    return s === '是' || s === 'yes' || s === 'true' || s === 'y' || s === '1';
  }

  function isFalsyFlag(val) {
    const s = String(val ?? '').trim().toLowerCase();
    return s === '否' || s === 'no' || s === 'false' || s === 'n' || s === '0';
  }

  function mapRows(csvRows) {
    if (!csvRows.length) return { headers: [], rows: [] };
    const headers = csvRows[0].map((h) => h.trim());

    const col = {
      date: getHeaderIndex(headers, ['監測日期', '日期']),
      app: getHeaderIndex(headers, ['APP', 'App', 'app']),
      platform: getHeaderIndex(headers, ['平台', '系統']),
      postedAt: getHeaderIndex(headers, ['發表時間（UTC+8）', '發表時間', '留言時間']),
      author: getHeaderIndex(headers, ['作者']),
      rating: getHeaderIndex(headers, ['星等', '評分']),
      comment: getHeaderIndex(headers, ['留言原文', '留言內容', '評論']),
      category: getHeaderIndex(headers, ['分類判定', '分類', '問題類型']),
      included: getHeaderIndex(headers, ['是否列入統計', '列入統計']),
      special: getHeaderIndex(headers, ['特殊留言']),
      note: getHeaderIndex(headers, ['備註']),
      store: getHeaderIndex(headers, ['商店連結', '連結']),
    };

    const rows = csvRows.slice(1).map((rawCells, idx) => {
      const cells = headers.map((_, i) => (rawCells[i] ?? '').trim());
      const dateRaw = col.date >= 0 ? cells[col.date] : '';
      const postedRaw = col.postedAt >= 0 ? cells[col.postedAt] : '';
      const app = col.app >= 0 ? cells[col.app] : '';
      const platform = col.platform >= 0 ? cells[col.platform] : '';
      const comment = col.comment >= 0 ? cells[col.comment] : '';
      const category = col.category >= 0 ? cells[col.category] : '';
      const includedRaw = col.included >= 0 ? cells[col.included] : '';
      const specialRaw = col.special >= 0 ? cells[col.special] : '';
      const rating = col.rating >= 0 ? cells[col.rating] : '';
      const author = col.author >= 0 ? cells[col.author] : '';
      const note = col.note >= 0 ? cells[col.note] : '';
      const storeLabel = col.store >= 0 ? cells[col.store] : '';

      const dateKey = normalizeDateKey(dateRaw || postedRaw);
      const postedDT = parseReviewDateTime(postedRaw || dateRaw);

      let isIncluded = true;
      if (col.included >= 0 && includedRaw !== '') {
        isIncluded = isTruthyFlag(includedRaw);
      } else if (category.startsWith('不列入')) {
        isIncluded = false;
      }

      let isSpecial = false;
      if (col.special >= 0 && specialRaw !== '') {
        isSpecial = isTruthyFlag(specialRaw);
      } else if (!isFalsyFlag(specialRaw)) {
        isSpecial = CONFIG.specialKeywords.some((kw) => comment.includes(kw));
      }

      const storeUrl = CONFIG.storeUrls[app]?.[platform] || '';

      return {
        id: idx,
        cells,
        dateRaw,
        dateKey,
        postedRaw,
        postedDT,
        app,
        platform,
        author,
        rating,
        comment,
        category: category || '未分類',
        isIncluded,
        isSpecial,
        note,
        storeLabel,
        storeUrl,
      };
    });

    return { headers, rows };
  }

  function buildSheetCsvUrl() {
    const encodedTab = encodeURIComponent(CONFIG.sheetTab);
    return `https://docs.google.com/spreadsheets/d/${CONFIG.sheetId}/gviz/tq?tqx=out:csv&sheet=${encodedTab}&_ts=${Date.now()}`;
  }

  async function fetchSheetData(isManualRefresh = false) {
    el.refreshBtn.disabled = true;
    el.refreshIcon.classList.add('spin');
    el.syncStatus.className = 'sync-badge';
    el.syncStatus.textContent = '同步中…';
    el.errorBanner.hidden = true;

    try {
      const resp = await fetch(buildSheetCsvUrl(), {
        method: 'GET',
        cache: 'no-store',
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const csvText = await resp.text();
      const csvRows = parseCSV(csvText);
      const parsed = mapRows(csvRows);

      if (!parsed.headers.length) {
        throw new Error('試算表內容為空');
      }

      state.headers = parsed.headers;
      state.rows = parsed.rows;

      try {
        localStorage.setItem(
          CONFIG.cacheKey,
          JSON.stringify({ savedAt: Date.now(), csvText })
        );
      } catch (_) {
        // Ignore storage quota errors
      }

      const latestDT = getLatestPostedDateTime(state.rows);
      const latestFullStr = formatFullDateTime(latestDT);
      state.reportOpenedAt = getCurrentTaipeiDateTime();
      const syncTimeStr = `${String(state.reportOpenedAt.hour).padStart(2, '0')}:${String(state.reportOpenedAt.minute).padStart(2, '0')}:${String(new Date().getSeconds()).padStart(2, '0')}`;
      el.syncStatus.className = 'sync-badge ok';
      el.syncStatus.textContent = `累積${state.rows.length}筆，最新一筆留言時間為${latestFullStr}`;
      el.lastFetchedAt.textContent = `上次同步：${syncTimeStr}（UTC+8）`;

      populateFilterOptions();
      applyFiltersAndRender();

      if (isManualRefresh) {
        showToast(`已更新最新資料（共 ${state.rows.length} 筆）`);
      }
    } catch (err) {
      el.syncStatus.className = 'sync-badge error';
      el.syncStatus.textContent = '同步失敗';
      el.errorBanner.hidden = false;
      el.errorText.textContent = `無法取得 Google Sheet 最新資料（${err.message}）。請確認試算表權限仍為「知道連結的人皆可檢視」。`;

      if (!state.rows.length) {
        tryRestoreCache();
      }
      if (isManualRefresh) {
        showToast('更新失敗，請稍後再試');
      }
    } finally {
      el.refreshBtn.disabled = false;
      el.refreshIcon.classList.remove('spin');
    }
  }

  function tryRestoreCache() {
    try {
      const cached = localStorage.getItem(CONFIG.cacheKey);
      if (!cached) return;
      const { savedAt, csvText } = JSON.parse(cached);
      const parsed = mapRows(parseCSV(csvText));
      if (!parsed.headers.length) return;
      state.headers = parsed.headers;
      state.rows = parsed.rows;
      const d = new Date(savedAt);
      el.lastFetchedAt.textContent = `暫存資料：${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      populateFilterOptions();
      applyFiltersAndRender();
    } catch (_) {
      // Ignore cache restore failures
    }
  }

  function generateDateKeysInclusive(startKey, endKey) {
    const sm = String(startKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const em = String(endKey || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!sm || !em) return [];
    let cur = Date.UTC(Number(sm[1]), Number(sm[2]) - 1, Number(sm[3]));
    const end = Date.UTC(Number(em[1]), Number(em[2]) - 1, Number(em[3]));
    const dayMs = 24 * 60 * 60 * 1000;
    const result = [];
    while (cur <= end) {
      const dt = new Date(cur);
      result.push(
        `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
      );
      cur += dayMs;
    }
    return result;
  }

  function populateFilterOptions() {
    // 1. Dates (descending, with weekday label; include all days from monitorStartDate through today in Asia/Taipei)
    const todayKey = getTodayTaipeiDateKey();
    const dateSet = new Set(state.rows.map((r) => r.dateKey).filter(Boolean));
    dateSet.add(todayKey);
    for (const d of generateDateKeysInclusive(CONFIG.monitorStartDate, todayKey)) {
      dateSet.add(d);
    }
    const dates = [...dateSet].sort().reverse();
    state.options.date = dates.map((d) => ({
      value: d,
      label: d === todayKey ? `${formatDateWithWeekday(d)}（今日）` : formatDateWithWeekday(d),
      shortLabel: d === todayKey ? `${formatDateWithWeekday(d)}` : formatDateWithWeekday(d),
    }));

    if (!state.hasInitializedDateFilter) {
      state.hasInitializedDateFilter = true;
      state.filters.date = new Set([todayKey]);
    } else {
      pruneSelection('date', dates);
    }

    // 2. Categories / 問題類型: only categories with actual counted responses ("無人反應之分類不列入篩選器")
    const catCounts = new Map();
    for (const r of state.rows) {
      if (!r.isIncluded || !r.category) continue;
      catCounts.set(r.category, (catCounts.get(r.category) || 0) + 1);
    }
    const cats = [...catCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hant'))
      .map(([cat, count]) => ({ value: cat, label: `${cat}（${count}）`, shortLabel: cat }));
    state.options.category = cats;
    pruneSelection('category', cats.map((c) => c.value));

    // 3. Platforms
    const platforms = CONFIG.platformOptions.slice();
    state.options.platform = platforms;
    pruneSelection('platform', platforms.map((p) => p.value));

    // 4. Apps (preserve fixed order, plus any unexpected app in sheet)
    const appSet = [...CONFIG.appOrder];
    for (const r of state.rows) {
      if (r.app && !appSet.includes(r.app)) appSet.push(r.app);
    }
    state.options.app = appSet.map((a) => ({ value: a, label: a }));
    pruneSelection('app', appSet);

    renderAllMultiSelects();
  }

  function pruneSelection(filterKey, validValues) {
    const validSet = new Set(validValues);
    for (const val of [...state.filters[filterKey]]) {
      if (!validSet.has(val)) {
        state.filters[filterKey].delete(val);
      }
    }
  }

  function getOptionShortLabel(filterKey, value) {
    const opt = state.options[filterKey].find((o) => o.value === value);
    return opt ? (opt.shortLabel || opt.label) : value;
  }

  function renderMultiSelect(filterKey) {
    const ui = el.ms[filterKey];
    const opts = state.options[filterKey];
    const selected = state.filters[filterKey];

    // Update trigger label
    const isAllSelected =
      selected.size === 0 ||
      (filterKey === 'date'
        ? opts.length > 1 && selected.size === opts.length
        : opts.length > 0 && selected.size === opts.length);

    if (isAllSelected) {
      ui.val.textContent = FILTER_META[filterKey].defaultLabel;
      ui.root.classList.remove('has-selection');
    } else if (selected.size === 1) {
      const [onlyVal] = selected;
      ui.val.textContent = getOptionShortLabel(filterKey, onlyVal);
      ui.root.classList.add('has-selection');
    } else {
      ui.val.textContent = `已選 ${selected.size} 項`;
      ui.root.classList.add('has-selection');
    }

    // Render checkbox list
    if (!opts.length) {
      ui.options.innerHTML = '<div class="ms-option" style="color:var(--text-muted);cursor:default;">目前無選項</div>';
      return;
    }

    ui.options.innerHTML = opts
      .map((opt) => {
        const checked = selected.has(opt.value) ? ' checked' : '';
        return `
          <label class="ms-option">
            <input type="checkbox" data-filter="${filterKey}" value="${escapeHtml(opt.value)}"${checked} />
            <span class="ms-option-text">${escapeHtml(opt.label)}</span>
          </label>
        `;
      })
      .join('');

    ui.options.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const key = cb.getAttribute('data-filter');
        const val = cb.value;
        if (cb.checked) state.filters[key].add(val);
        else state.filters[key].delete(val);
        renderMultiSelect(key);
        applyFiltersAndRender();
      });
    });
  }

  function renderAllMultiSelects() {
    Object.keys(el.ms).forEach(renderMultiSelect);
  }

  function setDropdownOpen(filterKey) {
    Object.entries(el.ms).forEach(([key, ui]) => {
      const isOpen = key === filterKey;
      ui.panel.hidden = !isOpen;
      ui.btn.setAttribute('aria-expanded', String(isOpen));
      ui.root.classList.toggle('open', isOpen);
    });
    state.openDropdown = filterKey;
  }

  function isFilterActive(filterKey) {
    const sel = state.filters[filterKey];
    const total = state.options[filterKey].length;
    if (filterKey === 'date') {
      return sel.size > 0 && (total <= 1 || sel.size < total);
    }
    return sel.size > 0 && sel.size < total;
  }

  function applyFiltersAndRender() {
    const { date, category, platform, app } = state.filters;
    const platLowerSet = new Set([...platform].map((p) => p.toLowerCase()));

    state.filteredRows = state.rows.filter((r) => {
      if (date.size > 0 && !date.has(r.dateKey)) return false;
      if (category.size > 0 && !category.has(r.category)) return false;
      if (platLowerSet.size > 0 && !platLowerSet.has(r.platform.toLowerCase())) return false;
      if (app.size > 0 && !app.has(r.app)) return false;
      return true;
    });

    const hasActiveFilter =
      isFilterActive('date') ||
      isFilterActive('category') ||
      isFilterActive('platform') ||
      isFilterActive('app');

    if (hasActiveFilter) {
      if (state.filteredRows.length === 0 && isOnlyTodaySelected()) {
        el.filterSummary.textContent = '今日尚無資料';
      } else {
        el.filterSummary.textContent = `篩選後共 ${state.filteredRows.length} 筆`;
      }
      el.resetFiltersBtn.hidden = false;
    } else {
      el.filterSummary.textContent = `顯示全部資料（共 ${state.filteredRows.length} 筆）`;
      el.resetFiltersBtn.hidden = true;
    }

    renderReport();
    renderDashboard();
    renderRawData();
  }

  function getLatestPostedDateTime(rows) {
    let latest = null;
    for (const r of rows) {
      if (!r.postedDT) continue;
      if (!latest || r.postedDT.ts > latest.ts) {
        latest = r.postedDT;
      }
    }
    return latest;
  }

  function formatSpecialPlatformLabel(iosCount, androidCount) {
    if (iosCount > 0 && androidCount > 0) return 'iOS/Android';
    if (iosCount > 0) return 'iOS';
    return 'Android';
  }

  function renderReport() {
    const reportDT = state.reportOpenedAt || getCurrentTaipeiDateTime();
    const reportTimeStr = formatReportTime(reportDT);

    const allDateKeys = state.options.date.map((d) => d.value);
    const scope = formatDateRangeLabel(state.filters.date, allDateKeys);
    if (el.reportScopeBadge) {
      el.reportScopeBadge.textContent = `統計範圍：${scope.text}`;
      el.reportScopeBadge.classList.toggle('is-all', scope.isAll);
    }

    const countedRows = state.filteredRows.filter((r) => r.isIncluded);
    const lines = [
      `回報時間：${reportTimeStr}`,
      `統計範圍：${scope.text}`,
      `問題類型/ios則數/安卓則數`,
      ``,
    ];

    const selectedApps = state.filters.app;
    const appsToShow =
      selectedApps.size === 0
        ? CONFIG.appOrder.slice()
        : CONFIG.appOrder.filter((a) => selectedApps.has(a));

    // Include any unexpected app names present in filtered rows
    for (const r of countedRows) {
      if (r.app && !appsToShow.includes(r.app)) {
        if (selectedApps.size === 0 || selectedApps.has(r.app)) {
          appsToShow.push(r.app);
        }
      }
    }

    for (const appName of appsToShow) {
      const appRows = countedRows.filter((r) => r.app === appName);
      const catMap = new Map();

      for (const r of appRows) {
        if (!catMap.has(r.category)) {
          catMap.set(r.category, { ios: 0, android: 0 });
        }
        const entry = catMap.get(r.category);
        if (r.platform.toLowerCase() === 'ios') {
          entry.ios++;
        } else if (r.platform.toLowerCase() === 'android') {
          entry.android++;
        }
      }

      const sortedCats = [...catMap.entries()].sort((a, b) => {
        const totalA = a[1].ios + a[1].android;
        const totalB = b[1].ios + b[1].android;
        if (totalB !== totalA) return totalB - totalA;
        return a[0].localeCompare(b[0], 'zh-Hant');
      });

      lines.push(`【${appName}】`);
      if (!sortedCats.length) {
        lines.push(`無`);
      } else {
        sortedCats.forEach(([catName, counts], i) => {
          lines.push(`${i + 1}) ${catName}/${counts.ios}/${counts.android}`);
        });
      }
      lines.push(``);
    }

    // Special comments grouped by APP + category: APP|系統|分類| ios數量/安卓數量 (no quote text)
    const specialRows = state.filteredRows.filter((r) => r.isSpecial);
    lines.push(`⚠️【特殊留言】⚠️（提及金管會、銀行局、主管機關）`);
    if (!specialRows.length) {
      lines.push(`無`);
    } else {
      const specialMap = new Map();
      for (const r of specialRows) {
        const key = `${r.app}|||${r.category}`;
        if (!specialMap.has(key)) {
          specialMap.set(key, { app: r.app, category: r.category, ios: 0, android: 0 });
        }
        const entry = specialMap.get(key);
        if (r.platform.toLowerCase() === 'ios') entry.ios++;
        else if (r.platform.toLowerCase() === 'android') entry.android++;
      }

      const appRank = (name) => {
        const idx = CONFIG.appOrder.indexOf(name);
        return idx === -1 ? 999 : idx;
      };

      const sortedSpecial = [...specialMap.values()].sort((a, b) => {
        const rDiff = appRank(a.app) - appRank(b.app);
        if (rDiff !== 0) return rDiff;
        const totalDiff = (b.ios + b.android) - (a.ios + a.android);
        if (totalDiff !== 0) return totalDiff;
        return a.category.localeCompare(b.category, 'zh-Hant');
      });

      sortedSpecial.forEach((item, i) => {
        const platLabel = formatSpecialPlatformLabel(item.ios, item.android);
        lines.push(`${i + 1}) ${item.app}|${platLabel}|${item.category}| ${item.ios}/${item.android}`);
      });
    }

    el.reportText.textContent = lines.join('\n');
  }

  function renderDashboard() {
    const countedRows = state.filteredRows.filter((r) => r.isIncluded);
    const totalExcluded = state.filteredRows.length - countedRows.length;
    const specialCount = state.filteredRows.filter((r) => r.isSpecial).length;

    const kpiParts = [`列入統計 ${countedRows.length} 則`];
    if (specialCount > 0) kpiParts.push(`特殊 ${specialCount}`);
    if (totalExcluded > 0) kpiParts.push(`已排除 ${totalExcluded}`);
    el.dashboardKpi.textContent = kpiParts.join(' · ');

    const catMap = new Map();
    for (const r of countedRows) {
      if (!catMap.has(r.category)) {
        catMap.set(r.category, { total: 0, ios: 0, android: 0 });
      }
      const item = catMap.get(r.category);
      item.total++;
      if (r.platform.toLowerCase() === 'ios') item.ios++;
      else if (r.platform.toLowerCase() === 'android') item.android++;
    }

    const sorted = [...catMap.entries()]
      .filter(([, v]) => v.total > 0)
      .sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0], 'zh-Hant'));

    if (!sorted.length) {
      const msg =
        state.filteredRows.length === 0 && isOnlyTodaySelected()
          ? '今日尚無資料'
          : '目前篩選條件下無列入統計的分類資料';
      el.dashboardList.innerHTML = `<p class="empty-state">${msg}</p>`;
      return;
    }

    const maxCount = sorted[0][1].total;
    el.dashboardList.innerHTML = sorted
      .map(([cat, stats]) => {
        const pct = Math.max(8, Math.round((stats.total / maxCount) * 100));
        const isSelected = state.filters.category.has(cat);
        const iosChip = stats.ios > 0 ? `<span class="dash-plat ios">iOS ${stats.ios}</span>` : '';
        const androidChip = stats.android > 0 ? `<span class="dash-plat android">And ${stats.android}</span>` : '';
        return `
          <div class="dash-item${isSelected ? ' active' : ''}" data-category="${escapeHtml(cat)}" role="button" tabindex="0" title="點選以加入／取消篩選「${escapeHtml(cat)}」">
            <span class="dash-name">${escapeHtml(cat)}</span>
            <span class="dash-count-wrap">
              ${iosChip}${androidChip}
              <span class="dash-count">${stats.total} 則</span>
            </span>
            <div class="dash-bar-track">
              <div class="dash-bar-fill" style="width:${pct}%"></div>
            </div>
          </div>
        `;
      })
      .join('');

    el.dashboardList.querySelectorAll('.dash-item').forEach((node) => {
      const toggleCat = () => {
        const cat = node.getAttribute('data-category');
        if (state.filters.category.has(cat)) {
          state.filters.category.delete(cat);
        } else {
          state.filters.category.add(cat);
        }
        renderMultiSelect('category');
        applyFiltersAndRender();
      };
      node.addEventListener('click', toggleCat);
      node.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          toggleCat();
        }
      });
    });
  }

  function renderRawData() {
    const rows = state.filteredRows;
    el.rawdataCount.textContent = `${rows.length} 筆`;

    const isCard = state.viewMode === 'card';
    el.rawCards.hidden = !isCard;
    el.rawTableWrap.hidden = isCard;
    el.viewCardBtn.classList.toggle('active', isCard);
    el.viewCardBtn.setAttribute('aria-pressed', String(isCard));
    el.viewTableBtn.classList.toggle('active', !isCard);
    el.viewTableBtn.setAttribute('aria-pressed', String(!isCard));

    if (!rows.length) {
      const msg = isOnlyTodaySelected() ? '今日尚無資料' : '查無符合條件的評論明細';
      el.rawCards.innerHTML = `<p class="empty-state">${msg}</p>`;
      el.rawTableHead.innerHTML = '';
      el.rawTableBody.innerHTML = `<tr><td class="empty-state">${msg}</td></tr>`;
      return;
    }

    el.rawCards.innerHTML = rows
      .map((r) => {
        const classes = ['review-card'];
        if (r.isSpecial) classes.push('is-special');
        else if (!r.isIncluded) classes.push('is-excluded');

        const platClass = r.platform.toLowerCase() === 'ios' ? 'badge-ios' : 'badge-android';
        const stars = r.rating ? `${'★'.repeat(Math.min(5, Math.max(0, Number(r.rating) || 0)))} ${escapeHtml(r.rating)}` : '';

        const metaItems = state.headers
          .map((h, i) => {
            if (['APP', '平台', '星等', '留言原文'].includes(h)) return '';
            const val = r.cells[i] || '—';
            if (h.includes('商店連結') && r.storeUrl) {
              return `<div class="rc-meta-item"><span class="rc-meta-key">${escapeHtml(h)}：</span><a class="rc-store-link" href="${escapeHtml(r.storeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(val)} ↗</a></div>`;
            }
            const isFull = h === '備註' || val.length > 28;
            return `<div class="rc-meta-item${isFull ? ' full' : ''}"><span class="rc-meta-key">${escapeHtml(h)}：</span>${escapeHtml(val)}</div>`;
          })
          .filter(Boolean)
          .join('');

        return `
          <article class="${classes.join(' ')}">
            <div class="rc-top">
              <div class="rc-badges">
                <span class="badge badge-app">${escapeHtml(r.app)}</span>
                <span class="badge ${platClass}">${escapeHtml(r.platform)}</span>
                <span class="badge">${escapeHtml(r.category)}</span>
                ${r.isSpecial ? '<span class="badge badge-special">特殊留言</span>' : ''}
                ${!r.isIncluded ? '<span class="badge badge-excluded">不列入統計</span>' : ''}
              </div>
              ${stars ? `<span class="rc-rating">${stars}</span>` : ''}
            </div>
            <p class="rc-comment">${escapeHtml(r.comment)}</p>
            <div class="rc-meta-grid">${metaItems}</div>
          </article>
        `;
      })
      .join('');

    el.rawTableHead.innerHTML = `<tr>${state.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr>`;
    el.rawTableBody.innerHTML = rows
      .map((r) => {
        const cls = r.isSpecial ? 'row-special' : !r.isIncluded ? 'row-excluded' : '';
        const tds = state.headers
          .map((h, i) => {
            const val = r.cells[i] ?? '';
            if (h.includes('商店連結') && r.storeUrl) {
              return `<td><a class="rc-store-link" href="${escapeHtml(r.storeUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(val || '連結')} ↗</a></td>`;
            }
            if (h === '特殊留言' && r.isSpecial) {
              return `<td><span class="badge badge-special">${escapeHtml(val)}</span></td>`;
            }
            return `<td>${escapeHtml(val)}</td>`;
          })
          .join('');
        return `<tr class="${cls}">${tds}</tr>`;
      })
      .join('');
  }

  async function copyReportText() {
    state.reportOpenedAt = getCurrentTaipeiDateTime();
    renderReport();
    const text = el.reportText.textContent || '';
    if (!text.trim()) return;

    let copied = false;
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch (_) {
        copied = false;
      }
    }

    if (!copied) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      try {
        copied = document.execCommand('copy');
      } catch (_) {
        copied = false;
      }
      document.body.removeChild(ta);
    }

    if (copied) {
      el.copyBtn.classList.add('copied');
      el.copyBtnLabel.textContent = '已複製';
      showToast('已複製回報文字 ✓');
      setTimeout(() => {
        el.copyBtn.classList.remove('copied');
        el.copyBtnLabel.textContent = '複製';
      }, 1800);
    } else {
      showToast('複製失敗，請長按文字框手動選取');
    }
  }

  function exportFilteredCSV() {
    if (!state.filteredRows.length) {
      showToast('目前沒有可匯出的資料');
      return;
    }

    const csvEscape = (val) => {
      const s = String(val ?? '');
      if (/[",\r\n]/.test(s)) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };

    const lines = [state.headers.map(csvEscape).join(',')];
    for (const r of state.filteredRows) {
      lines.push(r.cells.map(csvEscape).join(','));
    }

    const bom = '\uFEFF';
    const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const parts = ['輿情明細'];
    if (isFilterActive('date')) parts.push([...state.filters.date].join('+'));
    if (isFilterActive('app')) parts.push([...state.filters.app].join('+'));
    if (isFilterActive('platform')) parts.push([...state.filters.platform].join('+'));
    if (isFilterActive('category')) parts.push([...state.filters.category].join('+'));
    if (parts.length === 1) {
      const d = new Date();
      parts.push(`${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`);
    }

    const a = document.createElement('a');
    a.href = url;
    a.download = `${parts.join('_').replace(/[/\\:*?"<>|]/g, '-')}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast(`已匯出 ${state.filteredRows.length} 筆篩選結果`);
  }

  // Multi-select dropdown interactions
  Object.entries(el.ms).forEach(([key, ui]) => {
    ui.btn.addEventListener('click', (e) => {
      e.stopPropagation();
      setDropdownOpen(state.openDropdown === key ? null : key);
    });
    ui.panel.addEventListener('click', (e) => {
      e.stopPropagation();
    });
  });

  document.querySelectorAll('.ms-action').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.getAttribute('data-action');
      const key = btn.getAttribute('data-filter');
      if (action === 'select-all') {
        state.options[key].forEach((opt) => state.filters[key].add(opt.value));
      } else if (action === 'clear') {
        state.filters[key].clear();
      }
      renderMultiSelect(key);
      applyFiltersAndRender();
    });
  });

  document.addEventListener('click', () => {
    if (state.openDropdown) setDropdownOpen(null);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.openDropdown) {
      setDropdownOpen(null);
    }
  });

  el.resetFiltersBtn.addEventListener('click', () => {
    Object.keys(state.filters).forEach((k) => state.filters[k].clear());
    renderAllMultiSelects();
    applyFiltersAndRender();
  });

  el.refreshBtn.addEventListener('click', () => fetchSheetData(true));
  el.errorRetryBtn.addEventListener('click', () => fetchSheetData(true));
  el.copyBtn.addEventListener('click', copyReportText);
  el.exportBtn.addEventListener('click', exportFilteredCSV);

  el.viewCardBtn.addEventListener('click', () => {
    state.viewMode = 'card';
    renderRawData();
  });
  el.viewTableBtn.addEventListener('click', () => {
    state.viewMode = 'table';
    renderRawData();
  });

  function setDashboardExpanded(expanded) {
    state.dashboardExpanded = Boolean(expanded);
    if (el.dashboardBody) el.dashboardBody.hidden = !state.dashboardExpanded;
    if (el.dashboardToggleBtn) {
      el.dashboardToggleBtn.setAttribute('aria-expanded', String(state.dashboardExpanded));
    }
    if (el.dashboardCard) {
      el.dashboardCard.classList.toggle('is-collapsed', !state.dashboardExpanded);
    }
    try {
      localStorage.setItem(CONFIG.dashboardOpenKey, state.dashboardExpanded ? '1' : '0');
    } catch (_) {
      // Ignore storage errors
    }
  }

  if (el.dashboardToggleBtn) {
    let savedOpen = true;
    try {
      const raw = localStorage.getItem(CONFIG.dashboardOpenKey);
      if (raw === '0') savedOpen = false;
    } catch (_) {
      savedOpen = true;
    }
    setDashboardExpanded(savedOpen);
    el.dashboardToggleBtn.addEventListener('click', () => {
      setDashboardExpanded(!state.dashboardExpanded);
    });
  }

  // Screenshot Backfill (Option B: Apps Script + Gemini API Free Tier)
  function setUploadStatus(msg, mode = '') {
    if (!el.uploadStatus) return;
    el.uploadStatus.textContent = msg;
    el.uploadStatus.className = 'upload-status' + (mode ? ` is-${mode}` : '');
  }

  function revokeUploadUrls() {
    state.uploadFiles.forEach((item) => {
      if (item.url) URL.revokeObjectURL(item.url);
    });
  }

  function renderUploadPreviews() {
    if (!el.uploadPreviewGrid || !el.uploadCountLabel || !el.uploadSubmitBtn || !el.uploadClearBtn) return;
    const count = state.uploadFiles.length;
    el.uploadCountLabel.textContent = `已選 ${count} / ${CONFIG.maxUploadFiles} 張`;
    el.uploadSubmitBtn.disabled = count === 0 || state.isUploading;
    el.uploadClearBtn.hidden = count === 0 || state.isUploading;
    el.uploadPreviewGrid.hidden = count === 0;

    if (!count) {
      el.uploadPreviewGrid.innerHTML = '';
      return;
    }

    el.uploadPreviewGrid.innerHTML = state.uploadFiles
      .map(
        (item, idx) => `
          <div class="upload-thumb" title="${escapeHtml(item.file.name)}">
            <img src="${item.url}" alt="截圖 ${idx + 1}" />
            <button type="button" class="upload-thumb-remove" data-remove-idx="${idx}" aria-label="移除第 ${idx + 1} 張"${state.isUploading ? ' disabled' : ''}>×</button>
          </div>
        `
      )
      .join('');

    el.uploadPreviewGrid.querySelectorAll('.upload-thumb-remove').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.isUploading) return;
        const idx = Number(btn.getAttribute('data-remove-idx'));
        const removed = state.uploadFiles.splice(idx, 1);
        if (removed[0]?.url) URL.revokeObjectURL(removed[0].url);
        renderUploadPreviews();
        if (!state.uploadFiles.length) {
          setUploadStatus('支援所有圖片格式，一次最多 10 張（前端自動壓縮，不佔雲端空間）');
        }
      });
    });
  }

  function compressImageToBase64(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          URL.revokeObjectURL(url);
          const maxDim = CONFIG.uploadMaxDim;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const scale = maxDim / Math.max(width, height);
            width = Math.round(width * scale);
            height = Math.round(height * scale);
          }
          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', CONFIG.uploadJpegQuality);
          const base64 = dataUrl.split(',')[1];
          resolve({ base64, mimeType: 'image/jpeg' });
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('瀏覽器無法讀取此圖片格式'));
      };
      img.src = url;
    });
  }

  async function handleUploadSubmit() {
    if (state.isUploading || !state.uploadFiles.length) return;
    if (!CONFIG.screenshotUploadUrl) {
      setUploadStatus('尚未設定 Apps Script Web App URL：請先部署 apps-script/Code.gs 並填入 app.js 的 screenshotUploadUrl', 'error');
      showToast('尚未串接 Apps Script 端點');
      return;
    }

    const appName = el.uploadAppSelect ? el.uploadAppSelect.value : '行動銀行';
    const platform = el.uploadPlatformSelect ? el.uploadPlatformSelect.value : 'iOS';

    state.isUploading = true;
    renderUploadPreviews();
    el.uploadSubmitBtn.textContent = '辨識中…';

    let totalAdded = 0;
    let totalSkipped = 0;
    let failedCount = 0;
    let lastError = '';

    try {
      for (let i = 0; i < state.uploadFiles.length; i++) {
        const file = state.uploadFiles[i].file;
        setUploadStatus(`正在處理第 ${i + 1} / ${state.uploadFiles.length} 張（${file.name}）…`);
        try {
          const { base64, mimeType } = await compressImageToBase64(file);
          const resp = await fetch(CONFIG.screenshotUploadUrl, {
            method: 'POST',
            redirect: 'follow',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              app: appName,
              platform,
              fileName: file.name,
              mimeType,
              imageBase64: base64,
            }),
          });
          const rawText = await resp.text();
          let data = null;
          try {
            data = JSON.parse(rawText);
          } catch (_) {
            const snippet = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
            throw new Error(`Apps Script 未回傳 JSON（HTTP ${resp.status}）：${snippet || '請確認部署存取權設為「所有人」'}`);
          }
          if (!data || !data.ok) {
            throw new Error((data && data.error) || `HTTP ${resp.status}`);
          }
          totalAdded += Number(data.added || 0);
          totalSkipped += Number(data.skipped || 0);
        } catch (err) {
          failedCount++;
          const msg = String((err && err.message) || err);
          if (/load failed|failed to fetch|networkerror/i.test(msg)) {
            lastError = '無法連線 Apps Script（請確認部署「誰可以存取」為「所有人」且已重新部署新版本）';
          } else {
            lastError = msg;
          }
          console.error('Upload error:', err);
        }
      }

      const summary =
        `完成：新增 ${totalAdded} 筆、略過重複 ${totalSkipped} 筆` +
        (failedCount ? `、失敗 ${failedCount} 張（${lastError}）` : '');
      setUploadStatus(summary, failedCount ? 'error' : 'ok');
      showToast(failedCount ? `失敗 ${failedCount} 張` : summary);

      if (failedCount === 0) {
        revokeUploadUrls();
        state.uploadFiles = [];
      }
      if (totalAdded > 0) {
        await fetchSheetData(false);
      }
    } finally {
      state.isUploading = false;
      el.uploadSubmitBtn.textContent = '辨識並補登';
      renderUploadPreviews();
    }
  }

  if (el.uploadFileInput) {
    el.uploadFileInput.addEventListener('change', (e) => {
      const incoming = [...(e.target.files || [])].filter((f) => f.type.startsWith('image/') || !f.type);
      e.target.value = '';
      if (!incoming.length) return;

      const remaining = CONFIG.maxUploadFiles - state.uploadFiles.length;
      if (remaining <= 0) {
        setUploadStatus(`一次最多只能上傳 ${CONFIG.maxUploadFiles} 張圖片`, 'error');
        showToast(`最多 ${CONFIG.maxUploadFiles} 張`);
        return;
      }

      const accepted = incoming.slice(0, remaining);
      accepted.forEach((file) => {
        state.uploadFiles.push({ file, url: URL.createObjectURL(file) });
      });

      if (incoming.length > remaining) {
        setUploadStatus(`已超過上限，僅加入前 ${remaining} 張（最多 ${CONFIG.maxUploadFiles} 張）`, 'error');
      } else {
        setUploadStatus(`已加入 ${accepted.length} 張，點選「辨識並補登」開始處理`);
      }
      renderUploadPreviews();
    });
  }

  if (el.uploadClearBtn) {
    el.uploadClearBtn.addEventListener('click', () => {
      if (state.isUploading) return;
      revokeUploadUrls();
      state.uploadFiles = [];
      renderUploadPreviews();
      setUploadStatus('支援所有圖片格式，一次最多 10 張（前端自動壓縮，不佔雲端空間）');
    });
  }

  function openUploadConfirmModal() {
    if (state.isUploading || !state.uploadFiles.length) return;
    if (!CONFIG.screenshotUploadUrl) {
      setUploadStatus('尚未設定 Apps Script Web App URL：請先部署 apps-script/Code.gs 並填入 app.js 的 screenshotUploadUrl', 'error');
      showToast('尚未串接 Apps Script 端點');
      return;
    }

    const appName = el.uploadAppSelect ? el.uploadAppSelect.value : '行動銀行';
    const platform = el.uploadPlatformSelect ? el.uploadPlatformSelect.value : 'iOS';
    const count = state.uploadFiles.length;
    const msg = `你確定上傳 ${count} 張 ${appName} ${platform} 的截圖嗎？`;

    if (el.uploadConfirmModal && el.uploadConfirmMsg) {
      el.uploadConfirmMsg.textContent = msg;
      el.uploadConfirmModal.hidden = false;
      if (el.uploadConfirmOkBtn) el.uploadConfirmOkBtn.focus();
    } else {
      handleUploadSubmit();
    }
  }

  function closeUploadConfirmModal() {
    if (el.uploadConfirmModal) {
      el.uploadConfirmModal.hidden = true;
    }
  }

  if (el.uploadConfirmCancelBtn) {
    el.uploadConfirmCancelBtn.addEventListener('click', closeUploadConfirmModal);
  }

  if (el.uploadConfirmOkBtn) {
    el.uploadConfirmOkBtn.addEventListener('click', () => {
      closeUploadConfirmModal();
      handleUploadSubmit();
    });
  }

  if (el.uploadConfirmModal) {
    el.uploadConfirmModal.addEventListener('click', (e) => {
      if (e.target === el.uploadConfirmModal) {
        closeUploadConfirmModal();
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && el.uploadConfirmModal && !el.uploadConfirmModal.hidden) {
      closeUploadConfirmModal();
    }
  });

  if (el.uploadSubmitBtn) {
    el.uploadSubmitBtn.addEventListener('click', openUploadConfirmModal);
  }

  // Initial load
  fetchSheetData(false);
})();
