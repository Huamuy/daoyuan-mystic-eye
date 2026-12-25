/**
 * Fortune-Gated L2Widget Lazy Loader, Multi-CDN Remote Fetcher & IndexedDB Versioned Cache
 * (`core/l2WidgetLazyLoader.js`) for 《道渊 5.5》.
 *
 * Pure standard browser ES Module (zero Node.js / npm / TypeScript dependencies).
 *
 * Three-Tier Waterfall with Single-Flight Promise Deduplication:
 *   Tier 1: Same-origin local chunk (`importExtensionChunk(entry.localChunkPath)`) when `bundledLocal === true`
 *   Tier 2: Dedicated IndexedDB (`nyp_daoyuan_l2_widgets_cache_db` / store `scripts`, key `${id}@${version}`)
 *           with WebCrypto SHA-256 verification & stale old-version GC
 *   Tier 3: Multi-CDN failover (12s per-source timeout):
 *           1) Custom CDN Base URL (if configured)
 *           2) https://testingcf.jsdelivr.net/gh/<owner>/<repo>@<branch>/<file>
 *           3) https://cdn.jsdelivr.net/gh/<owner>/<repo>@<branch>/<file>
 *           4) https://raw.githubusercontent.com/<owner>/<repo>/<branch>/<file>
 *           Validates HTTP 200, rejects HTML error pages, checks SHA-256, persists to IDB,
 *           and evaluates via Blob URL (+ immediate revokeObjectURL) with `data:text/javascript` CSP fallback.
 */

import { hasPreloadedExtensionChunk, importExtensionChunk } from './chunkLoader.js';
import { runCleanup, warnOnce } from './runtimeGuards.js';
import {
  extractActiveHeroFortunes,
  getL2Widget,
  getL2WidgetDebugForceUnlock,
  registerL2Widget,
  validateL2Widget,
} from '../modules/l2WidgetRegistry.js';

export const L2_WIDGET_CACHE_DB_NAME = 'nyp_daoyuan_l2_widgets_cache_db';
export const L2_WIDGET_CACHE_STORE_NAME = 'scripts';
export const L2_WIDGET_CACHE_DB_VERSION = 1;
export const L2_WIDGET_REMOTE_TIMEOUT_MS = 12_000;

export const DEFAULT_L2_WIDGET_CLOUD_CONFIG = {
  repoOwner: 'Huamuy',
  repoName: 'daoyuan-mystic-eye',
  branch: 'l2-widgets',
  customCdnBaseUrl: '',
};

const SAFE_WIDGET_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SAFE_REPO_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;
const SAFE_BRANCH_RE = /^[A-Za-z0-9._/-]+$/;

/** @type {Map<string, Promise<any>>} */
const inFlightWidgetLoads = new Map();

/** @type {Map<string, { state: string, tier: string, version: string, source: string, error: string, updatedAt: number }>} */
const widgetRuntimeStatus = new Map();

/** @type {Set<(info: { id: string, status: any }) => void>} */
const statusListeners = new Set();

/** @type {WeakMap<object, any>} */
const normalizedEntryCache = new WeakMap();

function normalizeLazyManifestEntryCached(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (normalizedEntryCache.has(raw)) {
    return normalizedEntryCache.get(raw);
  }
  const normalized = normalizeLazyManifestEntry(raw);
  normalizedEntryCache.set(raw, normalized);
  return normalized;
}

function emitStatusChange(id, status) {
  for (const cb of statusListeners) {
    try {
      cb({ id, status: status ? { ...status } : null });
    } catch (err) {
      console.warn('[L2LazyLoader] status listener error:', err);
    }
  }
}

function setWidgetStatus(id, patch) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;
  const prev = widgetRuntimeStatus.get(cleanId) || {
    state: 'dormant',
    tier: 'none',
    version: '1.0.0',
    source: '',
    error: '',
    updatedAt: 0,
  };
  const next = {
    ...prev,
    ...(patch || {}),
    updatedAt: Date.now(),
  };
  widgetRuntimeStatus.set(cleanId, next);
  emitStatusChange(cleanId, next);
  return next;
}

/**
 * Parses a shorthand repository coordinate like `Huamuy/daoyuan-mystic-eye@l2-widgets`.
 * @param {string} rawSpec
 */
export function parseL2WidgetRepoSpec(rawSpec) {
  const text = String(rawSpec || '').trim();
  if (!text) return null;
  const [repoPart, branchPart] = text.split('@');
  const segments = String(repoPart || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/^\/+|\/+$/g, '')
    .split('/');
  if (segments.length < 2) return null;
  const repoOwner = segments[0].trim();
  const repoName = segments[1].trim().replace(/\.git$/i, '');
  const branch = String(branchPart || '').trim();
  if (!SAFE_REPO_SEGMENT_RE.test(repoOwner) || !SAFE_REPO_SEGMENT_RE.test(repoName)) {
    return null;
  }
  return {
    repoOwner,
    repoName,
    ...(branch && SAFE_BRANCH_RE.test(branch) ? { branch } : {}),
  };
}

/**
 * Normalizes cloud L2Widget source settings with safe defaults.
 * @param {any} raw
 * @param {any} [fallbackDefaults]
 */
export function normalizeL2WidgetCloudConfig(raw, fallbackDefaults = DEFAULT_L2_WIDGET_CLOUD_CONFIG) {
  const base = {
    ...DEFAULT_L2_WIDGET_CLOUD_CONFIG,
    ...(fallbackDefaults && typeof fallbackDefaults === 'object' ? fallbackDefaults : {}),
  };
  const src = raw && typeof raw === 'object' ? raw : {};

  let owner = typeof src.repoOwner === 'string' ? src.repoOwner.trim() : '';
  let repo = typeof src.repoName === 'string' ? src.repoName.trim() : '';
  let branch = typeof src.branch === 'string' ? src.branch.trim() : '';

  if ((!owner || !repo) && typeof src.repoSpec === 'string' && src.repoSpec.trim()) {
    const parsed = parseL2WidgetRepoSpec(src.repoSpec);
    if (parsed) {
      owner = owner || parsed.repoOwner;
      repo = repo || parsed.repoName;
      branch = branch || parsed.branch || '';
    }
  }

  const repoOwner = SAFE_REPO_SEGMENT_RE.test(owner) ? owner : base.repoOwner;
  const repoName = SAFE_REPO_SEGMENT_RE.test(repo) ? repo : base.repoName;
  const safeBranch = branch && SAFE_BRANCH_RE.test(branch) ? branch : base.branch;
  const customCdnBaseUrl =
    typeof src.customCdnBaseUrl === 'string' ? src.customCdnBaseUrl.trim().replace(/\/+$/, '') : '';

  return {
    repoOwner,
    repoName,
    branch: safeBranch,
    customCdnBaseUrl,
  };
}

/**
 * Normalizes a single manifest entry from baked `L2_WIDGET_LAZY_MANIFEST` or remote `l2-manifest.json`.
 * @param {any} raw
 */
export function normalizeLazyManifestEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id || !SAFE_WIDGET_ID_RE.test(id)) return null;
  const version = typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '1.0.0';
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : id;
  const icon = typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim() : '◈';
  const side = raw.side === 'user' || raw.side === 'char' || raw.side === 'both' ? raw.side : 'user';
  const matchMode = raw.matchMode === 'all' ? 'all' : 'any';
  const matchFortunes = Array.isArray(raw.matchFortunes)
    ? Array.from(new Set(raw.matchFortunes.map((s) => String(s || '').trim()).filter(Boolean)))
    : [];
  const supersedeBuiltin = raw.supersedeBuiltin !== false;
  const bundledLocal = Boolean(raw.bundledLocal);
  const localChunkPath =
    typeof raw.localChunkPath === 'string' && raw.localChunkPath.trim()
      ? raw.localChunkPath.trim().replace(/^\/+/, '')
      : `modules/l2Widgets/${id}.js`;
  const remoteFile =
    typeof raw.remoteFile === 'string' && raw.remoteFile.trim()
      ? raw.remoteFile.trim().replace(/^\/+/, '')
      : `${id}.js`;
  // 旧清单可能没有摘要。已声明但格式损坏的摘要不能降级成无校验。
  if (raw.sha256 != null && typeof raw.sha256 !== 'string') return null;
  const sha256 = (raw.sha256 || '').trim().toLowerCase();
  if (sha256 && !/^[a-f0-9]{64}$/.test(sha256)) return null;
  const byteLength = Number.isFinite(Number(raw.byteLength)) ? Math.max(0, Math.round(Number(raw.byteLength))) : 0;

  return {
    id,
    version,
    title,
    icon,
    side,
    matchMode,
    matchFortunes,
    supersedeBuiltin,
    bundledLocal,
    localChunkPath,
    remoteFile,
    sha256,
    byteLength,
  };
}

/**
 * Merges baked local manifest entries with optional hot-synced remote `l2-manifest.json` overrides.
 * Remote entries take precedence for matching IDs (updating version/sha256/metadata), while preserving
 * `bundledLocal: true` ONLY when local version and sha256 still match identically.
 * @param {any[]} bakedManifest
 * @param {any[]} [remoteManifestOverride]
 */
export function mergeLazyWidgetManifests(bakedManifest = [], remoteManifestOverride = []) {
  const byId = new Map();
  for (const item of Array.isArray(bakedManifest) ? bakedManifest : []) {
    const norm = normalizeLazyManifestEntry(item);
    if (norm) byId.set(norm.id, norm);
  }
  for (const item of Array.isArray(remoteManifestOverride) ? remoteManifestOverride : []) {
    const norm = normalizeLazyManifestEntry(item);
    if (!norm) continue;
    const prev = byId.get(norm.id);
    if (prev) {
      const identicalLocal =
        prev.bundledLocal &&
        prev.version === norm.version &&
        (!norm.sha256 || !prev.sha256 || prev.sha256 === norm.sha256);
      byId.set(norm.id, {
        ...norm,
        bundledLocal: identicalLocal,
        localChunkPath: prev.localChunkPath || norm.localChunkPath,
        sha256: norm.sha256 || (identicalLocal ? prev.sha256 : ''),
        byteLength: norm.byteLength || (identicalLocal ? prev.byteLength : 0),
      });
    } else {
      byId.set(norm.id, { ...norm, bundledLocal: false });
    }
  }
  return Array.from(byId.values());
}

// 并行加载的完成顺序不稳定。只重排已解锁且在清单内的页签，
// 手动注册的组件保留原位，注册表和提示词的遍历顺序均不改变。
export function orderLazyWidgetTabs(widgets, manifest) {
  const remaining = new Map(widgets.map(widget => [widget.id, widget]));
  const ordered = [];
  for (const { id } of manifest) {
    if (!remaining.has(id)) continue;
    ordered.push(remaining.get(id));
    remaining.delete(id);
  }
  let index = 0;
  return widgets.map(widget => remaining.has(widget.id) ? widget : ordered[index++]);
}

/**
 * Computes lowercase hex SHA-256 digest of a UTF-8 string via WebCrypto (`crypto.subtle`).
 * Returns `''` gracefully when WebCrypto is unavailable (e.g. non-HTTPS HTTP origin).
 * @param {string} text
 * @param {{ cryptoObj?: Crypto }} [opts]
 * @returns {Promise<string>}
 */
export async function computeSha256Hex(text, opts = {}) {
  const cryptoApi = opts?.cryptoObj || (typeof globalThis !== 'undefined' ? globalThis.crypto : null);
  if (!cryptoApi?.subtle || typeof cryptoApi.subtle.digest !== 'function') {
    return '';
  }
  const bytes = new TextEncoder().encode(String(text || ''));
  const digestBuf = await cryptoApi.subtle.digest('SHA-256', bytes);
  const arr = new Uint8Array(digestBuf);
  let hex = '';
  for (let i = 0; i < arr.length; i += 1) {
    hex += arr[i].toString(16).padStart(2, '0');
  }
  return hex;
}

/**
 * Checks whether a fetched text response looks like an HTML error / WAF / 404 page instead of JS/JSON.
 * @param {string} text
 */
export function isLikelyHtmlErrorPage(text) {
  const head = String(text || '').trimStart().slice(0, 320).toLowerCase();
  if (!head) return true;
  if (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    head.startsWith('<head') ||
    head.startsWith('<body') ||
    head.startsWith('<?xml')
  ) {
    return true;
  }
  if (/<title>\s*(404|403|500|502|503|error|not found|just a moment|access denied)/i.test(head)) {
    return true;
  }
  return false;
}

/**
 * Builds the prioritized Multi-CDN failover URL list for a remote widget script or manifest file:
 *   1. User custom CDN Base URL (if configured)
 *   2. https://testingcf.jsdelivr.net/gh/<owner>/<repo>@<branch>/<file>
 *   3. https://cdn.jsdelivr.net/gh/<owner>/<repo>@<branch>/<file>
 *   4. https://raw.githubusercontent.com/<owner>/<repo>/<branch>/<file>
 * @param {string} remoteFile
 * @param {any} cloudConfig
 * @returns {string[]}
 */
export function buildRemoteWidgetCandidateUrls(remoteFile, cloudConfig) {
  const cleanFile = String(remoteFile || '').trim().replace(/^\/+/, '');
  if (!cleanFile) return [];
  const cfg = normalizeL2WidgetCloudConfig(cloudConfig);
  const urls = [];

  if (cfg.customCdnBaseUrl) {
    urls.push(`${cfg.customCdnBaseUrl}/${cleanFile}`);
  }
  urls.push(`https://testingcf.jsdelivr.net/gh/${cfg.repoOwner}/${cfg.repoName}@${cfg.branch}/${cleanFile}`);
  urls.push(`https://cdn.jsdelivr.net/gh/${cfg.repoOwner}/${cfg.repoName}@${cfg.branch}/${cleanFile}`);
  urls.push(`https://raw.githubusercontent.com/${cfg.repoOwner}/${cfg.repoName}/${cfg.branch}/${cleanFile}`);

  return Array.from(new Set(urls));
}

function hasNonEmptyPersistedState(stateObj) {
  if (!stateObj || typeof stateObj !== 'object' || Array.isArray(stateObj)) return false;
  return Object.keys(stateObj).some((k) => !k.startsWith('$') && stateObj[k] !== undefined && stateObj[k] !== null);
}

/**
 * Fortune-Gated Wake Predicate (`shouldWakeLazyWidget`):
 * Wakes a dormant manifest widget if and only if ANY of the 4 conditions holds:
 *   1. `opts.debugForceUnlock === true` or `opts.forceLoadAll === true` (or global debugForceUnlock)
 *   2. `manifestEntry.matchFortunes` is empty (always-on widget)
 *   3. `statData?.主角?.气运` has active, non-suppressed fortune(s) satisfying `matchFortunes` (`any` | `all`, bidirectional `真·`)
 *   4. Current session already has non-empty persisted `widgetState` for `manifestEntry.id`
 *
 * @param {any} manifestEntry
 * @param {any} statData
 * @param {{
 *   debugForceUnlock?: boolean,
 *   forceLoadAll?: boolean,
 *   persistedWidgetStates?: Record<string, any> | null,
 *   hasPersistedWidgetState?: (widgetId: string) => boolean,
 * }} [opts]
 * @returns {{ shouldWake: boolean, reason: string }}
 */
export function shouldWakeLazyWidget(manifestEntry, statData, opts = {}) {
  const entry = normalizeLazyManifestEntry(manifestEntry);
  if (!entry) {
    return { shouldWake: false, reason: 'invalid-entry' };
  }
  if (opts?.forceLoadAll === true || opts?.debugForceUnlock === true || getL2WidgetDebugForceUnlock()) {
    return { shouldWake: true, reason: 'force-unlock' };
  }
  if (entry.matchFortunes.length === 0) {
    return { shouldWake: true, reason: 'always-on' };
  }

  const fortuneInfo = extractActiveHeroFortunes(statData);
  const matched =
    entry.matchMode === 'all'
      ? entry.matchFortunes.every((name) => fortuneInfo.isFortuneActive(name))
      : entry.matchFortunes.some((name) => fortuneInfo.isFortuneActive(name));
  if (matched) {
    return { shouldWake: true, reason: 'fortune-matched' };
  }

  if (typeof opts?.hasPersistedWidgetState === 'function') {
    try {
      if (opts.hasPersistedWidgetState(entry.id)) {
        return { shouldWake: true, reason: 'persisted-state' };
      }
    } catch (err) {
      console.warn(`[L2LazyLoader] hasPersistedWidgetState(${entry.id}) failed:`, err);
    }
  } else if (
    opts?.persistedWidgetStates &&
    typeof opts.persistedWidgetStates === 'object' &&
    hasNonEmptyPersistedState(opts.persistedWidgetStates[entry.id])
  ) {
    return { shouldWake: true, reason: 'persisted-state' };
  }

  return { shouldWake: false, reason: 'dormant' };
}

// ==================== Dedicated IndexedDB Versioned Cache ====================

function getCacheRecordKey(id, version) {
  return `${String(id || '').trim()}@${String(version || '1.0.0').trim()}`;
}

function openCacheDb(opts = {}) {
  if (opts?.cacheStorage) {
    return Promise.resolve({ customStorage: opts.cacheStorage });
  }
  return new Promise((resolve) => {
    try {
      const idb = opts?.indexedDB || globalThis.indexedDB;
      if (typeof idb?.open !== 'function') return resolve(null);
      const req = idb.open(L2_WIDGET_CACHE_DB_NAME, L2_WIDGET_CACHE_DB_VERSION);
      let blocked = false;
      req.onblocked = () => {
        blocked = true;
        warnOnce('组件缓存被占用，本次跳过');
        resolve(null);
      };
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(L2_WIDGET_CACHE_STORE_NAME)) {
          db.createObjectStore(L2_WIDGET_CACHE_STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        if (blocked) closeCacheDb(req.result);
        else resolve({ db: req.result });
      };
      req.onerror = () => {
        warnOnce('组件缓存不可用，本次跳过');
        resolve(null);
      };
    } catch {
      warnOnce('组件缓存不可用，本次跳过');
      resolve(null);
    }
  });
}

function closeCacheDb(db) {
  runCleanup('组件缓存关闭失败', () => db.close());
}

function runIdbTransaction(db, mode, fn) {
  return new Promise((resolve, reject) => {
    try {
      const tx = db.transaction(L2_WIDGET_CACHE_STORE_NAME, mode);
      const store = tx.objectStore(L2_WIDGET_CACHE_STORE_NAME);
      const reqOrVal = fn(store);
      let resultVal;
      if (reqOrVal && typeof reqOrVal === 'object' && 'onsuccess' in reqOrVal) {
        reqOrVal.onsuccess = () => {
          resultVal = reqOrVal.result;
        };
        reqOrVal.onerror = () => reject(reqOrVal.error || new Error('IndexedDB request failed'));
      } else {
        resultVal = reqOrVal;
      }
      tx.oncomplete = () => resolve(resultVal);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    } catch (err) {
      reject(err);
    }
  });
}

export async function readCachedWidgetScript(id, version, expectedSha256 = '', opts = {}) {
  const key = getCacheRecordKey(id, version);
  const handle = await openCacheDb(opts);
  if (!handle) return null;

  let record = null;
  if (handle.customStorage) {
    record = await handle.customStorage.get(key);
  } else if (handle.db) {
    try {
      record = await runIdbTransaction(handle.db, 'readonly', (store) => store.get(key));
    } catch {
      warnOnce('组件缓存读取失败，尝试远端加载');
      return null;
    } finally {
      closeCacheDb(handle.db);
    }
  }

  if (!record || typeof record.code !== 'string' || !record.code.trim()) {
    return null;
  }

  const cleanExpected = String(expectedSha256 || '').trim().toLowerCase();
  if (cleanExpected) {
    const actualHex = await computeSha256Hex(record.code, opts);
    if (!actualHex) {
      warnOnce('无法校验组件缓存的 SHA-256，本次跳过缓存');
      return null;
    }
    if (actualHex !== cleanExpected) {
      warnOnce('组件缓存的 SHA-256 不符，丢弃该缓存');
      await deleteCachedWidgetKey(key, opts);
      return null;
    }
  }

  return record;
}

async function deleteCachedWidgetKey(key, opts = {}) {
  const handle = await openCacheDb(opts);
  if (!handle) return false;
  if (handle.customStorage) {
    await handle.customStorage.delete(key);
    return true;
  }
  if (!handle.db) return false;
  try {
    await runIdbTransaction(handle.db, 'readwrite', (store) => store.delete(key));
    return true;
  } catch {
    warnOnce('失效组件缓存删除失败');
    return false;
  } finally {
    closeCacheDb(handle.db);
  }
}

/**
 * Persists a verified remote widget script to IndexedDB under `${id}@${version}`
 * and automatically purges any stale older versions of the same `id`.
 */
export async function writeCachedWidgetScript(entry, code, sourceUrl, opts = {}) {
  const cleanId = String(entry?.id || '').trim();
  const cleanVer = String(entry?.version || '1.0.0').trim();
  if (!cleanId || !code) return { saved: false, purgedKeys: [] };
  const key = getCacheRecordKey(cleanId, cleanVer);
  const actualSha = entry?.sha256 || (await computeSha256Hex(code, opts));
  const record = {
    key,
    id: cleanId,
    version: cleanVer,
    code: String(code),
    sha256: String(actualSha || '').toLowerCase(),
    sourceUrl: String(sourceUrl || ''),
    cachedAt: Date.now(),
  };

  const handle = await openCacheDb(opts);
  if (!handle) return { saved: false, purgedKeys: [] };

  const purgedKeys = [];
  if (handle.customStorage) {
    const allKeys = typeof handle.customStorage.keys === 'function' ? await handle.customStorage.keys() : [];
    await handle.customStorage.set(key, record);
    for (const oldKey of allKeys) {
      if (typeof oldKey === 'string' && oldKey.startsWith(`${cleanId}@`) && oldKey !== key) {
        await handle.customStorage.delete(oldKey);
        purgedKeys.push(oldKey);
      }
    }
    return { saved: true, purgedKeys };
  }

  try {
    const allKeys = await runIdbTransaction(handle.db, 'readonly', (store) => store.getAllKeys());
    await runIdbTransaction(handle.db, 'readwrite', (store) => {
      for (const oldKey of Array.isArray(allKeys) ? allKeys : []) {
        if (typeof oldKey === 'string' && oldKey.startsWith(`${cleanId}@`) && oldKey !== key) {
          store.delete(oldKey);
          purgedKeys.push(oldKey);
        }
      }
      store.put(record);
    });
    return { saved: true, purgedKeys };
  } catch {
    warnOnce('组件已加载，缓存保存失败');
    return { saved: false, purgedKeys: [] };
  } finally {
    closeCacheDb(handle.db);
  }
}

export async function clearAllCachedWidgetScripts(opts = {}) {
  const handle = await openCacheDb(opts);
  if (!handle) return { ok: true, clearedCount: 0 };

  let clearedCount = 0;
  if (handle.customStorage) {
    const keys = typeof handle.customStorage.keys === 'function' ? await handle.customStorage.keys() : [];
    clearedCount = Array.isArray(keys) ? keys.length : 0;
    if (typeof handle.customStorage.clear === 'function') {
      await handle.customStorage.clear();
    } else {
      for (const k of keys) await handle.customStorage.delete(k);
    }
    return { ok: true, clearedCount };
  }

  try {
    const keys = await runIdbTransaction(handle.db, 'readonly', (store) => store.getAllKeys());
    clearedCount = Array.isArray(keys) ? keys.length : 0;
    await runIdbTransaction(handle.db, 'readwrite', (store) => store.clear());
    return { ok: true, clearedCount };
  } catch (err) {
    warnOnce('组件缓存清空失败');
    return { ok: false, clearedCount: 0, error: err?.message || '清空缓存失败' };
  } finally {
    closeCacheDb(handle.db);
  }
}

// ==================== Multi-CDN Fetcher & CSP-Safe ESM Evaluator ====================

async function fetchTextWithTimeout(url, timeoutMs, fetchImpl) {
  const fn = fetchImpl || (typeof globalThis !== 'undefined' ? globalThis.fetch : null);
  if (typeof fn !== 'function') {
    throw new Error('当前运行环境缺少 fetch 接口');
  }
  const hasAbort = typeof AbortController !== 'undefined';
  const ctrl = hasAbort ? new AbortController() : null;
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      if (ctrl) {
        try {
          ctrl.abort();
        } catch (abortErr) {
          console.warn('[L2LazyLoader] AbortController abort warning:', abortErr);
        }
      }
      reject(new Error(`请求超时（>${Math.round(timeoutMs / 1000)}s）`));
    }, Math.max(100, Number(timeoutMs) || L2_WIDGET_REMOTE_TIMEOUT_MS));
  });

  try {
    const res = await Promise.race([
      fn(url, {
        method: 'GET',
        cache: 'no-store',
        ...(ctrl ? { signal: ctrl.signal } : {}),
      }),
      timeoutPromise,
    ]);
    if (!res || !res.ok || (typeof res.status === 'number' && res.status !== 200)) {
      throw new Error(`HTTP ${res?.status ?? 'ERR'}`);
    }
    const text = await res.text();
    if (!text || !text.trim()) {
      throw new Error('响应内容为空');
    }
    if (isLikelyHtmlErrorPage(text)) {
      throw new Error('命中 HTML 错误页/拦截页而非有效脚本');
    }
    return text;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Fetches a remote widget `.js` script across Multi-CDN sources with 12s per-source timeout,
 * anti-HTML inspection, and SHA-256 integrity validation.
 */
export async function fetchRemoteWidgetScriptWithFailover(entry, cloudConfig, opts = {}) {
  const candidates = buildRemoteWidgetCandidateUrls(entry?.remoteFile || `${entry?.id}.js`, cloudConfig);
  if (candidates.length === 0) {
    throw new Error('未配置有效的远端组件文件路径');
  }
  const timeoutMs = Number(opts?.timeoutMs) || L2_WIDGET_REMOTE_TIMEOUT_MS;
  const expectedSha = String(entry?.sha256 || '').trim().toLowerCase();
  const attempts = [];

  for (const url of candidates) {
    try {
      const code = await fetchTextWithTimeout(url, timeoutMs, opts?.fetchImpl);
      if (expectedSha) {
        const actualHex = await computeSha256Hex(code, opts);
        if (!actualHex) throw new Error('当前环境无法校验组件的 SHA-256');
        if (actualHex !== expectedSha) {
          throw new Error(
            `SHA-256 校验不匹配（预期 ${expectedSha.slice(0, 10)}…，实得 ${actualHex.slice(0, 10)}…）`
          );
        }
      }
      return { code, sourceUrl: url, attempts };
    } catch (err) {
      attempts.push({ url, error: err?.message || String(err) });
    }
  }

  const summary = attempts
    .map((a, idx) => `源${idx + 1}: ${a.error}`)
    .join('；');
  throw new Error(`多源云端拉取均失败（${summary}）`);
}

/**
 * Fetches remote `l2-manifest.json` from the configured repository / CDN failover chain.
 * Triggered ONLY by explicit user sync action (never on passive boot).
 */
export async function fetchRemoteL2Manifest(cloudConfig, opts = {}) {
  const candidates = buildRemoteWidgetCandidateUrls('l2-manifest.json', cloudConfig);
  if (candidates.length === 0) {
    return { ok: false, error: '未配置有效的远端仓库坐标', entries: [] };
  }
  const timeoutMs = Number(opts?.timeoutMs) || L2_WIDGET_REMOTE_TIMEOUT_MS;
  const attempts = [];

  for (const url of candidates) {
    try {
      const text = await fetchTextWithTimeout(url, timeoutMs, opts?.fetchImpl);
      const parsed = JSON.parse(text);
      const rawList = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.widgets)
          ? parsed.widgets
          : Array.isArray(parsed?.entries)
            ? parsed.entries
            : null;
      if (!rawList) {
        throw new Error('l2-manifest.json 缺少 widgets 数组');
      }
      const entries = rawList.map(normalizeLazyManifestEntry);
      // 宿主只在 ok 时保存整份清单。损坏的响应不能部分覆盖原有配置。
      if (entries.some(entry => !entry)) throw new Error('远端清单含无效组件条目');
      return {
        ok: true,
        entries,
        sourceUrl: url,
        schemaVersion: String(parsed?.schemaVersion || '1'),
        generatedAt: parsed?.generatedAt || '',
        attempts,
      };
    } catch (err) {
      attempts.push({ url, error: err?.message || String(err) });
    }
  }

  return {
    ok: false,
    entries: [],
    error: `远端清单同步失败（${attempts.map((a, idx) => `源${idx + 1}: ${a.error}`).join('；')}）`,
    attempts,
  };
}

function checkWidgetIdentity(widget, entry) {
  if ((entry?.id && widget.id !== entry.id) || (entry?.version && widget.version !== entry.version)) {
    throw new Error('组件 id 或版本与清单不符');
  }
}

/**
 * Evaluates a dynamic ES Module widget script with CSP resilience:
 *   1. Prefer `Blob URL` (`import(blobUrl)`) + immediate `URL.revokeObjectURL(blobUrl)`
 *   2. Fallback to `data:text/javascript;charset=utf-8,<encoded>` `import()` if Blob URL is blocked by CSP
 *
 * @param {string} code
 * @param {any} entry
 * @param {{ importModule?: (specifier: string) => Promise<any>, forceBlobFail?: boolean }} [opts]
 */
export async function evaluateWidgetModuleFromSource(code, entry, opts = {}) {
  const trimmed = String(code || '').trim();
  if (!trimmed) {
    throw new Error(`组件「${entry?.id || 'unknown'}」脚本内容为空`);
  }
  const dynamicImport =
    typeof opts?.importModule === 'function'
      ? opts.importModule
      : (specifier) => import(/* @vite-ignore */ specifier);

  let mod = null;
  let blobError = null;
  let evalMode = 'blob';

  if (
    !opts?.forceBlobFail &&
    typeof Blob !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const blob = new Blob([trimmed], { type: 'text/javascript;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);
    try {
      mod = await dynamicImport(blobUrl);
    } catch (err) {
      blobError = err;
    } finally {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch (revokeErr) {
        console.warn('[L2LazyLoader] URL.revokeObjectURL warning:', revokeErr);
      }
    }
  } else {
    blobError = new Error('Blob URL unavailable or disabled');
  }

  if (!mod) {
    evalMode = 'data-uri';
    const dataUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(trimmed)}`;
    try {
      mod = await dynamicImport(dataUrl);
    } catch (dataErr) {
      const bMsg = blobError?.message || String(blobError || '');
      const dMsg = dataErr?.message || String(dataErr || '');
      throw new Error(
        `动态模块执行受限（Blob 失败：${bMsg}；Data URI 降级失败：${dMsg}）`
      );
    }
  }

  const candidate = mod?.default ?? mod;
  const checked = validateL2Widget(candidate);
  if (!checked.ok || !checked.widget) {
    throw new Error(`组件契约校验失败：${checked.error || '缺少 export default { id, title, side, mount }'}`);
  }
  checkWidgetIdentity(checked.widget, entry);
  return { widget: checked.widget, evalMode };
}

// ==================== Three-Tier Single-Flight Loader ====================

/**
 * Loads and registers a single manifest widget using the 3-tier waterfall with Single-Flight deduplication.
 * @param {any} rawEntry
 * @param {any} [opts]
 */
export async function loadLazyWidgetByEntry(rawEntry, opts = {}) {
  const entry = normalizeLazyManifestEntry(rawEntry);
  if (!entry) {
    return { ok: false, id: '', newlyRegistered: false, error: '无效的组件清单条目' };
  }

  const existing = getL2Widget(entry.id);
  if (existing && !opts?.forceReload) {
    const prevSt = widgetRuntimeStatus.get(entry.id);
    if (!prevSt || prevSt.state === 'dormant' || prevSt.state === 'error') {
      setWidgetStatus(entry.id, {
        state: entry.bundledLocal ? 'loaded-local' : 'loaded-cloud',
        tier: entry.bundledLocal ? 'local' : 'memory',
        version: existing.version || entry.version,
        source: entry.bundledLocal ? entry.localChunkPath : 'registered',
        error: '',
      });
    }
    return {
      ok: true,
      id: entry.id,
      newlyRegistered: false,
      alreadyLoaded: true,
      tier: widgetRuntimeStatus.get(entry.id)?.tier || 'memory',
    };
  }

  // Single-Flight Promise Deduplication
  if (inFlightWidgetLoads.has(entry.id)) {
    return inFlightWidgetLoads.get(entry.id);
  }

  const task = (async () => {
    setWidgetStatus(entry.id, {
      state: 'loading',
      tier: 'pending',
      version: entry.version,
      source: '',
      error: '',
    });

    const cloudConfig = normalizeL2WidgetCloudConfig(opts?.cloudConfig);
    let localErrMsg = '';

    // Tier 1: Local same-origin chunk (Scheme A bundledLocal or preloaded chunk)
    const canTryLocal =
      entry.bundledLocal === true ||
      (opts?.allowPreloadedLocal !== false && hasPreloadedExtensionChunk(entry.localChunkPath));

    if (canTryLocal) {
      try {
        const mod =
          typeof opts?.importLocalChunk === 'function'
            ? await opts.importLocalChunk(entry.localChunkPath)
            : await importExtensionChunk(entry.localChunkPath);
        const candidate = mod?.default ?? mod;
        const checked = validateL2Widget(candidate);
        if (!checked.ok || !checked.widget) {
          throw new Error(checked.error || '本地分片未导出有效 L2Widget');
        }
        checkWidgetIdentity(checked.widget, entry);
        registerL2Widget(checked.widget);
        setWidgetStatus(entry.id, {
          state: 'loaded-local',
          tier: 'local',
          version: checked.widget.version || entry.version,
          source: entry.localChunkPath,
          error: '',
        });
        return {
          ok: true,
          id: entry.id,
          newlyRegistered: true,
          tier: 'local',
          source: entry.localChunkPath,
        };
      } catch (err) {
        localErrMsg = err?.message || String(err);
        if (opts?.disableRemoteFallback === true) {
          const msg = `本地分片加载失败（${localErrMsg}）`;
          setWidgetStatus(entry.id, {
            state: 'error',
            tier: 'none',
            version: entry.version,
            source: entry.localChunkPath,
            error: msg,
          });
          if (!opts?.silent) {
            opts?.notify?.('error', `二级组件「${entry.title}」${msg}`);
          }
          return { ok: false, id: entry.id, newlyRegistered: false, error: msg };
        }
      }
    }

    // Tier 2: Dedicated IndexedDB Versioned Cache (`${id}@${version}`)
    if (opts?.bypassCache !== true) {
      let cached;
      try {
        cached = await readCachedWidgetScript(entry.id, entry.version, entry.sha256, opts);
      } catch {
        warnOnce('组件缓存读取失败，尝试远端加载');
      }
      if (cached?.code) {
        try {
          const { widget, evalMode } = await evaluateWidgetModuleFromSource(cached.code, entry, opts);
          registerL2Widget(widget);
          setWidgetStatus(entry.id, {
            state: 'loaded-cloud',
            tier: 'idb-cache',
            version: widget.version || entry.version,
            source: cached.sourceUrl || 'indexeddb',
            error: '',
          });
          return {
            ok: true,
            id: entry.id,
            newlyRegistered: true,
            tier: 'idb-cache',
            evalMode,
            source: cached.sourceUrl || 'indexeddb',
          };
        } catch {
          warnOnce('缓存组件加载失败，尝试远端加载');
          await deleteCachedWidgetKey(getCacheRecordKey(entry.id, entry.version), opts)
            .catch(() => warnOnce('失效组件缓存删除失败'));
        }
      }
    }

    // Tier 3: Remote GitHub / Multi-CDN Failover
    try {
      const { code, sourceUrl } = await fetchRemoteWidgetScriptWithFailover(entry, cloudConfig, opts);
      const { widget, evalMode } = await evaluateWidgetModuleFromSource(code, entry, opts);
      registerL2Widget(widget);
      // 注册已完成。存储空间不足不能把可用组件标成加载错误。
      const cacheRes = await writeCachedWidgetScript(entry, code, sourceUrl, opts).catch(() => {
        warnOnce('组件已加载，缓存保存失败');
        return { saved: false, purgedKeys: [] };
      });
      setWidgetStatus(entry.id, {
        state: 'loaded-cloud',
        tier: 'remote-cdn',
        version: widget.version || entry.version,
        source: sourceUrl,
        error: '',
      });
      return {
        ok: true,
        id: entry.id,
        newlyRegistered: true,
        tier: 'remote-cdn',
        evalMode,
        source: sourceUrl,
        cached: Boolean(cacheRes?.saved),
        purgedOldVersions: cacheRes?.purgedKeys || [],
      };
    } catch (remoteErr) {
      const reason = localErrMsg
        ? `本地分片失败(${localErrMsg})且${remoteErr?.message || String(remoteErr)}`
        : remoteErr?.message || String(remoteErr);
      setWidgetStatus(entry.id, {
        state: 'error',
        tier: 'none',
        version: entry.version,
        source: '',
        error: reason,
      });
      if (!opts?.silent) {
        opts?.notify?.('error', `二级组件「${entry.title}」按需加载失败：${reason}`);
      }
      return {
        ok: false,
        id: entry.id,
        newlyRegistered: false,
        error: reason,
      };
    }
  })();

  inFlightWidgetLoads.set(entry.id, task);
  try {
    return await task;
  } finally {
    if (inFlightWidgetLoads.get(entry.id) === task) {
      inFlightWidgetLoads.delete(entry.id);
    }
  }
}

/**
 * Evaluates all manifest entries against the active `statData`, persisted states, and debug flags,
 * waking and loading every eligible dormant widget concurrently (with Single-Flight deduplication).
 */
export async function ensureUnlockedLazyWidgets(params = {}) {
  const rawManifest = Array.isArray(params?.manifest) ? params.manifest : [];
  if (rawManifest.length === 0) {
    return {
      ok: true,
      wokeIds: [],
      newlyRegisteredIds: [],
      dormantIds: [],
      failed: [],
    };
  }
  const manifest = [];
  for (const item of rawManifest) {
    const norm = normalizeLazyManifestEntryCached(item);
    if (norm) manifest.push(norm);
  }
  if (manifest.length === 0) {
    return {
      ok: true,
      wokeIds: [],
      newlyRegisteredIds: [],
      dormantIds: [],
      failed: [],
    };
  }

  // O(1) fast path: when not force-reloading and every manifest widget is already
  // registered and marked ready, skip fortune extraction and Promise fan-out completely.
  if (!params?.forceReload && !params?.bypassCache && inFlightWidgetLoads.size === 0) {
    let allReady = true;
    for (let i = 0; i < manifest.length; i += 1) {
      const entryId = manifest[i].id;
      if (!getL2Widget(entryId) || !isLazyWidgetLoaded(widgetRuntimeStatus.get(entryId))) {
        allReady = false;
        break;
      }
    }
    if (allReady) {
      return {
        ok: true,
        wokeIds: manifest.map((e) => e.id),
        newlyRegisteredIds: [],
        dormantIds: [],
        failed: [],
      };
    }
  }

  const statData = params?.statData || {};
  const wakeQueue = [];
  const dormantIds = [];

  for (const entry of manifest) {
    const decision = shouldWakeLazyWidget(entry, statData, {
      debugForceUnlock: params?.debugForceUnlock,
      forceLoadAll: params?.forceLoadAll,
      persistedWidgetStates: params?.persistedWidgetStates,
      hasPersistedWidgetState: params?.hasPersistedWidgetState,
    });
    if (decision.shouldWake) {
      wakeQueue.push(entry);
    } else {
      dormantIds.push(entry.id);
      if (!getL2Widget(entry.id) && !inFlightWidgetLoads.has(entry.id)) {
        const cur = widgetRuntimeStatus.get(entry.id);
        if (!cur) {
          widgetRuntimeStatus.set(entry.id, {
            state: 'dormant',
            tier: 'none',
            version: entry.version,
            source: '',
            error: '',
            updatedAt: Date.now(),
          });
        }
      }
    }
  }

  if (wakeQueue.length === 0) {
    return {
      ok: true,
      wokeIds: [],
      newlyRegisteredIds: [],
      dormantIds,
      failed: [],
    };
  }

  const results = await Promise.all(
    wakeQueue.map((entry) =>
      loadLazyWidgetByEntry(entry, {
        cloudConfig: params?.cloudConfig,
        forceReload: Boolean(params?.forceReload),
        bypassCache: Boolean(params?.bypassCache),
        notify: params?.notify,
        silent: Boolean(params?.silent),
        timeoutMs: params?.timeoutMs,
        fetchImpl: params?.fetchImpl,
        importLocalChunk: params?.importLocalChunk,
        importModule: params?.importModule,
        cacheStorage: params?.cacheStorage,
        indexedDB: params?.indexedDB,
        cryptoObj: params?.cryptoObj,
        forceBlobFail: params?.forceBlobFail,
        disableRemoteFallback: params?.disableRemoteFallback,
      })
    )
  );

  const wokeIds = [];
  const newlyRegisteredIds = [];
  const failed = [];

  for (const res of results) {
    if (res?.ok) {
      wokeIds.push(res.id);
      if (res.newlyRegistered) newlyRegisteredIds.push(res.id);
    } else if (res) {
      failed.push({ id: res.id, error: res.error || '加载失败' });
    }
  }

  return {
    ok: failed.length === 0,
    wokeIds,
    newlyRegisteredIds,
    dormantIds,
    failed,
  };
}

/**
 * Awaits any currently in-flight lazy widget loads with a bounded timeout so prompt-ready hooks
 * never stall main chat generation indefinitely on slow networks.
 * @param {number} [timeoutMs]
 */
export async function waitForInFlightLazyWidgets(timeoutMs = 2500) {
  if (inFlightWidgetLoads.size === 0) {
    return { awaited: 0, timedOut: false };
  }
  const promises = Array.from(inFlightWidgetLoads.values());
  const count = promises.length;
  let timer = null;
  let timedOut = false;
  await Promise.race([
    Promise.allSettled(promises),
    new Promise((resolve) => {
      timer = setTimeout(() => {
        timedOut = true;
        resolve(null);
      }, Math.max(50, Number(timeoutMs) || 2500));
    }),
  ]);
  if (timer) clearTimeout(timer);
  return { awaited: count, timedOut };
}

export function isLazyWidgetLoaded(status) {
  return ['loaded-local', 'loaded-cloud', 'loaded'].includes(status?.state);
}

/**
 * Returns formatted status summaries for every manifest widget (used by ⚙ 枢机 & settings.html).
 * @param {any[]} manifestEntries
 */
export function getLazyWidgetStatusList(manifestEntries = []) {
  return (Array.isArray(manifestEntries) ? manifestEntries : [])
    .map(normalizeLazyManifestEntryCached)
    .filter(Boolean)
    .map((entry) => {
      const reg = getL2Widget(entry.id);
      const st = widgetRuntimeStatus.get(entry.id);
      // Status listeners run before the in-flight promise is removed in finally.
      const isLoading = st ? st.state === 'loading' : inFlightWidgetLoads.has(entry.id);
      let state = 'dormant';
      let label = '休眠省流';
      let error = '';
      let source = st?.source || '';
      let version = reg?.version || st?.version || entry.version;

      if (isLoading) {
        state = 'loading';
        label = '下载中…';
      } else if (reg) {
        if (st?.state === 'loaded-cloud' || (!entry.bundledLocal && st?.tier !== 'local')) {
          state = 'loaded-cloud';
          label = `云端已缓存 v${version}`;
        } else {
          state = 'loaded-local';
          label = '本地已载';
        }
      } else if (st?.state === 'error') {
        state = 'error';
        label = '拉取失败可重试';
        error = st.error || '未知网络或校验异常';
      }

      return {
        entry,
        id: entry.id,
        title: entry.title,
        icon: entry.icon,
        version,
        state,
        label,
        error,
        source,
        matchFortunes: entry.matchFortunes,
        bundledLocal: entry.bundledLocal,
        isRegistered: Boolean(reg),
      };
    });
}

export function subscribeLazyWidgetStatus(listener) {
  if (typeof listener !== 'function') return () => {};
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

export function getInFlightLazyWidgetIds() {
  return Array.from(inFlightWidgetLoads.keys());
}

/**
 * Resets runtime status maps (intended for unit-test isolation and cache-clear resets).
 */
export function resetLazyLoaderRuntimeState() {
  inFlightWidgetLoads.clear();
  widgetRuntimeStatus.clear();
}
