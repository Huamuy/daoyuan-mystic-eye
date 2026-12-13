/**
 * Node 22.18+，仅在可信检出中运行（会导入本地组件）。
 * node scripts/sync-l2-manifest.mjs [--check|--write]
 * 保留登记顺序与分发配置。新增或删除组件时须先显式调整登记表。
 */
import { isUtf8 } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { validateL2Widget } from '../modules/l2WidgetRegistry.js';

const fields = ['id', 'version', 'title', 'icon', 'side', 'matchMode', 'matchFortunes', 'supersedeBuiltin'];
const directory = new URL('../modules/l2Widgets/', import.meta.url);

export async function syncManifest({ dir = directory, write = false } = {}) {
  const index = new URL('index.js', dir);
  const source = await readFile(index, 'utf8');
  const blocks = [...source.matchAll(/^export const L2_WIDGET_LAZY_MANIFEST = (\[[\s\S]*?^\]);/gm)];
  if (blocks.length !== 1) throw new Error('需要唯一的 L2_WIDGET_LAZY_MANIFEST JSON 数组');
  const [declaration, literal] = blocks[0];
  const entries = JSON.parse(literal);
  const remaining = new Set((await readdir(dir)).filter(name => name.endsWith('.js') && name !== 'index.js'));
  const changes = [];
  for (const entry of entries) {
    const { id, localChunkPath } = entry;
    const filename = `${id}.js`;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || !remaining.delete(filename)
        || !entry.bundledLocal || localChunkPath !== `modules/l2Widgets/${filename}`) {
      throw new Error(`${id} 登记重复、缺少文件或本地路径不符`);
    }
    const file = new URL(filename, dir);
    const bytes = await readFile(file);
    if (!isUtf8(bytes)) throw new Error(`${filename} 需要 UTF-8 编码`);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    // 同一进程多次校验时，避免复用内容已更改的旧模块。
    const { widget, error } = validateL2Widget((await import(`${file.href}?sha256=${sha256}`)).default);
    if (!widget || widget.id !== id) throw new Error(`${filename} ${error || '导出 id 不符'}`);
    const expected = Object.fromEntries(fields.map(key => [key, widget[key]]));
    Object.assign(expected, { sha256, byteLength: bytes.length });
    const diff = Object.keys(expected).filter(key => JSON.stringify(entry[key]) !== JSON.stringify(expected[key]));
    if (diff.length) changes.push({ id, fields: diff });
    Object.assign(entry, expected);
  }
  if (remaining.size) throw new Error(`未登记组件 ${[...remaining].join(', ')}`);

  if (write && changes.length) {
    const json = JSON.stringify(entries, null, 2).replaceAll('\n', literal.includes('\r\n') ? '\r\n' : '\n');
    const start = blocks[0].index + declaration.indexOf('[');
    const updated = source.slice(0, start) + json + source.slice(start + literal.length);
    const temp = new URL(`.index-${process.pid}.tmp`, dir);
    await writeFile(temp, updated, { flag: 'wx' });
    await rename(temp, index);
  }
  return { count: entries.length, changes };
}

if (import.meta.main) {
  const [mode = '--check', ...extra] = process.argv.slice(2);
  if (!['--check', '--write'].includes(mode) || extra.length) {
    console.error('用法 node scripts/sync-l2-manifest.mjs [--check|--write]');
    process.exitCode = 2;
  } else {
    const { count, changes } = await syncManifest({ write: mode === '--write' });
    for (const { id, fields } of changes) console.log(id, fields.join(', '));
    console.log(`检查 ${count} 项，${mode === '--write' ? '更新' : '差异'} ${changes.length} 项`);
    if (mode === '--check' && changes.length) process.exitCode = 1;
  }
}
