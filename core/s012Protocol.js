/**
 * S0 / S1 / S2 Three-Tier On-Demand Micro-Protocol Engine for 《道渊 5.5》 v1.0.0.
 *
 * - S0: Pure `stat_data` real numeric & prose mapping. ZERO string-hash fake numbers/percentages!
 * - S1: 100% backward-compatible `<MysticEyeData>` sidecar keys (`在场`, `气运补全`).
 * - S2: Optional top-level `"ext_panels": {}` inside `<MysticEyeData>` strictly for dynamic-list
 *       fortunes (simulator/chat/stream/auction/pawn), capped at MAX 3 focused slots per turn.
 * - Scope Isolation: Switching to any non-《道渊》character card immediately clears `setExtensionPrompt` to `""`.
 */

import { EXT_PROMPT_ID } from './legacyMigration.js';
import {
  FORTUNE_UI_REGISTRY,
  isQiyunItemSuppressed,
  resolveFortuneVisionDomains,
  resolveUserSystemSpec,
} from '../modules/fortuneUiRegistry.js';

export const MAX_S2_EXT_PANEL_SLOTS = 3;

export const LOCKED_S1_INSIGHT_KEYS = [
  '性别',
  '模式',
  '唤醒',
  '状态简评',
  '印记',
  '隐藏执念',
  '弱点识破',
  '弱点看破',
  '破防建议',
  '剧本剧透',
  '灵根鉴识',
  '系统任务',
  '法则支配',
  '天机洞察',
];

/**
 * Strict scope check: activates ONLY when the current session belongs to 《道渊》
 * (by card/character name or valid `stat_data.主角` cultivation schema).
 * @param {any} stContext
 * @param {any} statData
 * @returns {boolean}
 */
export function isDaoyuanCardActive(stContext, statData) {
  const charId = stContext?.characterId;
  const charObj =
    charId !== undefined && charId !== null && Array.isArray(stContext?.characters)
      ? stContext.characters[charId]
      : null;

  const cardName = String(charObj?.name || stContext?.name2 || '').trim();
  if (/道渊|daoyuan/i.test(cardName)) {
    return true;
  }

  // Also check character extensions for Daoyuan MVU scripts if character object is loaded
  const thExt = charObj?.data?.extensions?.tavern_helper;
  const scriptsArr = Array.isArray(thExt)
    ? thExt
    : Array.isArray(thExt?.scripts)
      ? thExt.scripts
      : [];
  if (
    scriptsArr.some((s) =>
      /道渊|MagVarUpdate@daoyuan/i.test(`${s?.name || ''} ${s?.content || ''}`)
    )
  ) {
    return true;
  }

  // Fallback check on valid `stat_data.主角` cultivation structure
  const hero = statData?.主角;
  if (
    hero &&
    typeof hero === 'object' &&
    ('境界' in hero || '灵根' in hero) &&
    hero.气运 &&
    typeof hero.气运 === 'object'
  ) {
    return true;
  }

  return false;
}

/**
 * Detects whether a generation request is a secondary MVU extra-model / phone analysis call
 * during which our Stage-1 prompt must stay silent.
 * @param {any} evData
 * @param {any} mvuGlobal
 * @param {boolean} mvuUpdateLock
 * @returns {boolean}
 */
export function isExtraModelAnalysisCall(evData, mvuGlobal, mvuUpdateLock = false) {
  if (mvuUpdateLock) return true;
  try {
    if (typeof mvuGlobal?.isDuringExtraAnalysis === 'function' && mvuGlobal.isDuringExtraAnalysis()) {
      return true;
    }
  } catch {
    // ignore
  }
  if (!evData || typeof evData !== 'object') return false;
  if (evData.type === 'quiet') return true;

  const chatArr = Array.isArray(evData.chat) ? evData.chat : [];
  if (chatArr.length === 0) return false;
  const sysBlob = chatArr
    .filter((m) => m && m.role === 'system')
    .map((m) => String(m.content || ''))
    .join('\n');
  const nonSysCount = chatArr.filter((m) => m && m.role !== 'system').length;
  if (/增量校正|道渊小手机|Mandatory per-category checklist/.test(sysBlob) && nonSysCount <= 1) {
    return true;
  }
  return false;
}

/**
 * Pure S0 helper: parses integer DC from strings like `化神后期（DC:103）`.
 * Never invents numbers if absent.
 * @param {unknown} realmStr
 * @returns {number | null}
 */
export function parseRealDcNumber(realmStr) {
  const m = String(realmStr ?? '').match(/DC\s*[:：]?\s*([+-]?\d+)/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/**
 * Pure S0 helper: parses bounded 0~100 real numeric values from `stat_data`.
 * Returns `null` when missing or non-numeric (NEVER fabricates fake percentages!).
 * @param {unknown} raw
 * @returns {number | null}
 */
export function parseRealBoundedPct(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    return Math.max(0, Math.min(100, Math.round(raw)));
  }
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return null;
    const frac = s.match(/^([+-]?\d+(?:\.\d+)?)\s*\/\s*([+-]?\d+(?:\.\d+)?)$/);
    if (frac) {
      const num = Number(frac[1]);
      const den = Number(frac[2]);
      if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return null;
      return Math.max(0, Math.min(100, Math.round((num / den) * 100)));
    }
    const plain = s.match(/^([+-]?\d+(?:\.\d+)?)\s*%?$/);
    if (plain) {
      const val = Number(plain[1]);
      if (!Number.isFinite(val)) return null;
      return Math.max(0, Math.min(100, Math.round(val)));
    }
  }
  return null;
}

/**
 * Pure S0 helper: computes real aggregate DC bonuses, multipliers, and cultivation speed
 * strictly from explicit numbers written in `stat_data.主角.气运` descriptions.
 * @param {string} heroRealm
 * @param {Record<string, any>} qiyunMap
 */
export function computeRealHeroBonuses(heroRealm, qiyunMap) {
  const baseDc = parseRealDcNumber(heroRealm) ?? 0;
  let bonusDc = 0;
  let maxMultiplier = 1;
  let cultivationPct = 0;
  let ignoreSuppression = false;
  let crossRealmDelta = 0;
  let activeCount = 0;

  const entries = qiyunMap && typeof qiyunMap === 'object' ? Object.entries(qiyunMap) : [];
  for (const [qName, qVal] of entries) {
    if (!qName || qName.startsWith('$')) continue;
    if (isQiyunItemSuppressed(qVal)) continue;
    activeCount += 1;

    const eff = String(qVal?.效果 || '');
    if (qName.startsWith('真·') || /无视.{0,6}(?:境界|位格|压制|ΔDC)/.test(eff)) {
      ignoreSuppression = true;
    }
    const deltaHit = eff.match(/ΔDC\s*[≤<=]\s*(\d+)/i);
    if (deltaHit) {
      crossRealmDelta = Math.max(crossRealmDelta, Number(deltaHit[1]) || 0);
    }

    // Extract explicit DC bonus: `检定 DC +15` ( boost ) or `检定 DC -18` ( lowered check difficulty => +18 effective power )
    const dcPlus = eff.match(/检定[^。；\n]{0,10}?DC\s*\+\s*(\d+)/i);
    const dcReduce = eff.match(/(?:我方|自身|洞察|破防|交涉|魅惑|神魂|任务|鉴定|寻宝|截胡)?[^。；\n]{0,8}?检定[^。；\n]{0,8}?DC\s*[-−]\s*(\d+)/i);
    if (dcPlus) {
      bonusDc += Number(dcPlus[1]) || 0;
    } else if (dcReduce && !/对方定力.{0,6}DC\s*[-−]/.test(eff)) {
      bonusDc += Number(dcReduce[1]) || 0;
    }

    const multMatches = eff.matchAll(/[×x]\s*(\d+(?:\.\d+)?)/gi);
    for (const m of multMatches) {
      const mv = Number(m[1]);
      if (Number.isFinite(mv) && mv > maxMultiplier && mv <= 10000) {
        maxMultiplier = mv;
      }
    }
    if (/万倍/.test(eff)) maxMultiplier = Math.max(maxMultiplier, 10000);
    else if (/百倍/.test(eff)) maxMultiplier = Math.max(maxMultiplier, 100);
    else if (/十倍/.test(eff)) maxMultiplier = Math.max(maxMultiplier, 10);

    const cultHit = eff.match(/(?:修炼|参悟|反哺|效率|增速)[^。；\n]{0,8}?\+\s*(\d+)%/);
    if (cultHit) {
      cultivationPct += Number(cultHit[1]) || 0;
    }
  }

  return {
    baseDc,
    bonusDc,
    effectiveDc: Math.max(0, baseDc + bonusDc),
    maxMultiplier,
    cultivationPct,
    ignoreSuppression,
    crossRealmDelta,
    activeCount,
  };
}

/**
 * Pure S0 helper: splits real fortune effect description into clean clauses without fabricating numbers.
 * @param {string} rawEffect
 * @returns {{ clauses: string[], explicitTags: string[] }}
 */
export function extractRealFortuneClauses(rawEffect) {
  const cleaned = String(rawEffect || '').trim();
  if (!cleaned) {
    return { clauses: ['道韵内敛，随宿主本源运转生效'], explicitTags: [] };
  }
  const clauses = cleaned
    .split(/[；;\n。]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const explicitTags = [];
  const tagPatterns = [
    /DC\s*[+−-]\s*\d+/gi,
    /ΔDC\s*[≤>=<]+\s*\d+/gi,
    /[×x]\s*\d+(?:\.\d+)?\s*倍?/gi,
    /(?:十倍|百倍|千倍|万倍)/g,
    /[+−-]\s*\d+%/g,
  ];
  for (const re of tagPatterns) {
    for (const hit of cleaned.matchAll(re)) {
      const token = hit[0].replace(/\s+/g, '');
      if (token && !explicitTags.includes(token) && explicitTags.length < 4) {
        explicitTags.push(token);
      }
    }
  }

  return {
    clauses: clauses.length > 0 ? clauses : [cleaned],
    explicitTags,
  };
}

/**
 * Parses `<MysticEyeData>{...}</MysticEyeData>` from raw message text (S1 + optional S2 `ext_panels`).
 * Safely strips `<think>...</think>` and ```json code fences before JSON parsing.
 * @param {string} rawText
 * @returns {{ 在场: Record<string, any>, 气运补全: Record<string, string>, ext_panels: Record<string, any> } | null}
 */
export function parseMysticEyeSidecarFromText(rawText) {
  const src = String(rawText || '');
  if (!src.includes('<MysticEyeData')) return null;

  const strippedThink = src.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const matches = Array.from(
    strippedThink.matchAll(/<MysticEyeData[^>]*>([\s\S]*?)<\/MysticEyeData>/gi)
  );
  if (matches.length === 0) return null;

  const lastInner = matches[matches.length - 1][1]
    .replace(/^\s*```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  if (!lastInner) return null;

  try {
    const parsed = JSON.parse(lastInner);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return {
      在场: parsed.在场 && typeof parsed.在场 === 'object' ? parsed.在场 : {},
      气运补全: parsed.气运补全 && typeof parsed.气运补全 === 'object' ? parsed.气运补全 : {},
      ext_panels:
        parsed.ext_panels && typeof parsed.ext_panels === 'object' && !Array.isArray(parsed.ext_panels)
          ? parsed.ext_panels
          : {},
    };
  } catch {
    return null;
  }
}

/**
 * Selects at most `MAX_S2_EXT_PANEL_SLOTS` (3) active S2 dynamic-list system fortunes,
 * prioritizing the user's currently focused system tab if present.
 * @param {Record<string, any>} qiyunMap
 * @param {string} [focusedFortuneName]
 */
export function selectFocusedS2Fortunes(qiyunMap, focusedFortuneName = '') {
  const entries = qiyunMap && typeof qiyunMap === 'object' ? Object.entries(qiyunMap) : [];
  const candidates = [];

  for (const [qName, qVal] of entries) {
    if (!qName || qName.startsWith('$') || isQiyunItemSuppressed(qVal)) continue;
    const spec = resolveUserSystemSpec(qName, qVal?.效果);
    if (spec && spec.protocolTier === 'S2' && spec.s2Hint) {
      candidates.push(spec);
    }
  }

  if (focusedFortuneName) {
    candidates.sort((a, b) => {
      if (a.name === focusedFortuneName) return -1;
      if (b.name === focusedFortuneName) return 1;
      return 0;
    });
  }

  return candidates.slice(0, MAX_S2_EXT_PANEL_SLOTS);
}

/**
 * Builds the compact S0/S1/S2 `<MysticEyeData>` instruction prompt for the current turn.
 * Returns `""` when no S1/S2 fortunes are active so pure-combat / pure-S0 runs spend 0 tokens!
 *
 * @param {any} statData
 * @param {{ focusedSystemFortune?: string }} [opts]
 * @returns {string}
 */
export function buildS012MysticEyePrompt(statData, opts = {}) {
  const qiyunMap = statData?.主角?.气运;
  if (!qiyunMap || typeof qiyunMap !== 'object') return '';

  const heroGender = String(statData?.主角?.性别 || '未知').trim();
  const heroIsFemale = /女|坤|雌|female/i.test(heroGender) && !/男/.test(heroGender);

  let hasStarOrbit = false;
  const activeDomains = new Set();
  const missingEffectNames = [];

  for (const [qName, qVal] of Object.entries(qiyunMap)) {
    if (!qName || qName.startsWith('$') || isQiyunItemSuppressed(qVal)) continue;
    if (qName === '好感度显示' || qName === '真·好感度显示') {
      hasStarOrbit = true;
    }
    for (const dom of resolveFortuneVisionDomains(qName, qVal?.效果)) {
      activeDomains.add(dom);
    }
    if (!String(qVal?.效果 || '').trim()) {
      missingEffectNames.push(qName);
    }
  }

  const s2Focused = selectFocusedS2Fortunes(qiyunMap, opts.focusedSystemFortune || '');

  if (!hasStarOrbit && activeDomains.size === 0 && s2Focused.length === 0 && missingEffectNames.length === 0) {
    return '';
  }

  const s1FieldHints = [];
  if (hasStarOrbit) {
    s1FieldHints.push('"性别","模式"("情缘"|"交涉"),"唤醒"(0~100),"状态简评","印记"');
  }
  if (activeDomains.has('obsession')) s1FieldHints.push('"隐藏执念"');
  if (activeDomains.has('acupoint')) s1FieldHints.push('"弱点识破"(["部位｜反应（倍率·检定DC）"])');
  if (activeDomains.has('seethrough')) s1FieldHints.push('"弱点看破","破防建议"');
  if (activeDomains.has('spoiler')) s1FieldHints.push('"剧本剧透"(["事件｜时机与机缘"])');
  if (activeDomains.has('appraisal')) {
    s1FieldHints.push(
      heroIsFemale
        ? '"灵根鉴识"(["乾阳本源/仙姿灵骨品鉴条目"])'
        : '"灵根鉴识"(["灵根骨相/炉鼎秘宝品鉴条目"])'
    );
  }
  if (activeDomains.has('domination')) s1FieldHints.push('"法则支配"');
  if (activeDomains.has('resonance')) s1FieldHints.push('"天机洞察"(["共鸣状态与倍率"])');

  const s2Clause =
    s2Focused.length > 0
      ? `\n- 可选动态槽 "ext_panels"（仅限当前焦点前 ${s2Focused.length} 项）：{ ${s2Focused
          .map((item) => `"${item.name}": { "summary": "一行简评", "items": ["${item.s2Hint}"] }`)
          .join(', ')} }`
      : '';

  const backfillClause =
    missingEffectNames.length > 0
      ? `\n- "气运补全": 为空效果气运 [${missingEffectNames.slice(0, 4).join('、')}] 补齐简明法则描述`
      : '';

  return `<Daoyuan_MysticEye_Rule>
回复末尾在照常完整输出原卡 \`<UpdateVariable>\` 之外（严禁省略或替代原卡变量更新），紧随追加单块紧凑 JSON \`<MysticEyeData>...</MysticEyeData>\`（切勿加代码块围栏）：
- 底层 JSON 键名必须严格锁定为：${s1FieldHints.length > 0 ? `"在场": { "<角色名>": { ${s1FieldHints.join(', ')} } }` : '"在场": {}'}（灵宠目标严禁输出任何情欲/印记词汇；男主视直男走道心攻心博弈文案；女主视男修走阳元破绽/乾阳品鉴文案）。${s2Clause}${backfillClause}
</Daoyuan_MysticEye_Rule>`;
}

/**
 * Synchronizes or clears the SillyTavern extension prompt according to card scope & settings.
 * Guarantee: Non-Daoyuan cards ALWAYS call `setExtensionPrompt(EXT_PROMPT_ID, '', 1, 0)`!
 */
export function syncExtensionPromptWithHost(params) {
  const { stContext, tavernHelper, statData, settings, focusedSystemFortune, isExtraAnalysis } =
    params || {};

  const activeOnDaoyuan =
    Boolean(settings?.enabled !== false) &&
    !isExtraAnalysis &&
    isDaoyuanCardActive(stContext, statData);

  const promptText = activeOnDaoyuan
    ? buildS012MysticEyePrompt(statData, { focusedSystemFortune })
    : '';

  if (stContext && typeof stContext.setExtensionPrompt === 'function') {
    // Position 1 = IN_CHAT, depth = 1 (sits safely above original card depth:0 [mvu_update])
    stContext.setExtensionPrompt(EXT_PROMPT_ID, promptText, 1, 1);
  } else if (tavernHelper && typeof tavernHelper.injectPrompts === 'function') {
    if (!promptText && typeof tavernHelper.uninjectPrompts === 'function') {
      tavernHelper.uninjectPrompts([EXT_PROMPT_ID]);
    } else if (promptText) {
      tavernHelper.injectPrompts([
        {
          id: EXT_PROMPT_ID,
          position: 'in_chat',
          depth: 1,
          role: 'system',
          content: promptText,
        },
      ]);
    }
  }

  return { activeOnDaoyuan, promptText };
}

/**
 * Non-destructive DOM purifier: hides `<MysticEyeData>` / `<Daoyuan_MysticEye_Rule>` / legacy `<htmlcontent>`
 * inside rendered chat `.mes_text` nodes while NEVER touching `<StatusPlaceHolderImpl/>` or `<UpdateVariable>`.
 * @param {ParentNode | null | undefined} rootDoc
 */
export function purifyMysticEyeDomNodes(rootDoc) {
  if (!rootDoc || typeof rootDoc.querySelectorAll !== 'function') return;
  const SAFE_HIDE_TAGS = new Set(['MYSTICEYEDATA', 'DAOYUAN_MYSTICEYE_RULE', 'HTMLCONTENT']);

  rootDoc.querySelectorAll('.mes_text').forEach((mesEl) => {
    Array.from(mesEl.children || []).forEach((child) => {
      const tagUpper = String(child.tagName || '').toUpperCase();
      if (SAFE_HIDE_TAGS.has(tagUpper)) {
        child.style.display = 'none';
        return;
      }
      if (tagUpper === 'P' || tagUpper === 'PRE' || tagUpper === 'CODE') {
        const txt = String(child.textContent || '').trim();
        if (
          /^<MysticEyeData[\s>]/i.test(txt) &&
          (txt.endsWith('</MysticEyeData>') || !txt.includes('<UpdateVariable'))
        ) {
          child.style.display = 'none';
        }
      }
    });
  });
}
