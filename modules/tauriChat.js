// TauriTavern 2.5.1 public Chat API. Never derive a native handle from a
// display name alone or retain a pointer to current across an async read.
const withoutSuffix = id => String(id ?? '').replace(/\.jsonl$/i, '');

export function currentNativeChat(host, ctx, chatId) {
  if (!host?.getNativeChat || host.destroyed || !chatId) return null;
  try {
    const current = host.getNativeChat()?.current;
    if (!current?.handle) return null;
    ctx ??= host.getStContext?.();
    if (!ctx?.chatId) return null;
    const id = withoutSuffix(ctx.chatId);
    if (!id || id !== withoutSuffix(chatId)) return null;
    const handle = current.handle();
    const ref = handle?.ref;
    if (ctx.groupId) return ref?.kind === 'group' && ref.chatId === id ? handle : null;
    const char = ctx.characters?.[ctx.characterId];
    const stem = char?.avatar?.replace(/\.[^.]+$/, '');
    return stem && ref?.kind === 'character' && ref.characterId === stem &&
      ref.fileName === id && withoutSuffix(char.chat) === id ? handle : null;
  } catch {
    // The host may not yet have an active chat while changing cards.
    return null;
  }
}

// Only a backend read of metadata is eligible for persistence checks. Do not
// consult the disposable store, the active chatMetadata or a previous result.
export async function nativeDiskMetadata(handle, ctx) {
  if (typeof handle?.metadata?.get !== 'function') return null;
  let timer;
  try {
    const meta = await Promise.race([
      handle.metadata.get(),
      new Promise(resolve => { timer = setTimeout(() => resolve(null), 1500); }),
    ]);
    return meta && typeof meta === 'object' && !Array.isArray(meta) && meta !== ctx.chatMetadata
      ? meta : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
