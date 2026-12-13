/**
 * Per-ID reading contract for 1B. A rule describes what a held entry may
 * participate in, never a formula for minting rewards or editing a save.
 */
import { fortuneRoute } from './fortuneRoutes.js';

const labels = Object.freeze({
  'chat.channel':'群聊频道', 'chat.reply':'群内论辩', 'chat.block':'屏蔽对象',
  'chat.leave':'退出频道', 'chat.moderation':'频道控评', 'chat.mute':'频道静音',
  'body.required':'道躯查阅', 'body.requiredMale':'男主额外条件',
  'crest.create':'绘制', 'crest.curse':'专属印记', 'crest.garment':'着装',
  'crest.list':'名录', 'crest.overlay':'叠加', 'crest.resonance':'共鸣',
  'insight.eyes':'破妄', 'insight.veins':'寻脉', 'insight.extra':'补充鉴识',
  'fate.intercept':'截取机缘', 'fate.link':'因果关联', 'fate.story':'命轨',
  'edict.dance':'尬舞', 'edict.disconnect':'断开', 'edict.dream':'梦境',
  'edict.offline':'下线', 'edict.reconcile':'和解', 'edict.review':'评价', 'edict.vacation':'休假',
  'mind.access':'访问', 'mind.dream':'梦境', 'mind.record':'指令记录', 'mind.rules':'约束',
  'bond.rate':'修炼倍率', 'bond.roster':'名册', 'bond.state':'状态',
  'growth.idle':'挂机', 'growth.points':'加点', 'growth.simplify':'简化', 'growth.year':'年度词条',
  'sim.anchor':'锚点', 'sim.branch':'模拟分支', 'sim.undo':'撤销',
  'choice.clock':'打卡', 'choice.pick':'抉择', 'choice.points':'积分', 'choice.private':'受限抉择',
  'choice.quest':'任务', 'choice.sign':'签到', 'stream.stage':'演出', 'stream.private':'受限内容',
  'trade.auction':'拍卖', 'trade.convert':'兑换', 'trade.invest':'投资', 'trade.loan':'借贷',
  'trade.pawn':'典当', 'trade.private':'受限交易', 'trade.rebate':'返还', 'trade.travel':'穿梭',
  'sect.build':'建设', 'sect.clan':'家族', 'sect.combine':'合成', 'sect.egg':'孵化',
  'sect.field':'种田', 'sect.fish':'垂钓', 'sect.tame':'驯养', 'sect.teach':'授徒',
  'warden.archive':'暗匣', 'warden.ban':'封号', 'warden.limit':'时长限制', 'warden.prison':'收押',
  'reg.A':'道体铭牌', 'reg.B':'神通', 'reg.C':'身世', 'reg.D':'劫数', 'reg.E':'原卡正文',
});
const limits = {
  122:'须指定频道，只描述游戏内静音范围',
  125:'须指定频道，只描述游戏内评价范围',
  157:'须选定可退出的频道，不自动解除人物关系',
  167:'须指定有效对象，不操作酒馆账号',
  248:'不适用于无法沟通或心志坚定的对象，进阶生效后本条停用',
};
const scopes = {
  all:'按持有记录', male:'男主', female:'女主',
  legacy03:'女主三钥匙，男主另需第 332 项', legacy04:'依观察侧与目标身份',
};
const laneConditions = {
  public:'普通范围', restricted:'道渊有效对象范围（排除灵宠与男对男直男）',
  vault:'须持有有效暗匣主项', 'story-only':'不进入插件',
};
const behavior = {
  main:'只开放本项入口', add:'附加能力须随有效主项使用',
  modify:'只修正适用的基础能力', limit:'先核对限制条件', regular:'只读',
};
const step = { limit:1, modify:2, add:3, main:0, regular:null };
const fallback = {
  public:'缺少条件时保留原卡说明', restricted:'许可失效即隐藏，缺少主项时保留获准的说明',
  vault:'缺少许可或同区主项即隐藏', 'story-only':'保留原卡正文，不计入插件',
};

export function ruleForFortune(id) {
  const r = fortuneRoute(id);
  if (!r) return null;
  const generic = r.feature.startsWith('chip.');
  const featureLabel = labels[r.feature] || (generic ? r.name : '');
  const side = r.side === 'user' ? '主角' : r.side === 'char' ? '所选人物' : '主角或所选人物';
  const condition = [scopes[r.activationScope],laneConditions[r.lane]];
  if (r.group === 'L2-03') condition.push('左侧限合格女性，右侧仅限女主本人');
  if (r.group === 'L2-04') condition.push('男主右侧仅可查阅已授权的名录');
  if (r.side !== 'user') condition.push('目标必须唯一，涉及他人时另核资格');
  if (r.pairedId) condition.push(r.isTrue ? '有效时取代普通版' : '进阶生效时仅留档');
  const constraint = r.guard || limits[r.index] || (generic
    ? '仅按持有原文解读，具体动作与数值待核定'
    : r.duelTag ? '斗法标记只用于筛选，不追加数值' : '');
  return Object.freeze({
    id, ruleKey:r.ruleKey, caseId:r.caseId, feature:r.feature, featureLabel,
    display:r.label, side, condition:condition.join('，'), behavior:behavior[r.role],
    order:step[r.role], constraint, source:'主角.气运[' + r.name + '].效果',
    fallback:fallback[r.lane], settlement:false,
  });
}

// An unbound chip is a passive description until the owning widget defines an
// executable action. Do not mix the public and vault ledgers in a single action.
export function matchedActionSources(rows, feature) {
  if (!feature || !rows.length || rows.some(r => !r)) return false;
  if (rows.some(r => r.group !== rows[0].group || (r.group === 'L2-16' && r.lane !== rows[0].lane))) return false;
  const exact = rows.filter(r => r.feature === feature && ['main','add'].includes(r.role));
  if (!exact.length || exact.some(r => r.feature.startsWith('chip.'))) return false;
  return rows.every(r => r.feature === feature || r.role === 'main');
}
