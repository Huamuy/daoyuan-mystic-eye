/**
 * Keep request identity outside the generated prompt, cached payload and save.
 * This is a transient validity check. It does not commit or replay actions.
 */
import { createFortuneSession, snapshotAccess } from './fortuneSession.js';
import { cacheableSidecar, sourceStat, visibleFateSummary, visibleSidecar } from './fortuneView.js';
import { bindExtraReply, getL2Widget, widgetRequestVersion, invalidateFortuneActions, listL2Widgets,
  resolveDispatchAccess } from './l2WidgetRegistry.js';
import { restrictedWidget } from './l2WidgetAccess.js';
import { listOnly, matchesActionTargets } from './l2ScopedState.js';
import { resolveHostFloorPosition, rollbackPersistedWidgetsInChat } from './l2FloorRollback.js';

const replyBags = ['l2Widgets', 'userSystems', 'ext_panels', 'latestFloorL2Widgets', 'latestFloorUserSystems'];

export function captureL2Request(start, widgetId = '', requestId = '') {
  const binding = snapshotAccess(sourceStat(start?.statData));
  const targetRevision = binding?.targetRevision;
  const issued = new Map(listL2Widgets().filter(w => w.enabled !== false)
    .map(w => [w.id, { widget:w, ...widgetRequestVersion(w) }]));
  const liveWidget = id => {
    const original = issued.get(id);
    const widget = getL2Widget(id);
    if (!original || widget !== original.widget || widget.enabled === false) return false;
    const now = widgetRequestVersion(widget);
    return original.lifetime === now.lifetime && original.actions === now.actions;
  };
  // This function handles the freshly parsed, private response object, never
  // a stat_data object or an earlier chat message.
  return (snap, parsed) => {
    const statData = snap?.statData;
    const now = snapshotAccess(sourceStat(statData));
    if (binding && (!binding.valid() || !now?.valid() || !now.isDaoyuan ||
      binding.sessionId !== now.sessionId || binding.revision !== now.revision ||
      targetRevision !== now.targetRevision || binding.floor !== now.floor || binding.swipe !== now.swipe)) return false;
    if (Boolean(binding) !== Boolean(now) || start?.floorId !== snap?.floorId) return false;
    if (widgetId && !liveWidget(widgetId)) return false;
    if (!widgetId && [...issued].some(([id, original]) => original.actions && !liveWidget(id))) return false;
    if (!parsed || !binding) return true;
    // Do not fan out a targeted response into a different widget or expose
    // unauthorized fields to subscribers via an alternate legacy bag.
    for (const key of replyBags) {
      const bag = parsed[key];
      if (!bag || typeof bag !== 'object') continue;
      const authorized = [];
      for (const [id, value] of Object.entries(bag)) {
        if (widgetId && id !== widgetId) continue;
        if (issued.has(id) && !liveWidget(id)) continue;
        if (restrictedWidget(id)) {
          const { allowed, access, pending } = resolveDispatchAccess(getL2Widget(id), statData,
            { meta:{ requestId } });
          if (!liveWidget(id) || !allowed || listOnly(access)) continue;
          const applicable = pending.filter(item => matchesActionTargets(access, value, item));
          if (!applicable.length) continue;
          bindExtraReply(parsed, applicable);
        }
        authorized.push([id,value]);
      }
      parsed[key] = Object.fromEntries(authorized);
    }
    if (parsed.在场) parsed.在场 = visibleSidecar(statData, parsed).在场;
    if (widgetId && restrictedWidget(widgetId)) {
      return replyBags.some(key => Object.hasOwn(parsed[key] || {}, widgetId));
    }
    return true;
  };
}

export function createHostFortuneAccess() {
  const session = createFortuneSession(invalidateFortuneActions);
  return {
    capture: captureL2Request,
    cache: cacheableSidecar,
    prepareRollback(ctx, cleanMeta, activeChatId) {
      const pos = resolveHostFloorPosition(ctx, cleanMeta, activeChatId);
      if (!pos.ok) return false;
      cleanMeta.messageId = pos.floorIndex;
      const persistedRes = rollbackPersistedWidgetsInChat(ctx, {
        chatId: activeChatId,
        targetFloor: pos.floorIndex,
        swipeId: cleanMeta.swipeId ?? 0,
        latestHostFloor: pos.latestHostFloor,
        reason: cleanMeta.reason || 'delete',
      });
      if (persistedRes.outOfWindow || persistedRes.readonly) return false;
      return true;
    },
    attach(stat, fate, { activeOnDaoyuan, settings, chatId, chat, hostStreaming, sidecarFloorIdx, sidecarData }) {
      const floor = sidecarFloorIdx >= 0 ? sidecarFloorIdx : 'latest';
      session.attach(stat, {
        isDaoyuan: activeOnDaoyuan && settings.enabled !== false, chatId,
        floor, nextFloor: chat?.length, swipe: chat?.[floor]?.swipe_id ?? 0,
        awaitingScene: hostStreaming === true && !sidecarData?.latestFloorHasSidecar,
        inScene: Object.fromEntries((sidecarData?.currentFloorNames ?? sidecarData?.latestFloorNames ?? [])
          .map(name => [name,true])),
      });
      return visibleFateSummary(stat, fate);
    },
  };
}
