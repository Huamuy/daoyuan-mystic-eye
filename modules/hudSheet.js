// Keep one parsed base sheet per drawer. Never share a CSSStyleSheet across
// documents or cache widget CSS, chat data or nodes from a previous render.
const installed = new WeakMap();

export function releaseHudSheet(root) {
  const entry = installed.get(root);
  if (!entry) return;
  root.adoptedStyleSheets = root.adoptedStyleSheets.filter(sheet => sheet !== entry.sheet);
  installed.delete(root);
}

export function installHudSheet(root, palette, latest, compose) {
  const Sheet = root?.ownerDocument?.defaultView?.CSSStyleSheet;
  if (!Sheet?.prototype?.replaceSync || !('adoptedStyleSheets' in root)) return compose(palette, latest, true);
  const previous = installed.get(root);
  const sheets = root.adoptedStyleSheets;
  const attached = previous && sheets.includes(previous.sheet);
  if (attached && previous.palette === palette && previous.latest === latest) return '';
  const css = compose(palette, latest, false);
  try {
    const sheet = attached ? previous.sheet : new Sheet();
    sheet.replaceSync(css);
    if (!attached) root.adoptedStyleSheets = [...sheets, sheet];
    installed.set(root, { sheet, palette, latest });
    return '';
  } catch (err) {
    // WebViews with partial constructable-stylesheet support still render
    // through the original inline style path with self-contained static assets.
    void err;
    releaseHudSheet(root);
    return compose(palette, latest, true);
  }
}
