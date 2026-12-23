/**
 * Stage 1C L2 Action Status Bar & A–D Shared Template Shell (`l2ActionBar.js`).
 *
 * Strictly Shadow DOM scoped (`.nyp-l2-*`), pure browser-native ESM, zero raw innerHTML
 * for dynamic text (100% `textContent`), zero leakage of unauthorized/hidden actions,
 * and zero visual footprint when no authorized draft/pending/review items exist.
 */

import { ACTION_STATUSES } from './l2ActionLedger.js';
import {
  createL2WidgetBridge,
  getActionLedgerSnapshot,
  getActionScopeSession,
  getL2Widget,
  hydrateHostWidgetsForStatData,
  resolveDispatchAccess,
  subscribeActionLedger,
} from './l2WidgetRegistry.js';
import { restrictedWidget } from './l2WidgetAccess.js';
import { snapshotAccess } from './fortuneSession.js';
import { sourceStat } from './fortuneView.js';
import { getHostPartitionId } from './l2HostStoreCoordinator.js';
import { hasResavableUnconfirmedResult } from './l2ReplyCommitCoordinator.js';

const STATUS_LABELS = Object.freeze({
  [ACTION_STATUSES.DRAFT]: '草稿',
  [ACTION_STATUSES.QUEUED]: '待发送',
  [ACTION_STATUSES.SENDING]: '发送中',
  [ACTION_STATUSES.RETRYABLE]: '可重试',
  [ACTION_STATUSES.SETTLING]: '待结算',
  [ACTION_STATUSES.NEEDS_REVIEW]: '待核对',
  [ACTION_STATUSES.SETTLED]: '已结算',
  [ACTION_STATUSES.INVALIDATED]: '已失效',
});

export const TEMPLATE_VARIANTS = Object.freeze({
  A: { code: 'A', name: '玉盘', className: 'is-tpl-a', hint: '固定对象、关键结果与主操作' },
  B: { code: 'B', name: '传讯', className: 'is-tpl-b', hint: '固定频道与底部传讯栏，读史不强拉到底' },
  C: { code: 'C', name: '契书', className: 'is-tpl-c', hint: '固定对象、已选项、代价与执行栏' },
  D: { code: 'D', name: '灵契', className: 'is-tpl-d', hint: '固定核实对象、选中项与确认栏' },
});

function el(doc, tag, className, text = '') {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = String(text);
  return node;
}

/**
 * Collects ONLY authorized active ledger items & drafts visible to the current side/target.
 * Unauthorized/hidden items NEVER appear in counts, placeholders, or DOM text.
 */
export function collectVisibleActionItems(statData, { side = 'user', targetCharName = '', widgetId = '', hostAdapter = null } = {}) {
  const { sessionId, chatId } = hydrateHostWidgetsForStatData(statData, {
    side,
    targetCharName,
    widgetId,
    hostAdapter,
  });
  const ledger = getActionLedgerSnapshot();
  const visible = [];

  const hostPartition = getHostPartitionId(null, statData, sessionId);
  for (const [qk, ids] of Object.entries(ledger.queues || {})) {
    const [qChat, qWid] = JSON.parse(qk);
    if (qChat !== chatId) continue;
    if (widgetId && qWid !== widgetId) continue;

    const widget = getL2Widget(qWid);
    if (!widget || widget.enabled === false) continue;

    // Authorization gate: never leak restricted actions without active permission
    const dispatch = resolveDispatchAccess(widget, statData, {
      side,
      actualSide: side,
      targetCharName: side === 'char' ? targetCharName : '',
      charName: side === 'char' ? targetCharName : '',
    });
    if (!dispatch.allowed) continue;
    if (restrictedWidget(qWid) && !dispatch.access?.context?.permission) continue;

    const allowedTargetRef = String(dispatch.access?.context?.targetRef || '');
    for (const id of ids) {
      const action = ledger.actionsById?.[id];
      if (!action) continue;
      const actSession = getActionScopeSession(id);
      if (sessionId && actSession && actSession !== sessionId) continue;
      if (action.side && action.side !== side) continue;
      if (side === 'char' && allowedTargetRef && action.targetRef && action.targetRef !== allowedTargetRef) continue;
      const lastAttemptId =
        Array.isArray(action.attemptIds) && action.attemptIds.length > 0
          ? action.attemptIds[action.attemptIds.length - 1]
          : '';
      const lastChannel =
        (lastAttemptId && ledger.attemptsById?.[lastAttemptId]?.channel) ||
        action.allowedChannel ||
        (action.record?.immediate ? 'immediate' : '');
      const awaitingMainSend = qWid === 'daoqu-yudie' && action.status === ACTION_STATUSES.SENDING &&
        lastChannel === 'main-chat' && ledger.attemptsById?.[lastAttemptId]?.injected === false;
      visible.push({
        kind: 'action',
        actionId: action.actionId,
        widgetId: qWid,
        widgetTitle: widget.title || qWid,
        status: action.status,
        awaitingMainSend,
        statusLabel: awaitingMainSend ? '待下轮发送' : STATUS_LABELS[action.status] || action.status,
        allowedChannel: action.allowedChannel || lastChannel || '',
        lastChannel,
        immediate: Boolean(action.record?.immediate),
        summary: String(action.record?.text || action.record?.summary || action.kind || action.feature || '待办操作'),
        cost: String(action.record?.cost || ''),
        lastError: String(action.lastError || ''),
        canResaveResult:
          action.status === ACTION_STATUSES.NEEDS_REVIEW &&
          hasResavableUnconfirmedResult(action.actionId, {
            widgetId: qWid,
            chatId,
            hostPartition,
            sessionId,
            swipeId: dispatch.access?.context?.swipe ?? '0',
          }),
      });
    }
  }

  for (const draft of Object.values(ledger.drafts || {})) {
    if (!draft || draft.chatId !== chatId) continue;
    if (hostPartition && draft.scopeKey && draft.scopeKey !== hostPartition) continue;
    if (widgetId && draft.widgetId !== widgetId) continue;
    if (draft.side !== side) continue;
    const widget = getL2Widget(draft.widgetId);
    if (!widget || widget.enabled === false) continue;
    const dispatch = resolveDispatchAccess(widget, statData, {
      side,
      actualSide: side,
      targetCharName: side === 'char' ? targetCharName : '',
      charName: side === 'char' ? targetCharName : '',
    });
    if (!dispatch.allowed) continue;
    if (restrictedWidget(draft.widgetId) && !dispatch.access?.context?.permission) continue;
    const allowedTargetRef = String(dispatch.access?.context?.targetRef || '');
    if (side === 'char' && allowedTargetRef && draft.targetRef && draft.targetRef !== allowedTargetRef) continue;

    visible.push({
      kind: 'draft',
      draftId: draft.draftId,
      widgetId: draft.widgetId,
      widgetTitle: widget.title || draft.widgetId,
      status: ACTION_STATUSES.DRAFT,
      statusLabel: STATUS_LABELS[ACTION_STATUSES.DRAFT],
      summary: String(draft.input?.text || draft.kind || '草稿预览'),
      cost: String(draft.preview?.cost || ''),
      conditions: Array.isArray(draft.preview?.conditions) ? draft.preview.conditions : [],
      scope: String(draft.preview?.scope || ''),
    });
  }

  return visible;
}

/**
 * Renders the compact action ledger bar into an L2 pane when (and ONLY when) authorized
 * drafts/pending/retryable/needs_review items exist. Keeps idle panes 100% unchanged.
 */
export function renderL2ActionBar(doc, items = [], handlers = {}) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const bar = el(doc, 'section', 'nyp-l2-actionbar');
  bar.tabIndex = 0;
  bar.setAttribute('aria-label', '当前动作状态与待办管理');

  const head = el(doc, 'div', 'nyp-l2-actionbar-head');
  head.appendChild(el(doc, 'span', 'nyp-l2-actionbar-title', `动作账本 · ${items.length} 项`));
  bar.appendChild(head);

  const list = el(doc, 'ul', 'nyp-l2-actionbar-list');
  for (const item of items) {
    const li = el(doc, 'li', `nyp-l2-action-row is-status-${item.status}`);
    li.dataset.actionId = item.actionId || item.draftId || '';
    li.dataset.status = item.status;

    const infoCol = el(doc, 'div', 'nyp-l2-action-meta');
    const topLine = el(doc, 'div', 'nyp-l2-action-top');
    topLine.appendChild(el(doc, 'span', 'nyp-l2-action-badge', item.statusLabel));
    topLine.appendChild(el(doc, 'span', 'nyp-l2-action-widget', item.widgetTitle));
    infoCol.appendChild(topLine);
    infoCol.appendChild(el(doc, 'div', 'nyp-l2-action-summary', item.summary));

    const detailParts = [];
    if (item.cost) detailParts.push(`代价：${item.cost}`);
    if (item.scope) detailParts.push(`范围：${item.scope}`);
    if (Array.isArray(item.conditions) && item.conditions.length > 0) {
      detailParts.push(`条件：${item.conditions.join(' / ')}`);
    }
    if (item.lastError) detailParts.push(`说明：${item.lastError}`);
    if (detailParts.length > 0) {
      infoCol.appendChild(el(doc, 'div', 'nyp-l2-action-detail', detailParts.join(' · ')));
    }
    li.appendChild(infoCol);

    const ops = el(doc, 'div', 'nyp-l2-action-ops');
    if (item.kind === 'draft') {
      const btnRestore = el(doc, 'button', 'nyp-l2-action-btn is-primary', '恢复原文');
      btnRestore.type = 'button';
      btnRestore.dataset.op = 'restore-draft';
      btnRestore.addEventListener('click', () => handlers.onRestoreDraft?.(item));
      ops.appendChild(btnRestore);
      const btnDiscard = el(doc, 'button', 'nyp-l2-action-btn', '取消草稿');
      btnDiscard.type = 'button';
      btnDiscard.dataset.op = 'discard-draft';
      btnDiscard.addEventListener('click', () => handlers.onDiscardDraft?.(item));
      ops.appendChild(btnDiscard);
    } else if (item.status === ACTION_STATUSES.QUEUED || item.awaitingMainSend) {
      const btnCancel = el(doc, 'button', 'nyp-l2-action-btn', '撤销');
      btnCancel.type = 'button';
      btnCancel.dataset.op = 'cancel';
      btnCancel.addEventListener('click', () => handlers.onCancel?.(item));
      ops.appendChild(btnCancel);
    } else if (item.status === ACTION_STATUSES.SENDING || item.status === ACTION_STATUSES.SETTLING) {
      const btnBusy = el(doc, 'button', 'nyp-l2-action-btn', '处理中');
      btnBusy.type = 'button';
      btnBusy.disabled = true;
      ops.appendChild(btnBusy);
    } else if (item.status === ACTION_STATUSES.RETRYABLE) {
      const btnRetry = el(doc, 'button', 'nyp-l2-action-btn is-primary', '重试');
      btnRetry.type = 'button';
      btnRetry.dataset.op = 'retry';
      btnRetry.addEventListener('click', () => handlers.onRetry?.(item));
      const btnDrop = el(doc, 'button', 'nyp-l2-action-btn', '放弃');
      btnDrop.type = 'button';
      btnDrop.dataset.op = 'cancel';
      btnDrop.addEventListener('click', () => handlers.onCancel?.(item));
      ops.appendChild(btnRetry);
      ops.appendChild(btnDrop);
    } else if (item.status === ACTION_STATUSES.NEEDS_REVIEW) {
      // F08: Never silently discard on a single click; present evidence & explicit user choices
      const btnToggle = el(doc, 'button', 'nyp-l2-action-btn is-warn', '核对状态');
      btnToggle.type = 'button';
      btnToggle.dataset.op = 'review-toggle';
      btnToggle.setAttribute('aria-expanded', 'false');
      ops.appendChild(btnToggle);
      li.appendChild(ops);

      const reviewBox = el(doc, 'div', 'nyp-l2-review-box');
      reviewBox.hidden = true;
      const evidenceText = item.lastError
        ? `待核对依据：${item.lastError}（请先核实余额/存档后再选择，系统不会自动重发或自动丢弃）`
        : '上次写入结果未确认，请先核实当前余额/存档后再选择处理方式：';
      reviewBox.appendChild(el(doc, 'div', 'nyp-l2-review-note', evidenceText));

      const choices = el(doc, 'div', 'nyp-l2-review-choices');
      if (item.canResaveResult === true) {
        const btnResave = el(doc, 'button', 'nyp-l2-action-btn is-primary', '重存原结果');
        btnResave.type = 'button';
        btnResave.dataset.op = 'review-resave';
        btnResave.addEventListener('click', () =>
          handlers.onReview?.(item, {
            resolution: 'resave_result',
            summary: '幂等重存未确认原结果',
          })
        );
        choices.appendChild(btnResave);
      }
      const btnConfirmSettled = el(doc, 'button', 'nyp-l2-action-btn is-primary', '确认已到账');
      btnConfirmSettled.type = 'button';
      btnConfirmSettled.dataset.op = 'review-confirm';
      btnConfirmSettled.addEventListener('click', () =>
        handlers.onReview?.(item, {
          resolution: 'confirm_settled',
          summary: '人工核对确认已到账',
          readbackEvidence: { verified: true, mode: 'manual-review' },
        })
      );

      const btnDiscard = el(doc, 'button', 'nyp-l2-action-btn is-warn', '确认未生效并释放');
      btnDiscard.type = 'button';
      btnDiscard.dataset.op = 'review-discard';
      btnDiscard.addEventListener('click', () =>
        handlers.onReview?.(item, {
          resolution: 'discard',
          summary: '人工核对未生效并释放',
        })
      );

      const btnKeep = el(doc, 'button', 'nyp-l2-action-btn', '暂不处理');
      btnKeep.type = 'button';
      btnKeep.dataset.op = 'review-keep';
      btnKeep.addEventListener('click', () => {
        reviewBox.hidden = true;
        btnToggle.setAttribute('aria-expanded', 'false');
      });

      choices.appendChild(btnConfirmSettled);
      choices.appendChild(btnDiscard);
      choices.appendChild(btnKeep);
      reviewBox.appendChild(choices);
      li.appendChild(reviewBox);

      btnToggle.addEventListener('click', () => {
        const nextOpen = reviewBox.hidden;
        reviewBox.hidden = !nextOpen;
        btnToggle.setAttribute('aria-expanded', String(nextOpen));
      });
      list.appendChild(li);
      continue;
    }
    li.appendChild(ops);
    list.appendChild(li);
  }
  bar.appendChild(list);
  return bar;
}

/**
 * Hydrates an existing L2 pane (`is-left-l2` / `is-right-l2`) with the authorized action bar
 * without touching `hudRenderer.js`.
 */
export function bindL2ActionStatusBar(pane, side, options = {}, signal = null) {
  if (!pane || !options?.snap?.statData) return;
  const logicalSide = side === 'left' ? 'char' : 'user';

  const getLiveStatData = () => options.hostAdapter?.getSnapshot?.()?.statData || options.snap?.statData;
  const getTargetName = (statData) =>
    logicalSide === 'char'
      ? String(options.selectedCharName || snapshotAccess(sourceStat(statData))?.selected || '')
      : '';

  const runDefaultBridgeOp = async (item, operation) => {
    const widget = getL2Widget(item?.widgetId);
    if (!widget) return { ok: false, reason: '未找到对应组件' };
    const statData = getLiveStatData();
    const targetName = getTargetName(statData);
    const bridge = createL2WidgetBridge(widget, {
      getStatData: () => getLiveStatData(),
      getWidgetState: options.hostAdapter?.getL2WidgetState,
      setWidgetState: options.hostAdapter?.setL2WidgetState,
      triggerImmediateAction: options.hostAdapter?.triggerImmediateL2Action,
      notify: options.hostAdapter?.notifyHost,
      side: logicalSide,
      actualSide: logicalSide,
      targetCharName: targetName,
      charName: targetName,
      hasExternalTarget: logicalSide === 'char',
      isDaoyuan: true,
      getOutputMode: () => (options.hostAdapter?.getSettings?.()?.extraApi?.enabled ? 'extra-api' : 'main-chat'),
    });
    return await operation(bridge);
  };

  const refreshView = async () => {
    renderIntoPane();
    if (typeof options.refresh === 'function') {
      await options.refresh(true, { bypassFocusGuard: true });
    }
  };

  const renderIntoPane = () => {
    if (signal?.aborted) return;
    const prevBar = pane.querySelector?.(':scope > .nyp-l2-actionbar') || null;
    const prevScrollTop = prevBar ? prevBar.scrollTop : 0;
    pane.querySelectorAll?.(':scope > .nyp-l2-actionbar')?.forEach((node) => node.remove());

    const statData = getLiveStatData();
    if (!statData) return;
    const targetName = getTargetName(statData);
    const items = collectVisibleActionItems(statData, {
      side: logicalSide,
      targetCharName: targetName,
      hostAdapter: options.hostAdapter || null,
    });
    if (!items.length) return;

    const doc = pane.ownerDocument;
    const notifyBar = (level, msg) => {
      if (typeof options.hostAdapter?.notifyHost === 'function') {
        options.hostAdapter.notifyHost(level, msg);
      } else if (typeof options.notify === 'function') {
        options.notify(level, msg);
      }
    };
    const bar = renderL2ActionBar(doc, items, {
      onCancel: async (item) => {
        try {
          const res = typeof options.onCancelAction === 'function'
            ? await options.onCancelAction(item)
            : await runDefaultBridgeOp(item, (bridge) => bridge.cancelAction(item.actionId, 'user-cancelled'));
          if (res && res.ok === false) {
            notifyBar('error', res.reason || '撤销操作未生效');
          }
          await refreshView();
        } catch (err) {
          console.warn('[MysticEye]', err);
        }
      },
      onRetry: async (item) => {
        try {
          if (typeof options.onRetryAction === 'function') {
            await options.onRetryAction(item);
          } else {
            const priorChannel = item.lastChannel || item.allowedChannel || '';
            const isMainChat = priorChannel === 'main-chat' && !item.immediate;
            const channel = isMainChat
              ? 'main-chat'
              : priorChannel || (options.hostAdapter?.getSettings?.()?.extraApi?.enabled ? 'extra-api' : 'immediate');
            const invokeTransport = !isMainChat && Boolean(options.hostAdapter?.triggerImmediateL2Action);
            const res = await runDefaultBridgeOp(item, (bridge) =>
              bridge.retryAction(item.actionId, { channel, invokeTransport })
            );
            if (res && res.ok === false) {
              notifyBar('error', res.error || res.reason || '重试操作未生效');
            }
          }
          await refreshView();
        } catch (err) {
          console.warn('[MysticEye]', err);
        }
      },
      onReview: async (item, resolutionSpec) => {
        try {
          if (!resolutionSpec || !resolutionSpec.resolution) return;
          const res = typeof options.onReviewAction === 'function'
            ? await options.onReviewAction(item, resolutionSpec)
            : await runDefaultBridgeOp(item, (bridge) => bridge.resolveActionReview(item.actionId, resolutionSpec));
          if (res && res.ok === false) {
            notifyBar('error', res.reason || '核对操作未生效');
          }
          await refreshView();
        } catch (err) {
          console.warn('[MysticEye]', err);
        }
      },
      onRestoreDraft: async (item) => {
        try {
          if (typeof options.onRestoreDraft === 'function') {
            await options.onRestoreDraft(item);
          } else {
            const text = String(item?.input?.text || item?.summary || '').trim();
            const inputEl = pane.querySelector?.('[data-chat-input]') || doc.querySelector?.('[data-chat-input]');
            if (inputEl && text) {
              inputEl.value = text;
              inputEl.dispatchEvent(new Event('input', { bubbles: true }));
            }
            await runDefaultBridgeOp(item, (bridge) => bridge.discardDraft());
          }
          await refreshView();
        } catch (err) {
          console.warn('[MysticEye]', err);
        }
      },
      onDiscardDraft: async (item) => {
        try {
          if (typeof options.onDiscardDraft === 'function') await options.onDiscardDraft(item);
          else await runDefaultBridgeOp(item, (bridge) => bridge.discardDraft());
          await refreshView();
        } catch (err) {
          console.warn('[MysticEye]', err);
        }
      },
    });
    if (!bar) return;

    // Guard keyboard propagation inside action bar while explicitly allowing Escape
    bar.addEventListener(
      'keydown',
      (ev) => {
        if (ev.key === 'Escape') return;
        ev.stopPropagation();
      },
      signal ? { signal } : undefined
    );
    pane.prepend(bar);
    if (prevScrollTop > 0) bar.scrollTop = prevScrollTop;
  };

  renderIntoPane();

  // F11: Auto-re-render action bar in place whenever ledger changes (cleaned up via AbortSignal on destroy)
  const unsubscribe = subscribeActionLedger(() => {
    renderIntoPane();
  });
  if (signal) {
    if (signal.aborted) {
      unsubscribe();
    } else {
      signal.addEventListener('abort', unsubscribe, { once: true });
    }
  }
}

/**
 * Creates one of the four standardized L2 internal template shells (A/B/C/D):
 *  - A 玉盘: fixed subject/result header, scrollable content, fixed primary action footer.
 *  - B 传讯: fixed channel header, scrollable stream (sticky-bottom only when already near bottom), fixed composer footer.
 *  - C 契书: fixed subject/selection header, scrollable catalog/ledger, fixed cost & execute footer.
 *  - D 灵契: fixed verified-subject header, scrollable details/archive, fixed confirm bar footer.
 */
export function createL2TemplateShell(doc, { variant = 'A', title = '', meta = '', bodyNode = null, footerNode = null } = {}) {
  const spec = TEMPLATE_VARIANTS[String(variant || 'A').toUpperCase()] || TEMPLATE_VARIANTS.A;
  const root = el(doc, 'div', `nyp-l2-tpl ${spec.className}`);
  root.dataset.tplVariant = spec.code;

  const header = el(doc, 'header', 'nyp-l2-tpl-head');
  header.appendChild(el(doc, 'span', 'nyp-l2-tpl-tag', `${spec.code} · ${spec.name}`));
  header.appendChild(el(doc, 'strong', 'nyp-l2-tpl-title', title || spec.name));
  if (meta) header.appendChild(el(doc, 'span', 'nyp-l2-tpl-meta', meta));
  root.appendChild(header);

  const body = el(doc, 'div', 'nyp-l2-tpl-body');
  body.tabIndex = 0;
  if (bodyNode) body.appendChild(bodyNode);
  root.appendChild(body);

  const footer = el(doc, 'footer', 'nyp-l2-tpl-foot');
  if (footerNode) footer.appendChild(footerNode);
  root.appendChild(footer);

  // Variant B (传讯): preserve reading position unless user is already near bottom
  const appendStreamItem = (itemNode) => {
    const distanceFromBottom = body.scrollHeight - body.scrollTop - body.clientHeight;
    const wasAtBottom = distanceFromBottom <= 24;
    body.appendChild(itemNode);
    if (spec.code === 'B' && wasAtBottom) {
      body.scrollTop = body.scrollHeight;
    }
    return { autoScrolled: spec.code === 'B' && wasAtBottom };
  };

  return { root, header, body, footer, spec, appendStreamItem };
}
