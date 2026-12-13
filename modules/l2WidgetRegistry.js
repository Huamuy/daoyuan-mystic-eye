/**
 * Char & User Universal L2 Dynamic Widget Registry & Isomorphic Bridge (`l2WidgetRegistry.js`)
 * for 《道渊 5.5》 SillyTavern Native Extension & AIS Workshop Isomorphic Sandbox.
 *
 * Standard Single-File ES Module L2Widget Contract (`export default { ... }`):
 *   - id: string (required, unique kebab-case e.g. 'alchemy-furnace')
 *   - version?: string (default '1.0.0')
 *   - title: string (required, display label on L2 micro-tab)
 *   - icon?: string (default '◈')
 *   - side: 'user' | 'char' | 'both' (required)
 *   - matchFortunes?: string[] (active & non-suppressed fortune names; supports bidirectional '真·' equivalence; empty = always unlocked)
 *   - matchMode?: 'any' | 'all' (default 'any'; 'all' requires every fortune in matchFortunes to be active & non-suppressed)
 *   - canShow?: (ctx: { side: 'char' | 'user' | 'prompt', charName: string, charData: any, charItem: any, isSpiritPet: boolean, statData: any, activeFortunes: string[], isFortuneActive: (name: string) => boolean }) => boolean
 *   - enabled?: boolean (default true; disabled widgets never unlock or supersede built-in panels)
 *   - supersedeBuiltin?: boolean (default true; set false to keep built-in panels alongside this widget)
 *   - foldUserHeaderBlocks?: boolean (when true on User L2, folds astrolabe/dao-body/filter/qy-list via Keep-Alive)
 *   - css?: string (deduplicated injection inside Shadow DOM <style>)
 *   - getBadge?: (bridge) => string | number | boolean | null
 *   - mount: (rootEl, bridge, ctx) => void | (() => void)
 *   - update?: (rootEl, bridge, ctx) => void
 *   - unmount?: (rootEl, ctx) => void
 *   - sidecarSpec?: {
 *       buildPromptHint?: (bridge) => string,
 *       onIngestSidecar?: (payload, meta, bridge) => void,
 *       onRollbackFloor?: (meta, bridge) => void,
 *       promptSpec?: WidgetPromptSpec,
 *     }
 *   - promptSpec?: {
 *       template?: string, // alias: content
 *       content?: string,
 *       role?: 'system' | 'user',
 *       triggerMode?: 'on_demand' | 'when_unlocked', // alias: trigger
 *       injectMode?: 'protocol_merge' | 'standalone_depth',
 *       scope?: 'chat' | 'extra' | 'both',
 *       depth?: number,
 *       schemaHint?: string | object, // alias: schema
 *       buildContext?: (bridge) => string,
 *       enabled?: boolean,
 *     }
 *
 * Zero npm/Node dependencies — 100% browser ES Module & Node `tsx --test` isomorphic.
 */

import {
  getCanonicalTrueCounterpart,
  lookupCanonical749Fortune,
  stripTrueFortunePrefix as stripCanonicalTruePrefix,
} from './canonicalFortuneCatalog.js';
import {
  lookupFortuneUiEntry as lookupRawFortuneUiEntry,
} from './fortuneUiRegistry.js';
import {
  prepareGrantRewardsExecution,
  readFortuneEnhanceLevel,
} from '../core/fateProgressionEngine.js';
import { NON_VWD_ARRAY_KEYS, safeVal } from '../core/vwd.js';
import { activeSubFortunes, checkFortuneAction } from './l2Access.js';
import { namedRoutes, readHeldFortunes, widgetGroup } from './fortuneRoutes.js';
import { fortuneContext, snapshotAccess } from './fortuneSession.js';
import { sourceStat } from './fortuneView.js';
import {
  accessToken, liveWidgetAccess, matchesChat, restrictedWidget, sameAccess, targetOptions,
} from './l2WidgetAccess.js';
import { listOnly, matchesActionTargets, rollbackStatePatch, scopedStatePatch, scopeWidgetState } from './l2ScopedState.js';
import { bindBridgeAccess, compatibleTakeover, coveredBy, releaseCoverage, trackWidgetCoverage } from './l2Coverage.js';
export { ACTION_STATUSES } from './l2ActionLedger.js';
import {
  ACTION_STATUSES,
  MAX_ACTIONS_PER_QUEUE,
  beginAttempt,
  cancelAction as cancelLedgerAction,
  canonicalIntentKey,
  confirmSettled,
  createLedgerState,
  discardDraft as discardLedgerDraft,
  discardDraftsMatching,
  enqueueLedgerAction,
  failAttempt,
  getActionById,
  getActiveQueue,
  getAllActiveActionsForWidget,
  getAttemptById,
  getDraft as getLedgerDraft,
  getReceiptByActionId,
  hydratePersistedLedger,
  invalidateLedgerActions,
  listReceipts,
  markNeedsReview,
  markSettling,
  pruneReceiptsFromFloor,
  retryLedgerAction,
  serializePersistedLedger,
  setDraft as setLedgerDraft,
  resolveNeedsReview,
} from './l2ActionLedger.js';
import {
  SUPPORTED_V2_VERSION,
  assertValidWidgetState,
  commitVersionedWidgetState,
  executeCrashSafeSettlement,
  validateHostStatBoundary,
} from './l2StatePersistence.js';
import {
  clearWidgetRollbackFrozen,
  isWidgetRollbackFrozen,
} from './l2FloorRollback.js';
import {
  bindLedgerCoordinator,
  selectWidgetReplyPayload,
  validateV2ReplyEnvelope,
} from './l2ReplyValidator.js';
import { warnOnce } from '../core/runtimeGuards.js';

export const L2_WIDGET_METADATA_KEY = 'daoyuan_l2_widgets_v1';
export const VALID_L2_WIDGET_SIDES = ['user', 'char', 'both'];
export const VALID_L2_MATCH_MODES = ['any', 'all'];
export const VALID_WIDGET_PROMPT_TRIGGERS = ['on_demand', 'when_unlocked'];
export const VALID_WIDGET_PROMPT_INJECT_MODES = ['protocol_merge', 'standalone_depth'];
export const VALID_WIDGET_PROMPT_SCOPES = ['chat', 'extra', 'both'];
export const VALID_WIDGET_PROMPT_ROLES = ['system', 'user'];
const KEBAB_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Strips leading `真·` / `真・` prefix from a fortune name for bidirectional equivalence matching.
 * @param {string} name
 * @returns {string}
 */
export function stripTrueFortunePrefix(name) {
  return String(name || '').trim().replace(/^真[·・]/, '').trim();
}

/**
 * Checks bidirectional equivalence between a base fortune name and its `真·` variant
 * (e.g. `'弱点识破'` <-> `'真·弱点识破'`).
 * @param {string} nameA
 * @param {string} nameB
 * @returns {boolean}
 */
export function areFortuneNamesEquivalent(nameA, nameB) {
  const a = String(nameA || '').trim();
  const b = String(nameB || '').trim();
  if (!a || !b) return false;
  if (a === b) return true;
  const baseA = stripTrueFortunePrefix(a);
  const baseB = stripTrueFortunePrefix(b);
  return Boolean(baseA && baseB && baseA === baseB);
}

function stripFortuneEnhanceSuffix(rawName) {
  return String(rawName || '')
    .trim()
    .replace(/^\[淬炼\+\d+\]\s*/, '')
    .replace(/\s*\+\d+\s*$/, '')
    .trim();
}

/**
 * Resolves a fortune name against the authentic 749 7-pool canonical catalog (`canonicalFortuneCatalog.js`).
 * Strips trailing `+\d+` enhance suffixes before lookup and maps all 5 `ero_*`/`heavy_*` pools to `category: 'ero'`.
 * @param {string} rawName
 */
export function resolveCanonicalFortuneForBridge(rawName) {
  const cleanRaw = String(rawName || '').trim();
  const stripped = stripFortuneEnhanceSuffix(cleanRaw);
  const entry = stripped && namedRoutes(stripped).length === 1 ? lookupCanonical749Fortune(stripped) : null;
  if (entry) {
    const poolId = String(entry.poolId || 'normal');
    const category = poolId === 'true' ? 'true' : poolId === 'normal' ? 'normal' : 'ero';
    const isTrue = Boolean(entry.isTrue);
    const baseName = isTrue ? stripCanonicalTruePrefix(entry.name) : entry.name;
    const trueCounterpart = isTrue ? entry : getCanonicalTrueCounterpart(baseName);
    const hasTrueEvolution = Boolean(!isTrue && trueCounterpart);
    const trueName = isTrue ? entry.name : String(trueCounterpart?.name || `真·${baseName}`);
    return {
      ok: true,
      rawName: cleanRaw,
      canonicalName: entry.name,
      poolId,
      poolLabel: String(entry.poolLabel || ''),
      category,
      isTrue,
      baseName,
      trueName,
      hasTrueEvolution,
    };
  }
  const isTrue = /^真[·・]/.test(stripped);
  const baseName = isTrue ? stripCanonicalTruePrefix(stripped) : stripped;
  return {
    ok: false,
    rawName: cleanRaw,
    canonicalName: stripped,
    poolId: '',
    poolLabel: '',
    category: isTrue ? 'true' : 'normal',
    isTrue,
    baseName,
    trueName: isTrue ? stripped : baseName ? `真·${baseName}` : '',
    hasTrueEvolution: false,
  };
}

/**
 * Looks up a fortune UI registry entry normalized with explicit `category` & `slotId` fields.
 * Supports `+1..+5` suffix stripping and `真·` base fallback.
 * @param {string} fortuneName
 */
export function lookupFortuneUiEntryForBridge(fortuneName) {
  const stripped = stripFortuneEnhanceSuffix(fortuneName);
  if (!stripped) return null;
  const entry = lookupRawFortuneUiEntry(stripped);
  if (!entry || typeof entry !== 'object') return null;
  return {
    ...entry,
    category: String(entry.category || entry.side || ''),
    slotId: String(entry.slotId || entry.templateId || ''),
  };
}

/**
 * Extracts a fortune's enhancement level (`0..5`) from its effect text, name suffix, or statData entry.
 * @param {string} fortuneName
 * @param {any} [qItem]
 * @param {any} [statData]
 * @returns {number}
 */
export function extractFortuneEnhanceLevelForBridge(fortuneName, qItem = null, statData = null) {
  const cleanName = String(fortuneName || '').trim();
  if (!cleanName) return 0;
  let resolvedItem = safeVal(qItem);
  if ((!resolvedItem || typeof resolvedItem !== 'object') && statData && typeof statData === 'object') {
    const heroQiyun = safeVal(statData?.主角?.气运);
    if (heroQiyun && typeof heroQiyun === 'object') {
      resolvedItem = safeVal(heroQiyun[cleanName]);
    }
  }
  const effText =
    resolvedItem && typeof resolvedItem === 'object'
      ? String(safeVal(resolvedItem.效果) || safeVal(resolvedItem.描述) || '')
      : typeof resolvedItem === 'string'
        ? resolvedItem
        : '';
  const engineLv = readFortuneEnhanceLevel(stripFortuneEnhanceSuffix(cleanName), effText, null);
  const magicEyeM = effText.match(/【(?:魔眼气运)?淬炼\+(\d+)】/);
  const magicEyeLv = magicEyeM ? Number(magicEyeM[1]) || 0 : 0;
  const suffixM = cleanName.match(/\+(\d+)\s*$/);
  const suffixLv = suffixM ? Number(suffixM[1]) || 0 : 0;
  return Math.max(0, Math.min(5, Math.floor(Math.max(engineLv, magicEyeLv, suffixLv))));
}

/**
 * Extracts an external L2 widget ID from either `widget:<id>` or `l2w:<id>` vision tab tokens.
 * @param {string} tabId
 * @returns {string}
 */
export function extractExternalWidgetIdFromVisionTab(tabId) {
  const clean = String(tabId || '').trim();
  if (clean.startsWith('widget:')) return clean.slice('widget:'.length).trim();
  if (clean.startsWith('l2w:')) return clean.slice('l2w:'.length).trim();
  return '';
}

/**
 * Normalizes any external vision tab token (`l2w:<id>` or `widget:<id>`) to canonical `widget:<id>`.
 * Non-widget built-in domain IDs are returned unchanged.
 * @param {string} tabId
 * @returns {string}
 */
export function normalizeExternalVisionTabId(tabId) {
  const wid = extractExternalWidgetIdFromVisionTab(tabId);
  return wid ? `widget:${wid}` : String(tabId || '').trim();
}

/**
 * Collects all active (non-suppressed) fortune names from `stat_data.主角.气运` (unwrapping VWD tuples)
 * and returns an exact-name matcher for lazy loading only.
 * @param {any} statData
 * @returns {{ activeFortunes: string[], isFortuneActive: (name: string) => boolean }}
 */
export function extractActiveHeroFortunes(statData) {
  const activeFortunes = readHeldFortunes(statData).filter(r => !r.suppressed && !r.ambiguous).map(r => r.name);
  const active = new Set(activeFortunes);
  return { activeFortunes, isFortuneActive: name => active.has(String(name || '').trim()) };
}

// Re-use canonical `NON_VWD_ARRAY_KEYS` imported from `../core/s012Protocol.js`

const PROTAGONIST_BOUNDED_VITALS = new Set([
  '生命',
  '精血',
  '灵力',
  '修为',
  '神识',
  '道心',
]);

/** @type {Map<string, any>} */
const widgetRegistry = new Map();
/** @type {Set<(event: { type: string, id?: string }) => void>} */
const registryListeners = new Set();
/** @type {Set<(event: { type: string, widgetId?: string, chatId?: string }) => void>} */
const actionLedgerListeners = new Set();
let actionLedger = createLedgerState();
/** @type {Map<string, any>} */
const actionScopesById = new Map();
/** @type {Map<string, { getWidgetState?: Function, setWidgetState?: Function }>} */
const lastHostStoreByWidgetId = new Map();
/** @type {Set<string>} */
const hydratedDurableWidgets = new Set();
/** @type {Map<string, { token: symbol, promise: Promise<any>, result: any }>} */
const inFlightIntentLocks = new Map();
/** @type {Set<string>} */
const ingestedSidecarKeys = new Set();
/** @type {Map<string, string>} */
const ingestedSidecarPayloads = new Map();
const APPEND_ONLY_SIDECAR_WIDGET_IDS = new Set(['xiuzhen-chat-group']);

export function subscribeActionLedger(listener) {
  if (typeof listener !== 'function') return () => {};
  actionLedgerListeners.add(listener);
  return () => actionLedgerListeners.delete(listener);
}

function notifyActionLedgerChanged(type, widgetId = '', chatId = '') {
  for (const fn of [...actionLedgerListeners]) {
    try {
      fn({ type, widgetId, chatId });
    } catch (err) {
      console.warn('[MysticEye]', err);
    }
  }
}

function syncDurableActionLedger(hostStore, chatId, widgetId) {
  const cleanWid = String(widgetId || '').trim();
  const cleanChat = String(chatId || 'default').trim() || 'default';
  const store = hostStore || lastHostStoreByWidgetId.get(cleanWid);
  if (!cleanWid || typeof store?.getWidgetState !== 'function' || typeof store?.setWidgetState !== 'function') return;
  if (isWidgetRollbackFrozen(cleanChat, cleanWid)) return;
  try {
    const rawBefore = store.getWidgetState(cleanWid);
    const beforeObj =
      rawBefore && typeof rawBefore === 'object' && !Array.isArray(rawBefore) ? rawBefore : {};
    if (
      beforeObj.v2?.version !== undefined &&
      beforeObj.v2?.version !== null &&
      Number(beforeObj.v2.version) > SUPPORTED_V2_VERSION
    ) {
      return;
    }
    if (beforeObj.v2?.rollbackReadonly === true) {
      return;
    }
    const existingCheck = assertValidWidgetState(beforeObj);
    if (!existingCheck.ok) return;
    const projected = serializePersistedLedger(actionLedger, cleanChat, cleanWid);
    const prevReceipts = Array.isArray(beforeObj.v2?.actionLedger?.receipts)
      ? beforeObj.v2.actionLedger.receipts
      : [];
    if (projected.active.length === 0 && projected.receipts.length === 0 && !beforeObj.v2?.actionLedger) {
      return;
    }
    const seenReceipts = new Set(projected.receipts.map((r) => String(r?.actionId || '')));
    for (const r of prevReceipts) {
      const aid = String(r?.actionId || '').trim();
      if (aid && !seenReceipts.has(aid)) {
        projected.receipts.push(clonePlain(r));
        seenReceipts.add(aid);
      }
    }
    const prevV2 = beforeObj.v2 && typeof beforeObj.v2 === 'object' ? beforeObj.v2 : {};
    const hasMigratedV2 = Boolean(
      beforeObj.v2 &&
        typeof beforeObj.v2 === 'object' &&
        (Number(beforeObj.v2.version) >= SUPPORTED_V2_VERSION || beforeObj.v2.preMigrationBackup)
    );
    const nextV2 = {
      ...prevV2,
      version: prevV2.version ?? SUPPORTED_V2_VERSION,
      rev: Number.isFinite(Number(prevV2.rev)) ? Number(prevV2.rev) : 0,
      ...(hasMigratedV2
        ? {}
        : {
            preMigrationBackup: {
              chatId: cleanChat,
              widgetId: cleanWid,
              legacyVersion: existingCheck.safe.version ?? 1,
              branch: '0',
              backedUpAt: Date.now(),
              raw: JSON.parse(JSON.stringify(existingCheck.safe)),
            },
          }),
      actionLedger: projected,
    };
    const nextState = {
      ...existingCheck.safe,
      v2: nextV2,
    };
    const checked = assertValidWidgetState(nextState);
    if (!checked.ok) return;
    store.setWidgetState(cleanWid, () => checked.safe);
  } catch (err) {
    console.warn('[MysticEye]', err);
  }
}

function hydrateWidgetLedgerFromHost(hostStore, access, widgetId) {
  const cleanWid = String(widgetId || '').trim();
  const chatId = String(access?.context?.chatId || 'default').trim() || 'default';
  if (!cleanWid || typeof hostStore?.getWidgetState !== 'function') return;
  const hKey = JSON.stringify([chatId, cleanWid]);
  if (hydratedDurableWidgets.has(hKey)) return;
  try {
    const raw = hostStore.getWidgetState(cleanWid);
    const persisted = raw?.v2?.actionLedger;
    if (!persisted || typeof persisted !== 'object') return;
    hydratedDurableWidgets.add(hKey);
    actionLedger = hydratePersistedLedger(actionLedger, persisted, { chatId, widgetId: cleanWid });
    if (access?.context) {
      for (const item of Array.isArray(persisted.active) ? persisted.active : []) {
        const aid = String(item?.actionId || '').trim();
        if (aid && !actionScopesById.has(aid)) {
          actionScopesById.set(aid, {
            ...accessToken(access.context),
            floor: item.messageId || access.context.floor,
            presence: false,
            permission: access.context.permission,
            ids: Array.isArray(item.sourceIds) && item.sourceIds.length ? [...item.sourceIds] : [...access.main],
          });
        }
      }
    }
  } catch (err) {
    console.warn('[MysticEye]', err);
  }
}

function projectPendingRecord(action) {
  if (!action || typeof action !== 'object') return null;
  const base = action.record && typeof action.record === 'object' ? clonePlain(action.record) : {};
  return {
    ...base,
    id: action.actionId,
    actionId: action.actionId,
    widgetId: action.widgetId,
    chatId: action.chatId,
    status: action.status,
    revision: action.revision,
    activeRequestId: action.activeRequestId || '',
    timestamp: action.createdAt,
  };
}

function listRawWidgetActions(widgetId, chatId = null) {
  return getAllActiveActionsForWidget(actionLedger, widgetId, chatId);
}

function invalidateWidgetLifecycleActions(widgetId, reason = 'widget-lifecycle') {
  const cleanId = String(widgetId || '').trim();
  if (!cleanId) return;
  const res = invalidateLedgerActions(actionLedger, (item) => item.widgetId === cleanId, reason);
  actionLedger = res.state;
}

let globalDebugForceUnlock = false;

function clonePlain(val) {
  if (val === null || val === undefined) return val;
  try {
    return JSON.parse(JSON.stringify(val));
  } catch (err) {
    console.warn('[L2WidgetRegistry] clonePlain fallback:', err);
    return val;
  }
}

function stableSerializeSidecarPayload(val) {
  if (val === null || val === undefined) return String(val);
  if (typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) {
    return `[${val.map((item) => stableSerializeSidecarPayload(item)).join(',')}]`;
  }
  const keys = Object.keys(val).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableSerializeSidecarPayload(val[k])}`)
    .join(',')}}`;
}

function notifyRegistryChanged(type, id) {
  for (const fn of registryListeners) {
    try {
      fn({ type, id });
    } catch {
      // isolate subscriber error
    }
  }
}

/**
 * Normalizes `schemaHint` (or cross-repo alias `schema`):
 * strings are trimmed; objects/arrays are safely serialized to compact JSON.
 * @param {any} rawSchema
 * @returns {string}
 */
export function normalizeSchemaHintValue(rawSchema) {
  if (typeof rawSchema === 'string') return rawSchema.trim();
  if (rawSchema && typeof rawSchema === 'object') {
    try {
      return JSON.stringify(rawSchema);
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * Normalizes cross-repo `promptSpec` declarations (accepting both canonical keys and aliases:
 * `trigger -> triggerMode`, `schema -> schemaHint`, `template -> content`).
 * @param {any} rawSpec
 * @param {{ defaultTriggerMode?: 'on_demand' | 'when_unlocked' }} [opts]
 */
export function normalizeWidgetPromptSpec(rawSpec, opts = {}) {
  if (!rawSpec || typeof rawSpec !== 'object' || Array.isArray(rawSpec)) return null;
  const rawTrigger = String(
    rawSpec.triggerMode !== undefined ? rawSpec.triggerMode : rawSpec.trigger ?? ''
  )
    .trim()
    .toLowerCase();
  let triggerMode = opts.defaultTriggerMode === 'when_unlocked' ? 'when_unlocked' : 'on_demand';
  if (rawTrigger === 'when_unlocked' || rawTrigger === 'unlocked' || rawTrigger === 'always') {
    triggerMode = 'when_unlocked';
  } else if (rawTrigger === 'on_demand' || rawTrigger === 'demand' || rawTrigger === 'pending') {
    triggerMode = 'on_demand';
  }

  const rawInject = String(
    rawSpec.injectMode !== undefined ? rawSpec.injectMode : rawSpec.inject ?? ''
  )
    .trim()
    .toLowerCase();
  const injectMode =
    rawInject === 'standalone_depth' || rawInject === 'standalone' || rawInject === 'at_depth'
      ? 'standalone_depth'
      : 'protocol_merge';

  const rawScope = String(rawSpec.scope || '').trim().toLowerCase();
  const scope =
    rawScope === 'chat' || rawScope === 'main-chat'
      ? 'chat'
      : rawScope === 'extra' || rawScope === 'extra-api' || rawScope === 'extra-model'
        ? 'extra'
        : 'both';

  const rawRole = String(rawSpec.role || '').trim().toLowerCase();
  const role = rawRole === 'user' ? 'user' : 'system';

  const rawDepth = Number(rawSpec.depth);
  const depth = Number.isFinite(rawDepth) ? Math.max(0, Math.min(20, Math.round(rawDepth))) : 1;

  const content =
    typeof rawSpec.content === 'string'
      ? rawSpec.content
      : typeof rawSpec.template === 'string'
        ? rawSpec.template
        : '';

  const schemaHint = normalizeSchemaHintValue(
    rawSpec.schemaHint !== undefined ? rawSpec.schemaHint : rawSpec.schema
  );

  const rawTier = String(rawSpec.tier || '').trim().toUpperCase();
  const tier = ['S0', 'S1', 'S2'].includes(rawTier) ? rawTier : '';
  return {
    enabled: rawSpec.enabled !== false,
    tier,
    triggerMode,
    injectMode,
    scope,
    role,
    depth,
    content,
    template: content,
    schemaHint,
    buildContext: typeof rawSpec.buildContext === 'function' ? rawSpec.buildContext : null,
    hasRelevantChange: typeof rawSpec.hasRelevantChange === 'function' ? rawSpec.hasRelevantChange : null,
  };
}

/**
 * Synthesizes the default managed prompt config for any registered L2Widget:
 *  - `promptSpec` present (`promptOrigin === 'promptSpec'`): STRICTLY uses `promptSpec`
 *    (never duplicates legacy `buildPromptHint` unless user's template explicitly references `{{widget_legacy_hint}}`).
 *  - Legacy-only (`sidecarSpec.buildPromptHint` without `promptSpec`): defaults to `when_unlocked`
 *    and `content: '{{widget_legacy_hint}}'` for 100% backward compatibility.
 *  - Pure UI widget (`promptOrigin === 'none'`): listed with empty template (`on_demand`) so users
 *    can author a custom prompt gated by its fortune at any time.
 * @param {any} widget
 */
export function buildDefaultWidgetPromptConfig(widget) {
  const widgetId = String(widget?.id || '').trim();
  if (widget?.promptSpec && typeof widget.promptSpec === 'object') {
    const spec = widget.promptSpec;
    let defaultContent = typeof spec.content === 'string' ? spec.content : '';
    if (!defaultContent.trim()) {
      const parts = [];
      if (typeof spec.buildContext === 'function') {
        parts.push('{{widget_context}}');
      }
      parts.push('待结算动作：{{widget_pending}}');
      if (spec.schemaHint) {
        parts.push('返回 JSON 结构：{{widget_schema}}');
      }
      defaultContent = parts.join('\n');
    }
    return {
      widgetId,
      enabled: spec.enabled !== false,
      triggerMode: VALID_WIDGET_PROMPT_TRIGGERS.includes(spec.triggerMode)
        ? spec.triggerMode
        : 'on_demand',
      injectMode: VALID_WIDGET_PROMPT_INJECT_MODES.includes(spec.injectMode)
        ? spec.injectMode
        : 'protocol_merge',
      scope: VALID_WIDGET_PROMPT_SCOPES.includes(spec.scope) ? spec.scope : 'both',
      role: VALID_WIDGET_PROMPT_ROLES.includes(spec.role) ? spec.role : 'system',
      depth: Number.isFinite(Number(spec.depth))
        ? Math.max(0, Math.min(20, Math.round(Number(spec.depth))))
        : 1,
      content: defaultContent,
      schemaHint: String(spec.schemaHint || ''),
      isUserModified: false,
      promptOrigin: 'promptSpec',
    };
  }

  if (typeof widget?.sidecarSpec?.buildPromptHint === 'function') {
    return {
      widgetId,
      enabled: true,
      triggerMode: 'when_unlocked',
      injectMode: 'protocol_merge',
      scope: 'both',
      role: 'system',
      depth: 1,
      content: '{{widget_legacy_hint}}',
      schemaHint: '',
      isUserModified: false,
      promptOrigin: 'legacy',
    };
  }

  return {
    widgetId,
    enabled: false,
    triggerMode: 'on_demand',
    injectMode: 'protocol_merge',
    scope: 'both',
    role: 'system',
    depth: 1,
    content: '',
    schemaHint: '',
    isUserModified: false,
    promptOrigin: 'none',
  };
}

/**
 * Validates a candidate L2Widget descriptor against the standard contract.
 * @param {any} raw
 * @returns {{ ok: boolean, error?: string, widget?: any }}
 */
export function validateL2Widget(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '组件默认导出必须是一个标准对象（export default { ... }）' };
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id || !KEBAB_ID_RE.test(id)) {
    return {
      ok: false,
      error: `组件 id 必须为非空短横线标识（kebab-case，如 "spirit-shop"），当前为 "${id || '(空)'}"`,
    };
  }
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  if (!title) {
    return { ok: false, error: `组件 "${id}" 缺少必填字段 title（页签显示标题）` };
  }
  const side = typeof raw.side === 'string' ? raw.side.trim() : '';
  if (!VALID_L2_WIDGET_SIDES.includes(side)) {
    return {
      ok: false,
      error: `组件 "${id}" 的 side 必须为 'user' | 'char' | 'both' 之一，当前为 "${side || '(空)'}"`,
    };
  }
  if (typeof raw.mount !== 'function') {
    return { ok: false, error: `组件 "${id}" 缺少必填渲染函数 mount(rootEl, bridge, ctx)` };
  }
  if (raw.update != null && typeof raw.update !== 'function') {
    return { ok: false, error: `组件 "${id}" 的 update 必须为函数` };
  }
  if (raw.unmount != null && typeof raw.unmount !== 'function') {
    return { ok: false, error: `组件 "${id}" 的 unmount 必须为函数` };
  }
  if (raw.getBadge != null && typeof raw.getBadge !== 'function') {
    return { ok: false, error: `组件 "${id}" 的 getBadge 必须为函数` };
  }
  if (raw.matchFortunes != null && !Array.isArray(raw.matchFortunes)) {
    return { ok: false, error: `组件 "${id}" 的 matchFortunes 必须为字符串数组` };
  }
  let matchMode = 'any';
  if (raw.matchMode != null && String(raw.matchMode).trim() !== '') {
    const cleanMatchMode = String(raw.matchMode).trim();
    if (!VALID_L2_MATCH_MODES.includes(cleanMatchMode)) {
      return {
        ok: false,
        error: `组件 "${id}" 的 matchMode 必须为 'any' | 'all' 之一，当前为 "${cleanMatchMode}"`,
      };
    }
    matchMode = cleanMatchMode;
  }
  if (raw.canShow != null && typeof raw.canShow !== 'function') {
    return { ok: false, error: `组件 "${id}" 的 canShow 必须为函数` };
  }
  if (raw.sidecarSpec != null && typeof raw.sidecarSpec !== 'object') {
    return { ok: false, error: `组件 "${id}" 的 sidecarSpec 必须为对象` };
  }
  const rawPromptSpec =
    raw.promptSpec !== undefined
      ? raw.promptSpec
      : raw.sidecarSpec && typeof raw.sidecarSpec === 'object'
        ? raw.sidecarSpec.promptSpec
        : undefined;
  if (rawPromptSpec != null && (typeof rawPromptSpec !== 'object' || Array.isArray(rawPromptSpec))) {
    return { ok: false, error: `组件 "${id}" 的 promptSpec 必须为对象` };
  }

  const normalizedPromptSpec = rawPromptSpec ? normalizeWidgetPromptSpec(rawPromptSpec) : null;
  const normalizedSidecarSpec =
    raw.sidecarSpec && typeof raw.sidecarSpec === 'object'
      ? {
          buildPromptHint:
            typeof raw.sidecarSpec.buildPromptHint === 'function'
              ? raw.sidecarSpec.buildPromptHint
              : null,
          onIngestSidecar:
            typeof raw.sidecarSpec.onIngestSidecar === 'function'
              ? raw.sidecarSpec.onIngestSidecar
              : null,
          onRollbackFloor:
            typeof raw.sidecarSpec.onRollbackFloor === 'function'
              ? raw.sidecarSpec.onRollbackFloor
              : null,
          onReconcileStatData:
            typeof raw.sidecarSpec.onReconcileStatData === 'function'
              ? raw.sidecarSpec.onReconcileStatData
              : null,
          promptSpec: normalizedPromptSpec,
        }
      : null;

  const promptOrigin = normalizedPromptSpec
    ? 'promptSpec'
    : typeof normalizedSidecarSpec?.buildPromptHint === 'function'
      ? 'legacy'
      : 'none';

  const normalized = {
    id,
    version: typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim() : '1.0.0',
    title,
    icon: typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim() : '◈',
    side,
    matchFortunes: Array.isArray(raw.matchFortunes)
      ? Array.from(new Set(raw.matchFortunes.map((s) => String(s || '').trim()).filter(Boolean)))
      : [],
    matchMode,
    canShow: typeof raw.canShow === 'function' ? raw.canShow : null,
    enabled: raw.enabled !== false,
    supersedeBuiltin: raw.supersedeBuiltin !== false,
    foldUserHeaderBlocks: Boolean(raw.foldUserHeaderBlocks),
    css: typeof raw.css === 'string' ? raw.css : '',
    getBadge: typeof raw.getBadge === 'function' ? raw.getBadge : null,
    getLingxiMeta: typeof raw.getLingxiMeta === 'function' ? raw.getLingxiMeta : null,
    getVirtualCharacters:
      typeof raw.getVirtualCharacters === 'function' ? raw.getVirtualCharacters : null,
    buildMainChatContext:
      typeof raw.buildMainChatContext === 'function' ? raw.buildMainChatContext : null,
    mainChatContextMaxChars:
      Number.isFinite(Number(raw.mainChatContextMaxChars)) && Number(raw.mainChatContextMaxChars) > 0
        ? Math.max(60, Math.min(320, Math.floor(Number(raw.mainChatContextMaxChars))))
        : null,
    mount: raw.mount,
    update: typeof raw.update === 'function' ? raw.update : null,
    unmount: typeof raw.unmount === 'function' ? raw.unmount : null,
    promptSpec: normalizedPromptSpec,
    promptOrigin,
    sidecarSpec: normalizedSidecarSpec,
  };

  return { ok: true, widget: normalized };
}

/**
 * Registers or updates an L2Widget in the global registry.
 */
export function registerL2Widget(rawWidget) {
  const checked = validateL2Widget(rawWidget);
  if (!checked.ok || !checked.widget) {
    throw new Error(checked.error || '无效的 L2Widget 组件定义');
  }
  releaseCoverage(widgetRegistry.get(checked.widget.id));
  invalidateWidgetLifecycleActions(checked.widget.id, 'widget-reregistered');
  widgetRegistry.set(checked.widget.id, trackWidgetCoverage(checked.widget));
  notifyRegistryChanged('register', checked.widget.id);
  return checked.widget;
}

/**
 * Unregisters an L2Widget by id and cleans its transient pending buffer.
 */
export function unregisterL2Widget(id) {
  const cleanId = String(id || '').trim();
  if (!cleanId || !widgetRegistry.has(cleanId)) return false;
  releaseCoverage(widgetRegistry.get(cleanId));
  widgetRegistry.delete(cleanId);
  invalidateWidgetLifecycleActions(cleanId, 'widget-unregistered');
  notifyRegistryChanged('unregister', cleanId);
  return true;
}

/**
 * Clears all registered L2Widgets (primarily for test isolation or clean reloads).
 */
export function clearL2Widgets() {
  for (const widget of widgetRegistry.values()) releaseCoverage(widget);
  widgetRegistry.clear();
  actionLedger = createLedgerState();
  actionScopesById.clear();
  lastHostStoreByWidgetId.clear();
  hydratedDurableWidgets.clear();
  clearWidgetRollbackFrozen();
  inFlightIntentLocks.clear();
  ingestedSidecarKeys.clear();
  ingestedSidecarPayloads.clear();
  notifyActionLedgerChanged('clear', '', '');
  notifyRegistryChanged('clear', '');
}

/**
 * Returns a single registered L2Widget descriptor by id.
 */
export function getL2Widget(id) {
  return widgetRegistry.get(String(id || '').trim()) || null;
}

/**
 * Enables or disables a registered L2Widget in place, immediately releasing or activating
 * dynamic supersede without needing to unregister its descriptor.
 */
export function setL2WidgetEnabled(id, enabled) {
  const cleanId = String(id || '').trim();
  const widget = widgetRegistry.get(cleanId);
  if (!widget) return false;
  const next = Boolean(enabled);
  if (widget.enabled === next) return true;
  if (!next) {
    releaseCoverage(widget);
    widgetLifetimes.set(widget, Symbol('disabled'));
    invalidateWidgetLifecycleActions(cleanId, 'widget-disabled');
  }
  widget.enabled = next;
  notifyRegistryChanged('toggle', cleanId);
  return true;
}

/**
 * Lists registered L2Widgets (optionally filtered by side: 'user' | 'char').
 * @param {{ side?: 'user' | 'char' | 'all', summaryOnly?: boolean }} [opts]
 */
export function listL2Widgets(opts = {}) {
  const side = opts?.side || 'all';
  const summaryOnly = Boolean(opts?.summaryOnly);
  const all = Array.from(widgetRegistry.values()).filter((w) => {
    if (side === 'user') return w.side === 'user' || w.side === 'both';
    if (side === 'char') return w.side === 'char' || w.side === 'both';
    return true;
  });
  if (!summaryOnly) return all;
  return all.map((w) => ({
    id: w.id,
    version: w.version,
    title: w.title,
    icon: w.icon,
    side: w.side,
    enabled: w.enabled !== false,
    supersedeBuiltin: w.supersedeBuiltin !== false,
    matchFortunes: [...w.matchFortunes],
    matchMode: w.matchMode || 'any',
    hasCanShow: typeof w.canShow === 'function',
    foldUserHeaderBlocks: w.foldUserHeaderBlocks,
    hasSidecarSpec: Boolean(w.sidecarSpec),
    hasPromptSpec: Boolean(w.promptSpec),
    promptOrigin: w.promptOrigin || 'none',
  }));
}

/**
 * Subscribes to registry mutations (register / unregister / clear / debugForceUnlock).
 */
export function subscribeL2Widgets(listener) {
  if (typeof listener !== 'function') return () => {};
  registryListeners.add(listener);
  return () => registryListeners.delete(listener);
}

export function setL2WidgetDebugForceUnlock(enabled) {
  const next = Boolean(enabled);
  if (next === globalDebugForceUnlock) return next;
  globalDebugForceUnlock = next;
  notifyRegistryChanged('debug-unlock', next ? '1' : '0');
  return next;
}

export function getL2WidgetDebugForceUnlock() {
  return globalDebugForceUnlock;
}

/**
 * Safely invokes a widget's optional `canShow(ctx)` dynamic gate hook.
 * Catches any runtime exception and degrades safely to `false` so the host HUD never crashes.
 *
 * @param {any} widget
 * @param {any} statData
 * @param {{ side?: 'char' | 'user' | 'prompt', charName?: string, charData?: any, charItem?: any, isSpiritPet?: boolean }} [opts]
 * @param {{ activeFortunes: string[], isFortuneActive: (name: string) => boolean } | null} [fortuneInfo]
 * @returns {boolean}
 */
export function evaluateL2WidgetCanShow(widget, statData, opts = {}) {
  return isL2WidgetUnlocked(widget, statData, opts);
}

/** One host-controlled decision for UI, prompts, sidecars and bridges. */
export function resolveWidgetAccess(widget, statData, opts = {}) {
  const stored = widgetRegistry.get(widget?.id);
  if (widget?.id === 'tianming-zaohua-tai' && opts.side === 'char' && opts.hostDeps) {
    try {
      opts = widgetOptions(widget, statData, opts.hostDeps, targetOptions(opts.hostDeps, opts));
    } catch {
      opts = { ...opts, condensed: false };
    }
  }
  return liveWidgetAccess(widget, statData, opts, !!stored && stored === widget);
}

export function isL2WidgetUnlocked(widget, statData, opts = {}) {
  return resolveWidgetAccess(widget, statData, opts).panel;
}

export function getUnlockedL2Widgets(side, statData, opts = {}) {
  return listL2Widgets({ side }).filter(w => isL2WidgetUnlocked(w, statData, { ...opts, side }));
}

/**
 * Only a successful, current render can take over an owned key. For a host
 * that renders outside this registry, an explicit per-widget set of verified
 * IDs may be supplied in coverage. No expansion by the 真· prefix is allowed.
 */
export function resolveSupersededFortuneSets(statData, opts = {}) {
  const supersededUserFortunes = new Set();
  const supersededCharFortunes = new Set();
  const userFortuneToWidget = new Map();
  for (const widget of widgetRegistry.values()) {
    const group = widgetGroup(widget.id);
    if (!group || !compatibleTakeover(widget) || !widget.supersedeBuiltin || ['L2-01','L2-03','L2-04'].includes(group.group)) continue;
    const sides = widget.side === 'both' ? ['user','char'] : [widget.side];
    for (const side of sides) {
      if (side === 'char' && !opts.charName && !opts.charItem && !opts.targetCharName) continue;
      const access = resolveWidgetAccess(widget, statData, { ...opts, side });
      if (!access.panel) continue;
      const verified = opts.coverage?.get?.(widget.id)?.[side] ?? coveredBy(widget, access);
      const covered = new Set(verified);
      for (const row of access.records) {
        const id = row.route?.id;
        if (!id || row.custom || row.suppressed || !covered.has(id)) continue;
        if (!access.main.includes(id) && !access.chips.includes(id)) continue;
        if (side === 'char') supersededCharFortunes.add(row.key);
        else {
          supersededUserFortunes.add(row.key);
          userFortuneToWidget.set(row.key, { id: widget.id, title: widget.title, icon: widget.icon || '◈' });
        }
      }
    }
  }
  return { supersededUserFortunes, supersededCharFortunes, userFortuneToWidget };
}

/**
 * Deduplicated injection of a widget's scoped CSS string into the Mystic Eye ShadowRoot.
 */
export function ensureWidgetCssInShadowRoot(shadowRoot, widget) {
  if (!shadowRoot || !widget || !widget.css || !widget.css.trim()) return false;
  const doc = shadowRoot.ownerDocument || (typeof document !== 'undefined' ? document : null);
  if (!doc) return false;
  const selector = `style[data-l2-widget-css="${widget.id}"]`;
  const existing = shadowRoot.querySelector(selector);
  if (existing) {
    if (existing.textContent !== widget.css) {
      existing.textContent = widget.css;
    }
    return false;
  }
  const styleEl = doc.createElement('style');
  styleEl.setAttribute('data-l2-widget-css', widget.id);
  styleEl.textContent = widget.css;
  shadowRoot.appendChild(styleEl);
  return true;
}

function isLikelyVwdTuple(val, keyName = '') {
  if (!Array.isArray(val) || val.length !== 2) return false;
  if (NON_VWD_ARRAY_KEYS.has(keyName)) return false;
  if (typeof val[1] !== 'string') return false;
  const v0 = val[0];
  return (
    typeof v0 === 'number' ||
    typeof v0 === 'string' ||
    typeof v0 === 'boolean' ||
    (v0 !== null && typeof v0 === 'object' && !Array.isArray(v0))
  );
}

function unwrapTreeCollectingVwdMeta(node, pathKey, vwdMetaMap, keyName = '') {
  if (isLikelyVwdTuple(node, keyName)) {
    vwdMetaMap.set(pathKey, node[1]);
    return unwrapTreeCollectingVwdMeta(node[0], pathKey, vwdMetaMap, keyName);
  }
  if (Array.isArray(node)) {
    return node.map((item, idx) =>
      unwrapTreeCollectingVwdMeta(item, `${pathKey}[${idx}]`, vwdMetaMap, '')
    );
  }
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === '$meta' || k.startsWith('$meta')) {
        // Keep $meta untouched in original form
        out[k] = clonePlain(v);
        continue;
      }
      out[k] = unwrapTreeCollectingVwdMeta(v, pathKey ? `${pathKey}.${k}` : k, vwdMetaMap, k);
    }
    return out;
  }
  return node;
}

function rewrapTreeWithVwdMeta(node, pathKey, vwdMetaMap, keyName = '') {
  const savedDesc = vwdMetaMap.get(pathKey);
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === '$meta' || k.startsWith('$meta')) {
        out[k] = clonePlain(v);
        continue;
      }
      out[k] = rewrapTreeWithVwdMeta(v, pathKey ? `${pathKey}.${k}` : k, vwdMetaMap, k);
    }
    return savedDesc !== undefined ? [out, savedDesc] : out;
  }
  if (Array.isArray(node)) {
    // If mutator explicitly wrote a valid VWD tuple itself, keep it intact
    if (isLikelyVwdTuple(node, keyName)) {
      return [node[0], node[1]];
    }
    return node.map((item, idx) =>
      rewrapTreeWithVwdMeta(item, `${pathKey}[${idx}]`, vwdMetaMap, '')
    );
  }
  return savedDesc !== undefined ? [node, savedDesc] : node;
}

/**
 * Pure, Zod-v4-safe `stat_data` mutator used by `bridge.mutateStatData(fn)`:
 *  1. Deep-clones raw stat_data to strip Vue Reactive / Proxy wrappers.
 *  2. Unwraps VWD `[value, desc]` tuples into clean JS values for ergonomic mutation,
 *     then losslessly re-wraps mutated paths back into `[nextValue, originalDesc]`.
 *  3. Preserves original `$meta` reserved keys on every object level.
 *  4. Auto-prunes `stat_data.主角.储物袋` items whose `数量 <= 0` (preventing Zod v4 zeroing/errors).
 *  5. Clamps protagonist 0~100 bounded vitals (`生命`/`精血`/`灵力`/`修为`/`神识`/`道心`).
 *
 * @param {any} rawStatData
 * @param {(draft: any) => any} mutatorFn
 */
export function mutateStatDataSafe(rawStatData, mutatorFn) {
  if (typeof mutatorFn !== 'function') {
    throw new Error('mutateStatData 需要传入一个修改函数 fn(statData)');
  }
  const clonedRaw = clonePlain(rawStatData && typeof rawStatData === 'object' ? rawStatData : {});
  const vwdMetaMap = new Map();
  const draft = unwrapTreeCollectingVwdMeta(clonedRaw, '', vwdMetaMap, '');

  // Preserve root & hero $meta snapshots in case mutator accidentally deletes them
  const origRootMeta = clonedRaw.$meta !== undefined ? clonePlain(clonedRaw.$meta) : undefined;
  const origHeroMeta =
    clonedRaw.主角 && typeof clonedRaw.主角 === 'object' && clonedRaw.主角.$meta !== undefined
      ? clonePlain(clonedRaw.主角.$meta)
      : undefined;
  const origBagRaw = safeVal(clonedRaw.主角?.储物袋);
  const origBagMeta =
    origBagRaw && typeof origBagRaw === 'object' && origBagRaw.$meta !== undefined
      ? clonePlain(origBagRaw.$meta)
      : undefined;

  const returned = mutatorFn(draft);
  const mutatedDraft =
    returned && typeof returned === 'object' && !Array.isArray(returned) ? returned : draft;

  // Clamp protagonist 0~100 vitals & prune 储物袋 items with 数量 <= 0
  if (mutatedDraft.主角 && typeof mutatedDraft.主角 === 'object') {
    for (const vitalKey of PROTAGONIST_BOUNDED_VITALS) {
      if (mutatedDraft.主角[vitalKey] !== undefined) {
        const rawV = safeVal(mutatedDraft.主角[vitalKey]);
        if (typeof rawV === 'number' && Number.isFinite(rawV)) {
          const clamped = Math.max(0, Math.min(100, rawV));
          if (Array.isArray(mutatedDraft.主角[vitalKey]) && mutatedDraft.主角[vitalKey].length === 2) {
            mutatedDraft.主角[vitalKey] = [clamped, mutatedDraft.主角[vitalKey][1]];
          } else {
            mutatedDraft.主角[vitalKey] = clamped;
          }
        }
      }
    }

    const bag = mutatedDraft.主角.储物袋;
    if (bag && typeof bag === 'object' && !Array.isArray(bag)) {
      for (const [itemName, itemVal] of Object.entries(bag)) {
        if (itemName.startsWith('$')) continue;
        if (!itemVal || typeof itemVal !== 'object') {
          delete bag[itemName];
          continue;
        }
        const qty = Number(safeVal(itemVal.数量));
        if (!Number.isFinite(qty) || qty <= 0) {
          delete bag[itemName];
        }
      }
      if (origBagMeta !== undefined && bag.$meta === undefined) {
        bag.$meta = origBagMeta;
      }
    }

    if (origHeroMeta !== undefined && mutatedDraft.主角.$meta === undefined) {
      mutatedDraft.主角.$meta = origHeroMeta;
    }
  }

  if (origRootMeta !== undefined && mutatedDraft.$meta === undefined) {
    mutatedDraft.$meta = origRootMeta;
  }

  return rewrapTreeWithVwdMeta(mutatedDraft, '', vwdMetaMap, '');
}

// Bind requests to their original context outside serializable payloads.
// Neither a saved card nor a response can provide this object.
const widgetLifetimes = new WeakMap();
const rollbackKey = Symbol('rollback');

export function widgetRequestVersion(widget) {
  return {
    lifetime: widgetLifetimes.get(widget),
    actions: listRawWidgetActions(widget?.id).map((item) => item.actionId).join('|'),
  };
}

// Keep delivery bindings outside the model payload and saved metadata. A
// preview is not a send, and a saved or reparsed object is not a live reply.
const preparedPrompts = new WeakMap();
const extraReplies = new WeakMap();

export function prepareMainChatActions(stat, entries, compiled) {
  const info = snapshotAccess(sourceStat(stat));
  if (!info?.valid() || !Number.isInteger(info.nextFloor)) return;
  const matches = [];
  for (const { widgetId, active, pendingCount, compiledText } of compiled) {
    if (!active || !pendingCount || !compiledText) continue;
    const entry = entries.find((e) => e.content.includes(compiledText));
    if (!entry) continue;
    const result = resolveDispatchAccess(getL2Widget(widgetId), stat);
    const pendingIds = new Set(result.pending.map((r) => r.id));
    for (const item of listRawWidgetActions(widgetId, info.chatId || 'default')) {
      if (pendingIds.has(item.actionId)) {
        const scope = actionScopesById.get(item.actionId);
        if (scope) matches.push({ entry, compiledText, scope, actionId: item.actionId, widgetId });
      }
    }
  }
  if (matches.length) preparedPrompts.set(entries, { info, matches });
}

export function confirmMainChatActions(entries) {
  const send = preparedPrompts.get(entries);
  preparedPrompts.delete(entries);
  if (!send?.info.valid()) return;
  const byWidget = new Map();
  for (const item of send.matches) {
    const { entry, compiledText, scope, actionId, widgetId } = item;
    if (entries.includes(entry) && entry.content?.includes(compiledText)) {
      scope.mainFloor = String(send.info.nextFloor);
      if (widgetId && actionId) {
        if (!byWidget.has(widgetId)) byWidget.set(widgetId, []);
        byWidget.get(widgetId).push({ actionId, scope });
      }
    }
  }
  for (const [widgetId, items] of byWidget.entries()) {
    const actionIds = items.map((x) => x.actionId);
    const att = beginAttempt(actionLedger, {
      chatId: send.info.chatId || 'default',
      widgetId,
      actionIds,
      channel: 'main-chat',
      originFloor: String(send.info.floor || 'latest'),
      expectedReplyFloor: String(send.info.nextFloor),
    });
    if (att.ok) {
      actionLedger = att.state;
      for (const { scope } of items) {
        scope.requestId = att.attempt.requestId;
      }
      syncDurableActionLedger(null, send.info.chatId || 'default', widgetId);
      notifyActionLedgerChanged('sending', widgetId, send.info.chatId || 'default');
    }
  }
}

export function bindExtraReply(parsed, pending) {
  const ids = extraReplies.get(parsed) || new Set();
  for (const action of pending) ids.add(action.actionId || action.id);
  extraReplies.set(parsed, ids);
}

function matchingReplyIds(widget, pending, parsed, requestId, messageId, reprocess) {
  if (reprocess) return [];
  const ids = new Set(pending.map((item) => item.actionId || item.id));
  const received = extraReplies.get(parsed);
  return listRawWidgetActions(widget.id)
    .filter((item) => {
      if (!ids.has(item.actionId)) return false;
      const scope = actionScopesById.get(item.actionId);
      if (!scope) return false;
      if (requestId && item.activeRequestId && item.activeRequestId === requestId) return true;
      if (requestId.startsWith('act_')) {
        return item.actionId === requestId && (scope.floor === messageId || item.status === ACTION_STATUSES.SENDING);
      }
      if (received?.has(item.actionId)) return true;
      if (item.status === ACTION_STATUSES.QUEUED && scope.floor === messageId) return false;
      return !requestId && scope.mainFloor === messageId && scope.floor !== messageId;
    })
    .map((item) => item.actionId);
}

export function invalidateFortuneActions(sessionId, { onlyTargets = false, group, activeFloor, present } = {}) {
  const res = invalidateLedgerActions(
    actionLedger,
    (item) => {
      if (item.status === ACTION_STATUSES.DRAFT) {
        const scope = actionScopesById.get(item.draftId);
        if (!scope || scope.sessionId !== sessionId) return false;
        if (activeFloor !== undefined) {
          if (scope.presence && !present(scope.target)) return true;
          return restrictedWidget(item.widgetId) && scope.floor !== activeFloor;
        }
        if (onlyTargets && !scope.target) return false;
        if (group && group !== scope.group) return false;
        return true;
      }
      const scope = actionScopesById.get(item.actionId);
      if (scope?.sessionId !== sessionId) return false;
      if (activeFloor !== undefined) {
        if (scope.presence && !present(scope.target)) return true;
        return restrictedWidget(item.widgetId) && scope.floor !== activeFloor && scope.mainFloor !== activeFloor;
      }
      if (onlyTargets && !scope.target) return false;
      if (group && group !== scope.group) return false;
      return true;
    },
    activeFloor !== undefined ? 'floor-or-presence-changed' : onlyTargets ? 'target-switched' : 'access-invalidated'
  );
  actionLedger = res.state;
  if (activeFloor === undefined && !onlyTargets && Array.isArray(res.needsReviewIds)) {
    for (const id of res.needsReviewIds) {
      const scope = actionScopesById.get(id);
      if (scope) scope.permission = false;
    }
  }
}

function pendingFor(widget, access) {
  const chatId = access?.context?.chatId ? String(access.context.chatId) : 'default';
  const all = getActiveQueue(actionLedger, chatId, widget.id);
  if (!all.length || !access) return [];
  const activeIds = new Set([...access.main, ...access.chips]);
  const valid = [];
  const toInvalidate = new Set();
  for (const item of all) {
    const scope = actionScopesById.get(item.actionId);
    if (!scope || !sameAccess(scope, access.context)) continue;
    if (scope.presence && access.context.awaitingScene && !access.context.inScene) continue;
    if (!access.panel || !scope.ids.every((id) => activeIds.has(id)) || !canQueue(widget, access, item.record || item)) {
      toInvalidate.add(item.actionId);
      continue;
    }
    valid.push(projectPendingRecord(item));
  }
  if (toInvalidate.size > 0) {
    const res = invalidateLedgerActions(actionLedger, (a) => toInvalidate.has(a.actionId), 'scope-mismatch');
    actionLedger = res.state;
  }
  return valid;
}

function removeScopedPending(widget, access, ids = null) {
  const targetSet = new Set(
    pendingFor(widget, access)
      .filter((r) => !ids || ids.includes(r.id) || ids.includes(r.actionId))
      .map((r) => r.actionId || r.id)
  );
  if (!targetSet.size) return;
  const res = invalidateLedgerActions(actionLedger, (a) => targetSet.has(a.actionId), 'cleared-by-dispatch');
  actionLedger = res.state;
}

function widgetOptions(widget, snapshot, host, opts) {
  if (widget.id !== 'tianming-zaohua-tai' || opts.side !== 'char') return opts;
  let condensed = false;
  if (opts.targetCharName === '灵汐' && typeof widget.getLingxiMeta === 'function') {
    const bridge = createHeadlessL2WidgetBridge(widget, {
      ...host, side: 'user', actualSide: 'user', targetCharName: '', charName: '',
      hasExternalTarget: false, getStatData: () => snapshot,
    });
    condensed = widget.getLingxiMeta(bridge)?.isCondensed === true;
  }
  return { ...opts, condensed };
}

export function resolveDispatchAccess(widget, statData, params = {}) {
  const host = params.hostDeps || {};
  const denied = { allowed: false, pending: [], deps: {}, access: null };
  if (!widget || !matchesChat(statData, params.meta)) return denied;
  const previous = snapshotAccess(sourceStat(statData));
  let snapshot = statData;
  try {
    if (host.getStatData) snapshot = host.getStatData();
  } catch {
    return denied;
  }
  const token = snapshotAccess(sourceStat(snapshot));
  if (!matchesChat(snapshot, params.meta) || (previous && (!previous.valid() || !token
    || previous.sessionId !== token.sessionId || previous.revision !== token.revision
    || previous.floor !== token.floor || previous.swipe !== token.swipe))) return denied;
  const request = String(params.meta?.requestId || '');
  const currentAction = request.startsWith('act_');
  const activeChatKey = String(token?.chatId || host.chatId || params.chatId || 'default');
  const buffer = listRawWidgetActions(widget.id, activeChatKey);
  const bound = buffer
    .filter((r) => !currentAction || r.actionId === request)
    .map((r) => actionScopesById.get(r.actionId))
    .find(
      (s) =>
        s && (token ? s.sessionId === token.sessionId : s.chatId === String(host.chatId ?? params.chatId ?? ''))
    );
  const explicit = params.targetCharName || params.charName || host.targetCharName;
  const selfName = String(safeVal(safeVal(snapshot?.主角)?.姓名) || '').trim();
  const selfAlias = bound?.side === 'user' && !bound.target && (explicit === selfName ||
    (widget.id === 'tianming-zaohua-tai' && explicit === '灵汐'));
  if ((currentAction && !bound) || (bound && explicit && bound.target !== explicit && !selfAlias)
    || (bound && params.actualSide && params.actualSide !== bound.side)) return denied;
  const proposed = targetOptions(host, bound
    ? { ...params, actualSide: bound.side, targetCharName: bound.target, charName: bound.target } : params);
  let opts;
  try {
    opts = widgetOptions(widget, snapshot, host, proposed);
  } catch {
    return denied;
  }
  const access = resolveWidgetAccess(widget, snapshot, opts);
  const pending = pendingFor(widget, access);
  if (!access.panel || (bound && (!sameAccess(bound, access.context) || !pending.length))
    || (currentAction && !pending.some(r => r.id === request))) return denied;
  const deps = {
    ...host, side: opts.side, actualSide: opts.side, targetCharName: opts.targetCharName,
    hasExternalTarget: opts.hasExternalTarget, access: host.access || params.access,
    isDaoyuan: host.isDaoyuan ?? params.isDaoyuan, getStatData: host.getStatData || (() => snapshot),
  };
  const requested = currentAction ? pending.filter(item => item.id === request) : pending;
  const sendablePending = requested.filter((item) => {
    const st = item.status || ACTION_STATUSES.QUEUED;
    if (st === ACTION_STATUSES.QUEUED) return true;
    if (params.channel === 'immediate' && currentAction && st === ACTION_STATUSES.SENDING) return true;
    if (params.allowRetry === true && st === ACTION_STATUSES.RETRYABLE) return true;
    return false;
  });
  return {
    allowed: true,
    access,
    pending: clonePlain(requested),
    sendablePending: clonePlain(sendablePending),
    deps,
  };
}

function bridgeReader(widget, host) {
  const opts = { ...targetOptions(host), group: widgetGroup(widget?.id)?.group };
  const lifetime = widgetLifetimes.get(widget);
  const stat = () => host.getStatData?.() || {};
  let initial;
  try {
    initial = accessToken(fortuneContext(sourceStat(stat()), opts));
  } catch {
    return () => null;
  }
  return (inventoryOnly = false) => {
    try {
      if (widgetLifetimes.get(widget) !== lifetime) return null;
      const snapshot = stat();
      const result = resolveWidgetAccess(widget, snapshot, widgetOptions(widget, snapshot, host, opts));
      // Read the refreshed chip list, but never reuse the old writer after
      // its effective keys changed. A re-render supplies a fresh bridge.
      const token = inventoryOnly ? { ...initial, groupEpoch: result.context.groupEpoch } : initial;
      if (!sameAccess(token, result.context)) return null;
      pendingFor(widget, result);
      return result.panel ? result : null;
    } catch {
      return null;
    }
  };
}

function requiresScene(access, record) {
  return record?.requiresPresence === true ||
    (access.context.target && ['L2-03','L2-04'].includes(access.context.group));
}

function canQueue(widget, access, record) {
  if (!access?.panel || listOnly(access)) return false;
  if ((record?.feature || record?.sourceIds || record?.settle) && !checkFortuneAction(access, record)) return false;
  if (requiresScene(access, record) && access.context.inScene !== true) return false;
  if (!restrictedWidget(widget.id)) return true;
  if (access.context.target && access.context.selected && access.context.target !== access.context.selected) return false;
  return matchesActionTargets(access, record);
}

/**
 * Returns a copy of pending actions queued for a specific widget id (optionally scoped to chatId).
 */
export function getWidgetPendingBuffer(widgetId, opts = {}) {
  const cleanId = String(widgetId || '').trim();
  const chatId = opts?.chatId !== undefined && opts?.chatId !== null ? String(opts.chatId) : null;
  return listRawWidgetActions(cleanId, chatId).map(projectPendingRecord);
}

/**
 * Clears pending actions queued for a specific widget id / chatId (or resets all queues if omitted).
 */
export function clearWidgetPendingBuffer(widgetId, opts = {}) {
  const cleanId = String(widgetId || '').trim();
  const chatId = opts?.chatId !== undefined && opts?.chatId !== null ? String(opts.chatId) : null;
  if (!cleanId && chatId === null) {
    actionLedger = createLedgerState();
    actionScopesById.clear();
    hydratedDurableWidgets.clear();
    clearWidgetRollbackFrozen();
    inFlightIntentLocks.clear();
    notifyActionLedgerChanged('clear', '', '');
    return;
  }
  const res = invalidateLedgerActions(
    actionLedger,
    (item) => (!cleanId || item.widgetId === cleanId) && (chatId === null || item.chatId === chatId),
    chatId !== null ? 'chat-switched' : 'buffer-cleared'
  );
  actionLedger = res.state;
  notifyActionLedgerChanged('clear', cleanId, chatId || '');
}

/**
 * Returns a compact deterministic signature of all non-empty active queues
 * (e.g. `"dao-body-jade:1,storage-bag:2"`) without leaking unauthorized hidden records.
 */
export function getPendingActionBuffersSignature(opts = {}) {
  const chatFilter = opts?.chatId !== undefined && opts?.chatId !== null ? String(opts.chatId) : null;
  const counts = new Map();
  for (const [qk, ids] of Object.entries(actionLedger.queues || {})) {
    const [qChat, qWid] = JSON.parse(qk);
    if (chatFilter !== null && qChat !== chatFilter) continue;
    let visibleCount = 0;
    for (const id of ids) {
      const a = actionLedger.actionsById[id];
      if (!a || a.status === ACTION_STATUSES.INVALIDATED || a.status === ACTION_STATUSES.SETTLED) continue;
      if (restrictedWidget(qWid)) {
        const scope = actionScopesById.get(id);
        if (!scope?.permission) continue;
      }
      visibleCount += 1;
    }
    if (visibleCount > 0) {
      counts.set(qWid, (counts.get(qWid) || 0) + visibleCount);
    }
  }
  if (counts.size === 0) return '';
  return [...counts.entries()]
    .map(([wid, len]) => `${wid}:${len}`)
    .sort()
    .join(',');
}

/**
 * Exposes read-only ledger inspection & host transition helpers for Stage 1C orchestration.
 */
export function getActionLedgerSnapshot() {
  return clonePlain(actionLedger);
}

export function beginWidgetAttempt(params) {
  const res = beginAttempt(actionLedger, params);
  if (res.ok) {
    actionLedger = res.state;
    syncDurableActionLedger(null, params?.chatId || 'default', params?.widgetId || '');
    notifyActionLedgerChanged('sending', params?.widgetId || '', params?.chatId || '');
  }
  return res;
}

export function failWidgetAttempt(requestId, opts) {
  const att = getAttemptById(actionLedger, requestId);
  const res = failAttempt(actionLedger, requestId, opts);
  if (res.ok) {
    actionLedger = res.state;
    if (att) {
      syncDurableActionLedger(null, att.chatId, att.widgetId);
      notifyActionLedgerChanged('retryable', att.widgetId, att.chatId);
    }
  }
  return res;
}

export function markWidgetActionSettling(params) {
  const res = markSettling(actionLedger, params);
  if (res.ok) {
    actionLedger = res.state;
    notifyActionLedgerChanged('settling', params?.widgetId || '', params?.chatId || '');
  }
  return res;
}

export function confirmWidgetActionSettled(params) {
  const res = confirmSettled(actionLedger, params);
  if (res.ok) {
    actionLedger = res.state;
    const wid = params?.widgetId || res.receipt?.widgetId || '';
    const cid = params?.chatId || res.receipt?.chatId || 'default';
    syncDurableActionLedger(null, cid, wid);
    notifyActionLedgerChanged('settled', wid, cid);
  }
  return res;
}

export function markWidgetActionNeedsReview(params) {
  const res = markNeedsReview(actionLedger, params);
  if (res.ok) {
    actionLedger = res.state;
    const wid = res.action?.widgetId || params?.widgetId || '';
    const cid = res.action?.chatId || params?.chatId || 'default';
    syncDurableActionLedger(null, cid, wid);
    notifyActionLedgerChanged('needs_review', wid, cid);
  }
  return res;
}

export function getWidgetActionReceipt(actionId) {
  return getReceiptByActionId(actionLedger, actionId);
}

bindLedgerCoordinator({
  getReceipt: (actionId) => getReceiptByActionId(actionLedger, actionId),
  markSettling: (params) => markWidgetActionSettling(params),
  confirmSettled: (params) => confirmWidgetActionSettled(params),
  markNeedsReview: (params) => markWidgetActionNeedsReview(params),
});

/**
 * Formats a widget's pendingActionBuffers into a compact structured summary string.
 * @param {Array<any>} pendingList
 * @returns {string}
 */
export function formatWidgetPendingActions(pendingList) {
  if (!Array.isArray(pendingList) || pendingList.length === 0) return '';
  return pendingList
    .slice(-5)
    .map((item) => {
      if (!item || typeof item !== 'object') return String(item || '');
      const { id: _id, widgetId: _wid, timestamp: _ts, ...rest } = item;
      return JSON.stringify(rest);
    })
    .filter(Boolean)
    .join('；');
}

function resolveBridgeIsMobile(hostDeps) {
  if (typeof hostDeps?.getIsMobile === 'function') {
    try {
      return Boolean(hostDeps.getIsMobile());
    } catch {
      return false;
    }
  }
  if (typeof hostDeps?.isMobile === 'boolean') return hostDeps.isMobile;
  if (typeof window !== 'undefined' && typeof window.innerWidth === 'number') {
    return window.innerWidth <= 640;
  }
  return false;
}

function resolveBridgeOutputMode(hostDeps) {
  if (typeof hostDeps?.getOutputMode === 'function') {
    try {
      return hostDeps.getOutputMode() === 'extra-api' ? 'extra-api' : 'main-chat';
    } catch {
      return 'main-chat';
    }
  }
  if (hostDeps?.outputMode === 'extra-api') return 'extra-api';
  return 'main-chat';
}

/**
 * Builds the standardized isomorphic `bridge` instance injected into a widget's
 * `mount / update / getBadge / sidecarSpec / promptSpec.buildContext` hooks.
 *
 * @param {any} widget
 * @param {{
 *   getStatData?: () => any,
 *   mutateStatData?: (fn: (draft: any) => any) => Promise<{ ok: boolean, statData?: any, blocked?: boolean, reason?: string }>,
 *   getWidgetState?: (widgetId: string) => any,
 *   setWidgetState?: (widgetId: string, patchOrFn: any) => any,
 *   getUiSettings?: (widgetId: string) => any,
 *   setUiSettings?: (widgetId: string, patch: any) => any,
 *   triggerImmediateAction?: (widgetId: string, record: any) => Promise<any>,
 *   abortExtraApiRequest?: (reason?: string) => any,
 *   openSubModal?: (opts: any) => void,
 *   closeSubModal?: (closeOpts?: any) => void,
 *   navigateToPeer?: (opts: { side?: 'user' | 'char', charName?: string, widgetId?: string }) => void,
 *   resolvePortrait?: (name: string, opts?: any) => any,
 *   notify?: (level: 'info' | 'success' | 'warning' | 'error', msg: string) => void,
 *   onWidgetStateChanged?: (widgetId: string) => void,
 *   getOutputMode?: () => 'main-chat' | 'extra-api',
 *   outputMode?: 'main-chat' | 'extra-api',
 *   isMobile?: boolean,
 *   getIsMobile?: () => boolean,
 * }} [hostDeps]
 */
export function createL2WidgetBridge(widget, hostDeps = {}) {
  const widgetId = widget?.id || 'unknown-widget';
  const getAccess = bridgeReader(widget, hostDeps);
  const rollback = hostDeps[rollbackKey];
  const cleaning = () => rollback?.active === true;
  const denied = () => ({ ok: false, blocked: true, reason: '当前条件不允许此操作' });
  const allowsWrite = () => {
    const access = getAccess();
    return !rollback && !!access && !listOnly(access) &&
      (!requiresScene(access) || access.context.inScene === true);
  };

  // Only the existing 01/02 components have settlement code. A report,
  // directory or a future routing descriptor has no authority over MVU.
  const allowsSettlement = () => {
    const group = widgetGroup(widgetId)?.group;
    return (!group || group === 'L2-01' || group === 'L2-02') && allowsWrite();
  };

  let lastPreOverflowState = null;
  let suppressSuccessUntilMs = 0;

  if (typeof hostDeps?.getWidgetState === 'function' && typeof hostDeps?.setWidgetState === 'function') {
    lastHostStoreByWidgetId.set(widgetId, {
      getWidgetState: hostDeps.getWidgetState,
      setWidgetState: hostDeps.setWidgetState,
    });
  }
  hydrateWidgetLedgerFromHost(hostDeps, getAccess(), widgetId);

  const liveUi = () => !rollback && (!restrictedWidget(widgetId) || !!getAccess());
  const safeNotify = (level, msg) => {
    if (!liveUi()) return;
    const cleanLevel = ['info', 'success', 'warning', 'error'].includes(level) ? level : 'info';
    if (cleanLevel === 'success' && Date.now() < suppressSuccessUntilMs) return;
    const text = String(msg || '').trim();
    if (!text) return;
    if (typeof hostDeps.notify === 'function') {
      try {
        hostDeps.notify(cleanLevel, text);
        return;
      } catch (err) {
        console.warn(`[L2Widget:${widgetId}] notify callback failed:`, err);
      }
    }
    try {
      const t = typeof window !== 'undefined' ? window.toastr : null;
      if (t && typeof t[cleanLevel] === 'function') {
        t[cleanLevel](text);
        return;
      }
    } catch (err) {
      console.warn('[MysticEye]', err);
    }
    console.info(`[L2Widget:${widgetId}][${cleanLevel}] ${text}`);
  };

  const bridge = {
    widgetId,
    getActiveSubFortunes: () => activeSubFortunes(getAccess(true)),
    side: String(hostDeps?.side || ''),
    targetCharName: String(hostDeps?.targetCharName || ''),
    get isMobile() {
      return resolveBridgeIsMobile(hostDeps);
    },
    getOutputMode: () => resolveBridgeOutputMode(hostDeps),
    getStatData: () => {
      try {
        return clonePlain(getAccess()?.stat || {});
      } catch (err) {
        safeNotify('error', `读取 stat_data 失败：${err?.message || '未知异常'}`);
        return {};
      }
    },
    mutateStatData: async (fn) => {
      if (!allowsSettlement()) return denied();
      if (typeof hostDeps.mutateStatData !== 'function') {
        safeNotify('warning', '当前宿主环境不支持直接修改 stat_data');
        return { ok: false, reason: '当前宿主不支持修改 stat_data' };
      }
      try {
        // F06: Enforce host stat_data boundary validation BEFORE calling the MVU writer
        const beforeStat = clonePlain(getAccess()?.stat || hostDeps.getStatData?.() || {});
        const candidateStat = mutateStatDataSafe(beforeStat, fn);
        const boundaryCheck = validateHostStatBoundary(beforeStat, candidateStat);
        if (!boundaryCheck.ok) {
          safeNotify('warning', boundaryCheck.reason);
          return { ok: false, blocked: true, reason: boundaryCheck.reason, statData: beforeStat };
        }
        return await hostDeps.mutateStatData(fn);
      } catch (err) {
        safeNotify('error', `修改 stat_data 失败：${err?.message || '未知异常'}`);
        return { ok: false, error: err?.message || '修改失败' };
      }
    },
    grantRewards: async (batchSpec = {}, opts = {}) => {
      if (!allowsSettlement()) return denied();
      if (typeof hostDeps.grantRewards === 'function') {
        try {
          return await hostDeps.grantRewards(batchSpec, {
            ...(opts && typeof opts === 'object' ? opts : {}),
            source: String(opts?.source || `l2-widget:${widgetId}`),
          });
        } catch (err) {
          safeNotify('error', `发放奖励失败：${err?.message || '未知异常'}`);
          return { ok: false, error: err?.message || '发放奖励失败' };
        }
      }
      if (typeof hostDeps.mutateStatData !== 'function') {
        safeNotify('warning', '当前宿主环境不支持发放气运或物品至 stat_data');
        return { ok: false, reason: '当前宿主不支持发放奖励至 stat_data' };
      }
      try {
        const curStat = typeof hostDeps.getStatData === 'function' ? hostDeps.getStatData() : {};
        const prep = prepareGrantRewardsExecution(null, curStat || {}, batchSpec, opts || {});
        if (!prep.ok) {
          if (!opts?.silent) safeNotify('warning', prep.reason);
          return prep;
        }
        if (prep.noop) {
          return {
            ok: true,
            noop: true,
            grantedFortunes: prep.grantedFortunes,
            grantedItems: prep.grantedItems,
            skipped: prep.skipped,
            summary: prep.summary,
            statData: curStat,
          };
        }
        const writeRes = await hostDeps.mutateStatData(prep.statMutator);
        if (!writeRes?.ok) {
          return {
            ok: false,
            blocked: Boolean(writeRes?.blocked),
            reason: writeRes?.reason || '写入 stat_data 失败',
          };
        }
        if (!opts?.silent && prep.summary) {
          safeNotify('success', prep.summary);
        }
        return {
          ok: true,
          noop: false,
          grantedFortunes: prep.grantedFortunes,
          grantedItems: prep.grantedItems,
          skipped: prep.skipped,
          summary: prep.summary,
          statData: writeRes.statData,
        };
      } catch (err) {
        safeNotify('error', `发放奖励失败：${err?.message || '未知异常'}`);
        return { ok: false, error: err?.message || '发放奖励失败' };
      }
    },
    grantFortune: async (fortuneInput, opts = {}) => {
      if (!allowsSettlement()) return denied();
      if (typeof hostDeps.grantFortune === 'function') {
        try {
          return await hostDeps.grantFortune(fortuneInput, {
            ...(opts && typeof opts === 'object' ? opts : {}),
            source: String(opts?.source || `l2-widget:${widgetId}`),
          });
        } catch (err) {
          safeNotify('error', `发放气运失败：${err?.message || '未知异常'}`);
          return { ok: false, error: err?.message || '发放气运失败' };
        }
      }
      if (!fortuneInput || (typeof fortuneInput !== 'string' && typeof fortuneInput !== 'object')) {
        return { ok: false, reason: '无效的气运发放参数' };
      }
      const fallbackBridge = createL2WidgetBridge(widget, hostDeps);
      const res = await fallbackBridge.grantRewards({ fortunes: [fortuneInput] }, opts);
      return {
        ...res,
        fortune: res?.grantedFortunes?.[0] || null,
      };
    },
    grantItem: async (itemInput, opts = {}) => {
      if (!allowsSettlement()) return denied();
      if (typeof hostDeps.grantItem === 'function') {
        try {
          return await hostDeps.grantItem(itemInput, {
            ...(opts && typeof opts === 'object' ? opts : {}),
            source: String(opts?.source || `l2-widget:${widgetId}`),
          });
        } catch (err) {
          safeNotify('error', `发放物品失败：${err?.message || '未知异常'}`);
          return { ok: false, error: err?.message || '发放物品失败' };
        }
      }
      if (!itemInput || (typeof itemInput !== 'string' && typeof itemInput !== 'object')) {
        return { ok: false, reason: '无效的物品发放参数' };
      }
      const fallbackBridge = createL2WidgetBridge(widget, hostDeps);
      const res = await fallbackBridge.grantRewards({ items: [itemInput] }, opts);
      return {
        ...res,
        item: res?.grantedItems?.[0] || null,
      };
    },
    getWidgetState: () => {
      try {
        const access = getAccess();
        if (rollback ? !cleaning() : !access) return {};
        const st =
          typeof hostDeps.getWidgetState === 'function' ? hostDeps.getWidgetState(widgetId) : {};
        const state = st && typeof st === 'object' ? st : {};
        return clonePlain(cleaning() ? state : scopeWidgetState(state, access, pendingFor(widget, access)));
      } catch (err) {
        safeNotify('error', `读取组件状态失败：${err?.message || '未知异常'}`);
        return {};
      }
    },
    setWidgetState: (patchOrFn) => {
      try {
        if (rollback ? !cleaning() : !allowsWrite()) return {};
        if (typeof hostDeps.setWidgetState === 'function') {
          const access = getAccess();
          if (!cleaning() && !access) return {};
          const rawBefore =
            typeof hostDeps.getWidgetState === 'function' ? hostDeps.getWidgetState(widgetId) : {};
          const beforeObj =
            rawBefore && typeof rawBefore === 'object' && !Array.isArray(rawBefore) ? rawBefore : {};
          if (
            !cleaning() &&
            ((beforeObj.v2?.version !== undefined &&
              beforeObj.v2?.version !== null &&
              Number(beforeObj.v2.version) > SUPPORTED_V2_VERSION) ||
              beforeObj.v2?.rollbackReadonly === true ||
              isWidgetRollbackFrozen(access.context.chatId || 'default', widgetId))
          ) {
            safeNotify('warning', '当前组件处于只读保护状态，禁止写入');
            return clonePlain(scopeWidgetState(beforeObj, access, pendingFor(widget, access)));
          }
          const pending = pendingFor(widget, access);
          // F09: Snapshot pre-overflow state for W02 when queue is already full so rejected 21st chat msg can be rolled back
          if (
            !cleaning() &&
            widgetId === 'xiuzhen-chat-group' &&
            getActiveQueue(actionLedger, access.context.chatId || 'default', widgetId).length >= MAX_ACTIONS_PER_QUEUE &&
            (!lastPreOverflowState || Date.now() - lastPreOverflowState.ts > 1000)
          ) {
            lastPreOverflowState = { ts: Date.now(), state: clonePlain(beforeObj) };
          }
          const patch = cleaning()
            ? rollbackStatePatch(widgetGroup(widgetId)?.group, patchOrFn)
            : scopedStatePatch(patchOrFn, access, pending);
          const candidate =
            typeof patch === 'function'
              ? patch(clonePlain(beforeObj))
              : { ...clonePlain(beforeObj), ...(patch && typeof patch === 'object' ? patch : {}) };
          const checked = assertValidWidgetState(candidate);
          if (!checked.ok) {
            safeNotify('warning', `拒绝非法组件状态写入：${checked.reason}`);
            return clonePlain(cleaning() ? beforeObj : scopeWidgetState(beforeObj, access, pending));
          }
          const next = hostDeps.setWidgetState(widgetId, () => checked.safe) || {};
          hostDeps.onWidgetStateChanged?.(widgetId);
          return clonePlain(cleaning() ? next : scopeWidgetState(next, access, pending));
        }
        return {};
      } catch (err) {
        safeNotify('error', `保存组件状态失败：${err?.message || '未知异常'}`);
        return {};
      }
    },
    commitWidgetState: async (opts = {}) => {
      if (rollback || !allowsWrite()) return denied();
      const access = getAccess();
      if (!access) return denied();
      if (typeof hostDeps.getWidgetState !== 'function' || typeof hostDeps.setWidgetState !== 'function') {
        return { ok: false, reason: '当前宿主未提供状态读写接口' };
      }
      const isScopedGroup = ['L2-03', 'L2-04', 'L2-16'].includes(access.context.group);
      const pending = pendingFor(widget, access);
      const stripHostV2 = (v2Obj) => {
        if (!v2Obj || typeof v2Obj !== 'object') return {};
        const { preMigrationBackup: _b, subjectOwners: _o, subjectSlices: _s, floorJournal: _f, ...safeV2 } = v2Obj;
        return safeV2;
      };
      const res = await commitVersionedWidgetState(
        {
          getWidgetState: hostDeps.getWidgetState,
          setWidgetState: hostDeps.setWidgetState,
          hasConfirmedPersistence: hostDeps.hasConfirmedPersistence === true,
        },
        {
          ...opts,
          chatId: access.context.chatId || 'default',
          widgetId,
          branch: access.context.swipe || '0',
          floor: access.context.floor,
          ...(isScopedGroup
            ? {
                scopePrior: (fullBefore) => scopeWidgetState(fullBefore, access, pending),
                scopeV2: (baseV2) => stripHostV2(baseV2),
                mergeV2: (baseV2, updatedV2) => ({
                  ...baseV2,
                  ...stripHostV2(updatedV2),
                  ...(baseV2.preMigrationBackup ? { preMigrationBackup: baseV2.preMigrationBackup } : {}),
                  ...(baseV2.subjectOwners ? { subjectOwners: baseV2.subjectOwners } : {}),
                  ...(baseV2.subjectSlices ? { subjectSlices: baseV2.subjectSlices } : {}),
                  ...(baseV2.floorJournal ? { floorJournal: baseV2.floorJournal } : {}),
                }),
                projectResult: (readback) => ({
                  ...scopeWidgetState(readback, access, pending),
                  v2: stripHostV2(readback?.v2),
                }),
              }
            : {}),
        }
      );
      if (res.ok) hostDeps.onWidgetStateChanged?.(widgetId);
      return res;
    },
    settleAction: async (opts = {}) => {
      if (rollback || !allowsSettlement()) return denied();
      const access = getAccess();
      if (!access) return denied();
      const chatId = access.context.chatId || 'default';
      const cleanAid = String(opts?.actionId || '').trim();
      const existingAct = getActionById(actionLedger, cleanAid);
      const existingScope = actionScopesById.get(cleanAid);
      const existingReceipt = getReceiptByActionId(actionLedger, cleanAid);
      if (existingReceipt) {
        return { ok: true, alreadySettled: true, receipt: existingReceipt };
      }
      if (
        !existingAct ||
        existingAct.widgetId !== widgetId ||
        existingAct.chatId !== chatId ||
        existingAct.status === ACTION_STATUSES.INVALIDATED ||
        (existingScope && !sameAccess(existingScope, access.context))
      ) {
        return { ok: false, blocked: true, reason: '动作未入队或与当前授权上下文不符，禁止签发回执' };
      }
      const reqSources = Array.isArray(opts?.sourceIds) ? opts.sourceIds.map((s) => String(s).trim()).filter(Boolean) : [];
      const ownedIds = new Set([...access.main, ...access.chips].map((s) => String(s).trim()));
      if (!reqSources.length || !reqSources.every((sid) => ownedIds.has(sid))) {
        return { ok: false, blocked: true, reason: '缺少有效且已持有的来源气运，禁止结算' };
      }
      const res = await executeCrashSafeSettlement({
        ...opts,
        chatId,
        widgetId,
        floor: access.context.floor || 'latest',
        swipeId: access.context.swipe || '0',
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
        getStatData: () => bridge.getStatData(),
        hostStore: {
          getWidgetState: hostDeps.getWidgetState,
          setWidgetState: hostDeps.setWidgetState,
          hasConfirmedPersistence: hostDeps.hasConfirmedPersistence === true,
        },
      });
      if (res?.settled) {
        let effReqId = String(opts?.requestId || existingAct.activeRequestId || '').trim();
        if (getActionById(actionLedger, cleanAid)?.status === ACTION_STATUSES.QUEUED) {
          const att = beginAttempt(actionLedger, {
            chatId,
            widgetId,
            actionIds: [cleanAid],
            channel: 'settlement',
            originFloor: access.context.floor || 'latest',
            expectedReplyFloor: access.context.floor || 'latest',
          });
          if (att.ok) {
            actionLedger = att.state;
            effReqId = att.attempt.requestId;
          }
        }
        const settling = markSettling(actionLedger, {
          chatId,
          widgetId,
          actionId: cleanAid,
          requestId: effReqId,
          externalWriteRisk: true,
          payloadSummary: opts?.summary || '',
        });
        if (settling.ok) actionLedger = settling.state;
        const done = confirmSettled(actionLedger, {
          chatId,
          widgetId,
          actionId: cleanAid,
          requestId: effReqId,
          floor: access.context.floor || 'latest',
          swipeId: access.context.swipe || '0',
          summary: opts?.summary || '',
          readbackEvidence: { verified: true, mode: 'crash-safe-settlement' },
          stateRevision: res.rev,
        });
        if (done.ok) actionLedger = done.state;
        notifyActionLedgerChanged('settled', widgetId, chatId);
      } else if (res?.needsReview) {
        const rev = markNeedsReview(actionLedger, {
          actionId: cleanAid,
          reason: res.reason || '结算待核对',
        });
        if (rev.ok) actionLedger = rev.state;
        notifyActionLedgerChanged('needs_review', widgetId, chatId);
      }
      return res;
    },
    getUiSettings: () => {
      if (!getAccess()) return {};
      try {
        const st =
          typeof hostDeps.getUiSettings === 'function' ? hostDeps.getUiSettings(widgetId) : {};
        return clonePlain(st && typeof st === 'object' ? st : {});
      } catch (err) {
        safeNotify('error', `读取组件界面偏好失败：${err?.message || '未知异常'}`);
        return {};
      }
    },
    setUiSettings: (patch) => {
      if (!allowsWrite()) return {};
      try {
        if (typeof hostDeps.setUiSettings === 'function') {
          return clonePlain(hostDeps.setUiSettings(widgetId, patch) || {});
        }
        return {};
      } catch (err) {
        safeNotify('error', `保存组件界面偏好失败：${err?.message || '未知异常'}`);
        return {};
      }
    },
    getDraft: () => {
      const access = getAccess();
      if (!access) return null;
      return getLedgerDraft(actionLedger, {
        chatId: access.context.chatId || 'default',
        widgetId,
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
      });
    },
    setDraft: (draftSpec = {}) => {
      const access = getAccess();
      if (rollback || !canQueue(widget, access, draftSpec)) return denied();
      const chatId = access.context.chatId || 'default';
      const side = access.context.side || 'user';
      const targetRef = access.context.targetRef || '';
      const res = setLedgerDraft(actionLedger, {
        ...(draftSpec && typeof draftSpec === 'object' ? draftSpec : {}),
        chatId,
        widgetId,
        side,
        targetRef,
        targetName: access.context.target || '',
      });
      if (res.ok) {
        actionLedger = res.state;
        actionScopesById.set(res.draft.draftId, {
          ...accessToken(access.context),
          floor: access.context.floor,
          presence: !!access.context.target && requiresScene(access, draftSpec),
          permission: access.context.permission,
        });
      }
      return { ok: res.ok, draft: res.draft || null, reason: res.reason };
    },
    discardDraft: () => {
      const access = getAccess();
      if (!access) return { ok: true, existed: false };
      const res = discardLedgerDraft(actionLedger, {
        chatId: access.context.chatId || 'default',
        widgetId,
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
      });
      actionLedger = res.state;
      return { ok: true, existed: res.existed };
    },
    getActionLedger: () => {
      const access = getAccess();
      if (!access) return { active: [], draft: null, receipts: [] };
      const chatId = access.context.chatId || 'default';
      const active = pendingFor(widget, access);
      const draft = getLedgerDraft(actionLedger, {
        chatId,
        widgetId,
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
      });
      const receipts = listReceipts(actionLedger, chatId, widgetId).filter((r) => {
        if (!restrictedWidget(widgetId)) return true;
        return r.side === access.context.side && r.targetRef === (access.context.targetRef || '');
      });
      return { active, draft, receipts };
    },
    getPendingActions: () => {
      const access = getAccess();
      hydrateWidgetLedgerFromHost(hostDeps, access, widgetId);
      return clonePlain(pendingFor(widget, access));
    },
    cancelAction: (actionId, reason = 'user-cancelled') => {
      const access = getAccess();
      if (rollback || !access || listOnly(access)) return denied();
      const cleanId = String(actionId || '').trim();
      const visible = pendingFor(widget, access);
      if (!visible.some((a) => (a.actionId || a.id) === cleanId)) {
        return { ok: false, reason: '未找到当前上下文对应的待办动作' };
      }
      const res = cancelLedgerAction(actionLedger, {
        chatId: access.context.chatId || 'default',
        widgetId,
        actionId: cleanId,
        reason,
      });
      if (res.ok) {
        actionLedger = res.state;
        syncDurableActionLedger(hostDeps, access.context.chatId || 'default', widgetId);
        notifyActionLedgerChanged('cancel', widgetId, access.context.chatId || 'default');
        try {
          hostDeps.onWidgetStateChanged?.(widgetId);
        } catch (err) {
          console.warn('[MysticEye]', err);
        }
      }
      return { ok: res.ok, action: res.action || null, reason: res.reason };
    },
    retryAction: async (actionId, opts = {}) => {
      const access = getAccess();
      if (rollback || !access || listOnly(access)) return denied();
      const cleanId = String(actionId || '').trim();
      const existing = getActionById(actionLedger, cleanId);
      const scope = actionScopesById.get(cleanId);
      if (!existing || !scope || !sameAccess(scope, access.context)) {
        return denied();
      }
      const targetChannel = opts?.channel || resolveBridgeOutputMode(hostDeps);
      const res = retryLedgerAction(actionLedger, {
        chatId: access.context.chatId || 'default',
        widgetId,
        actionId: cleanId,
        channel: targetChannel,
        originFloor: access.context.floor,
        expectedReplyFloor: targetChannel === 'immediate' ? String(access.context.floor || 'latest') : String(Number(access.context.floor) + 1),
      });
      if (!res.ok) return { ok: false, reason: res.reason, status: res.status };
      actionLedger = res.state;
      syncDurableActionLedger(hostDeps, access.context.chatId || 'default', widgetId);
      notifyActionLedgerChanged('retry', widgetId, access.context.chatId || 'default');
      try {
        hostDeps.onWidgetStateChanged?.(widgetId);
      } catch (err) {
        console.warn('[MysticEye]', err);
      }
      // F08: When retrying an immediate action (or explicit transport invocation), actually invoke transport once
      const shouldInvokeImmediate =
        (targetChannel === 'immediate' || opts?.invokeTransport === true || existing.record?.immediate === true) &&
        typeof hostDeps.triggerImmediateAction === 'function';
      if (shouldInvokeImmediate) {
        const retryPayload = clonePlain({
          ...(existing.record || {}),
          id: cleanId,
          actionId: cleanId,
          requestId: res.attempt.requestId,
        });
        try {
          const triggerRes = await hostDeps.triggerImmediateAction(widgetId, retryPayload);
          if (triggerRes && triggerRes.ok === false) {
            const errMsg = String(triggerRes.error || triggerRes.reason || '重试推演失败');
            const failed = failAttempt(actionLedger, res.attempt.requestId, { reason: errMsg });
            if (failed.ok) {
              actionLedger = failed.state;
              syncDurableActionLedger(hostDeps, access.context.chatId || 'default', widgetId);
              notifyActionLedgerChanged('retryable', widgetId, access.context.chatId || 'default');
            }
            return { ok: false, attempt: res.attempt, actionId: cleanId, error: errMsg, triggerRes };
          }
          return { ok: true, attempt: res.attempt, actionId: cleanId, triggerRes };
        } catch (err) {
          const errMsg = err?.message || '未知异常';
          const failed = failAttempt(actionLedger, res.attempt.requestId, { reason: errMsg });
          if (failed.ok) {
            actionLedger = failed.state;
            syncDurableActionLedger(hostDeps, access.context.chatId || 'default', widgetId);
            notifyActionLedgerChanged('retryable', widgetId, access.context.chatId || 'default');
          }
          return { ok: false, attempt: res.attempt, actionId: cleanId, error: errMsg };
        }
      }
      return { ok: true, attempt: res.attempt, actionId: cleanId };
    },
    resolveActionReview: (actionId, resolutionSpec = {}) => {
      const access = getAccess();
      if (rollback || !access || listOnly(access)) return denied();
      const cleanId = String(actionId || '').trim();
      const scope = actionScopesById.get(cleanId);
      if (!scope || !sameAccess(scope, access.context)) return denied();
      const res = resolveNeedsReview(actionLedger, { ...resolutionSpec, actionId: cleanId });
      if (res.ok) {
        actionLedger = res.state;
        syncDurableActionLedger(hostDeps, access.context.chatId || 'default', widgetId);
        notifyActionLedgerChanged('review', widgetId, access.context.chatId || 'default');
        try {
          hostDeps.onWidgetStateChanged?.(widgetId);
        } catch (err) {
          console.warn('[MysticEye]', err);
        }
      }
      return { ok: res.ok, action: res.action || null, receipt: res.receipt || null, reason: res.reason };
    },
    clearPendingActions: (actionIds = null) => {
      const access = getAccess();
      if (!access) return;
      const filterIds =
        typeof actionIds === 'string'
          ? [actionIds]
          : Array.isArray(actionIds)
            ? actionIds
            : null;
      removeScopedPending(widget, access, filterIds);
      try {
        hostDeps.onWidgetStateChanged?.(widgetId);
      } catch (err) {
        console.warn('[MysticEye]', err);
      }
    },
    enqueueAction: async (record, opts = {}) => {
      const access = getAccess();
      if (rollback || !canQueue(widget, access, record)) return denied();
      const chatId = access.context.chatId || 'default';
      const rawRecord = record && typeof record === 'object' ? clonePlain(record) : { text: String(record || '') };
      const explicitTarget = String(
        rawRecord.targetRef || rawRecord.targetKey || rawRecord.targetName || rawRecord.targetCharName || ''
      ).trim();
      const burstKey =
        typeof opts?.intentKey === 'string' && opts.intentKey.trim()
          ? `${chatId}::${widgetId}::${opts.intentKey.trim()}`
          : canonicalIntentKey({
              chatId,
              widgetId,
              targetRef: explicitTarget,
              feature: rawRecord.feature || '',
              kind: rawRecord.kind || '',
              sourceIds: rawRecord.sourceIds || [],
              input: rawRecord,
            });

      const activeBurst = inFlightIntentLocks.get(burstKey);
      if (activeBurst && opts?.allowDuplicateIntent !== true) {
        if (activeBurst.promise) {
          const settled = await activeBurst.promise;
          return { ...clonePlain(settled), deduped: true };
        }
        return { ...clonePlain(activeBurst.result), deduped: true };
      }

      const enq = enqueueLedgerAction(actionLedger, {
        chatId,
        widgetId,
        messageId: access.context.floor || 'latest',
        swipeId: access.context.swipe || '0',
        side: access.context.side || 'user',
        targetRef: access.context.targetRef || '',
        targetName: access.context.target || '',
        feature: rawRecord.feature || '',
        sourceIds: [...access.main, ...(Array.isArray(rawRecord.sourceIds) ? rawRecord.sourceIds : [])],
        kind: rawRecord.kind || '',
        input: rawRecord.input !== undefined ? rawRecord.input : rawRecord,
        intentKey: burstKey,
        record: rawRecord,
      });
      if (!enq.ok) {
        // F09: Roll back optimistic W02 chat message + refund snapshot when queue is already full (20 items)
        if (
          enq.overflow &&
          widgetId === 'xiuzhen-chat-group' &&
          lastPreOverflowState &&
          Date.now() - lastPreOverflowState.ts <= 1500 &&
          typeof hostDeps.setWidgetState === 'function'
        ) {
          const rollbackSnap = lastPreOverflowState.state;
          lastPreOverflowState = null;
          suppressSuccessUntilMs = Date.now() + 250;
          try {
            hostDeps.setWidgetState(widgetId, () => clonePlain(rollbackSnap));
            hostDeps.onWidgetStateChanged?.(widgetId);
          } catch (err) {
            console.warn('[MysticEye]', err);
          }
          safeNotify('warning', enq.reason || '待办已满，请先处理已有操作');
        }
        return {
          ok: false,
          overflow: Boolean(enq.overflow),
          limit: enq.limit,
          count: enq.count,
          reason: enq.reason || '待办已满，请先处理已有操作',
        };
      }
      lastPreOverflowState = null;
      actionLedger = enq.state;
      const actionId = enq.action.actionId;
      actionScopesById.set(actionId, {
        ...accessToken(access.context),
        floor: access.context.floor,
        presence: !!access.context.target && requiresScene(access, rawRecord),
        permission: access.context.permission,
        ids: [...access.main, ...(Array.isArray(rawRecord.sourceIds) ? rawRecord.sourceIds : [])],
      });

      const queued = projectPendingRecord(enq.action);
      const baseResult = { ok: true, queued, immediate: Boolean(opts?.immediate) };
      const burstToken = Symbol('intent-burst');
      const burstEntry = { token: burstToken, promise: null, result: baseResult };
      inFlightIntentLocks.set(burstKey, burstEntry);
      queueMicrotask(() => {
        if (inFlightIntentLocks.get(burstKey)?.token === burstToken) {
          inFlightIntentLocks.delete(burstKey);
        }
      });

      notifyActionLedgerChanged('enqueue', widgetId, chatId);
      try {
        hostDeps.onWidgetStateChanged?.(widgetId);
      } catch (err) {
        console.warn('[MysticEye]', err);
      }

      if (opts?.immediate) {
        const runImmediate = async () => {
          if (typeof hostDeps.triggerImmediateAction === 'function') {
            // F08: Atomically claim immediate channel before transport so main-chat / extra-api cannot double-select
            const immAtt = beginAttempt(actionLedger, {
              chatId,
              widgetId,
              actionIds: [actionId],
              channel: 'immediate',
              originFloor: access.context.floor || 'latest',
              expectedReplyFloor: access.context.floor || 'latest',
            });
            const reqIdForImm = immAtt.ok ? immAtt.attempt.requestId : '';
            if (immAtt.ok) {
              actionLedger = immAtt.state;
              syncDurableActionLedger(hostDeps, chatId, widgetId);
              notifyActionLedgerChanged('sending', widgetId, chatId);
            }
            const wireRecord = {
              ...clonePlain(queued),
              ...(reqIdForImm ? { requestId: reqIdForImm } : {}),
            };
            try {
              const triggerRes = await hostDeps.triggerImmediateAction(widgetId, wireRecord);
              if (triggerRes && triggerRes.ok === false) {
                const errMsg = String(triggerRes.error || triggerRes.reason || '即时推演请求失败');
                if (reqIdForImm) {
                  const failed = failAttempt(actionLedger, reqIdForImm, { reason: errMsg });
                  if (failed.ok) {
                    actionLedger = failed.state;
                    syncDurableActionLedger(hostDeps, chatId, widgetId);
                    notifyActionLedgerChanged('retryable', widgetId, chatId);
                  }
                }
                if (!triggerRes.notified) {
                  safeNotify('error', `即时推演失败：${errMsg}`);
                }
                return {
                  ok: false,
                  queued,
                  immediate: true,
                  triggerRes,
                  error: errMsg,
                };
              }
              return { ok: true, queued, immediate: true, triggerRes };
            } catch (err) {
              const errMsg = err?.message || '未知异常';
              if (reqIdForImm) {
                const failed = failAttempt(actionLedger, reqIdForImm, { reason: errMsg });
                if (failed.ok) {
                  actionLedger = failed.state;
                  syncDurableActionLedger(hostDeps, chatId, widgetId);
                  notifyActionLedgerChanged('retryable', widgetId, chatId);
                }
              }
              safeNotify('error', `即时触发推演失败：${errMsg}`);
              return { ok: false, queued, immediate: true, error: errMsg };
            }
          }
          safeNotify('info', `已入队「${widget?.title || widgetId}」即时操作（当前宿主未挂载自动发送）`);
          return baseResult;
        };
        burstEntry.promise = runImmediate();
        try {
          return await burstEntry.promise;
        } finally {
          if (inFlightIntentLocks.get(burstKey)?.token === burstToken) {
            inFlightIntentLocks.delete(burstKey);
          }
        }
      }
      return baseResult;
    },
    openSubModal: (opts) => {
      if (!liveUi()) return;
      if (typeof hostDeps.openSubModal === 'function') {
        hostDeps.openSubModal({ ...(opts || {}), widgetId });
      } else {
        safeNotify('warning', '当前宿主未挂载 Shadow DOM 子弹窗容器');
      }
    },
    closeSubModal: (closeOpts) => {
      if (!liveUi()) return;
      hostDeps.closeSubModal?.(closeOpts);
    },
    navigateToPeer: (opts) => {
      if (!liveUi()) return;
      if (typeof hostDeps.navigateToPeer === 'function') {
        hostDeps.navigateToPeer(opts || {});
      } else {
        safeNotify('warning', '当前宿主未挂载跨栏跳转控制器');
      }
    },
    resolvePortrait: (name, opts = {}) => {
      if (liveUi() && typeof hostDeps.resolvePortrait === 'function') {
        return hostDeps.resolvePortrait(name, opts);
      }
      return {
        url: '',
        fallbackUrl: '',
        sourceType: 'fallback',
        sourceLabel: '国风灵印兜底',
      };
    },
    evictDeadPortrait: (failedUrl, name, lingxiForm = '') => {
      if (liveUi() && typeof hostDeps.evictDeadPortrait === 'function') {
        try {
          return hostDeps.evictDeadPortrait(failedUrl, name, lingxiForm);
        } catch (err) {
          console.warn(`[L2Widget:${widgetId}] evictDeadPortrait failed:`, err);
        }
      }
      return null;
    },
    openPortraitLightbox: (payload = {}) => {
      if (!liveUi()) return;
      if (typeof hostDeps.openPortraitLightbox === 'function') {
        hostDeps.openPortraitLightbox(payload || {});
      } else {
        safeNotify('warning', '当前宿主未挂载立绘灯箱');
      }
    },
    getFateState: () => {
      if (!getAccess()) return null;
      if (typeof hostDeps.getFateState === 'function') {
        try {
          const st = hostDeps.getFateState();
          return st && typeof st === 'object' ? clonePlain(st) : null;
        } catch (err) {
          console.warn(`[L2Widget:${widgetId}] getFateState failed:`, err);
          return null;
        }
      }
      return null;
    },
    openFateWorkbench: (tabKey = 'draw') => {
      if (!liveUi()) return;
      if (typeof hostDeps.openFateWorkbench === 'function') {
        hostDeps.openFateWorkbench(tabKey);
      } else {
        safeNotify('warning', '当前宿主未挂载天命造化台弹窗');
      }
    },
    resolveCanonicalFortune: (rawName) => resolveCanonicalFortuneForBridge(rawName),
    lookupFortuneUiEntry: (fortuneName) => lookupFortuneUiEntryForBridge(fortuneName),
    extractFortuneEnhanceLevel: (fortuneName, qItem, statData) =>
      extractFortuneEnhanceLevelForBridge(
        fortuneName,
        qItem,
        statData ?? (typeof hostDeps.getStatData === 'function' ? hostDeps.getStatData() : null)
      ),
    abortExtraApiRequest: (reason) => liveUi() && hostDeps.abortExtraApiRequest?.(reason),
    notify: safeNotify,
  };
  return bindBridgeAccess(bridge, getAccess);
}

/**
 * Builds a complete read-only headless `bridge` safe to invoke BEFORE a widget has ever mounted
 * (e.g. minimized HUD floor prompt injection, Extra API background parsing, or live payload preview).
 * Exposes `getStatData`, `getWidgetState`, `getUiSettings`, `getPendingActions`, `resolvePortrait`,
 * `resolveCanonicalFortune`, `lookupFortuneUiEntry`, `extractFortuneEnhanceLevel`, `isMobile`,
 * and isolated `notify`; blocks mutations to guarantee pure side-effect-free compilation.
 * @param {any} widget
 * @param {any} [hostDeps]
 */
export function createHeadlessL2WidgetBridge(widget, hostDeps = {}) {
  const base = createL2WidgetBridge(widget, {
    ...(hostDeps || {}),
    notify: () => {}, // suppress toast spam during silent compilation/preview
  });
  return {
    widgetId: base.widgetId,
    side: base.side,
    targetCharName: base.targetCharName,
    get isMobile() {
      return base.isMobile;
    },
    isHeadless: true,
    getActiveSubFortunes: base.getActiveSubFortunes,
    getOutputMode: base.getOutputMode,
    getStatData: base.getStatData,
    getWidgetState: base.getWidgetState,
    getUiSettings: base.getUiSettings,
    getDraft: base.getDraft,
    getActionLedger: base.getActionLedger,
    getPendingActions: base.getPendingActions,
    resolvePortrait: base.resolvePortrait,
    evictDeadPortrait: () => null,
    openPortraitLightbox: () => {},
    getFateState: base.getFateState,
    openFateWorkbench: () => {},
    resolveCanonicalFortune: base.resolveCanonicalFortune,
    lookupFortuneUiEntry: base.lookupFortuneUiEntry,
    extractFortuneEnhanceLevel: base.extractFortuneEnhanceLevel,
    mutateStatData: async () => ({ ok: false, readonly: true, reason: '无头提示词编译态仅支持只读访问' }),
    grantRewards: async (_batchSpec, _opts) => ({ ok: false, readonly: true, reason: '无头提示词编译态仅支持只读访问' }),
    grantFortune: async (_fortuneInput, _opts) => ({ ok: false, readonly: true, reason: '无头提示词编译态仅支持只读访问' }),
    grantItem: async (_itemInput, _opts) => ({ ok: false, readonly: true, reason: '无头提示词编译态仅支持只读访问' }),
    setWidgetState: () => base.getWidgetState(),
    commitWidgetState: async () => ({ ok: false, readonly: true, reason: '无头提示词编译态仅支持只读访问' }),
    settleAction: async () => ({ ok: false, readonly: true, reason: '无头提示词编译态仅支持只读访问' }),
    setUiSettings: () => base.getUiSettings(),
    setDraft: () => ({ ok: false, readonly: true, reason: '无头提示词编译态仅支持只读访问' }),
    discardDraft: () => ({ ok: false, readonly: true, reason: '无头提示词编译态仅支持只读访问' }),
    cancelAction: () => ({ ok: false, readonly: true, reason: '无头提示词编译态仅支持只读访问' }),
    retryAction: async () => ({ ok: false, readonly: true, reason: '无头提示词编译态仅支持只读访问' }),
    resolveActionReview: () => ({ ok: false, readonly: true, reason: '无头提示词编译态仅支持只读访问' }),
    clearPendingActions: () => {},
    enqueueAction: async () => ({ ok: false, readonly: true }),
    openSubModal: () => {},
    closeSubModal: () => {},
    navigateToPeer: () => {},
    abortExtraApiRequest: (_reason) => ({ ok: false, aborted: false, readonly: true }),
    notify: () => {},
  };
}

/**
 * Checks whether a DOM node is an interactive form/editable control whose keyboard
 * input and live focus must be protected from SillyTavern global hotkeys & passive redraws.
 * @param {any} el
 * @returns {boolean}
 */
export function isWidgetFormControlElement(el) {
  if (!el || typeof el !== 'object') return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable === true) return true;
  if (typeof el.getAttribute === 'function') {
    const ce = el.getAttribute('contenteditable');
    if (ce !== null && ce !== undefined) {
      const low = String(ce).trim().toLowerCase();
      if (low === '' || low === 'true' || low === 'plaintext-only') return true;
    }
  }
  return false;
}

/**
 * Detects whether `shadowRoot.activeElement` (descending nested shadow roots if any)
 * currently resides on an interactive form control inside `containerEl` (or anywhere in `shadowRoot` when `containerEl` is omitted).
 * @param {ShadowRoot | Document | any} shadowRoot
 * @param {HTMLElement | null} [containerEl]
 * @returns {boolean}
 */
export function detectWidgetActiveInput(shadowRoot, containerEl = null) {
  if (!shadowRoot || typeof shadowRoot !== 'object') return false;
  let active = shadowRoot.activeElement || null;
  let guard = 0;
  while (active && active.shadowRoot && active.shadowRoot.activeElement && guard < 4) {
    active = active.shadowRoot.activeElement;
    guard += 1;
  }
  if (!active || !isWidgetFormControlElement(active)) return false;
  if (!containerEl) return true;
  if (containerEl === active) return true;
  try {
    return typeof containerEl.contains === 'function' ? containerEl.contains(active) : false;
  } catch {
    return false;
  }
}

/**
 * Builds the optional `<MysticEyeData>` single-channel prompt addon for active unlocked L2Widgets
 * and any queued `pendingActionBuffers` (used directly by lightweight callers & backward-compatible tests).
 *
 * ZERO-INJECTION GUARANTEE:
 *   Returns `""` when no unlocked widget emits a prompt hint AND no widget has pending actions!
 *
 * @param {{ statData?: any, hostDeps?: any, debugForceUnlock?: boolean, onlyPending?: boolean, targetWidgetId?: string }} [params]
 */
export function buildActiveL2WidgetsPromptAddon(params = {}) {
  const {
    statData,
    hostDeps = {},
    debugForceUnlock = false,
    onlyPending = false,
    targetWidgetId = '',
  } = params || {};
  const allWidgets = listL2Widgets({ side: 'all' });
  if (allWidgets.length === 0) return '';

  const cleanTargetId = String(targetWidgetId || '').trim();
  const hintBlocks = [];
  for (const w of allWidgets) {
    if (w.enabled === false) continue;
    const { allowed, pending: rawPending, sendablePending, deps, access } = resolveDispatchAccess(w, statData, params);
    const pending = Array.isArray(sendablePending) ? sendablePending : rawPending;
    if (!allowed || listOnly(access)) continue;
    if (w.promptSpec?.tier === 'S0' || w.protocolTier === 'S0') continue;
    if (onlyPending && pending.length === 0 && (!cleanTargetId || w.id !== cleanTargetId)) {
      continue;
    }
    if (cleanTargetId && onlyPending && w.id !== cleanTargetId && pending.length === 0) {
      continue;
    }
    const bridge = createHeadlessL2WidgetBridge(w, deps);
    let hintText = '';

    // Strict priority: if promptSpec is declared, NEVER duplicate legacy buildPromptHint
    if (w.promptSpec && typeof w.promptSpec === 'object') {
      const defCfg = buildDefaultWidgetPromptConfig(w);
      const isDefaultIdleFiltered = w.id === 'daoqu-yudie' || w.id === 'feiyin-lingqi';
      const hasChange =
        pending.length > 0 ||
        (typeof w.promptSpec.hasRelevantChange === 'function' && Boolean(w.promptSpec.hasRelevantChange(bridge)));
      if ((defCfg.triggerMode === 'on_demand' || isDefaultIdleFiltered) && !hasChange && (!cleanTargetId || w.id !== cleanTargetId)) {
        continue;
      }
      let ctxStr = '';
      if (typeof w.promptSpec.buildContext === 'function') {
        try {
          ctxStr = String(w.promptSpec.buildContext(bridge) || '').trim();
        } catch {
          ctxStr = '';
        }
      }
      const pendingStr = formatWidgetPendingActions(pending);
      let legacyStr = '';
      if (defCfg.content.includes('{{widget_legacy_hint}}') && typeof w.sidecarSpec?.buildPromptHint === 'function') {
        try {
          legacyStr = String(w.sidecarSpec.buildPromptHint(bridge) || '').trim();
        } catch {
          legacyStr = '';
        }
      }
      hintText = defCfg.content
        .replace(/\{\{widget_id\}\}/g, w.id)
        .replace(/\{\{widget_title\}\}/g, w.title)
        .replace(/\{\{widget_pending\}\}/g, pendingStr || '（当前无待结算动作）')
        .replace(/\{\{widget_context\}\}/g, ctxStr)
        .replace(/\{\{widget_schema\}\}/g, defCfg.schemaHint || '')
        .replace(/\{\{widget_legacy_hint\}\}/g, legacyStr)
        .trim();
    } else if (typeof w.sidecarSpec?.buildPromptHint === 'function') {
      try {
        hintText = String(w.sidecarSpec.buildPromptHint(bridge) || '').trim();
      } catch (err) {
        if (typeof hostDeps?.notify === 'function') {
          hostDeps.notify('warning', `组件「${w.title}」生成天机律令失败：${err?.message || '异常'}`);
        }
      }
    }

    if (!hintText && pending.length === 0) continue;

    const lines = [`- [${w.id}] ${w.title}（回传键 l2Widgets["${w.id}"]）：`];
    if (hintText) lines.push(`  规则：${hintText}`);
    if (pending.length > 0) {
      const compactPending = formatWidgetPendingActions(pending);
      if (!hintText.includes(compactPending)) {
        lines.push(`  待结算动作缓冲：${compactPending}`);
      }
    }
    hintBlocks.push(lines.join('\n'));
  }

  if (hintBlocks.length === 0) return '';

  return [
    '【魔眼二级扩展组件单通道协议（l2Widgets）】',
    '若本轮剧情涉及以下已激活子系统或待结算动作，请在 `</UpdateVariable>` 闭合之后的同一个 `<MysticEyeData>{...}</MysticEyeData>` JSON 根对象下追加 `"l2Widgets": { "<组件id>": { ... } }` 字段回传结算数据（严禁将 `l2Widgets`、`daoqu-yudie`（道躯玉牒）或 `在场` 写入 `<UpdateVariable>` / `<json_patch>` 的 JSON Patch 数组中，也严禁将组件 ID 写入 `"在场"` 人物表或用顶层数组 `[...]` 包裹）：',
    ...hintBlocks,
  ].join('\n');
}

/**
 * Idempotently dispatches `sidecarSpec.onIngestSidecar(payload, meta, bridge)` keyed by
 * `(chatId, messageId, swipeId, widgetId)` (or `...::requestId` for immediate/manual runs)
 * so repeated passive refreshes never double-ingest while multiple immediate actions on the
 * same floor each settle cleanly.
 *
 * When `isReprocess` is `true` (triggered by "重新处理本层变量"):
 *  - Overwrite-style widgets are allowed to re-ingest with `meta.isReprocess = true` so their
 *    state stays aligned with the reprocessed floor.
 *  - Append-only widgets (such as `xiuzhen-chat-group` or `sidecarSpec.appendOnly === true`)
 *    whose `(chatId, messageId, swipeId)` was already ingested with the same payload fingerprint
 *    are blocked at the registry layer so re-processing NEVER duplicates chat bubbles or red packets.
 *
 * @param {{ parsedSidecar?: any, meta?: any, statData?: any, hostDeps?: any, debugForceUnlock?: boolean, isReprocess?: boolean }} [params]
 */
export function dispatchL2WidgetsSidecarIngest(params = {}) {
  const {
    parsedSidecar,
    meta = {},
    statData,
    hostDeps = {},
    debugForceUnlock = false,
  } = params || {};
  if (!parsedSidecar || typeof parsedSidecar !== 'object') {
    return { dispatchedIds: [], skippedDuplicateIds: [], pendingAsyncIds: [], rejectedIds: [] };
  }
  const isReprocess = Boolean(params?.isReprocess || meta?.isReprocess);
  const chatId = String(meta.chatId ?? 'default');
  const messageId = meta.messageId !== undefined && meta.messageId !== null ? String(meta.messageId) : 'latest';
  const swipeId = meta.swipeId !== undefined && meta.swipeId !== null ? String(meta.swipeId) : '0';
  const reqId =
    meta.requestId !== undefined && meta.requestId !== null && String(meta.requestId).trim()
      ? String(meta.requestId).trim()
      : '';

  const dispatchedIds = [];
  const skippedDuplicateIds = [];
  const pendingAsyncIds = [];
  const rejectedIds = [];

  // F04 (C5-04-history): Browsing an existing historic swipe MUST NOT mutate widget business state or consume queues.
  if (meta.source === 'message-swiped') {
    return { dispatchedIds, skippedDuplicateIds, pendingAsyncIds, rejectedIds };
  }

  for (const w of listL2Widgets({ side: 'all' })) {
    if (w.enabled === false) continue;
    if (typeof w.sidecarSpec?.onIngestSidecar !== 'function') continue;
    if (meta.widgetId && meta.widgetId !== w.id) continue;

    // Strict bag priority (l2Widgets > userSystems > ext_panels); invalid higher bag NEVER falls back
    const picked = selectWidgetReplyPayload(parsedSidecar, w.id);
    if (!picked.found) continue;
    if (!picked.valid) {
      rejectedIds.push(w.id);
      warnOnce(`组件回包格式非法已拦截（${w.id}）`);
      continue;
    }

    const { allowed, pending, deps, access } = resolveDispatchAccess(w, statData, params);
    if (!allowed || listOnly(access)) continue;

    // Reject stale attempt if reqId belongs to a non-active attempt of this widget
    const attemptForReq = reqId ? getAttemptById(actionLedger, reqId) : null;
    const reqTargetsThisWidget = Boolean(attemptForReq && attemptForReq.widgetId === w.id);
    if (reqTargetsThisWidget && attemptForReq.status !== 'sending') {
      rejectedIds.push(w.id);
      continue;
    }

    let effectivePayload = picked.payload;
    let replyIds = null;
    let v2Accepted = null;
    let v2AttemptId = '';

    if (picked.isV2) {
      // F02: Require a live in-flight sending attempt matching reqId before invoking callback or settling!
      // NEVER accept unsent queued actions, missing requestId, or unknown requestId!
      const activeRaw = listRawWidgetActions(w.id, chatId);
      let matchedAttempt = null;
      if (reqTargetsThisWidget && attemptForReq.status === 'sending') {
        matchedAttempt = attemptForReq;
      } else if (reqId && reqId.startsWith('act_')) {
        const byAction = activeRaw.find((act) => act.actionId === reqId && act.status === ACTION_STATUSES.SENDING && act.activeRequestId);
        if (byAction) {
          const att = getAttemptById(actionLedger, byAction.activeRequestId);
          if (att && att.status === 'sending' && att.widgetId === w.id) matchedAttempt = att;
        }
      }
      if (!matchedAttempt) {
        rejectedIds.push(w.id);
        continue;
      }
      v2AttemptId = matchedAttempt.requestId;
      const attemptActionSet = new Set(matchedAttempt.actionIds || []);
      const expectedMap = new Map();
      for (const act of activeRaw) {
        if (act.status !== ACTION_STATUSES.SENDING) continue;
        if (act.activeRequestId !== v2AttemptId || !attemptActionSet.has(act.actionId)) continue;
        expectedMap.set(act.actionId, {
          actionId: act.actionId,
          kind: act.kind,
          targetRef: act.targetRef,
          activeRequestId: act.activeRequestId,
          allowedChoices: Array.isArray(act.record?.allowedChoices) ? act.record.allowedChoices : null,
        });
      }
      const v2Res = validateV2ReplyEnvelope(picked.payload, {
        expectedActions: expectedMap,
        currentTargetRef: access.context.targetRef || '',
        requestId: v2AttemptId,
      });
      if (!v2Res.ok) {
        rejectedIds.push(w.id);
        continue;
      }
      // Business-level receipt dedupe: drop any actionId already settled
      const freshAccepted = v2Res.accepted.filter((item) => !getReceiptByActionId(actionLedger, item.actionId));
      if (!freshAccepted.length) {
        if (v2Res.accepted.length > 0) skippedDuplicateIds.push(w.id);
        else rejectedIds.push(w.id);
        continue;
      }
      v2Accepted = freshAccepted;
      replyIds = freshAccepted.map((item) => item.actionId);
      effectivePayload = {
        v: 2,
        items: freshAccepted.map((item) => [item.actionId, item.kind, item.choiceId, item.summary]),
      };
    } else if (restrictedWidget(w.id)) {
      const applicable = pending.filter((item) => matchesActionTargets(access, effectivePayload, item));
      replyIds = matchingReplyIds(w, applicable, parsedSidecar, reqId, messageId, isReprocess);
      if (!replyIds.length) continue;
    } else {
      // F09: Match ONLY actions actually sent for this reply — NEVER sweep unsent queued items!
      replyIds = matchingReplyIds(w, pending, parsedSidecar, reqId, messageId, isReprocess);
    }

    const { side, targetRef } = access.context;
    const payloadFingerprint = stableSerializeSidecarPayload(effectivePayload);
    const idemKey = picked.isV2
      ? JSON.stringify([chatId, messageId, swipeId, w.id, side, targetRef, v2AttemptId || reqId || '', payloadFingerprint])
      : JSON.stringify([chatId, messageId, swipeId, w.id, side, targetRef, reqId || '']);
    const floorKey = JSON.stringify([chatId, messageId, swipeId, w.id, side, targetRef]);
    const prevFingerprint = ingestedSidecarPayloads.get(floorKey);
    const isAppendOnly = Boolean(
      APPEND_ONLY_SIDECAR_WIDGET_IDS.has(w.id) ||
        w.sidecarSpec?.appendOnly === true ||
        w.sidecarSpec?.dedupeOnReprocess === true
    );

    if (!isReprocess) {
      if (ingestedSidecarKeys.has(idemKey)) {
        skippedDuplicateIds.push(w.id);
        continue;
      }
    } else if (
      isAppendOnly &&
      (ingestedSidecarKeys.has(idemKey) ||
        (prevFingerprint !== undefined && prevFingerprint === payloadFingerprint))
    ) {
      skippedDuplicateIds.push(w.id);
      continue;
    }

    const rawBridge = createL2WidgetBridge(w, deps);
    // F09: Scoped clearPendingActions guard — legacy no-arg calls during ingest clear ONLY matched sent replyIds
    // and NEVER wipe unsent queued items!
    const bridge = {
      ...rawBridge,
      clearPendingActions: (explicitIds = null) => {
        if (explicitIds) {
          rawBridge.clearPendingActions(explicitIds);
          return;
        }
        if (Array.isArray(replyIds) && replyIds.length > 0) {
          rawBridge.clearPendingActions(replyIds);
        }
      },
    };

    try {
      const ingestMeta = isReprocess
        ? { chatId, messageId, swipeId, ...meta, sourceBag: picked.sourceBag, isReprocess: true }
        : { chatId, messageId, swipeId, ...meta, sourceBag: picked.sourceBag };
      const ingestResult = w.sidecarSpec.onIngestSidecar(
        clonePlain(effectivePayload),
        ingestMeta,
        bridge
      );

      // Never treat a returned Promise as synchronous business success; isolate rejection!
      if (typeof ingestResult?.then === 'function') {
        Promise.resolve(ingestResult).catch(() => {
          warnOnce(`组件异步回填异常已隔离（${w.id}）`);
        });
        pendingAsyncIds.push(w.id);
        continue;
      }

      // F02: If synchronous callback explicitly rejects (`ok === false`), keep action recoverable and NEVER mint a receipt!
      if (ingestResult && typeof ingestResult === 'object' && ingestResult.ok === false) {
        if (v2AttemptId) {
          const failed = failAttempt(actionLedger, v2AttemptId, {
            reason: String(ingestResult.reason || '回填回调拒绝写入'),
          });
          if (failed.ok) {
            actionLedger = failed.state;
            syncDurableActionLedger(deps, chatId, w.id);
            notifyActionLedgerChanged('retryable', w.id, chatId);
          }
        }
        rejectedIds.push(w.id);
        continue;
      }

      ingestedSidecarKeys.add(idemKey);
      if (ingestedSidecarKeys.size > 400) {
        const first = ingestedSidecarKeys.values().next().value;
        if (first) ingestedSidecarKeys.delete(first);
      }
      ingestedSidecarPayloads.set(floorKey, payloadFingerprint);
      if (ingestedSidecarPayloads.size > 400) {
        const firstFloor = ingestedSidecarPayloads.keys().next().value;
        if (firstFloor) ingestedSidecarPayloads.delete(firstFloor);
      }

      const shouldKeepPending = Boolean(
        ingestResult && typeof ingestResult === 'object' && ingestResult.keepPending === true
      );
      const consumedIds =
        Array.isArray(ingestResult?.consumedActionIds) && ingestResult.consumedActionIds.length > 0
          ? ingestResult.consumedActionIds
          : v2Accepted
            ? v2Accepted.map((a) => a.actionId)
            : replyIds;

      if (!shouldKeepPending && Array.isArray(consumedIds) && consumedIds.length > 0) {
        if (v2Accepted) {
          const verifiedEvidence =
            ingestResult &&
            typeof ingestResult === 'object' &&
            ingestResult.readbackEvidence &&
            ingestResult.readbackEvidence.verified === true
              ? ingestResult.readbackEvidence
              : null;

          for (const item of v2Accepted) {
            if (!consumedIds.includes(item.actionId)) continue;
            const liveAct = getActionById(actionLedger, item.actionId);
            if (!liveAct || liveAct.status !== ACTION_STATUSES.SENDING) continue;
            const effReqId = liveAct.activeRequestId;
            if (!effReqId || effReqId !== v2AttemptId) continue;

            if (verifiedEvidence) {
              // F02 & F03: Mint & persist a business receipt ONLY when verified write/readback evidence exists!
              const settling = markSettling(actionLedger, {
                chatId,
                widgetId: w.id,
                actionId: item.actionId,
                requestId: effReqId,
                payloadSummary: item.summary,
              });
              if (settling.ok) {
                actionLedger = settling.state;
                const done = confirmSettled(actionLedger, {
                  chatId,
                  widgetId: w.id,
                  actionId: item.actionId,
                  requestId: effReqId,
                  floor: messageId,
                  swipeId,
                  summary: item.summary,
                  readbackEvidence: verifiedEvidence,
                });
                if (done.ok) {
                  actionLedger = done.state;
                  syncDurableActionLedger(deps, chatId, w.id);
                  notifyActionLedgerChanged('settled', w.id, chatId);
                }
              }
            } else {
              // F02: Synchronous callback returned without write/readback evidence ->
              // clear delivered item from pending queue WITHOUT minting a false business receipt.
              removeScopedPending(w, access, [item.actionId]);
              syncDurableActionLedger(deps, chatId, w.id);
              notifyActionLedgerChanged('acknowledged', w.id, chatId);
            }
          }
        } else {
          removeScopedPending(w, access, consumedIds);
          syncDurableActionLedger(deps, chatId, w.id);
          notifyActionLedgerChanged('cleared', w.id, chatId);
        }
      }
      dispatchedIds.push(w.id);
    } catch (err) {
      bridge.notify('error', `组件「${w.title}」回填天机洞察异常：${err?.message || '未知错误'}`);
    }
  }

  // F08 (C3-02-missing): If a real assistant reply arrived on or past an expected main-chat reply floor
  // with NO matching payload for a sending widget, mark that attempt retryable instead of staying stuck in sending.
  const arrivedFloorNum = Number(messageId);
  if (
    !isReprocess &&
    Number.isInteger(arrivedFloorNum) &&
    (meta.source === 'message-received' || meta.source === 'extra-api-reply')
  ) {
    const dispatchedSet = new Set(dispatchedIds);
    for (const att of Object.values(actionLedger.attemptsById || {})) {
      if (!att || att.status !== 'sending') continue;
      if (att.chatId !== chatId || att.channel !== 'main-chat') continue;
      if (dispatchedSet.has(att.widgetId)) continue;
      const expFloor = Number(att.expectedReplyFloor);
      if (Number.isInteger(expFloor) && arrivedFloorNum >= expFloor) {
        const failed = failAttempt(actionLedger, att.requestId, {
          reason: '预期楼层未收到对应组件回包，已转为可重试',
        });
        if (failed.ok) {
          actionLedger = failed.state;
          syncDurableActionLedger(null, chatId, att.widgetId);
          notifyActionLedgerChanged('retryable', att.widgetId, chatId);
        }
      }
    }
  }

  return { dispatchedIds, skippedDuplicateIds, pendingAsyncIds, rejectedIds };
}

/**
 * Triggers `sidecarSpec.onRollbackFloor(meta, bridge)` on MESSAGE_SWIPED / MESSAGE_DELETED
 * and invalidates matching idempotency keys & payload fingerprints so re-rolled floors can be cleanly re-ingested.
 * @param {{ meta?: any, statData?: any, hostDeps?: any, debugForceUnlock?: boolean }} [params]
 */
export function dispatchL2WidgetsRollbackFloor(params = {}) {
  const {
    meta = {},
    statData,
    hostDeps = {},
    debugForceUnlock = false,
  } = params || {};
  const chatId = String(meta.chatId ?? 'default');
  const liveStat = hostDeps.getStatData?.() ?? statData;
  if (!matchesChat(statData, { chatId: meta.chatId }) || !matchesChat(liveStat, { chatId: meta.chatId })) {
    return { notifiedIds: [] };
  }
  const targetMsgNum = Number(meta.messageId);
  const hasNum = Number.isFinite(targetMsgNum);

  const matchesRollbackFloor = (rawKey) => {
    let keyChatId = '';
    let keyMsgRaw = '';
    try {
      const parsedKey = JSON.parse(rawKey);
      if (Array.isArray(parsedKey)) {
        keyChatId = String(parsedKey[0] ?? '');
        keyMsgRaw = String(parsedKey[1] ?? '');
      }
    } catch (err) {
      console.warn('[L2WidgetRegistry] Legacy rollback key fallback:', err);
      const parts = String(rawKey).split('::');
      keyChatId = parts[0] || '';
      keyMsgRaw = parts[1] || '';
    }
    if (keyChatId !== chatId) return false;
    const keyMsgNum = Number(keyMsgRaw);
    return !hasNum || !Number.isFinite(keyMsgNum) || keyMsgNum >= targetMsgNum;
  };

  for (const key of Array.from(ingestedSidecarKeys)) {
    if (matchesRollbackFloor(key)) {
      ingestedSidecarKeys.delete(key);
    }
  }
  for (const key of Array.from(ingestedSidecarPayloads.keys())) {
    if (matchesRollbackFloor(key)) {
      ingestedSidecarPayloads.delete(key);
    }
  }

  // Invalidate in-flight attempts & pending actions on rolled-back floors/branches before callbacks
  const invRes = invalidateLedgerActions(
    actionLedger,
    (item) => {
      if (item.chatId !== chatId) return false;
      const itemFloor = Number(item.messageId);
      if (!hasNum) return true;
      return !Number.isFinite(itemFloor) || itemFloor >= targetMsgNum;
    },
    String(meta.reason || 'floor-rollback')
  );
  actionLedger = invRes.state;
  if (hasNum) {
    const prunedReceipts = pruneReceiptsFromFloor(actionLedger, {
      chatId,
      targetFloor: targetMsgNum,
    });
    actionLedger = prunedReceipts.state;
  }
  notifyActionLedgerChanged('rollback', '', chatId);

  const notifiedIds = [];
  for (const w of listL2Widgets({ side: 'all' })) {
    if (!matchesChat(statData, { chatId: meta.chatId })) continue;
    if (typeof w.sidecarSpec?.onRollbackFloor !== 'function') continue;
    const rollback = { active: true };
    const bridge = createL2WidgetBridge(w, { ...hostDeps, [rollbackKey]: rollback });
    try {
      w.sidecarSpec.onRollbackFloor({ chatId, ...meta }, bridge);
      notifiedIds.push(w.id);
    } catch (err) {
      bridge.notify('warning', '组件楼层回滚未完成');
    } finally {
      rollback.active = false;
    }
  }
  snapshotAccess(sourceStat(liveStat))?.invalidate?.();
  return { notifiedIds };
}

/**
 * Collects sandbox-fallback virtual characters from unlocked L2 widgets implementing `getVirtualCharacters(bridge)`.
 * Strictly deduplicates against all names already present in `statData.人物`, `statData.道侣`, and `statData.灵宠`
 * so real MVU roster entries NEVER produce duplicate cards.
 *
 * @param {{ statData?: any, hostDeps?: any, debugForceUnlock?: boolean }} [params]
 * @returns {Array<Record<string, any>>}
 */
export function collectL2VirtualCharacters(params = {}) {
  const { statData, hostDeps = {}, debugForceUnlock = false } = params || {};
  const existingNames = new Set();
  for (const branchKey of ['道侣', '灵宠', '人物']) {
    const rec = safeVal(statData?.[branchKey]);
    if (!rec || typeof rec !== 'object') continue;
    for (const key of Object.keys(rec)) {
      const clean = String(key || '').trim();
      if (clean && !clean.startsWith('$') && rec[key]) {
        existingNames.add(clean);
      }
    }
  }

  const out = [];
  for (const w of listL2Widgets({ side: 'all' })) {
    if (w.enabled === false) continue;
    if (typeof w.getVirtualCharacters !== 'function') continue;
    const { allowed, deps } = resolveDispatchAccess(w, statData, { ...params, side: 'user' });
    if (!allowed) continue;
    const bridge = createHeadlessL2WidgetBridge(w, deps);
    try {
      const list = w.getVirtualCharacters(bridge);
      if (!Array.isArray(list)) continue;
      for (const rawChar of list) {
        if (!rawChar || typeof rawChar !== 'object') continue;
        const name = String(rawChar.name || '').trim();
        if (!name || existingNames.has(name)) continue;
        existingNames.add(name);
        out.push({ ...clonePlain(rawChar), _virtualWidgetId: w.id });
      }
    } catch (err) {
      console.warn(`[DaoyuanMysticEye][L2WidgetRegistry] getVirtualCharacters(${w.id}) failed:`, err);
    }
  }
  return out;
}

/**
 * Collects compact main-chat transient context snippets from unlocked L2 widgets implementing `buildMainChatContext(bridge)`.
 * Skips empty strings `""` and clamps each non-empty string strictly to its per-widget or global budget (`<= 320` chars).
 *
 * @param {{ statData?: any, hostDeps?: any, debugForceUnlock?: boolean, maxChars?: number }} [params]
 * @returns {Array<{ widgetId: string, title: string, content: string }>}
 */
export function collectL2MainChatContexts(params = {}) {
  const { statData, hostDeps = {}, debugForceUnlock = false, maxChars = 260 } = params || {};
  const defaultLimit = Math.max(1, Math.min(320, Math.floor(Number(maxChars) || 260)));
  const out = [];
  for (const w of listL2Widgets({ side: 'all' })) {
    if (w.enabled === false) continue;
    if (typeof w.buildMainChatContext !== 'function') continue;
    const { allowed, access, deps } = resolveDispatchAccess(w, statData, params);
    if (!allowed || listOnly(access)) continue;
    const bridge = createHeadlessL2WidgetBridge(w, deps);
    try {
      const rawText = String(w.buildMainChatContext(bridge) || '').trim();
      if (!rawText) continue;
      const widgetLimit =
        Number.isFinite(Number(w.mainChatContextMaxChars)) && Number(w.mainChatContextMaxChars) > 0
          ? Math.min(320, Math.floor(Number(w.mainChatContextMaxChars)))
          : defaultLimit;
      const clamped = rawText.length > widgetLimit ? rawText.slice(0, widgetLimit) : rawText;
      out.push({
        widgetId: w.id,
        title: w.title,
        content: clamped,
      });
    } catch (err) {
      console.warn(`[DaoyuanMysticEye][L2WidgetRegistry] buildMainChatContext(${w.id}) failed:`, err);
    }
  }
  return out;
}

/**
 * Invokes `sidecarSpec.onReconcileStatData(meta, bridge)` across all unlocked L2 widgets
 * after MVU variable reprocess or external `VARIABLE_UPDATE_ENDED`.
 *
 * @param {{ meta?: any, statData?: any, hostDeps?: any, debugForceUnlock?: boolean }} [params]
 * @returns {Promise<{ reconciledIds: string[] }>}
 */
export async function dispatchL2WidgetsReconcileStatData(params = {}) {
  const { meta = {}, statData, hostDeps = {}, debugForceUnlock = false } = params || {};
  const reconciledIds = [];
  for (const w of listL2Widgets({ side: 'all' })) {
    if (w.enabled === false) continue;
    if (typeof w.sidecarSpec?.onReconcileStatData !== 'function') continue;
    const { allowed, access, deps } = resolveDispatchAccess(w, statData, params);
    if (!allowed || listOnly(access)) continue;
    const bridge = createL2WidgetBridge(w, deps);
    try {
      await w.sidecarSpec.onReconcileStatData(meta || {}, bridge);
      reconciledIds.push(w.id);
    } catch (err) {
      console.warn(`[DaoyuanMysticEye][L2WidgetRegistry] onReconcileStatData(${w.id}) failed:`, err);
    }
  }
  return { reconciledIds };
}
