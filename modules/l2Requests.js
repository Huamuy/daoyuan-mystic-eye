/**
 * Keep request identity outside the generated prompt, cached payload and save.
 * This is a transient validity check. It does not commit or replay actions.
 */
import { createFortuneSession, snapshotAccess } from './fortuneSession.js';
import { cacheableSidecar, sourceStat, visibleFateSummary, visibleSidecar } from './fortuneView.js';
import {
  bindExtraReply,
  filterDaoquReply,
  getL2Widget,
  invalidateFortuneActions,
  invalidateHostAdapterActions,
  isWidgetAttemptLive,
  listL2Widgets,
  resolveDispatchAccess,
  validateImmediateAttemptForHost,
  widgetRequestVersion,
} from './l2WidgetRegistry.js';
import { restrictedWidget } from './l2WidgetAccess.js';
import { isDaoqu } from './daoquScan.js';
import { listOnly, matchesActionTargets } from './l2ScopedState.js';
import { resolveHostFloorPosition, rollbackPersistedWidgetsInChat } from './l2FloorRollback.js';
import {
  bindStatDataToHost,
  destroyHostAdapterCapabilities,
  registerHostAdapterCapabilities,
  sessionKeyOf,
  setPendingImmediateRequest,
  suppressDebouncedMetadataSaveForCurrentTick,
} from './l2HostStoreCoordinator.js';
import { getReplyCommitSlot } from './l2ReplyCommitCoordinator.js';

const replyBags = ['l2Widgets', 'userSystems', 'ext_panels', 'latestFloorL2Widgets', 'latestFloorUserSystems'];

/** @type {WeakMap<object, { sessionId: string, chatId: string, floor: string, swipe: string, idleWidgets: Set<string> }>} */
const verifiedHostIdlePayloads = new WeakMap();

export function isVerifiedHostIdlePayload(parsed, widgetId, context = {}) {
  if (!parsed || typeof parsed !== 'object') return false;
  const token = verifiedHostIdlePayloads.get(parsed);
  if (!token) return false;
  if (context.sessionId && token.sessionId && token.sessionId !== String(context.sessionId)) return false;
  if (context.chatId && token.chatId && token.chatId !== String(context.chatId)) return false;
  if (context.floor !== undefined && token.floor && token.floor !== String(context.floor)) return false;
  if (context.swipe !== undefined && token.swipe && token.swipe !== String(context.swipe)) return false;
  return token.idleWidgets.has(String(widgetId || '').trim());
}

export function captureL2Request(start, widgetId = '', requestId = '', opts = {}) {
  const binding = snapshotAccess(sourceStat(start?.statData));
  const targetRevision = binding?.targetRevision;
  const chatId = String(binding?.chatId || 'default');
  const sessionId = sessionKeyOf(binding?.sessionId);
  const cleanWid = String(widgetId || '').trim();
  const cleanReqId = String(requestId || '').trim();
  const widgetAttemptMap = opts?.widgetAttemptMap instanceof Map ? new Map(opts.widgetAttemptMap) : null;

  const issued = new Map(
    listL2Widgets()
      .filter((w) => w.enabled !== false)
      .map((w) => [w.id, { widget: w, ...widgetRequestVersion(w, chatId, sessionId) }])
  );
  const liveWidget = (id) => {
    const original = issued.get(id);
    const widget = getL2Widget(id);
    if (!original || widget !== original.widget || widget.enabled === false) return false;
    const now = widgetRequestVersion(widget, chatId, sessionId);
    return original.lifetime === now.lifetime && original.actions === now.actions;
  };

  // This function handles the freshly parsed, private response object, never
  // a stat_data object or an earlier chat message.
  return (snap, parsed) => {
    const statData = snap?.statData;
    const now = snapshotAccess(sourceStat(statData));
    if (
      binding &&
      (!binding.valid() ||
        !now?.valid() ||
        !now.isDaoyuan ||
        binding.sessionId !== now.sessionId ||
        binding.revision !== now.revision ||
        targetRevision !== now.targetRevision ||
        binding.floor !== now.floor ||
        binding.swipe !== now.swipe)
    ) {
      return false;
    }
    if (Boolean(binding) !== Boolean(now) || start?.floorId !== snap?.floorId) return false;

    if (cleanWid) {
      if (!liveWidget(cleanWid)) return false;
      if (cleanReqId && !isWidgetAttemptLive(cleanWid, cleanReqId, chatId, sessionId)) {
        return false;
      }
    } else {
      for (const [id, original] of issued.entries()) {
        if (!original.actions) continue;
        const wNow = getL2Widget(id);
        if (wNow !== original.widget || wNow.enabled === false) return false;
        const nowVer = widgetRequestVersion(wNow, chatId, sessionId);
        if (nowVer.lifetime !== original.lifetime) return false;
      }
    }

    if (!parsed || !binding) return true;

    const idleWidgets = new Set();
    const scanBag = replyBags.find(bag => Object.hasOwn(parsed[bag] || {},'daoqu-yudie'));
    let keptAnyWidgetPayload = false;

    // Do not fan out a targeted response into a different widget or expose
    // unauthorized/expired fields to subscribers via an alternate legacy bag.
    for (const key of replyBags) {
      const bag = parsed[key];
      if (!bag || typeof bag !== 'object') continue;
      const authorized = [];
      for (const [id, value] of Object.entries(bag)) {
        if (cleanWid && id !== cleanWid) continue;
        const perWidgetReq = cleanWid ? cleanReqId : widgetAttemptMap?.get(id) || '';
        if (perWidgetReq) {
          if (!isWidgetAttemptLive(id, perWidgetReq, chatId, sessionId)) {
            continue;
          }
        } else {
          if (issued.has(id) && !liveWidget(id)) continue;
          const orig = issued.get(id);
          if (!orig?.actions) {
            idleWidgets.add(id);
          } else if (!cleanWid && !widgetAttemptMap) {
            // Untargeted call without explicit per-widget attempt: keep 1B compat only if liveWidget matches
          }
        }
        if (restrictedWidget(id)) {
          const { allowed, access, pending } = resolveDispatchAccess(getL2Widget(id), statData, {
            meta: { requestId: perWidgetReq || cleanReqId },
          });
          if (!liveWidget(id) || !allowed || listOnly(access)) continue;
          const widget = getL2Widget(id);
          if (isDaoqu(widget)) {
            if (key !== scanBag || !perWidgetReq) continue;
            const matched = filterDaoquReply(widget,access,pending,value);
            if (!matched) continue;
            if (perWidgetReq) suppressDebouncedMetadataSaveForCurrentTick();
            bindExtraReply(parsed,[matched.item]);
            authorized.push([id,matched.payload]);
            keptAnyWidgetPayload = true;
            continue;
          }
          const applicable = pending.filter((item) => matchesActionTargets(access, value, item));
          if (!applicable.length) continue;
          bindExtraReply(parsed, applicable);
        }
        authorized.push([id, value]);
        keptAnyWidgetPayload = true;
      }
      parsed[key] = Object.fromEntries(authorized);
    }

    if (idleWidgets.size > 0) {
      verifiedHostIdlePayloads.set(parsed, {
        sessionId: sessionKeyOf(now?.sessionId),
        chatId: String(now?.chatId || chatId),
        floor: String(now?.floor ?? ''),
        swipe: String(now?.swipe ?? '0'),
        idleWidgets,
      });
    }

    if (parsed.在场) parsed.在场 = visibleSidecar(statData, parsed).在场;
    if (cleanWid && restrictedWidget(cleanWid)) {
      return replyBags.some((key) => Object.hasOwn(parsed[key] || {}, cleanWid));
    }
    if (cleanWid && !keptAnyWidgetPayload && cleanReqId) {
      return false;
    }
    if (cleanReqId && cleanWid && getReplyCommitSlot(cleanReqId, cleanWid)) {
      suppressDebouncedMetadataSaveForCurrentTick();
    }
    return true;
  };
}

export function createHostFortuneAccess(hostCaps = {}) {
  if (Array.isArray(hostCaps.displayHeroBranches) && !hostCaps.displayHeroBranches.includes('灵石')) {
    hostCaps.displayHeroBranches.splice(1, 0, '灵石');
  }
  const session = createFortuneSession(invalidateFortuneActions);
  const hostRecord = registerHostAdapterCapabilities(hostCaps);
  /** @type {Map<string, { fn: (snap: any, parsed: any) => boolean, widgetId: string, ts: number }>} */
  const pendingAcceptors = new Map();

  const prunePendingAcceptors = (replaceWidgetId = '') => {
    const now = Date.now();
    for (const [k, v] of pendingAcceptors.entries()) {
      if ((replaceWidgetId && v.widgetId === replaceWidgetId) || now - v.ts > 60_000) {
        pendingAcceptors.delete(k);
      }
    }
    while (pendingAcceptors.size > 64) {
      const oldest = pendingAcceptors.keys().next().value;
      if (oldest === undefined) break;
      pendingAcceptors.delete(oldest);
    }
  };

  return {
    hostId: hostRecord.hostId,
    capture: captureL2Request,
    cache: cacheableSidecar,
    requireAttempt(snap, cleanWidgetId, record) {
      setPendingImmediateRequest(hostRecord.hostId, cleanWidgetId, '');
      prunePendingAcceptors(cleanWidgetId);
      if (hostRecord.destroyed) return '';
      const explicitReq = String(record?.requestId || record?.id || '').trim();
      const check = validateImmediateAttemptForHost({
        snap,
        widgetId: cleanWidgetId,
        requestId: explicitReq,
        hostId: hostRecord.hostId,
      });
      if (!check.ok || !check.requestId) return '';
      const acceptor = captureL2Request(snap, cleanWidgetId, check.requestId);
      pendingAcceptors.set(check.requestId, { fn: acceptor, widgetId: cleanWidgetId, ts: Date.now() });
      setPendingImmediateRequest(hostRecord.hostId, cleanWidgetId, check.requestId);
      return check.requestId;
    },
    accept(requestId, snap, parsed) {
      const cleanReq = String(requestId || '').trim();
      if (hostRecord.destroyed || !cleanReq) return false;
      const entry = pendingAcceptors.get(cleanReq);
      pendingAcceptors.delete(cleanReq);
      if (typeof entry?.fn !== 'function') return false;
      return entry.fn(snap, parsed);
    },
    destroy() {
      pendingAcceptors.clear();
      destroyHostAdapterCapabilities(hostRecord);
      invalidateHostAdapterActions(hostRecord.hostId);
    },
    prepareRollback(ctx, cleanMeta, activeChatId) {
      if (hostRecord.destroyed || ['browse-history','view-history'].includes(cleanMeta.reason)) return false;
      const pos = resolveHostFloorPosition(ctx, cleanMeta, activeChatId);
      if (!pos.ok) return false;
      cleanMeta.messageId = pos.floorIndex;
      const persistedRes = rollbackPersistedWidgetsInChat(ctx, {
        chatId: activeChatId,
        targetFloor: pos.floorIndex,
        swipeId: cleanMeta.swipeId ?? 0,
        latestHostFloor: pos.latestHostFloor,
        reason: cleanMeta.reason || 'delete',
        scopeKey: hostRecord.hostId,
      });
      if (persistedRes.outOfWindow || persistedRes.readonly) return false;
      return true;
    },
    attach(stat, fate, opts = {}) {
      if (hostRecord.destroyed) return visibleFateSummary(stat, fate);
      const ctx = opts.ctx ?? hostCaps.getStContext?.() ?? null;
      const chatId =
        opts.chatId !== undefined
          ? opts.chatId
          : hostCaps.getActiveChatId && ctx
            ? hostCaps.getActiveChatId(ctx)
            : String(ctx?.chatId || ctx?.characterId || 'default');
      const chat = opts.chat ?? ctx?.chat;
      const { activeOnDaoyuan, settings, hostStreaming, sidecarFloorIdx, sidecarData } = opts;
      const floor = sidecarFloorIdx >= 0 ? sidecarFloorIdx : 'latest';
      const swipe = chat?.[floor]?.swipe_id ?? 0;
      // The generic extra-API merge unions historical names and omits
      // per-floor provenance. Never interpret that union as a scan grant.
      const needsRoster = activeOnDaoyuan && sidecarFloorIdx >= 0 && getL2Widget('daoqu-yudie')?.enabled;
      const base = needsRoster && !sidecarData?.currentFloorNames
        ? hostCaps.readAggregatedSidecarFromChat?.(ctx, sidecarFloorIdx) : sidecarData;
      let roster = base?.scanFloorNames;
      if (needsRoster && hostCaps.readCachedExtraSidecar) {
        const oldest = Math.max(0, sidecarFloorIdx - 60, (base?.scanRosterFloor ?? -1) + 1);
        for (let i = sidecarFloorIdx; i >= oldest; i--) {
          if (!chat?.[i] || chat[i].is_user || chat[i].is_system) continue;
          const cached = hostCaps.readCachedExtraSidecar(ctx,i)?.在场;
          const extra = Object.keys(cached || {}).filter(name => cached[name] && typeof cached[name] === 'object');
          if (extra.length) { roster = extra; break; }
        }
      }
      session.attach(stat, {
        isDaoyuan: activeOnDaoyuan && settings?.enabled !== false,
        chatId,
        floor,
        nextFloor: chat?.length,
        swipe,
        awaitingScene: hostStreaming === true && !sidecarData?.latestFloorHasSidecar,
        scanInScene: roster ? new Set(roster) : undefined,
        // A parser cache from an edited message can still feed the HUD,
        // but does not grant W03 access without live presence evidence.
        scanRosterChecked: !!hostCaps.readAggregatedSidecarFromChat,
        inScene: Object.fromEntries(
          (sidecarData?.currentFloorNames ?? sidecarData?.latestFloorNames ?? []).map((name) => [name, true])
        ),
      });
      const info = snapshotAccess(sourceStat(stat));
      bindStatDataToHost(stat, hostRecord, {
        ctx,
        chatId,
        floor,
        swipe,
        sessionId: info?.sessionId || '',
      });
      return visibleFateSummary(stat, fate);
    },
  };
}
