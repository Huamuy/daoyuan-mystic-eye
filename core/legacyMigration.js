/**
 * Legacy v0.20~v0.28 Coexistence Takeover, Prompt Cleanup & Smooth Settings Migration.
 * Ensures users upgrading from TavernHelper single-file scripts (UUID d5558899-mvu1-4d2e-9a77-nypdaoyuan21)
 * never suffer duplicate prompts, duplicate floating orbs, or lost HUD coordinates.
 */

export const EXT_SETTINGS_NAMESPACE = 'daoyuan_mystic_eye';
export const EXT_PROMPT_ID = 'dyq_daoyuan_mystic_eye_v100';
export const LEGACY_SCRIPT_UUID = 'd5558899-mvu1-4d2e-9a77-nypdaoyuan21';

export const LEGACY_PROMPT_IDS = [
  'nyp_daoyuan_mystic_eye_v028',
  'nyp_daoyuan_mystic_eye_v027',
  'nyp_daoyuan_mystic_eye_v026',
  'nyp_daoyuan_mystic_eye_v025',
  'nyp_daoyuan_mystic_eye_v024',
  'nyp_daoyuan_mystic_eye_v023',
  'nyp_daoyuan_mystic_eye_v022',
  'nyp_daoyuan_mystic_eye_v021',
  'nyp_daoyuan_mystic_eye_v020',
  'nyp_daoyuan_mystic_eye_stage1',
  LEGACY_SCRIPT_UUID,
];

export const LEGACY_HUD_STORAGE_KEYS = [
  'nyp_daoyuan_hud_state_v028',
  'nyp_daoyuan_hud_state_v027',
  'nyp_daoyuan_hud_state_v026',
  'nyp_daoyuan_hud_state_v025',
  'nyp_daoyuan_hud_state_v021',
];

export const LEGACY_INSIGHT_CACHE_KEYS = [
  'nyp_daoyuan_char_insight_cache_v028',
  'nyp_daoyuan_char_insight_cache_v027',
  'nyp_daoyuan_qiyun_eff_cache_v028',
  'nyp_daoyuan_qiyun_eff_cache_v027',
];

export const DEFAULT_EXTENSION_SETTINGS = {
  version: '1.0.0',
  enabled: true,
  enableDomPurifier: true,
  theme: 'pine-gold',
  genderFilterMode: 'opposite-only',
  hudMaxWidthPx: 940,
  minimized: true,
  mobileOrbDock: { edge: 'right', y: 360 },
  desktopOrbPos: null,
  desktopDrawerPos: null,
  migratedFromLegacy: false,
};

/**
 * Sets global takeover flag and cleans up legacy TavernHelper floating DOM nodes & prompts.
 * @param {{ win?: Window & typeof globalThis, stContext?: any, tavernHelper?: any }} env
 */
export function activateNativeTakeoverAndSweepLegacy(env = {}) {
  const win = env.win || (typeof window !== 'undefined' ? window : globalThis);
  if (win) {
    win.__NYP_DAOYUAN_ST_EXT_ACTIVE__ = true;
  }

  const th = env.tavernHelper || win?.TavernHelper;
  if (th && typeof th.uninjectPrompts === 'function') {
    try {
      th.uninjectPrompts(LEGACY_PROMPT_IDS);
    } catch {
      // ignore if TavernHelper has no registered prompts yet
    }
  }

  const ctx = env.stContext || win?.SillyTavern?.getContext?.();
  if (ctx && typeof ctx.setExtensionPrompt === 'function') {
    for (const legacyId of LEGACY_PROMPT_IDS) {
      try {
        ctx.setExtensionPrompt(legacyId, '', 1, 0);
      } catch {
        // ignore
      }
    }
  }

  // Deduplicate legacy floating orb/root elements injected by older v0.20~v0.28 TavernHelper scripts
  const doc = win?.document;
  if (doc && typeof doc.querySelectorAll === 'function') {
    const legacySelectors = [
      '#nyp-daoyuan-floating-root',
      '#nyp-daoyuan-hud-host',
      '#nyp-mvu-floating-orb',
      '#nyp-mvu-floating-backdrop',
      '#nyp-mvu-floating-drawer',
      '#nyp-mvu-floating-style',
      '[data-nyp-legacy-hud="1"]',
    ];
    for (const sel of legacySelectors) {
      doc.querySelectorAll(sel).forEach((el) => {
        if (el.getAttribute?.('data-nyp-native-ext') === '1') return;
        try {
          el.remove();
        } catch {
          // ignore
        }
      });
    }
  }
}

/**
 * Ensures `extensionSettings.daoyuan_mystic_eye` is initialized and smoothly migrates
 * any saved coordinates / preferences from v0.27/v0.28 `localStorage`.
 * @param {Record<string, any>} extensionSettingsRoot
 * @param {Storage | null} [storage]
 * @returns {typeof DEFAULT_EXTENSION_SETTINGS}
 */
export function ensureAndMigrateExtensionSettings(extensionSettingsRoot, storage) {
  const root =
    extensionSettingsRoot && typeof extensionSettingsRoot === 'object'
      ? extensionSettingsRoot
      : {};
  const existing =
    root[EXT_SETTINGS_NAMESPACE] && typeof root[EXT_SETTINGS_NAMESPACE] === 'object'
      ? root[EXT_SETTINGS_NAMESPACE]
      : {};

  const merged = {
    ...DEFAULT_EXTENSION_SETTINGS,
    ...existing,
    version: '1.0.0',
  };

  const localStore =
    storage !== undefined
      ? storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;

  if (!merged.migratedFromLegacy && localStore) {
    for (const key of LEGACY_HUD_STORAGE_KEYS) {
      try {
        const raw = localStore.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') continue;

        if (
          parsed.mobileOrbDock &&
          (parsed.mobileOrbDock.edge === 'left' || parsed.mobileOrbDock.edge === 'right') &&
          Number.isFinite(Number(parsed.mobileOrbDock.y))
        ) {
          merged.mobileOrbDock = {
            edge: parsed.mobileOrbDock.edge,
            y: Math.round(Number(parsed.mobileOrbDock.y)),
          };
        }
        if (
          parsed.desktopOrbPos &&
          Number.isFinite(Number(parsed.desktopOrbPos.x)) &&
          Number.isFinite(Number(parsed.desktopOrbPos.y))
        ) {
          merged.desktopOrbPos = {
            x: Math.round(Number(parsed.desktopOrbPos.x)),
            y: Math.round(Number(parsed.desktopOrbPos.y)),
          };
        }
        if (
          parsed.desktopDrawerPos &&
          Number.isFinite(Number(parsed.desktopDrawerPos.x)) &&
          Number.isFinite(Number(parsed.desktopDrawerPos.y))
        ) {
          merged.desktopDrawerPos = {
            x: Math.round(Number(parsed.desktopDrawerPos.x)),
            y: Math.round(Number(parsed.desktopDrawerPos.y)),
          };
        }
        if (typeof parsed.minimized === 'boolean' && existing.minimized === undefined) {
          merged.minimized = parsed.minimized;
        }
        if (
          typeof parsed.theme === 'string' &&
          ['pine-gold', 'obsidian-gold', 'jade-celestial', 'crimson-lotus'].includes(parsed.theme) &&
          !existing.theme
        ) {
          merged.theme = parsed.theme;
        }
        merged.migratedFromLegacy = true;
        break;
      } catch {
        // ignore malformed legacy JSON
      }
    }
  }

  root[EXT_SETTINGS_NAMESPACE] = merged;
  return merged;
}
