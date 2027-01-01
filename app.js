(() => {
  'use strict';

  const CONFIG = {
    sheetId: '1sZslS9WHRnNcm5kOkH54eYqVjM9gPbUx33UPV-0RSr4',
    sheetTab: '評論明細',
    appOrder: ['行動銀行', 'Richart', 'Richart Life'],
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
  };

  const state = {
    headers: [],
    rows: [],
    filteredRows: [],
    viewMode: window.innerWidth >= 768 ? 'table' : 'card',
    filters: {
      date: 'all',
      category: 'all',
      platform: 'all',
      app: 'all',
    },
  };

  const el = {
    syncStatus: document.getElementById('syncStatus'),
    errorBanner: document.getElementById('errorBanner'),
    errorText: document.getElementById('errorText'),
    errorRetryBtn: document.getElementById('errorRetryBtn'),
    filterDate: document.getElementById('filterDate'),
    filterCategory: document.getElementById('filterCategory'),
    filterPlatform: document.getElementById('filterPlatform'),
    filterApp: document.getElementById('filterApp'),
    filterSummary: document.getElementById('filterSummary'),
    resetFiltersBtn: document.getElementById('resetFiltersBtn'),
    refreshBtn: document.getElementById('refreshBtn'),
    refreshIcon: document.getElementById('refreshIcon'),
    copyBtn: document.getElementById('copyBtn'),
    copyBtnLabel: document.getElementById('copyBtnLabel'),
    reportText: document.getElementById('reportText'),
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
    const y = m[1];
    const mo = m[2].padStart(2, '0');
    const d = m[3].padStart(2, '0');
    return `${y}-${mo}-${d}`;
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
      sortKey: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')} ${hasTime ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` : '00:00'}`,
    };
  }

  function formatReportTime(dtInfo) {
    if (!dtInfo) return '無資料';
    const base = `${dtInfo.month}/${dtInfo.day}（${dtInfo.weekday}）`;
    if (dtInfo.hasTime) {
      return `${base} ${String(dtInfo.hour).padStart(2, '0')}:${String(dtInfo.minute).padStart(2, '0')}`;
    }
    return base;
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

      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
      el.syncStatus.className = 'sync-badge ok';
      el.syncStatus.textContent = `${state.rows.length} 筆 · ${timeStr}`;
      el.lastFetchedAt.textContent = `上次同步：${timeStr}`;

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

  function populateFilterOptions() {
    // Dates (descending: newest first)
    const prevDate = state.filters.date;
    const dates = [...new Set(state.rows.map((r) => r.dateKey).filter(Boolean))].sort().reverse();
    el.filterDate.innerHTML = '<option value="all">全部日期</option>';
    for (const d of dates) {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = d;
      el.filterDate.appendChild(opt);
    }
    el.filterDate.value = dates.includes(prevDate) ? prevDate : 'all';
    state.filters.date = el.filterDate.value;

    // Categories (put counted categories first, then excluded categories)
    const prevCat = state.filters.category;
    const cats = [...new Set(state.rows.map((r) => r.category).filter(Boolean))];
    cats.sort((a, b) => {
      const aEx = a.startsWith('不列入') ? 1 : 0;
      const bEx = b.startsWith('不列入') ? 1 : 0;
      if (aEx !== bEx) return aEx - bEx;
      return a.localeCompare(b, 'zh-Hant');
    });
    el.filterCategory.innerHTML = '<option value="all">全部分類</option>';
    for (const c of cats) {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      el.filterCategory.appendChild(opt);
    }
    el.filterCategory.value = cats.includes(prevCat) ? prevCat : 'all';
    state.filters.category = el.filterCategory.value;
  }

  function applyFiltersAndRender() {
    const { date, category, platform, app } = state.filters;

    state.filteredRows = state.rows.filter((r) => {
      if (date !== 'all' && r.dateKey !== date) return false;
      if (category !== 'all' && r.category !== category) return false;
      if (platform !== 'all' && r.platform.toLowerCase() !== platform.toLowerCase()) return false;
      if (app !== 'all' && r.app !== app) return false;
      return true;
    });

    const activeFilters = [];
    if (date !== 'all') activeFilters.push(`日期：${date}`);
    if (category !== 'all') activeFilters.push(`分類：${category}`);
    if (platform !== 'all') activeFilters.push(`系統：${platform}`);
    if (app !== 'all') activeFilters.push(`App：${app}`);

    if (activeFilters.length) {
      el.filterSummary.textContent = `篩選中：${activeFilters.join(' · ')}（共 ${state.filteredRows.length} 筆）`;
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

  function renderReport() {
    const latestDT = getLatestPostedDateTime(state.rows);
    const reportTimeStr = formatReportTime(latestDT);

    const countedRows = state.filteredRows.filter((r) => r.isIncluded);
    const lines = [
      `回報時間：${reportTimeStr}`,
      `問題類型/iOS則數/Android則數`,
      ``,
    ];

    const appsToShow =
      state.filters.app === 'all'
        ? CONFIG.appOrder
        : CONFIG.appOrder.filter((a) => a === state.filters.app);

    // Include any unexpected app names present in filtered rows
    for (const r of countedRows) {
      if (r.app && !appsToShow.includes(r.app) && state.filters.app === 'all') {
        appsToShow.push(r.app);
      }
    }

    let totalRenderedApps = 0;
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
      totalRenderedApps++;
    }

    if (totalRenderedApps === 0) {
      lines.push(`無`);
      lines.push(``);
    }

    const specialRows = state.filteredRows.filter((r) => r.isSpecial);
    lines.push(`⚠️【特殊留言】⚠️（提及金管會、銀行局、主管機關）`);
    if (!specialRows.length) {
      lines.push(`無`);
    } else {
      specialRows.forEach((r, i) => {
        const cleanComment = r.comment.replace(/\s+/g, ' ').trim();
        lines.push(`${i + 1}) ${r.app}｜${r.platform}｜${r.category}｜「${cleanComment}」`);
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
      el.dashboardList.innerHTML = '<p class="empty-state">目前篩選條件下無列入統計的分類資料</p>';
      return;
    }

    const maxCount = sorted[0][1].total;
    el.dashboardList.innerHTML = sorted
      .map(([cat, stats]) => {
        const pct = Math.max(8, Math.round((stats.total / maxCount) * 100));
        const isSelected = state.filters.category === cat;
        const iosChip = stats.ios > 0 ? `<span class="dash-plat ios">iOS ${stats.ios}</span>` : '';
        const androidChip = stats.android > 0 ? `<span class="dash-plat android">And ${stats.android}</span>` : '';
        return `
          <div class="dash-item${isSelected ? ' active' : ''}" data-category="${escapeHtml(cat)}" role="button" tabindex="0" title="點選以篩選「${escapeHtml(cat)}」">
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
        state.filters.category = state.filters.category === cat ? 'all' : cat;
        el.filterCategory.value = state.filters.category;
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
      el.rawCards.innerHTML = '<p class="empty-state">查無符合條件的評論明細</p>';
      el.rawTableHead.innerHTML = '';
      el.rawTableBody.innerHTML = '<tr><td class="empty-state">查無符合條件的評論明細</td></tr>';
      return;
    }

    // Cards view (shows ALL fields clearly on mobile)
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

    // Full Table view (ALL spreadsheet columns)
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
    if (state.filters.date !== 'all') parts.push(state.filters.date);
    if (state.filters.app !== 'all') parts.push(state.filters.app);
    if (state.filters.platform !== 'all') parts.push(state.filters.platform);
    if (state.filters.category !== 'all') parts.push(state.filters.category);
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

  // Event bindings
  el.filterDate.addEventListener('change', (e) => {
    state.filters.date = e.target.value;
    applyFiltersAndRender();
  });
  el.filterCategory.addEventListener('change', (e) => {
    state.filters.category = e.target.value;
    applyFiltersAndRender();
  });
  el.filterPlatform.addEventListener('change', (e) => {
    state.filters.platform = e.target.value;
    applyFiltersAndRender();
  });
  el.filterApp.addEventListener('change', (e) => {
    state.filters.app = e.target.value;
    applyFiltersAndRender();
  });
  el.resetFiltersBtn.addEventListener('click', () => {
    state.filters = { date: 'all', category: 'all', platform: 'all', app: 'all' };
    el.filterDate.value = 'all';
    el.filterCategory.value = 'all';
    el.filterPlatform.value = 'all';
    el.filterApp.value = 'all';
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

  // Initial load
  fetchSheetData(false);
})();
