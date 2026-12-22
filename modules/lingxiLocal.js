// W01 alone is always present. Its inventory is the authorized view, never a synthetic settlement source.
import { commitVersionedWidgetState, serializeResourceScope, assertValidWidgetState } from './l2StatePersistence.js';
import { getHostPartitionId, readRealStWidgetBucketFromDisk } from './l2HostStoreCoordinator.js';
import { isWidgetRollbackFrozen, recordFloorMutation } from './l2FloorRollback.js';
import { isQiyunItemSuppressed } from './fortuneUiRegistry.js';
import { safeVal } from '../core/vwd.js';

const id = 'tianming-zaohua-tai';
// JSON objects can be re-ordered by MVU and disk serialization.
function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b,k) && equal(a[k],b[k]));
}

// A rejected final save may have updated the in-memory bucket. Keep that
// particular receipt locked across remounts until the chat is reloaded.
const unconfirmed = new Map();
const borrowed = '造化台借调';
const fail = reason => ({ ok: false, reason, blocked: true });
const uncertain = () => ({ ok: false, needsReview: true, reason: '写入未全部确认，请重开原聊天核对，勿重复操作。' });

function identity(access) {
  const c = access.context;
  return JSON.stringify([c.sessionId, c.chatId, c.floor, c.swipe, c.revision, c.side, c.targetRef]);
}

function inventory(access) {
  return access.records.filter(e => e.route && !e.ambiguous && e.key === e.name).map(e => ({
    key: e.key, id: e.route.id, poolId: e.route.poolId, pairedId: e.route.pairedId,
    use: e.use, pressure: e.pressure, type: e.type, effect: e.effect,
  }));
}

// Do not let a component supply arbitrary changes to the card. Only copy the two
// companion records and the suppression flag of precisely identified fortunes.
function project(stat, proposed, sources, nextState, priorState) {
  const copy = structuredClone(stat);
  for (const { key, pressure } of sources) {
    const item = safeVal(copy.主角.气运[key]);
    const next = safeVal(proposed.主角.气运[key]);
    if (!item || !next || safeVal(item.压制状态 || '正常') !== pressure) throw Error('气运状态已变化');
    const flag = safeVal(next.压制状态);
    const expected = nextState.secondmentLedger?.[key] ? borrowed : priorState.secondmentLedger?.[key]?.source?.pressure;
    if (!expected || flag !== expected) throw Error('借调状态不符');
    item.压制状态 = flag;
  }
  for (const branch of ['人物', '玉简']) {
    const entry = proposed[branch]?.灵汐;
    if (!entry || equal(copy[branch]?.灵汐, entry)) continue;
    if (branch === '人物' && copy.道侣?.灵汐) throw Error('同名道侣由原卡维护');
    const fields = branch === '人物'
      ? ['性别','头衔','境界','好感','关系阶段','生命','灵力','修为','道心','性格','描述']
      : ['性别','境界','关系','好感度','历史记录'];
    if (Object.keys(entry).length !== fields.length || !fields.every(k => Object.hasOwn(entry, k))) {
      throw Error('灵汐记录格式不兼容');
    }
    (copy[branch] ??= {}).灵汐 = entry;
  }
  return copy;
}

// Keep the player's confirmed message in W01 only. Drafts, generated prompts,
// and replies are never part of the persisted shared action ledger.
export function lingxiOutbox(active, ledger) {
  const messages = [];
  for (const item of active) {
    if (item.kind !== 'zaohua-resonance') continue;
    const record = ledger.actionsById[item.actionId]?.record;
    const legacy = !record?.echoId && record?.text?.startsWith('【识海传念·灵汐】');
    const text = legacy ? record.text.slice('【识海传念·灵汐】'.length) : record?.text;
    const channel = legacy ? 'main-chat' : record?.channel;
        if (!text || (!legacy && !record?.echoId) || !['main-chat','immediate'].includes(channel)) continue;
    messages.push({
      actionId:item.actionId, chatId:item.chatId, floor:item.messageId, swipe:item.swipeId,
      side:item.side, targetRef:item.targetRef, echoId:record.echoId || item.actionId, channel, text,
    });
  }
  return messages;
}

export function restoreLingxiMessage(raw, item) {
  const messages = raw?.v2?.lingxiOutbox;
  if (!Array.isArray(messages)) return null;
  const matches = messages.filter(m=>m && m.actionId===item.actionId && m.chatId===item.chatId &&
    m.floor===item.messageId && m.swipe===item.swipeId && m.side===item.side && m.targetRef===item.targetRef);
  const m = matches[0];
  if (matches.length !== 1 || !m.echoId || typeof m.text !== 'string' || !m.text.trim() || m.text.length>80 ||
      !['main-chat','immediate'].includes(m.channel)) return null;
  return { kind:'zaohua-resonance', targetCharName:'灵汐', echoId:m.echoId, channel:m.channel, text:m.text };
}

// Attach the same 1C floor journal to both immediate and next-turn W01 replies.
// No raw reply, free-form prompt or source is added to the shared ledger.
export function recordLingxiEcho(before, candidate, chatId, floor, swipeId, actionId) {
  if (!actionId || !/^\d+$/.test(String(floor)) || before?.v2?.lingxiIntent ||
      !candidate.echoLogs?.some(e=>e?.actionId===actionId && e.reply)) throw Error('传念回执与楼层不符');
  const strip = state => {
    if (!Array.isArray(state.v2?.lingxiOutbox)) return state;
    const lingxiOutbox = state.v2.lingxiOutbox.filter(m=>m.actionId!==actionId);
    return {...state,v2:{...state.v2,lingxiOutbox}};
  };
  return recordFloorMutation(strip(candidate), {
    chatId, widgetId:id, floor, swipeId, actionId, beforeState:strip(before), summary:'灵汐回响',
  });
}

export function lingxiLocalBridge({ host, access, notify, mutate }) {
  const read = () => host.getWidgetState?.(id) || {};
  function scope() {
    const a = access();
    if (!a || a.context.group !== 'L2-01') return null;
    const c = a.context;
    const raw = read();
    const malformed = (raw.slots != null && (typeof raw.slots !== 'object' || Array.isArray(raw.slots))) ||
      (raw.actStage != null && !/^[0-5]$/.test(String(raw.actStage))) ||
      (raw.zaohuaEssence != null && (!Number.isSafeInteger(Number(raw.zaohuaEssence)) || Number(raw.zaohuaEssence)<0));
    const frozen = isWidgetRollbackFrozen(c.chatId, id, getHostPartitionId(host, a.stat, c.sessionId));
    return { key: identity(a), floor:c.floor, rev: Number(raw.v2?.rev || 0), sources: inventory(a),
      review: raw.v2?.lingxiIntent || unconfirmed.get(raw.v2?.lingxiReceipt?.actionId) || null,
      readonly: malformed || frozen || raw.v2?.rollbackReadonly === true ||
        Number(raw.v2?.version) > 2 || Number(raw.schemaVersion) > 4 };
  }

  async function commit({ token, next, kind, change, sources = [] }) {
    const start = access();
    const transfer = kind === 'borrow' || kind === 'return';
    if (!Array.isArray(sources) || (!transfer && sources.length) ||
        sources.length > (kind === 'return' ? 1 : 2) || new Set(sources.map(s=>s.key)).size !== sources.length) {
      return fail('借运凭据与操作不符');
    }
    const c = start?.context;
    if (['borrow','return'].includes(kind) && (!sources.length || !change)) return fail('缺少借运凭据');
    if (!c?.chatId || !/^\d+$/.test(c.floor) || !token || token.key !== identity(start) ||
        !['borrow','return','enhance','form','jade','sync'].includes(kind) ||
        c.side !== 'user' || !next || next.schemaVersion !== 4 || Object.hasOwn(next,'v2') ||
        !assertValidWidgetState(next).ok) return fail('当前聊天、楼层或档案不可写');
    const live = () => {
      const now = scope();
      return now && now.key === token.key && !now.readonly ? now : null;
    };
    const sameSources = now => sources.every(src => now.sources.some(item => equal(item, src)));
    const before = structuredClone(read());
    const op = 'w01-' + kind + '-' + token.rev + '-' + Date.now() + '-' + Math.random().toString(36).slice(2);
    return serializeResourceScope(c.chatId, 'stat_data', async () => {
      const now = live();
      if (!now || now.review || now.rev !== token.rev || !equal(before, read()) || !sameSources(now)) {
        return fail('已有待核对记录，或阵眼与存档已变化，请重新查看。');
      }
      if (before.v2?.actionLedger?.active?.some(a=>['sending','settling','needs_review'].includes(a.status))) {
        return fail('传念仍在处理或待核对，请稍后再操作。');
      }
      if (transfer) {
        const occupied = Object.values(next.slots || {}).map(s=>s.fortuneName).filter(Boolean);
        if (occupied.length !== new Set(occupied).size) return fail('同一气运不能重复入阵');
        if (sources.filter(src=>next.secondmentLedger?.[src.key]).length !== (kind==='return' ? 0 : 1)) {
          return fail('借还数量不符');
        }
        for (const src of sources) {
          if (isQiyunItemSuppressed({使用状态:src.use,压制状态:src.pressure === borrowed ? '正常' : src.pressure})) {
            return fail('已压制或失效的气运不能借还');
          }
          const prior = before.secondmentLedger?.[src.key];
          const held = next.secondmentLedger?.[src.key];
          if (held && (!/^slot_[1-6]$/.test(held.slotId) || next.slots?.[held.slotId]?.fortuneName !== src.key ||
              held.origSuppress !== held.source?.pressure || held.origUse !== src.use)) return fail('目标阵眼不符');
          if (src.pressure === borrowed) {
            if (before.slots?.[prior?.slotId]?.fortuneName !== src.key ||
                prior?.origSuppress !== prior?.source?.pressure || prior?.origUse !== src.use ||
                (held && !equal(held.source,prior?.source)) || next.slots?.[prior?.slotId]?.fortuneName === src.key) {
              return fail('原阵眼凭据已变化');
            }
            if (!prior?.source || !equal({ ...prior.source, pressure:src.pressure },src) ||
                (held && prior.slotId === held.slotId)) return fail('原运凭据已变化');
          } else if (!held || !equal(held.source,src) || prior) return fail('阵眼来源不符');
        }
      }
      const current = access().stat;
      const beforeCard = { hero: current.主角, npc: current.人物?.灵汐, jade: current.玉简?.灵汐, partner: current.道侣?.灵汐 };
      const candidate = change ? project(current, change(structuredClone(current)), sources, next, before) : current;
      const external = !equal(current, candidate);
      if (!external && kind === 'sync' && Object.keys(next).every(k => equal(next[k],before[k]))) {
        return {ok:true,unchanged:true};
      }
      const expected = { hero: candidate.主角, npc: candidate.人物?.灵汐, jade: candidate.玉简?.灵汐, partner: candidate.道侣?.灵汐 };
      const matches = (stat, snapshot) => stat && equal(stat.主角, snapshot.hero) &&
        equal(stat.人物?.灵汐, snapshot.npc) && equal(stat.玉简?.灵汐, snapshot.jade) &&
        equal(stat.道侣?.灵汐, snapshot.partner);

      async function persist(phase, expectedRev) {
        const final = phase === 'done';
        const store = {
          getWidgetState: host.getWidgetState,
          setWidgetState: (wid, update) => host.setWidgetState(wid, prior => {
            if (!live()) throw Error('写入前聊天已切换');
            const value = update(prior);
            if (value === prior || !final) return value;
            // Keep the schema-4 projection readable by the legacy HUD. Version
            // metadata, backups and the journal always belong to 1C.
            const merged = assertValidWidgetState({ ...value, ...next, v2: value.v2 });
            if (!merged.ok) throw Error(merged.reason);
            return merged.safe;
          }),
        };
        const saved = await commitVersionedWidgetState(store, {
          chatId: c.chatId, sessionId: c.sessionId, widgetId: id, floor: c.floor, branch: c.swipe,
          expectedRev, actionId: op, opId: op + '-' + phase, requireStrongConfirmation: true,
          statData: start.stat, sourceIds: sources.map(s => s.id),
          update: (v2, prior) => {
            if (!live() || (expectedRev === token.rev ? !equal(prior, before) : v2.lingxiIntent?.actionId !== op)) {
              throw Error('旧操作已失效');
            }
            if (final) {
              v2.lingxiIntent = null;
              v2.lingxiReceipt = { actionId: op, kind, floor: c.floor, swipe: c.swipe };
            } else {
              v2.lingxiIntent = { actionId: op, kind, floor: c.floor, swipe: c.swipe,
                status: 'needs_review', keys: sources.map(s => s.key),
                beforeEssence: before.zaohuaEssence || 0, afterEssence: next.zaohuaEssence };
            }
            return v2;
          },
        });
        if (!saved.ok || !live()) return saved.ok ? uncertain() : saved;
        const disk = await readRealStWidgetBucketFromDisk(host, { widgetId:id, statData:start.stat, sessionId:c.sessionId });
        if (!live() || (disk.supported ? !disk.ok || !equal(disk.bucket, saved.state) :
            saved.persistenceStatus !== 'confirmed' && !host.hasConfirmedPersistence)) return uncertain();
        if (final && !Object.keys(next).every(k => equal(saved.state[k], next[k]))) return uncertain();
        return saved;
      }

      let rev = now.rev;
      if (external) {
        const intent = await persist('intent', rev);
        if (!intent.ok) return intent;
        rev = intent.rev;
        const check = live();
        if (!check || !sameSources(check) || !matches(access()?.stat, beforeCard)) return uncertain();
        const write = await mutate(draft => {
          if (!live() || !matches(access()?.stat, beforeCard)) throw Error('原卡已变化');
          // The adapter can supply a larger, unfiltered map. Never replace it with the visible subset.
          for (const src of sources) {
            const item = safeVal(draft.主角?.气运?.[src.key]);
            if (!item || !['类型','效果','使用状态','压制状态'].every(k =>
              equal(safeVal(item[k]),safeVal(current.主角.气运[src.key][k])))) throw Error('原运已变化');
          }
          return project(draft, candidate, sources, next, before);
        });
        if (!write?.ok || !live() || !matches(access()?.stat, expected)) return uncertain();
      }
      let result;
      try {
        result = await persist('done',rev);
      } finally {
        if (!result?.ok && read().v2?.lingxiReceipt?.actionId === op) {
          unconfirmed.set(op, { beforeEssence:before.zaohuaEssence || 0, afterEssence:next.zaohuaEssence });
        }
      }
      if (!result.ok && external) return uncertain();
      return result;
    });
  }
  return {
    getLingxiScope: scope,
    async commitLingxiLocal(options) {
      try {
        const result = await commit(options);
        if (!result.unchanged && (result.ok || result.needsReview)) notify?.(id);
        return result;
      }
      catch (err) {
        return scope()?.review ? uncertain() : fail(err?.message || '灵阙保存失败');
      }
    },
  };
}
