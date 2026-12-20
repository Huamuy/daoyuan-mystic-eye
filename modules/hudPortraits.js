// The heading and the orbit share the same character *and* Lingxi form.
// A template's decorative URL may already be obsolete when L2 first opens.
export function bindOrbitPortraits(pane, signal) {
  const heads = new Map();
  for (const head of pane.querySelectorAll('.nyp-char-l2-head[data-char-key]')) {
    heads.set(head.dataset.charKey, head);
  }
  for (const view of pane.querySelectorAll('.nyp-char-detail-view[data-char-key]')) {
    const head = heads.get(view.dataset.charKey);
    const portrait = head?.querySelector('.nyp-head-art-img');
    const img = view.querySelector('.nyp-orbit-art-bleed img');
    if (!img || !portrait || portrait.dataset.charName !== view.dataset.charName) continue;
    const box = img.closest('.nyp-star-orbit');
    const scrim = box.querySelector('.nyp-orbit-art-scrim');
    // Join the renderer's existing img[data-char-name] hot-update path.
    img.dataset.charName = portrait.dataset.charName;
    if (portrait.dataset.lingxiForm) img.dataset.lingxiForm = portrait.dataset.lingxiForm;

    function show(visible) {
      box.classList.toggle('has-art-bleed', visible);
      img.parentElement.hidden = !visible;
      if (scrim) scrim.hidden = !visible;
    }
    function sync() {
      const src = portrait.getAttribute('src');
      if (!src || portrait.style.display === 'none') return show(false);
      if (src !== img.getAttribute('src')) img.setAttribute('src', src);
      if (img.complete) show(img.naturalWidth > 0);
    }
    img.addEventListener('error', sync, { signal });
    img.addEventListener('load', () => show(true), { signal });
    portrait.addEventListener('load', sync, { signal });
    portrait.addEventListener('error', sync, { signal });
    sync();
  }
}
