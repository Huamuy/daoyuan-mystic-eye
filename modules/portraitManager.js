/**
 * Five-Layer Portrait Engine for 《道渊 5.5》 SillyTavern Native Extension (v1.0.0, 1:1 v0.28 Fidelity).
 *
 * Layer 1: User Custom Portraits in IndexedDB (`nyp_daoyuan_custom_portraits_db` -> `portraits`)
 *          - Single upload, URL binding, reset, batch pack JSON & multi-file import/export
 *          - Lossless `.webp` passthrough (MIME / extension / RIFF..WEBP magic bytes -> ZERO Canvas re-encoding!)
 * Layer 2: 187 Canonical Character Registry (`DAOYUAN_CANONICAL_CHAR_REGISTRY`, incl. single-char `祈` ID 316)
 *          + `normalizePortraitAssetKey` + `pickBestVariantPortrait`
 * Layer 3: Daoyuan Native APIs & Official Image Cache (`DaoyuanWorkshopAPI.getImages()`,
 *          `daoyuan_portrait_preferences_v2`, IndexedDB `daoyuan_status_assets`, `daoyuan_images_cache_v2`
 *          + `OFFICIAL_IMAGES_URLS` jsDelivr / GitHub Raw 8s timeout fallback)
 * Layer 4: Sibling StatusBar Memory Pools + Zero-Decode Local IDB/CacheStorage Index with 60-Slot LRU
 *          + `#chat` / iframe DOM Sniffer (`fetch(blobUrl)` lossless raw Blob clone) + ST Native Avatars
 * Layer 5: Dead-Link Self-Healer (`evictDeadLocalBlobAndHeal`) + Built-In Ink-Seal SVG Crest Fallback
 */

export const CUSTOM_PORTRAIT_DB_NAME = 'nyp_daoyuan_custom_portraits_db';
export const CUSTOM_PORTRAIT_STORE = 'portraits';
export const DAOYUAN_IMAGES_CACHE_KEY = 'daoyuan_images_cache_v2';
export const DAOYUAN_PORTRAIT_PREFS_KEY = 'daoyuan_portrait_preferences_v2';
export const DAOYUAN_STATUS_ASSETS_DB = 'daoyuan_status_assets';
export const DAOYUAN_STATUS_ASSETS_STORE = 'portrait_images';

export const OFFICIAL_IMAGES_URLS = [
  'https://cdn.jsdelivr.net/gh/daoyuan-assets/daoyuan-portraits@main/images.json',
  'https://raw.githubusercontent.com/daoyuan-assets/daoyuan-portraits/main/images.json',
];

export const DAOYUAN_CANONICAL_CHAR_REGISTRY = [
  { id: '2', name: '林若悠' }, { id: '3', name: '宫银叶' }, { id: '6', name: '慕欣心' },
  { id: '11', name: '青衣' }, { id: '37', name: '幽悦' }, { id: '38', name: '凌月' },
  { id: '39', name: '阴罗' }, { id: '40', name: '晚絮' }, { id: '41', name: '瑶汐' },
  { id: '42', name: '林雪' }, { id: '43', name: '白薇' }, { id: '44', name: '苏清雪' },
  { id: '45', name: '玄虚' }, { id: '46', name: '陆雪琪' }, { id: '47', name: '紫薇' },
  { id: '48', name: '曦和' }, { id: '49', name: '绯月' }, { id: '50', name: '天妤' },
  { id: '51', name: '叶清' }, { id: '52', name: '龙傲飞' }, { id: '53', name: '苏沐雪' },
  { id: '54', name: '叶冰' }, { id: '55', name: '炎帝' }, { id: '56', name: '秦心' },
  { id: '57', name: '红绡' }, { id: '58', name: '苏琉璃' }, { id: '59', name: '秦无夜' },
  { id: '60', name: '云舒窈' }, { id: '61', name: '大衍' }, { id: '62', name: '烈阳' },
  { id: '63', name: '构军' }, { id: '64', name: '林欣' }, { id: '65', name: '慧空' },
  { id: '66', name: '般若' }, { id: '68', name: '韩月灵' }, { id: '69', name: '林妙音' },
  { id: '70', name: '广慧' }, { id: '71', name: '幽梦' }, { id: '72', name: '噬魂' },
  { id: '80', name: '冰凤' }, { id: '81', name: '姬紫月' }, { id: '82', name: '苏媚' },
  { id: '83', name: '萧婉儿' }, { id: '84', name: '姬昊天' }, { id: '85', name: '李牧' },
  { id: '86', name: '萧衍' }, { id: '88', name: '青练' }, { id: '94', name: '敖凌霜' },
  { id: '95', name: '袁琪' }, { id: '96', name: '孔灵月' }, { id: '97', name: '蛛心儿' },
  { id: '106', name: '苏千媚' }, { id: '113', name: '江楚楚' }, { id: '116', name: '苏灿灿' },
  { id: '117', name: '苏辰' }, { id: '118', name: '慕清弦' }, { id: '119', name: '温月清' },
  { id: '120', name: '温小暖' }, { id: '135', name: '玖柒' }, { id: '139', name: '韩立' },
  { id: '140', name: '南宫婉' }, { id: '141', name: '银月' }, { id: '149', name: '石昊' },
  { id: '150', name: '白小纯' }, { id: '151', name: '侯小妹' }, { id: '152', name: '古月方源' },
  { id: '153', name: '宋文' }, { id: '154', name: '商心慈' }, { id: '166', name: '嫣雨烟' },
  { id: '167', name: '唐弎' }, { id: '168', name: '银黎' }, { id: '169', name: '红蝶' },
  { id: '170', name: '王林' }, { id: '171', name: '楚星绾' }, { id: '173', name: '灵玥' },
  { id: '174', name: '上官玥' }, { id: '187', name: '秦浅月' }, { id: '190', name: '许千寻' },
  { id: '191', name: '玄清' }, { id: '192', name: '柳依依' }, { id: '193', name: '顾长枫' },
  { id: '194', name: '萧玉寒' }, { id: '195', name: '苏清禾' }, { id: '196', name: '云糯糯' },
  { id: '197', name: '苏绾影' }, { id: '198', name: 'LB阮阮' }, { id: '199', name: '叶倾心' },
  { id: '200', name: '汐怡' }, { id: '201', name: '桃夭夭' }, { id: '202', name: '顾幽梵' },
  { id: '203', name: '苏珞刹' }, { id: '204', name: '霖仙怡' }, { id: '205', name: '冥霜儿' },
  { id: '206', name: '楚玉璃' }, { id: '207', name: '白玖璃' }, { id: '208', name: '青木璇' },
  { id: '209', name: '璃杏' }, { id: '210', name: '杜月菲' }, { id: '211', name: '慕容无尘' },
  { id: '212', name: '慕容初袖' }, { id: '213', name: '慕容落羽' }, { id: '214', name: '萌梦' },
  { id: '215', name: '钰仙儿' }, { id: '216', name: '青渝' }, { id: '217', name: '齐天麟' },
  { id: '218', name: '风梧音' }, { id: '219', name: '秦汐雅' }, { id: '220', name: '凌天辰' },
  { id: '221', name: '凌紫嫣' }, { id: '222', name: '叶婷' }, { id: '224', name: '舞弦琴' },
  { id: '232', name: '星宿' }, { id: '233', name: '红莲' }, { id: '235', name: '南可熙' },
  { id: '236', name: '凤灵儿' }, { id: '237', name: '公孙清' }, { id: '241', name: '魏喑' },
  { id: '251', name: '乔梦玉' }, { id: '252', name: '元容' }, { id: '253', name: '玄璃' },
  { id: '254', name: '阳宇' }, { id: '255', name: '林寒绾' }, { id: '256', name: '朱离' },
  { id: '257', name: '侯景' }, { id: '258', name: '长孙镜华' }, { id: '259', name: '柳青螭' },
  { id: '260', name: '希夷' }, { id: '261', name: '辟易川' }, { id: '262', name: '欧阳灵' },
  { id: '263', name: '黑姬结灯' }, { id: '264', name: '李未晞' }, { id: '265', name: '阴丽华' },
  { id: '266', name: '九歌' }, { id: '267', name: '晏青' }, { id: '268', name: '小D' },
  { id: '269', name: '白祈昼' }, { id: '271', name: '璃宫花火' }, { id: '272', name: '紫澪' },
  { id: '276', name: '金玉满' }, { id: '277', name: '小翠' }, { id: '278', name: '万金柝' },
  { id: '279', name: '万璇玑' }, { id: '280', name: '叶焚渊' }, { id: '281', name: '小显示' },
  { id: '282', name: '海伊' }, { id: '283', name: '柳舞蝶' }, { id: '284', name: '白疏影' },
  { id: '287', name: '李溯' }, { id: '288', name: '百铃' }, { id: '289', name: '樊月汐' },
  { id: '290', name: '卡斯蒂利亚·哈布斯堡' }, { id: '291', name: '君姝' }, { id: '292', name: '代安池' },
  { id: '293', name: '桃幽' }, { id: '294', name: '颜小落' }, { id: '295', name: '桃夭诺' },
  { id: '296', name: '苏慕渊' }, { id: '297', name: '姬觅弥' }, { id: '298', name: '燕重微' },
  { id: '299', name: '林素铃' }, { id: '300', name: '李铭' }, { id: '301', name: '苏清漪' },
  { id: '303', name: '姜梦' }, { id: '304', name: '云初未来' }, { id: '305', name: '白倾颜' },
  { id: '306', name: '顾清清' }, { id: '307', name: '萝敏' }, { id: '308', name: '檀虹羽' },
  { id: '309', name: '尹熙雯' }, { id: '310', name: '岚清影' }, { id: '311', name: '岚德' },
  { id: '312', name: '艾瑟莉雅' }, { id: '313', name: '谭茜' }, { id: '314', name: '残无心' },
  { id: '315', name: '毋忘' }, { id: '316', name: '祈' }, { id: '317', name: '龙清宛' },
  { id: '318', name: '苏半夏' }, { id: '319', name: '洛挽心' }, { id: '320', name: '叶云娇' },
  { id: '321', name: '夜魅魇' }, { id: '322', name: '古娜扎' }, { id: '323', name: '苏灵素' },
  { id: '324', name: '白玖' }, { id: '325', name: '白噗噜' }, { id: '326', name: '天铭虚' },
  { id: '327', name: '文十七' },
];

const CANONICAL_ID_BY_NAME = new Map();
const CANONICAL_NAME_BY_ID = new Map();
for (const entry of DAOYUAN_CANONICAL_CHAR_REGISTRY) {
  CANONICAL_ID_BY_NAME.set(entry.name, entry.id);
  CANONICAL_NAME_BY_ID.set(String(entry.id), entry.name);
}

const HERO_ALIAS_KEYS = ['主角', '__user__', 'user', 'User', '玩家', '道友'];
const MAX_LRU_HYDRATED = 60;
const MAX_NON_WEBP_DIM = 960;

/**
 * Checks whether a Blob, File, URL, data URI, or magic byte buffer represents a WebP image.
 * Used to enforce 100% lossless `.webp` passthrough (preserving alpha & animated WebP frames without Canvas).
 * @param {Blob | File | string | { type?: string, name?: string } | null} fileOrBlob
 * @param {string} [nameOrUrl]
 * @param {Uint8Array | null} [headerBytes]
 */
export function isWebpSource(fileOrBlob, nameOrUrl = '', headerBytes = null) {
  if (typeof fileOrBlob === 'string') {
    const str = fileOrBlob.trim();
    if (/^data:image\/webp(?:;|,)/i.test(str) || /\.webp(?:[?#].*)?$/i.test(str)) {
      return true;
    }
  }
  if (fileOrBlob && typeof fileOrBlob.type === 'string' && /image\/webp/i.test(fileOrBlob.type)) {
    return true;
  }
  const s = String(nameOrUrl || (fileOrBlob && typeof fileOrBlob.name === 'string' ? fileOrBlob.name : '') || '').trim();
  if (/^data:image\/webp(?:;|,)/i.test(s) || /\.webp(?:[?#].*)?$/i.test(s)) {
    return true;
  }
  if (headerBytes && headerBytes.length >= 12) {
    // RIFF .... WEBP
    if (
      headerBytes[0] === 0x52 && headerBytes[1] === 0x49 && headerBytes[2] === 0x46 && headerBytes[3] === 0x46 &&
      headerBytes[8] === 0x57 && headerBytes[9] === 0x45 && headerBytes[10] === 0x42 && headerBytes[11] === 0x50
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Inspects first 12 bytes of a Blob/File/Uint8Array asynchronously to catch renamed/MIME-less WebP files.
 * @param {Blob | Uint8Array} blob
 * @returns {Promise<boolean>}
 */
export async function detectWebpMagic(blob) {
  if (!blob) return false;
  if (blob instanceof Uint8Array) {
    return isWebpSource(null, '', blob);
  }
  if (isWebpSource(blob, blob.name || '')) return true;
  try {
    const slice = blob.slice(0, 12);
    const buf = typeof slice.arrayBuffer === 'function'
      ? await slice.arrayBuffer()
      : await new Promise((resolve, reject) => {
          const fr = new FileReader();
          fr.onload = () => resolve(fr.result);
          fr.onerror = () => reject(fr.error);
          fr.readAsArrayBuffer(slice);
        });
    return isWebpSource(blob, blob.name || '', new Uint8Array(buf));
  } catch {
    return false;
  }
}

export function normalizePortraitAssetKey(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  if (HERO_ALIAS_KEYS.includes(s)) return '__user__';
  // Strip common honorifics / parenthetical tags / extensions
  const stripped = s
    .replace(/\.(?:webp|png|jpe?g|gif|avif|bmp|svg)(?:[?#].*)?$/i, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/^(?:道侣|人物|灵宠|仙子|前辈|师姐|师妹|师尊|宗主|长老)[:：_\-\s]+/, '')
    .replace(/[_\-\s]+(?:normal|default|base|idle|happy|shy|blush|battle|daolv|nsfw|alt|\d+)$/i, '')
    .trim();
  if (!stripped) return s;
  if (CANONICAL_NAME_BY_ID.has(stripped)) {
    return CANONICAL_NAME_BY_ID.get(stripped);
  }
  const numPrefix = stripped.match(/^(\d{1,4})(?:[_\-\s]|$)/);
  if (numPrefix && CANONICAL_NAME_BY_ID.has(numPrefix[1])) {
    return CANONICAL_NAME_BY_ID.get(numPrefix[1]);
  }
  if (CANONICAL_ID_BY_NAME.has(stripped)) {
    return stripped;
  }
  // Exact substring match for canonical names (>= 2 chars to avoid accidental single-char false hits)
  for (const entry of DAOYUAN_CANONICAL_CHAR_REGISTRY) {
    if (entry.name.length >= 2 && stripped.includes(entry.name)) {
      return entry.name;
    }
  }
  return stripped;
}

const GENERIC_BANNER_OR_COVER_RE =
  /(?:道渊(?:5\.5)?|状态栏|封面|横幅|标题图|背景图|logo|banner|cover|header_bg|title_bg|status_bg|watermark|bg_banner)/i;

/**
 * Checks whether a portrait URL or label looks like a generic world-card cover, status-bar banner,
 * or decorative background rather than an individual character portrait.
 */
export function isGenericBannerOrCoverPortrait(url, nameHint = '') {
  const u = String(url || '').trim();
  const hint = String(nameHint || '').trim();
  if (!u) return true;
  let decodedUrl = u;
  try {
    decodedUrl = decodeURIComponent(u);
  } catch {
    decodedUrl = u;
  }
  if (/\/characters\/[^/]*道渊/i.test(decodedUrl)) return true;
  if (GENERIC_BANNER_OR_COVER_RE.test(decodedUrl) && !CANONICAL_ID_BY_NAME.has(normalizePortraitAssetKey(hint))) {
    return true;
  }
  if (hint && GENERIC_BANNER_OR_COVER_RE.test(hint) && !CANONICAL_ID_BY_NAME.has(normalizePortraitAssetKey(hint))) {
    return true;
  }
  return false;
}

export function isPlaceholderPortraitSrc(url) {
  const s = String(url || '').trim();
  if (!s) return true;
  if (/^(?:none|null|undefined|about:blank)$/i.test(s)) return true;
  if (/^data:image\/svg\+xml/i.test(s) && s.includes('nyp-crest-svg')) return true;
  return false;
}

export function isValidPortraitSrc(url) {
  const s = String(url || '').trim();
  if (!s || isPlaceholderPortraitSrc(s)) return false;
  return /^(?:https?:\/\/|data:image\/|blob:|\/|\.\.?\/)/i.test(s);
}

/**
 * Generates an inline lossless SVG Xianxia ink-seal portrait fallback (never breaks, zero network requests).
 */
export function buildXianxiaCrestSvgDataUri(label, opts = {}) {
  const safeLabel = String(label || '道').trim().slice(0, 2) || '道';
  const isUser = Boolean(opts.isUser);
  const isDaolv = Boolean(opts.isDaolv);
  const bg1 = isUser ? '#172d29' : isDaolv ? '#241b2a' : '#132421';
  const bg2 = isUser ? '#0b1715' : isDaolv ? '#130e18' : '#0b1614';
  const ring = isDaolv ? '#E88378' : '#E2C285';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" data-nyp-crest="nyp-crest-svg" viewBox="0 0 240 320">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="240" height="320" fill="url(#g)"/>
    <circle cx="120" cy="134" r="56" fill="rgba(226,194,133,0.06)" stroke="${ring}" stroke-opacity="0.45" stroke-width="1.5"/>
    <circle cx="120" cy="134" r="46" fill="none" stroke="${ring}" stroke-opacity="0.22" stroke-width="1" stroke-dasharray="4 4"/>
    <text x="120" y="148" text-anchor="middle" fill="${ring}" font-size="38" font-family="serif" font-weight="700">${safeLabel.replace(/[<>&"']/g, '')}</text>
    <text x="120" y="236" text-anchor="middle" fill="#9EB5B0" font-size="13" font-family="sans-serif" opacity="0.82">${isUser ? '道躯法相' : '待绘灵图'}</text>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

/**
 * Picks the best matching portrait URL from a variant list or variant object based on character state/daolv/arousal.
 */
export function pickBestVariantPortrait(variants, charMeta = {}) {
  if (!variants) return '';
  if (typeof variants === 'string') return isValidPortraitSrc(variants) ? variants : '';
  if (Array.isArray(variants)) {
    const valid = variants.filter((v) => {
      const u = typeof v === 'string' ? v : v?.url || v?.src || '';
      return isValidPortraitSrc(u);
    });
    if (valid.length === 0) return '';
    if (valid.length === 1) return typeof valid[0] === 'string' ? valid[0] : valid[0].url || valid[0].src;
    const statusText = `${charMeta?.status || ''} ${charMeta?.relation || ''} ${charMeta?.isDaolv ? '道侣' : ''}`;
    const wantIntimate = /道侣|双修|情动|动情|羞|媚|合欢/.test(statusText);
    const wantBattle = /战斗|受伤|危|怒|杀|交锋/.test(statusText);
    for (const item of valid) {
      const tag = typeof item === 'string' ? item : `${item.tag || ''} ${item.label || ''} ${item.url || ''}`;
      if (wantIntimate && /daolv|shy|blush|intimate|道侣|媚|羞/i.test(tag)) {
        return typeof item === 'string' ? item : item.url || item.src;
      }
      if (wantBattle && /battle|combat|angry|战|怒/i.test(tag)) {
        return typeof item === 'string' ? item : item.url || item.src;
      }
    }
    const first = valid[0];
    return typeof first === 'string' ? first : first.url || first.src;
  }
  if (typeof variants === 'object') {
    if (isValidPortraitSrc(variants.url || variants.src)) return variants.url || variants.src;
    const list = Object.entries(variants).map(([k, v]) => ({
      tag: k,
      url: typeof v === 'string' ? v : v?.url || v?.src || '',
    }));
    return pickBestVariantPortrait(list, charMeta);
  }
  return '';
}

async function blobToDataUrl(blob, forcedMime = '') {
  const normalizeMime = (rawUrl) => {
    if (!forcedMime || !rawUrl.startsWith('data:')) return rawUrl;
    const commaIdx = rawUrl.indexOf(',');
    if (commaIdx < 0) return rawUrl;
    const head = rawUrl.slice(0, commaIdx);
    if (!head.includes(forcedMime)) {
      return `data:${forcedMime};base64${rawUrl.slice(commaIdx)}`;
    }
    return rawUrl;
  };
  if (typeof FileReader !== 'undefined') {
    const res = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });
    return normalizeMime(res);
  }
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  const b64 = typeof btoa === 'function' ? btoa(binary) : '';
  const mime = forcedMime || blob.type || 'application/octet-stream';
  return `data:${mime};base64,${b64}`;
}

/**
 * Converts a File/Blob to a persisted DataURL with 100% lossless `.webp` passthrough.
 * - WebP (including transparent & animated WebP) ALWAYS bypasses `<canvas>` completely!
 * - Non-WebP oversized images (> 960px or > 1.8MB) may gently scale down via `<canvas>` to keep IDB lean.
 * @param {Blob | File} fileOrBlob
 * @param {{ nameHint?: string, skipCanvasResize?: boolean }} [opts]
 * @returns {Promise<{ dataUrl: string, preservedLosslessWebp: boolean, mime: string }>}
 */
export async function encodePortraitBlobLosslessAware(fileOrBlob, opts = {}) {
  const nameHint = String(opts.nameHint || fileOrBlob?.name || '').trim();
  const isWebp = (await detectWebpMagic(fileOrBlob)) || isWebpSource(fileOrBlob, nameHint);
  if (isWebp) {
    // HARD REDLINE: ZERO <canvas> re-encoding for WebP (preserves alpha + animated WebP frames!)
    const dataUrl = await blobToDataUrl(fileOrBlob, 'image/webp');
    return { dataUrl, preservedLosslessWebp: true, mime: 'image/webp' };
  }

  const rawDataUrl = await blobToDataUrl(fileOrBlob);
  if (
    opts.skipCanvasResize ||
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    (fileOrBlob.size || 0) <= 1_400_000
  ) {
    return {
      dataUrl: rawDataUrl,
      preservedLosslessWebp: false,
      mime: fileOrBlob.type || 'image/png',
    };
  }

  // Gentle resize only for very large non-WebP PNG/JPEG files
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = rawDataUrl;
    });
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w <= MAX_NON_WEBP_DIM && h <= MAX_NON_WEBP_DIM) {
      return { dataUrl: rawDataUrl, preservedLosslessWebp: false, mime: fileOrBlob.type || 'image/png' };
    }
    const scale = MAX_NON_WEBP_DIM / Math.max(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return { dataUrl: rawDataUrl, preservedLosslessWebp: false, mime: fileOrBlob.type || 'image/png' };
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const targetMime = /png/i.test(fileOrBlob.type || '') ? 'image/png' : 'image/jpeg';
    const resized = canvas.toDataURL(targetMime, 0.9);
    return { dataUrl: resized || rawDataUrl, preservedLosslessWebp: false, mime: targetMime };
  } catch {
    return { dataUrl: rawDataUrl, preservedLosslessWebp: false, mime: fileOrBlob.type || 'image/png' };
  }
}

/**
 * Lossless `#chat` `blob:` URL cloner:
 * Always attempts `fetch(blobUrl).then(r => r.blob())` -> `FileReader.readAsDataURL(blob)` FIRST,
 * preserving WebP alpha & animation 100% losslessly without touching `<canvas>`.
 * Only falls back to `<canvas>` if `fetch` fails on non-WebP images.
 * @param {string} srcUrl
 * @param {HTMLImageElement | null} [imgEl]
 * @returns {Promise<string>}
 */
export async function cloneBlobImgLossless(srcUrl, imgEl = null) {
  const s = String(srcUrl || '').trim();
  if (!s) return '';
  if (s.startsWith('data:image/')) return s;

  if (s.startsWith('blob:') && typeof fetch === 'function') {
    try {
      const resp = await fetch(s);
      if (resp.ok) {
        const blob = await resp.blob();
        const encoded = await encodePortraitBlobLosslessAware(blob, {
          nameHint: s,
          skipCanvasResize: true,
        });
        if (encoded.dataUrl) return encoded.dataUrl;
      }
    } catch {
      // fall through only for non-WebP
    }
  }

  if (isWebpSource(null, s)) {
    // Never canvas-re-encode WebP
    return s;
  }

  if (imgEl && imgEl.complete && imgEl.naturalWidth > 0 && typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(imgEl.naturalWidth, MAX_NON_WEBP_DIM);
      canvas.height = Math.round((imgEl.naturalHeight / imgEl.naturalWidth) * canvas.width);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(imgEl, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/png');
      }
    } catch {
      // tainted canvas -> return original src
    }
  }
  return s;
}

function openCustomIdb(dbName = CUSTOM_PORTRAIT_DB_NAME, storeName = CUSTOM_PORTRAIT_STORE) {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    try {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(storeName)) {
          db.createObjectStore(storeName);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IDB open failed'));
    } catch (err) {
      reject(err);
    }
  });
}

function openExistingIdbReadonly(dbName) {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(dbName);
      let abortedNew = false;
      req.onupgradeneeded = () => {
        abortedNew = true;
        try {
          req.transaction?.abort();
        } catch {
          // ignore
        }
      };
      req.onsuccess = () => {
        if (abortedNew) {
          try { req.result.close(); } catch {}
          resolve(null);
        } else {
          resolve(req.result);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Creates a full Five-Layer Portrait Manager instance shared by SillyTavern Native Extension & AI Studio Sandbox.
 */
export function createPortraitManager(opts = {}) {
  const win = opts.win || (typeof window !== 'undefined' ? window : globalThis);
  const doc = opts.doc || win?.document || null;
  const dbName = opts.dbName || CUSTOM_PORTRAIT_DB_NAME;
  const autoSniff = opts.autoSniff !== false;
  const getStContext = typeof opts.getStContext === 'function' ? opts.getStContext : () => win?.SillyTavern?.getContext?.() || null;

  /** @type {Map<string, { url: string, sourceType: string, label: string, updatedAt: number }>} */
  const customMap = new Map();
  /** @type {Map<string, any>} */
  const nativeApiMap = new Map();
  /** @type {Map<string, any>} */
  const officialCacheMap = new Map();
  /** @type {Map<string, any>} */
  const siblingPoolMap = new Map();
  /** @type {Map<string, string>} */
  const domSniffMap = new Map();
  /** @type {Map<string, string>} */
  const seedFallbackMap = new Map();
  /** @type {Set<string>} */
  const deadUrlSet = new Set();

  // Zero-decode local library index & 60-slot LRU hydrated cache
  /** @type {Array<{ id: string, key: string, normKey: string, labelHint: string, sourceType: string, url?: string, dbName?: string, storeName?: string, rawKey?: any, cacheName?: string }>} */
  let localLibIndex = [];
  /** @type {Map<string, string>} */
  const lruHydratedMap = new Map();

  let portraitRev = 1;
  let initialized = false;
  let destroyed = false;
  /** @type {Set<(rev: number, reason: string) => void>} */
  const listeners = new Set();

  if (opts.seedPortraits && typeof opts.seedPortraits === 'object') {
    for (const [k, v] of Object.entries(opts.seedPortraits)) {
      if (typeof v === 'string' && isValidPortraitSrc(v)) {
        seedFallbackMap.set(k, v);
        const nk = normalizePortraitAssetKey(k);
        if (nk) seedFallbackMap.set(nk, v);
      }
    }
  }

  function bumpRevision(reason = 'update') {
    portraitRev += 1;
    for (const cb of listeners) {
      try {
        cb(portraitRev, reason);
      } catch {
        // isolate subscriber errors
      }
    }
  }

  function touchLru(entryId, dataUrl) {
    if (!entryId || !dataUrl) return;
    if (lruHydratedMap.has(entryId)) lruHydratedMap.delete(entryId);
    lruHydratedMap.set(entryId, dataUrl);
    while (lruHydratedMap.size > MAX_LRU_HYDRATED) {
      const oldestKey = lruHydratedMap.keys().next().value;
      lruHydratedMap.delete(oldestKey);
    }
  }

  async function loadCustomPortraitsFromIdb() {
    try {
      const db = await openCustomIdb(dbName, CUSTOM_PORTRAIT_STORE);
      await new Promise((resolve) => {
        const tx = db.transaction(CUSTOM_PORTRAIT_STORE, 'readonly');
        const store = tx.objectStore(CUSTOM_PORTRAIT_STORE);
        const curReq = store.openCursor();
        curReq.onsuccess = () => {
          const cur = curReq.result;
          if (!cur) {
            resolve();
            return;
          }
          const k = String(cur.key || '').trim();
          const val = cur.value;
          const url = typeof val === 'string' ? val : val?.url || val?.dataUrl || '';
          if (k && isValidPortraitSrc(url)) {
            const entry = {
              url,
              sourceType: typeof val === 'object' && val?.sourceType ? val.sourceType : 'custom',
              label: typeof val === 'object' && val?.label ? val.label : k,
              updatedAt: typeof val === 'object' && val?.updatedAt ? val.updatedAt : Date.now(),
            };
            customMap.set(k, entry);
            const nk = normalizePortraitAssetKey(k);
            if (nk && !customMap.has(nk)) customMap.set(nk, entry);
          }
          cur.continue();
        };
        curReq.onerror = () => resolve();
      });
      try { db.close(); } catch {}
    } catch {
      // IDB unavailable (e.g. private mode or Node unit tests)
    }
  }

  async function persistCustomRecord(charKey, record) {
    const cleanKey = String(charKey || '').trim();
    if (!cleanKey) return;
    customMap.set(cleanKey, record);
    const nk = normalizePortraitAssetKey(cleanKey);
    if (nk) customMap.set(nk, record);
    deadUrlSet.delete(record.url);

    try {
      const db = await openCustomIdb(dbName, CUSTOM_PORTRAIT_STORE);
      await new Promise((resolve, reject) => {
        const tx = db.transaction(CUSTOM_PORTRAIT_STORE, 'readwrite');
        tx.objectStore(CUSTOM_PORTRAIT_STORE).put(record, cleanKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      try { db.close(); } catch {}
    } catch {
      // keep in memory map if IDB blocked
    }
    rebuildLocalLibraryIndex();
    bumpRevision('custom-save');
  }

  async function deleteCustomPortrait(charKey) {
    const cleanKey = String(charKey || '').trim();
    if (!cleanKey) return;
    const nk = normalizePortraitAssetKey(cleanKey);
    customMap.delete(cleanKey);
    if (nk) customMap.delete(nk);
    if (HERO_ALIAS_KEYS.includes(cleanKey)) {
      for (const alias of HERO_ALIAS_KEYS) customMap.delete(alias);
    }

    try {
      const db = await openCustomIdb(dbName, CUSTOM_PORTRAIT_STORE);
      await new Promise((resolve) => {
        const tx = db.transaction(CUSTOM_PORTRAIT_STORE, 'readwrite');
        const store = tx.objectStore(CUSTOM_PORTRAIT_STORE);
        store.delete(cleanKey);
        if (nk && nk !== cleanKey) store.delete(nk);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      try { db.close(); } catch {}
    } catch {
      // ignore
    }
    rebuildLocalLibraryIndex();
    bumpRevision('custom-reset');
  }

  function ingestImageDict(targetMap, dict) {
    if (!dict || typeof dict !== 'object') return;
    for (const [rawKey, rawVal] of Object.entries(dict)) {
      if (!rawKey || rawKey.startsWith('$')) continue;
      const nk = normalizePortraitAssetKey(rawKey);
      if (typeof rawVal === 'string' && isValidPortraitSrc(rawVal)) {
        targetMap.set(rawKey, rawVal);
        if (nk) targetMap.set(nk, rawVal);
      } else if (Array.isArray(rawVal) || (rawVal && typeof rawVal === 'object')) {
        targetMap.set(rawKey, rawVal);
        if (nk) targetMap.set(nk, rawVal);
      }
    }
  }

  async function scanDaoyuanNativePortraitApis() {
    let changed = false;
    const prevSize = nativeApiMap.size;

    // 1. DaoyuanWorkshopAPI.getImages()
    try {
      const api = win?.DaoyuanWorkshopAPI || win?.parent?.DaoyuanWorkshopAPI;
      if (api && typeof api.getImages === 'function') {
        const imgs = await Promise.resolve(api.getImages());
        ingestImageDict(nativeApiMap, imgs);
      }
    } catch {
      // ignore
    }

    // 2. localStorage['daoyuan_portrait_preferences_v2']
    try {
      const rawPrefs = win?.localStorage?.getItem(DAOYUAN_PORTRAIT_PREFS_KEY);
      if (rawPrefs) {
        const prefs = JSON.parse(rawPrefs);
        if (prefs?.customImages) ingestImageDict(nativeApiMap, prefs.customImages);
        if (prefs?.activeThemes) ingestImageDict(nativeApiMap, prefs.activeThemes);
      }
    } catch {
      // ignore
    }

    // 3. localStorage['daoyuan_images_cache_v2']
    try {
      const rawCache = win?.localStorage?.getItem(DAOYUAN_IMAGES_CACHE_KEY);
      if (rawCache) {
        const parsed = JSON.parse(rawCache);
        const dict = parsed?.images || parsed?.data || parsed;
        ingestImageDict(officialCacheMap, dict);
      }
    } catch {
      // ignore
    }

    // 4. Original card IndexedDB `daoyuan_status_assets` -> `portrait_images`
    try {
      const db = await openExistingIdbReadonly(DAOYUAN_STATUS_ASSETS_DB);
      if (db && db.objectStoreNames.contains(DAOYUAN_STATUS_ASSETS_STORE)) {
        await new Promise((resolve) => {
          const tx = db.transaction(DAOYUAN_STATUS_ASSETS_STORE, 'readonly');
          const store = tx.objectStore(DAOYUAN_STATUS_ASSETS_STORE);
          const req = store.openKeyCursor ? store.openKeyCursor() : store.openCursor();
          req.onsuccess = () => {
            const cur = req.result;
            if (!cur) {
              resolve();
              return;
            }
            const rawKey = String(cur.key || '');
            const normKey = normalizePortraitAssetKey(rawKey);
            if (rawKey) {
              localLibIndex.push({
                id: `idb:${DAOYUAN_STATUS_ASSETS_DB}:${rawKey}`,
                key: rawKey,
                normKey: normKey || rawKey,
                labelHint: normKey || rawKey,
                sourceType: 'daoyuan-idb',
                dbName: DAOYUAN_STATUS_ASSETS_DB,
                storeName: DAOYUAN_STATUS_ASSETS_STORE,
                rawKey: cur.key,
              });
            }
            cur.continue();
          };
          req.onerror = () => resolve();
        });
        try { db.close(); } catch {}
      }
    } catch {
      // ignore
    }

    // 5. Card / Lorebook offline portrait alias dicts (non-blocking scan, strictly skips world cover)
    try {
      const ctx = getStContext();
      const ch = Array.isArray(ctx?.characters) ? ctx.characters[ctx.characterId] : null;
      const extData = ch?.data?.extensions || ch?.extensions || {};
      const candidateDicts = [
        extData?.daoyuan_portraits,
        extData?.portraits,
        extData?.nyp_portraits,
        ctx?.extensionSettings?.daoyuan_portraits,
      ];
      for (const dict of candidateDicts) {
        if (dict && typeof dict === 'object') {
          ingestImageDict(nativeApiMap, dict);
        }
      }
    } catch {
      // ignore
    }

    // 6. Browser CacheStorage zero-decode index (daoyuan / portrait image caches)
    try {
      if (typeof win?.caches?.keys === 'function') {
        const cacheNames = await win.caches.keys();
        for (const cName of cacheNames) {
          if (!/daoyuan|portrait|image|status/i.test(cName)) continue;
          try {
            const cache = await win.caches.open(cName);
            const reqs = await cache.keys();
            for (const req of reqs) {
              const reqUrl = String(req?.url || '');
              if (!/\.(?:webp|png|jpe?g|avif)(?:[?#].*)?$/i.test(reqUrl)) continue;
              if (isGenericBannerOrCoverPortrait(reqUrl)) continue;
              const seg = decodeURIComponent((reqUrl.split('/').pop() || '').split(/[?#]/)[0]);
              const nk = normalizePortraitAssetKey(seg);
              if (!nk || nk.length > 24) continue;
              if (!nativeApiMap.has(nk)) {
                nativeApiMap.set(nk, reqUrl);
              }
            }
          } catch {
            // ignore individual cache error
          }
        }
      }
    } catch {
      // ignore CacheStorage unavailable
    }

    if (nativeApiMap.size !== prevSize) changed = true;
    return changed;
  }

  function scanSiblingStatusBarMemoryPortraits() {
    const scopes = [win];
    try {
      if (win?.parent && win.parent !== win) scopes.push(win.parent);
    } catch {
      // cross-origin ignore
    }
    const propNames = ['portraitPools', 'charPortraits', 'charPortraitsMap', 'specialPortraits'];
    for (const sc of scopes) {
      if (!sc) continue;
      for (const prop of propNames) {
        try {
          if (sc[prop] && typeof sc[prop] === 'object') {
            ingestImageDict(siblingPoolMap, sc[prop]);
          }
        } catch {
          // ignore
        }
      }
      try {
        if (typeof sc.getImageLibraryState === 'function') {
          const st = sc.getImageLibraryState();
          if (st?.images) ingestImageDict(siblingPoolMap, st.images);
          if (st?.portraits) ingestImageDict(siblingPoolMap, st.portraits);
        }
      } catch {
        // ignore
      }
    }
  }

  async function sniffFloorMvuStatusBarPortraits() {
    if (!doc) return 0;
    let found = 0;
    const candidatePairs = [];
    const urlToNames = new Map();

    const collectCandidatesFromDoc = (targetDoc) => {
      if (!targetDoc) return;
      const imgs = targetDoc.querySelectorAll('#chat .mes_text img, [data-char-name] img');
      for (const img of imgs) {
        // Never sniff SillyTavern left-gutter chat avatars or our own HUD elements
        if (img.closest?.('.avatar, #nyp-mvu-floating-drawer, #nyp-global-lightbox')) continue;
        const src = img.getAttribute('src') || img.currentSrc || '';
        if (!isValidPortraitSrc(src) || deadUrlSet.has(src)) continue;

        const nameHint =
          img.getAttribute('data-char-name') ||
          img.closest?.('[data-char-name]')?.getAttribute?.('data-char-name') ||
          img.getAttribute('alt') ||
          img.getAttribute('title') ||
          '';
        if (isGenericBannerOrCoverPortrait(src, nameHint)) continue;

        // Reject wide landscape banners / decorative status-bar headers (naturalWidth > naturalHeight * 1.15)
        const nw = Number(img.naturalWidth || 0);
        const nh = Number(img.naturalHeight || 0);
        if (nw > 0 && nh > 0 && nw > nh * 1.15) continue;

        const nk = normalizePortraitAssetKey(nameHint);
        if (!nk || nk.length > 24 || GENERIC_BANNER_OR_COVER_RE.test(nk)) continue;

        if (!urlToNames.has(src)) urlToNames.set(src, new Set());
        urlToNames.get(src).add(nk);
        candidatePairs.push({ nk, src, img });
      }
    };

    try {
      collectCandidatesFromDoc(doc);
      const iframes = doc.querySelectorAll('#chat iframe');
      for (const fr of iframes) {
        try {
          if (fr.contentDocument) collectCandidatesFromDoc(fr.contentDocument);
        } catch {
          // cross-origin iframe
        }
      }

      for (const { nk, src, img } of candidatePairs) {
        // Reject shared decorative cover/banner images bound to >= 2 distinct characters
        const namesUsingUrl = urlToNames.get(src);
        if (namesUsingUrl && namesUsingUrl.size >= 2) continue;
        if (domSniffMap.has(nk)) continue;

        if (src.startsWith('blob:')) {
          const cloned = await cloneBlobImgLossless(src, img);
          if (isValidPortraitSrc(cloned)) {
            domSniffMap.set(nk, cloned);
            found += 1;
          }
        } else {
          domSniffMap.set(nk, src);
          found += 1;
        }
      }
    } catch {
      // ignore
    }
    return found;
  }

  async function fetchOfficialImagesWithFallback() {
    if (officialCacheMap.size > 0 || typeof fetch !== 'function' || opts.disableRemoteFetch) return false;
    for (const url of OFFICIAL_IMAGES_URLS) {
      let timer = null;
      try {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        if (ctrl) timer = setTimeout(() => ctrl.abort(), 8000);
        const resp = await fetch(url, { signal: ctrl?.signal, cache: 'force-cache' });
        if (timer) clearTimeout(timer);
        if (!resp.ok) continue;
        const json = await resp.json();
        const dict = json?.images || json?.data || json;
        if (dict && typeof dict === 'object' && Object.keys(dict).length > 0) {
          ingestImageDict(officialCacheMap, dict);
          try {
            win?.localStorage?.setItem(
              DAOYUAN_IMAGES_CACHE_KEY,
              JSON.stringify({ updatedAt: Date.now(), images: dict })
            );
          } catch {
            // quota ignore
          }
          return true;
        }
      } catch {
        if (timer) clearTimeout(timer);
      }
    }
    return false;
  }

  /**
   * Resolves SillyTavern native avatar with STRICT World-Card Cover vs Player Persona separation:
   *  - Protagonist (`isUser === true`): ONLY reads Player Persona avatar (`user_avatar` / `#user_avatar_block` /
   *    `#chat .mes[is_user="true"] .avatar img`), NEVER reads `characters[characterId].avatar`!
   *  - NPC (`isUser === false`): NEVER returns `characters[characterId].avatar` on multi-character world cards
   *    like《道渊 5.5》(where it is the black-and-white "道渊" world-card cover!). Only allowed if the card
   *    is a single-character card whose exact normalized name equals `targetName`.
   */
  function resolveStNativeAvatar(isUser, targetName = '') {
    try {
      const ctx = getStContext();
      if (isUser) {
        const uAvatar = ctx?.user_avatar || win?.user_avatar || '';
        if (typeof uAvatar === 'string' && uAvatar.trim()) {
          if (/^(?:https?:\/\/|data:image\/|\/)/.test(uAvatar)) return uAvatar;
          return `/User Avatars/${encodeURIComponent(uAvatar)}`;
        }
        // Fallback to live Player Persona avatar rendered in SillyTavern DOM
        if (doc && typeof doc.querySelector === 'function') {
          const domPersonaImg =
            doc.querySelector('#user_avatar_block .avatar.selected img') ||
            doc.querySelector('#chat .mes[is_user="true"] .avatar img');
          const domSrc = domPersonaImg?.getAttribute?.('src') || domPersonaImg?.currentSrc || '';
          if (isValidPortraitSrc(domSrc) && !isGenericBannerOrCoverPortrait(domSrc)) {
            return domSrc;
          }
        }
        return '';
      }

      if (!ctx) return '';
      const ch = Array.isArray(ctx.characters) ? ctx.characters[ctx.characterId] : null;
      const cardName = String(ch?.name || '').trim();
      const cAvatar = String(ch?.avatar || '').trim();
      if (!cAvatar) return '';

      // Block multi-character world-card covers (such as 《道渊 5.5》) from ever binding to NPCs
      if (/道渊|5\.5|世界|合集|模拟器|rpg/i.test(cardName) || isGenericBannerOrCoverPortrait(cAvatar, cardName)) {
        return '';
      }

      const normCard = normalizePortraitAssetKey(cardName);
      const normTarget = normalizePortraitAssetKey(targetName);
      if (!normTarget || !normCard || normCard !== normTarget) {
        return '';
      }

      if (/^(?:https?:\/\/|data:image\/|\/)/.test(cAvatar)) return cAvatar;
      return `/characters/${encodeURIComponent(cAvatar)}`;
    } catch {
      // ignore
    }
    return '';
  }

  function isCleanLibraryPickerEntry(item) {
    if (!item || !item.id) return false;
    const lbl = String(item.labelHint || item.normKey || item.key || '').trim();
    if (!lbl || /^(?:unknown|null|undefined|none|default)$/i.test(lbl)) return false;
    if (GENERIC_BANNER_OR_COVER_RE.test(lbl) && !CANONICAL_ID_BY_NAME.has(normalizePortraitAssetKey(lbl))) {
      return false;
    }
    const hasLazyIdb = item.sourceType === 'daoyuan-idb' && item.dbName && item.storeName && item.rawKey !== undefined;
    if (!hasLazyIdb) {
      if (!item.url || !isValidPortraitSrc(item.url) || deadUrlSet.has(item.url)) return false;
      if (isGenericBannerOrCoverPortrait(item.url, lbl)) return false;
    }
    return true;
  }

  function rebuildLocalLibraryIndex() {
    const seen = new Set();
    const next = [];
    const pushItem = (item) => {
      if (!isCleanLibraryPickerEntry(item) || seen.has(item.id)) return;
      seen.add(item.id);
      next.push(item);
    };

    for (const [k, rec] of customMap.entries()) {
      if (!rec?.url || deadUrlSet.has(rec.url)) continue;
      pushItem({
        id: `custom:${k}`,
        key: k,
        normKey: normalizePortraitAssetKey(k) || k,
        labelHint: rec.label || k,
        sourceType: 'custom',
        url: rec.url,
      });
    }
    for (const [k, v] of nativeApiMap.entries()) {
      const u = pickBestVariantPortrait(v, {});
      if (!u || deadUrlSet.has(u)) continue;
      pushItem({
        id: `native:${k}`,
        key: k,
        normKey: normalizePortraitAssetKey(k) || k,
        labelHint: k,
        sourceType: 'native-api',
        url: u,
      });
    }
    // Preserve zero-decode IDB descriptors right after custom & native API
    for (const item of localLibIndex) {
      if (item.sourceType === 'daoyuan-idb') {
        pushItem(item);
      }
    }
    for (const [k, v] of officialCacheMap.entries()) {
      const u = pickBestVariantPortrait(v, {});
      if (!u || deadUrlSet.has(u)) continue;
      pushItem({
        id: `official:${k}`,
        key: k,
        normKey: normalizePortraitAssetKey(k) || k,
        labelHint: k,
        sourceType: 'official-cache',
        url: u,
      });
    }
    for (const [k, v] of siblingPoolMap.entries()) {
      const u = pickBestVariantPortrait(v, {});
      if (!u || deadUrlSet.has(u)) continue;
      pushItem({
        id: `sibling:${k}`,
        key: k,
        normKey: normalizePortraitAssetKey(k) || k,
        labelHint: k,
        sourceType: 'sibling-pool',
        url: u,
      });
    }
    for (const [k, u] of domSniffMap.entries()) {
      if (!u || deadUrlSet.has(u)) continue;
      pushItem({
        id: `dom:${k}`,
        key: k,
        normKey: normalizePortraitAssetKey(k) || k,
        labelHint: k,
        sourceType: 'dom-sniff',
        url: u,
      });
    }
    for (const [k, u] of seedFallbackMap.entries()) {
      if (!u || deadUrlSet.has(u)) continue;
      pushItem({
        id: `seed:${k}`,
        key: k,
        normKey: normalizePortraitAssetKey(k) || k,
        labelHint: k,
        sourceType: 'seed',
        url: u,
      });
    }

    localLibIndex = next;
  }

  /**
   * Hydrates a zero-decode IDB library entry on demand (stored in 60-slot LRU).
   */
  async function hydrateLibraryEntry(entry) {
    if (!entry) return '';
    if (entry.url && !deadUrlSet.has(entry.url)) return entry.url;
    if (lruHydratedMap.has(entry.id)) {
      const cached = lruHydratedMap.get(entry.id);
      touchLru(entry.id, cached);
      return cached;
    }
    if (entry.dbName && entry.storeName && entry.rawKey !== undefined) {
      try {
        const db = await openExistingIdbReadonly(entry.dbName);
        if (!db) return '';
        const val = await new Promise((resolve) => {
          const tx = db.transaction(entry.storeName, 'readonly');
          const req = tx.objectStore(entry.storeName).get(entry.rawKey);
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        });
        try { db.close(); } catch {}
        let dataUrl = '';
        if (typeof val === 'string' && isValidPortraitSrc(val)) {
          dataUrl = val;
        } else if (val instanceof Blob) {
          const enc = await encodePortraitBlobLosslessAware(val, {
            nameHint: String(entry.rawKey || ''),
            skipCanvasResize: true,
          });
          dataUrl = enc.dataUrl;
        } else if (val && typeof val === 'object') {
          if (val.blob instanceof Blob) {
            const enc = await encodePortraitBlobLosslessAware(val.blob, {
              nameHint: String(entry.rawKey || ''),
              skipCanvasResize: true,
            });
            dataUrl = enc.dataUrl;
          } else if (isValidPortraitSrc(val.url || val.dataUrl || val.src)) {
            dataUrl = val.url || val.dataUrl || val.src;
          }
        }
        if (dataUrl) {
          touchLru(entry.id, dataUrl);
          return dataUrl;
        }
      } catch {
        return '';
      }
    }
    return '';
  }

  /**
   * Resolves the highest-priority valid portrait for a character or protagonist.
   * Priority Order (strictly prevents #chat banner sniff from overriding official/IDB portraits):
   *   1. User Custom Portraits (IndexedDB upload / URL / batch pack)
   *   2. Daoyuan Native APIs / Card Aliases / CacheStorage / Original Card `daoyuan_status_assets` IDB
   *   3. Official Daoyuan Portrait Library Cache (`daoyuan_images_cache_v2` / repo)
   *   4. Sibling Status Bar Memory Pool
   *   5. Strictly Filtered `#chat` DOM Sniff (landscape & shared-cover rejected)
   *   6. Seed Fallback (Sandbox presets)
   *   7. SillyTavern Persona Avatar (Protagonist ONLY; World-Card cover blocked for NPCs!)
   *   8. Built-in Ink-Seal SVG Crest Fallback
   */
  function resolvePortraitForTarget(charMeta = {}, heroContext = {}) {
    const rawName = String(charMeta.name || '').trim();
    const isUser = Boolean(charMeta.isUser || HERO_ALIAS_KEYS.includes(rawName));
    const normName = normalizePortraitAssetKey(rawName);
    const canonicalId = CANONICAL_ID_BY_NAME.get(normName) || CANONICAL_ID_BY_NAME.get(rawName) || '';
    const candidateKeys = [];
    const addKey = (k) => {
      if (k && !candidateKeys.includes(k)) candidateKeys.push(k);
    };
    addKey(rawName);
    addKey(normName);
    if (canonicalId) addKey(canonicalId);
    if (isUser) {
      for (const alias of HERO_ALIAS_KEYS) addKey(alias);
      if (heroContext?.heroName) addKey(heroContext.heroName);
    }

    const fallbackUrl = buildXianxiaCrestSvgDataUri(rawName || (isUser ? '道' : '灵'), {
      isUser,
      isDaolv: Boolean(charMeta.isDaolv),
    });

    const pickFromMap = (mapObj, sourceType, sourceLabel) => {
      for (const key of candidateKeys) {
        if (!mapObj.has(key)) continue;
        const raw = mapObj.get(key);
        const url = typeof raw === 'object' && raw?.url ? raw.url : pickBestVariantPortrait(raw, charMeta);
        if (url && isValidPortraitSrc(url) && !deadUrlSet.has(url)) {
          if (sourceType !== 'custom' && isGenericBannerOrCoverPortrait(url, rawName)) continue;
          return { url, fallbackUrl, sourceType, sourceLabel, matchedKey: key };
        }
      }
      return null;
    };

    // Priority 1: User Custom Portraits (IndexedDB / uploaded / URL-bound)
    const p1 = pickFromMap(customMap, 'custom', '本地自定义');
    if (p1) return p1;

    // Priority 2A: Daoyuan Native APIs / Card Offline Aliases / CacheStorage
    const p2a = pickFromMap(nativeApiMap, 'native-api', '道渊原生库');
    if (p2a) return p2a;

    // Priority 2B: Hydrated Zero-Decode Original Card IDB Entry (`daoyuan_status_assets`)
    for (const key of candidateKeys) {
      const idbEntry = localLibIndex.find(
        (it) => it.sourceType === 'daoyuan-idb' && (it.normKey === key || it.key === key)
      );
      if (idbEntry) {
        const hydrated = lruHydratedMap.get(idbEntry.id);
        if (hydrated && !deadUrlSet.has(hydrated)) {
          return { url: hydrated, fallbackUrl, sourceType: 'daoyuan-idb', sourceLabel: '原卡本地库', matchedKey: key };
        }
        void hydrateLibraryEntry(idbEntry).then((u) => {
          if (u && !destroyed) bumpRevision('idb-hydrate');
        });
      }
    }

    // Priority 3: Official Daoyuan Image Cache (jsDelivr / GitHub / localStorage cache)
    const p3 = pickFromMap(officialCacheMap, 'official-cache', '道渊官图库');
    if (p3) return p3;

    // Priority 4: Sibling Status Bar Memory Pool
    const p4 = pickFromMap(siblingPoolMap, 'sibling-pool', '状态栏内存池');
    if (p4) return p4;

    // Priority 5: Strictly Filtered #chat DOM Sniffed Portraits (last resort before fallback)
    const p5 = pickFromMap(domSniffMap, 'dom-sniff', '楼层立绘嗅探');
    if (p5) return p5;

    // Priority 6: Seed portraits (sandbox presets / explicit overrides)
    const p6 = pickFromMap(seedFallbackMap, 'seed', '工坊预置立绘');
    if (p6) return p6;

    // Priority 7: SillyTavern Persona Avatar (Protagonist ONLY; World-Card cover blocked for NPCs)
    const stAvatar = resolveStNativeAvatar(isUser, rawName);
    if (stAvatar && isValidPortraitSrc(stAvatar) && !deadUrlSet.has(stAvatar)) {
      return {
        url: stAvatar,
        fallbackUrl,
        sourceType: 'st-avatar',
        sourceLabel: isUser ? '酒馆人设头像' : '单卡专属立绘',
        matchedKey: rawName,
      };
    }

    return {
      url: fallbackUrl,
      fallbackUrl,
      sourceType: 'fallback',
      sourceLabel: '墨印兜底',
      matchedKey: rawName,
    };
  }

  /**
   * Dead-link self-healer called when any `<img>` fires `error`.
   */
  function evictDeadLocalBlobAndHeal(failedUrl, charMeta = {}, heroContext = {}) {
    if (failedUrl && !isPlaceholderPortraitSrc(failedUrl)) {
      deadUrlSet.add(failedUrl);
      for (const [k, u] of domSniffMap.entries()) {
        if (u === failedUrl) domSniffMap.delete(k);
      }
      for (const [k, u] of lruHydratedMap.entries()) {
        if (u === failedUrl) lruHydratedMap.delete(k);
      }
      rebuildLocalLibraryIndex();
    }
    return resolvePortraitForTarget(charMeta, heroContext);
  }

  async function saveCustomPortraitFile(charKey, file) {
    if (!charKey || !file) throw new Error('Missing character key or image file');
    const encoded = await encodePortraitBlobLosslessAware(file, { nameHint: file.name || charKey });
    await persistCustomRecord(charKey, {
      url: encoded.dataUrl,
      sourceType: encoded.preservedLosslessWebp ? 'custom-webp-lossless' : 'custom-file',
      label: file.name || charKey,
      updatedAt: Date.now(),
    });
    return encoded;
  }

  async function bindCustomPortraitUrl(charKey, rawUrl) {
    const cleanUrl = String(rawUrl || '').trim();
    if (!isValidPortraitSrc(cleanUrl)) {
      throw new Error('请输入有效的 http(s)://、data:image/ 或站点相对图片路径');
    }
    await persistCustomRecord(charKey, {
      url: cleanUrl,
      sourceType: isWebpSource(null, cleanUrl) ? 'custom-url-webp' : 'custom-url',
      label: charKey,
      updatedAt: Date.now(),
    });
    return cleanUrl;
  }

  /**
   * Batch imports either a JSON portrait pack (`{ portraits: { name: url/dataUrl } }`)
   * or a multi-file `FileList` / `File[]` (matching by filename/canonical ID, with 100% lossless WebP passthrough).
   */
  async function importPortraitPack(packInput) {
    let importedCount = 0;
    let losslessWebpCount = 0;

    if (typeof packInput === 'string') {
      const parsed = JSON.parse(packInput);
      const mapObj = parsed?.portraits || parsed?.images || parsed;
      if (!mapObj || typeof mapObj !== 'object') {
        throw new Error('立绘包 JSON 格式无效');
      }
      for (const [k, v] of Object.entries(mapObj)) {
        const url = typeof v === 'string' ? v : v?.url || v?.dataUrl || '';
        if (!isValidPortraitSrc(url)) continue;
        const isWp = isWebpSource(null, url) || isWebpSource(null, k);
        await persistCustomRecord(k, {
          url,
          sourceType: isWp ? 'pack-webp-lossless' : 'pack-json',
          label: k,
          updatedAt: Date.now(),
        });
        importedCount += 1;
        if (isWp) losslessWebpCount += 1;
      }
      return { importedCount, losslessWebpCount };
    }

    const fileArr = Array.from(packInput || []);
    for (const file of fileArr) {
      if (!file) continue;
      if (/\.json$/i.test(file.name || '') || file.type === 'application/json') {
        const text = await file.text();
        const sub = await importPortraitPack(text);
        importedCount += sub.importedCount;
        losslessWebpCount += sub.losslessWebpCount;
        continue;
      }
      const normKey = normalizePortraitAssetKey(file.name || '');
      if (!normKey) continue;
      const encoded = await encodePortraitBlobLosslessAware(file, { nameHint: file.name || normKey });
      await persistCustomRecord(normKey, {
        url: encoded.dataUrl,
        sourceType: encoded.preservedLosslessWebp ? 'pack-webp-lossless' : 'pack-file',
        label: file.name || normKey,
        updatedAt: Date.now(),
      });
      importedCount += 1;
      if (encoded.preservedLosslessWebp) losslessWebpCount += 1;
    }

    return { importedCount, losslessWebpCount };
  }

  function exportPortraitPackJson() {
    const portraits = {};
    for (const [k, rec] of customMap.entries()) {
      if (rec?.url && isValidPortraitSrc(rec.url)) {
        portraits[k] = {
          url: rec.url,
          sourceType: rec.sourceType,
          label: rec.label || k,
        };
      }
    }
    return JSON.stringify(
      {
        format: 'daoyuan-mystic-eye-portrait-pack',
        version: '1.0.0',
        exportedAt: new Date().toISOString(),
        count: Object.keys(portraits).length,
        portraits,
      },
      null,
      2
    );
  }

  function queryLocalLibrary(query = '', page = 1, pageSize = 12) {
    const q = String(query || '').trim().toLowerCase();
    const filtered = q
      ? localLibIndex.filter((it) => {
          const hay = `${it.labelHint || ''} ${it.key || ''} ${it.normKey || ''} ${CANONICAL_ID_BY_NAME.get(it.normKey) || ''}`.toLowerCase();
          return hay.includes(q);
        })
      : localLibIndex;

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.max(1, Math.min(totalPages, Number(page) || 1));
    const start = (safePage - 1) * pageSize;
    return {
      items: filtered.slice(start, start + pageSize),
      page: safePage,
      totalPages,
      total,
    };
  }

  async function rescanAllPortraitSources(allowRemote = true) {
    await loadCustomPortraitsFromIdb();
    if (autoSniff) {
      await scanDaoyuanNativePortraitApis();
      scanSiblingStatusBarMemoryPortraits();
      await sniffFloorMvuStatusBarPortraits();
      if (allowRemote) {
        await fetchOfficialImagesWithFallback();
      }
    }
    rebuildLocalLibraryIndex();
    bumpRevision('rescan');
    return { totalIndexed: localLibIndex.length, customCount: customMap.size, portraitRev };
  }

  function handleExternalPortraitEvent() {
    if (destroyed) return;
    void rescanAllPortraitSources(false);
  }

  async function init() {
    if (initialized) return;
    initialized = true;
    await rescanAllPortraitSources(false);
    // Non-blocking remote official cache warm-up if empty
    if (autoSniff && officialCacheMap.size === 0 && !opts.disableRemoteFetch) {
      void fetchOfficialImagesWithFallback().then((fetched) => {
        if (fetched && !destroyed) {
          rebuildLocalLibraryIndex();
          bumpRevision('official-fetch');
        }
      });
    }
    try {
      win?.addEventListener?.('daoyuan_images_changed', handleExternalPortraitEvent);
      win?.addEventListener?.('daoyuan_portraits_changed', handleExternalPortraitEvent);
    } catch {
      // ignore
    }
  }

  function destroy() {
    destroyed = true;
    listeners.clear();
    try {
      win?.removeEventListener?.('daoyuan_images_changed', handleExternalPortraitEvent);
      win?.removeEventListener?.('daoyuan_portraits_changed', handleExternalPortraitEvent);
    } catch {
      // ignore
    }
  }

  return {
    init,
    destroy,
    getPortraitRevision: () => portraitRev,
    onPortraitChange: (cb) => {
      if (typeof cb === 'function') listeners.add(cb);
      return () => listeners.delete(cb);
    },
    resolvePortraitForTarget,
    evictDeadLocalBlobAndHeal,
    saveCustomPortraitFile,
    bindCustomPortraitUrl,
    deleteCustomPortrait,
    importPortraitPack,
    exportPortraitPackJson,
    queryLocalLibrary,
    hydrateLibraryEntry,
    rescanAllPortraitSources,
    setSeedPortraits: (mapObj) => {
      seedFallbackMap.clear();
      if (mapObj && typeof mapObj === 'object') {
        for (const [k, v] of Object.entries(mapObj)) {
          if (typeof v === 'string' && isValidPortraitSrc(v)) {
            seedFallbackMap.set(k, v);
            const nk = normalizePortraitAssetKey(k);
            if (nk) seedFallbackMap.set(nk, v);
          }
        }
      }
      rebuildLocalLibraryIndex();
      bumpRevision('seed-update');
    },
    getCustomCount: () => customMap.size,
  };
}
