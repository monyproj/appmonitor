/**
 * 雙平台監控｜截圖補登 Google Apps Script 後端（免費方案）
 *
 * 部署步驟：
 * 1. 開啟試算表 → 擴充功能 → Apps Script，貼上此檔案內容。
 * 2. 專案設定 → 指令碼屬性，新增：
 *    - GEMINI_API_KEY：你的 Google AI Studio 免費版 API Key
 *    - (選填) UPLOAD_MODEL：預設 gemini-2.5-flash
 * 3. 右上角「部署」→「新增部署作業」→ 類型選「網頁應用程式」：
 *    - 執行身分：我
 *    - 誰可以存取：所有人
 * 4. 複製產生的 Web App URL，貼回 app.js 的 CONFIG.screenshotUploadUrl。
 *
 * 說明：
 * - 分類清單動態讀取「輿情分類」頁籤 A 欄。
 * - 圖片僅在記憶體傳給 Gemini 辨識，不會儲存進 Google Drive 或試算表（不佔空間）。
 * - 寫入「評論明細」前會以 APP + 平台 + 作者 + 留言前 15 字 去重，備註欄標記「截圖補登」。
 */

const SHEET_CONFIG = {
  version: '2027-01-01-v9',
  reviewsTab: '評論明細',
  categoriesTab: '輿情分類',
  specialKeywords: ['金管會', '銀行局', '主管機關'],
  defaultModel: 'gemini-2.5-flash',
  fallbackModels: ['gemini-2.5-flash-lite', 'gemini-2.0-flash'],
  headerAliases: {
    date: ['監測日期', '日期'],
    app: ['APP', 'App', 'app'],
    platform: ['平台', '系統'],
    postedAt: ['發表時間（UTC+8）', '發表時間', '留言時間'],
    author: ['作者', '留言者', '評論者', '暱稱', '使用者'],
    rating: ['星等', '評分'],
    comment: ['留言原文', '留言內容', '評論'],
    category: ['分類判定', '分類', '問題類型'],
    included: ['是否列入統計', '列入統計'],
    special: ['特殊留言'],
    note: ['備註'],
    store: ['商店連結', '連結'],
  },
  storeLabels: {
    '行動銀行': { iOS: 'App Store', Android: 'Google Play' },
    'Richart': { iOS: 'App Store', Android: 'Google Play' },
    'Richart Life': { iOS: 'App Store', Android: 'Google Play' },
  },
};

function doGet() {
  try {
    const props = PropertiesService.getScriptProperties();
    const hasApiKey = Boolean(props.getProperty('GEMINI_API_KEY'));
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const reviewsSheet = ss.getSheetByName(SHEET_CONFIG.reviewsTab);
    const categoriesSheet = ss.getSheetByName(SHEET_CONFIG.categoriesTab);
    const categories = categoriesSheet ? loadAllowedCategories(ss) : [];

    let reviewsRowCount = 0;
    let reviewsHeaders = [];
    let matchedCols = {};
    if (reviewsSheet) {
      reviewsRowCount = Math.max(0, reviewsSheet.getLastRow() - 1);
      const lastCol = reviewsSheet.getLastColumn();
      if (lastCol > 0) {
        reviewsHeaders = reviewsSheet.getRange(1, 1, 1, lastCol).getValues()[0].map((h) => String(h || '').trim());
        Object.keys(SHEET_CONFIG.headerAliases).forEach((key) => {
          matchedCols[key] = findHeaderIndex(reviewsHeaders, SHEET_CONFIG.headerAliases[key]);
        });
      }
    }

    return jsonResponse({
      ok: true,
      version: SHEET_CONFIG.version,
      hasApiKey,
      reviewsTabFound: Boolean(reviewsSheet),
      reviewsRowCount,
      reviewsHeaders,
      matchedCols,
      categoriesTabFound: Boolean(categoriesSheet),
      categoriesCount: categories.length,
    });
  } catch (err) {
    return jsonResponse({ ok: false, version: SHEET_CONFIG.version, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: '未收到上傳資料' });
    }

    const payload = JSON.parse(e.postData.contents);
    const appName = String(payload.app || '行動銀行').trim();
    const platform = String(payload.platform || 'iOS').trim();
    const mimeType = String(payload.mimeType || 'image/jpeg').trim();
    const imageBase64 = String(payload.imageBase64 || '').trim();

    if (!imageBase64) {
      return jsonResponse({ ok: false, error: '圖片資料為空' });
    }

    const props = PropertiesService.getScriptProperties();
    const apiKey = props.getProperty('GEMINI_API_KEY');
    if (!apiKey) {
      return jsonResponse({ ok: false, error: '尚未在 Apps Script 指令碼屬性設定 GEMINI_API_KEY' });
    }
    const model = props.getProperty('UPLOAD_MODEL') || SHEET_CONFIG.defaultModel;

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const categories = loadAllowedCategories(ss);
    if (!categories.length) {
      return jsonResponse({ ok: false, error: '「輿情分類」頁籤 A 欄找不到任何分類' });
    }

    const extracted = callGeminiVision({
      apiKey,
      model,
      mimeType,
      imageBase64,
      categories,
      appName,
      platform,
    });

    const result = appendUniqueReviews(ss, extracted, appName, platform, categories);
    return jsonResponse({
      ok: true,
      added: result.added,
      skipped: result.skipped,
      extractedCount: extracted.length,
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function loadAllowedCategories(ss) {
  const sheet = ss.getSheetByName(SHEET_CONFIG.categoriesTab);
  if (!sheet) {
    throw new Error('找不到工作表：' + SHEET_CONFIG.categoriesTab);
  }
  const lastRow = sheet.getLastRow();
  if (lastRow < 1) return [];

  const values = sheet.getRange(1, 1, lastRow, 1).getValues();
  const skipHeaderWords = ['分類', '輿情分類', '問題類型', '分類名稱', '類別'];
  const seen = {};
  const list = [];

  for (let i = 0; i < values.length; i++) {
    const val = String(values[i][0] || '').trim();
    if (!val) continue;
    if (i === 0 && skipHeaderWords.indexOf(val) !== -1) continue;
    if (!seen[val]) {
      seen[val] = true;
      list.push(val);
    }
  }
  return list;
}

function callGeminiVision({ apiKey, model, mimeType, imageBase64, categories, appName, platform }) {
  const now = new Date();
  const todayKey = Utilities.formatDate(now, 'Asia/Taipei', 'yyyy-MM-dd');
  const weekdayMap = ['日', '一', '二', '三', '四', '五', '六'];
  const todayWeekday = weekdayMap[Number(Utilities.formatDate(now, 'Asia/Taipei', 'u')) % 7];

  const prompt = [
    '你是銀行 App 輿情監測助手。請辨識這張 ' + platform + ' / ' + appName + ' 商店評論截圖中的所有使用者評論。',
    '今天台灣時間（UTC+8）是：' + todayKey + '（週' + todayWeekday + '）。',
    '規則：',
    '1. 若一張圖包含多則評論，請逐則輸出。若沒有評論則回傳空陣列 []。',
    '2. postedAt 請盡量轉成 YYYY-MM-DD HH:mm 或 YYYY-MM-DD（台灣時間 UTC+8）；若截圖只有相對日期（如「今天」「昨天」或星期如「週五」），請以今天 ' + todayKey + '（週' + todayWeekday + '）推算最近的日期，無法辨識則留空。',
    '3. comment 請包含評論標題與內文（若兩者皆有，以「標題：內文」合併）。',
    '4. category 必須嚴格從以下清單中挑選最符合的一項，不可自創名稱：' + categories.join('、') + '。',
    '5. 若留言內容提及「金管會」「銀行局」「主管機關」，isSpecial 設為 true。',
    '6. 若評論明顯屬於無意義內容或純稱讚且分類清單內有「不列入」開頭的選項，請選該選項。',
  ].join('\n');

  const body = {
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: mimeType,
              data: imageBase64,
            },
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            author: { type: 'STRING' },
            rating: { type: 'INTEGER' },
            postedAt: { type: 'STRING' },
            comment: { type: 'STRING' },
            category: { type: 'STRING', enum: categories },
            isSpecial: { type: 'BOOLEAN' },
          },
          required: ['comment', 'category', 'isSpecial'],
        },
      },
    },
  };

  const candidates = [model].concat(
    (SHEET_CONFIG.fallbackModels || []).filter((m) => m && m !== model)
  );
  let lastErrText = '';
  let lastCode = 0;

  for (let i = 0; i < candidates.length; i++) {
    const activeModel = candidates[i];
    const url =
      'https://generativelanguage.googleapis.com/v1beta/models/' +
      encodeURIComponent(activeModel) +
      ':generateContent?key=' +
      encodeURIComponent(apiKey);

    const resp = UrlFetchApp.fetch(url, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(body),
      muteHttpExceptions: true,
    });

    const code = resp.getResponseCode();
    const text = resp.getContentText();
    if (code >= 200 && code < 300) {
      const parsed = JSON.parse(text);
      const candidateText =
        parsed &&
        parsed.candidates &&
        parsed.candidates[0] &&
        parsed.candidates[0].content &&
        parsed.candidates[0].content.parts &&
        parsed.candidates[0].content.parts[0] &&
        parsed.candidates[0].content.parts[0].text;

      if (!candidateText) return [];
      const items = JSON.parse(candidateText);
      return Array.isArray(items) ? items : [];
    }

    lastCode = code;
    lastErrText = text.slice(0, 200);
    // Only retry/fallback on temporary overload (503) or quota limit (429) or missing model (404)
    if (code !== 503 && code !== 429 && code !== 404) {
      break;
    }
    if (i < candidates.length - 1) {
      Utilities.sleep(800);
    }
  }

  throw new Error('Gemini API 錯誤 HTTP ' + lastCode + '：' + lastErrText);
}

function appendUniqueReviews(ss, items, appName, platform, categories) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
  } catch (err) {
    throw new Error('目前有其他人正在補登資料，請稍後再試');
  }

  try {
    return appendUniqueReviewsLocked(ss, items, appName, platform, categories);
  } finally {
    lock.releaseLock();
  }
}

function appendUniqueReviewsLocked(ss, items, appName, platform, categories) {
  const sheet = ss.getSheetByName(SHEET_CONFIG.reviewsTab);
  if (!sheet) {
    throw new Error('找不到工作表：' + SHEET_CONFIG.reviewsTab);
  }

  const data = sheet.getDataRange().getValues();
  if (!data.length) {
    throw new Error('「' + SHEET_CONFIG.reviewsTab + '」沒有標題列');
  }

  const headers = data[0].map((h) => String(h || '').trim());
  const col = {};
  Object.keys(SHEET_CONFIG.headerAliases).forEach((key) => {
    col[key] = findHeaderIndex(headers, SHEET_CONFIG.headerAliases[key]);
  });

  const existingKeys = {};
  const existingEntries = [];
  for (let i = 1; i < data.length; i++) {
    const r = data[i];
    const rowApp = col.app >= 0 ? r[col.app] : '';
    const rowPlatform = col.platform >= 0 ? r[col.platform] : '';
    const rowAuthor = col.author >= 0 ? r[col.author] : '';
    const rowComment = col.comment >= 0 ? r[col.comment] : '';
    const key = buildDedupeKey(rowApp, rowPlatform, rowAuthor, rowComment);
    if (key) existingKeys[key] = true;
    const entry = buildReviewEntry(rowApp, rowPlatform, rowAuthor, rowComment);
    if (entry.commentNorm) existingEntries.push(entry);
  }

  const todayKey = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
  const fallbackCat = categories[0];
  let added = 0;
  let skipped = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i] || {};
    const comment = String(item.comment || '').trim();
    if (!comment) continue;

    const author = String(item.author || '').trim();
    const dedupeKey = buildDedupeKey(appName, platform, author, comment);
    const candidate = buildReviewEntry(appName, platform, author, comment);
    if (existingKeys[dedupeKey] || isDuplicateReview(candidate, existingEntries)) {
      skipped++;
      continue;
    }

    const category =
      categories.indexOf(item.category) !== -1 ? item.category : fallbackCat;
    const isIncluded = !String(category).startsWith('不列入');
    const isSpecial =
      Boolean(item.isSpecial) ||
      SHEET_CONFIG.specialKeywords.some((kw) => comment.indexOf(kw) !== -1);
    const postedAt = String(item.postedAt || '').trim() || todayKey;
    const dateMatch = postedAt.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    const monitorDate = dateMatch
      ? dateMatch[1] + '-' + dateMatch[2].padStart(2, '0') + '-' + dateMatch[3].padStart(2, '0')
      : todayKey;
    const rating = item.rating >= 1 && item.rating <= 5 ? Number(item.rating) : '';
    const storeLabel =
      (SHEET_CONFIG.storeLabels[appName] && SHEET_CONFIG.storeLabels[appName][platform]) ||
      (platform === 'iOS' ? 'App Store' : 'Google Play');

    const row = headers.map(() => '');
    if (col.date >= 0) row[col.date] = monitorDate;
    if (col.app >= 0) row[col.app] = appName;
    if (col.platform >= 0) row[col.platform] = platform;
    if (col.postedAt >= 0) row[col.postedAt] = postedAt;
    if (col.author >= 0) row[col.author] = author;
    if (col.rating >= 0) row[col.rating] = rating;
    if (col.comment >= 0) row[col.comment] = comment;
    if (col.category >= 0) row[col.category] = category;
    if (col.included >= 0) row[col.included] = isIncluded ? '是' : '否';
    if (col.special >= 0) row[col.special] = isSpecial ? '是' : '否';
    if (col.note >= 0) row[col.note] = '截圖補登';
    if (col.store >= 0) row[col.store] = storeLabel;

    sheet.appendRow(row);
    existingKeys[dedupeKey] = true;
    existingEntries.push(candidate);
    added++;
  }

  return { added, skipped };
}

function findHeaderIndex(headers, candidates) {
  for (let i = 0; i < candidates.length; i++) {
    const exact = headers.indexOf(candidates[i]);
    if (exact !== -1) return exact;
  }
  for (let i = 0; i < candidates.length; i++) {
    const partial = headers.findIndex((h) => h.indexOf(candidates[i]) !== -1);
    if (partial !== -1) return partial;
  }
  return -1;
}

function normalizePlatform(s) {
  const v = String(s || '').toLowerCase().trim();
  if (v.indexOf('ios') !== -1 || v.indexOf('apple') !== -1 || v.indexOf('app store') !== -1 || v.indexOf('appstore') !== -1) {
    return 'ios';
  }
  if (v.indexOf('android') !== -1 || v.indexOf('google') !== -1 || v.indexOf('play') !== -1 || v.indexOf('安卓') !== -1) {
    return 'android';
  }
  return v.replace(/\s+/g, '');
}

function normalizeAuthor(s) {
  return String(s || '')
    .toLowerCase()
    // Strip all Unicode emojis, pictographs, skin tones, variation selectors, ZWJ
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0E}\u{FE0F}\u{200D}]/gu, '')
    .replace(/[\s\u3000.,!?，。！？、:：;；—–\-…·\/／|｜"'「」『』（）()【】\[\]]+/g, '');
}

function normalizeDedupeText(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\s\u3000.,!?，。！？、:：;；—–\-…·\/／|｜"'「」『』（）()【】\[\]]+/g, '');
}

function buildDedupeKey(app, platform, author, comment) {
  const c = normalizeDedupeText(comment).slice(0, 15);
  if (!c) return '';
  return [
    normalizeDedupeText(app),
    normalizePlatform(platform),
    normalizeAuthor(author),
    c,
  ].join('|');
}

function buildReviewEntry(app, platform, author, comment) {
  return {
    app: normalizeDedupeText(app),
    platform: normalizePlatform(platform),
    author: normalizeAuthor(author),
    commentNorm: normalizeDedupeText(comment),
  };
}

function isDuplicateReview(candidate, existingEntries) {
  if (!candidate.commentNorm) return false;
  for (let i = 0; i < existingEntries.length; i++) {
    const ex = existingEntries[i];
    if (ex.platform && candidate.platform && ex.platform !== candidate.platform) {
      continue;
    }

    const sameAuthor =
      Boolean(candidate.author) &&
      Boolean(ex.author) &&
      ex.author === candidate.author &&
      candidate.author !== '匿名';

    // Tier 1: Exact normalized comment match (same platform + same author, or >= 6 chars even if author OCR differed)
    if (ex.commentNorm === candidate.commentNorm && (sameAuthor || candidate.commentNorm.length >= 6)) {
      return true;
    }

    const minLen = Math.min(ex.commentNorm.length, candidate.commentNorm.length);

    // Tier 2: Same author + shorter prefix containment (catches title+body vs body-only & wrong App)
    if (sameAuthor && minLen >= 6) {
      const exPrefix = ex.commentNorm.slice(0, Math.min(14, ex.commentNorm.length));
      const candPrefix = candidate.commentNorm.slice(0, Math.min(14, candidate.commentNorm.length));
      if (candidate.commentNorm.indexOf(exPrefix) !== -1 || ex.commentNorm.indexOf(candPrefix) !== -1) {
        return true;
      }
    }

    // Tier 3: Strong comment overlap (>= 16 chars) even if author is missing/emoji-mismatched/OCR-typo'd
    if (minLen >= 16) {
      const exMid = ex.commentNorm.slice(0, 16);
      const candMid = candidate.commentNorm.slice(0, 16);
      if (candidate.commentNorm.indexOf(exMid) !== -1 || ex.commentNorm.indexOf(candMid) !== -1) {
        return true;
      }
    }
  }
  return false;
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
