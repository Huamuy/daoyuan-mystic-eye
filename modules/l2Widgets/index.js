/**
 * Static Boot Entry for Bundled L2Widgets (`modules/l2Widgets/index.js`).
 *
 * In the base repository, no external widgets are bundled by default.
 * When exported from the AIS Workshop with mounted `.js` widgets enabled,
 * `stExtensionZipExporter.ts` automatically populates this file with static ES `import`
 * statements calling `registerL2Widget(...)` for zero-config SillyTavern startup.
 */

import { registerL2Widget } from '../l2WidgetRegistry.js';

export const BUNDLED_L2_WIDGET_IDS = [];

export function bootBundledL2Widgets() {
  const registered = [];
  void registerL2Widget;
  return registered;
}

export default bootBundledL2Widgets;
