import test from 'node:test';
import assert from 'node:assert/strict';
import {
  executeLegacyArchiveChoice,
  L2_BRANCH_GOVERNANCE_KEY,
  L2_WIDGET_METADATA_KEY,
  resolveBranchWidgetState,
} from '../modules/l2BranchStateCoordinator.js';

const legacySamples = {
  'xiuzhen-chat-group': { initialized: true, points: 666 },
  'daoqu-yudie': { reports: { target: { text: '旧档记录' } } },
  'feiyin-lingqi': { contracts: { target: { currentPartner: '甲' } } },
};

function makeArchive(widgetId, chatId) {
  const msg = { is_user: false, mes: 'A', swipes: ['A', 'B'], swipe_id: 0, variables: [{}, {}] };
  const ctx = {
    chatId, chat: [msg], saveMetadata: async () => false,
    chatMetadata: { [L2_WIDGET_METADATA_KEY]: { [widgetId]: structuredClone(legacySamples[widgetId]) } },
  };
  const writes = [];
  const hostDeps = {
    enforceLegacyBranchConfirm: true, getStContext: () => ctx,
    getParallelFloorState: () => ({
      chatId, floorIdx: 0, swipeId: msg.swipe_id,
      async ingestReplyXmlAndPatch({ dyPatch }, { swipeId }) {
        writes.push(swipeId);
        msg.variables[swipeId].dy_qiyun = { widgets: { [widgetId]: structuredClone(dyPatch.ops[0].value) } };
        return { ok: true, status: 'applied' };
      },
    }),
  };
  return {
    ctx, msg, writes,
    choose: (choice) => executeLegacyArchiveChoice({ widgetId, hostDeps, choice }),
    read: () => resolveBranchWidgetState({ widgetId, hostDeps }),
    gov: () => ctx.chatMetadata[L2_BRANCH_GOVERNANCE_KEY][widgetId],
  };
}

for (const widgetId of Object.keys(legacySamples)) {
  for (const choice of ['adopt', 'restart']) {
    test(`${widgetId} · pending import can only finish on the original reply (${choice})`, async () => {
      const a = makeArchive(widgetId, 'recover-' + widgetId + choice);
      const first = await a.choose('adopt');
      assert.equal(first.ok, false);
      assert.deepEqual(a.writes, [0]);
      const original = structuredClone(a.gov());
      a.ctx.saveMetadata = async () => true;
      a.msg.swipe_id = 1;
      assert.equal((await a.choose(choice)).status, 'blocked');
      assert.deepEqual(a.gov(), original);
      assert.equal(a.msg.variables[1].dy_qiyun, undefined);
      assert.equal(a.read().classNum, 4);
      a.msg.swipe_id = 0;
      assert.equal(a.read().classNum, 4);
      assert.equal((await a.choose(choice)).ok, true);
      assert.deepEqual(a.writes, choice === 'adopt' ? [0] : [0, 0]);
      assert.equal(a.gov().legacyChoice, choice === 'adopt' ? 'adopted' : 'restarted_clean');
      assert.deepEqual(a.gov().legacyBackup.raw, legacySamples[widgetId]);
    });
  }
}

test('A replaced pending snapshot cannot be cleared, adopted or overwritten', async () => {
  const a = makeArchive('xiuzhen-chat-group', 'newer-progress');
  await a.choose('adopt');
  a.msg.variables[0].dy_qiyun.widgets['xiuzhen-chat-group'].points++;
  a.ctx.saveMetadata = async () => true;
  for (const choice of ['adopt', 'restart']) assert.equal((await a.choose(choice)).status, 'needs_review');
  assert.deepEqual(a.writes, [0]);
  assert.equal(a.gov().legacyChoice, null);
});

test('Overlapping choices and switching replies during save cannot finalize the new UI', async () => {
  const a = makeArchive('xiuzhen-chat-group', 'concurrent-archive');
  const gate = Promise.withResolvers();
  const started = Promise.withResolvers();
  a.ctx.saveMetadata = () => { started.resolve(); return gate.promise; };
  const first = a.choose('adopt');
  await started.promise;
  a.msg.swipe_id = 1;
  const concurrent = await a.choose('restart');
  gate.resolve(true);
  assert.equal((await first).status, 'needs_review');
  assert.equal(concurrent.status, 'blocked');
  assert.deepEqual(a.writes, [0]);
  assert.equal(a.msg.variables[1].dy_qiyun, undefined);
});
