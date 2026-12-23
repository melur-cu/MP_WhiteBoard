// Checks the extension's manifest and that every file it points to exists.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'extension';
const errors = [];
const fail = (m) => errors.push(m);

let m;
try {
  m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
} catch (e) {
  console.error('manifest.json is missing or not valid JSON:', e.message);
  process.exit(1);
}

if (m.manifest_version !== 3) fail('manifest_version must be 3');
if (!m.name) fail('name is required');
if (!/^\d+(\.\d+){0,3}$/.test(m.version || '')) fail(`version "${m.version}" is not a valid Chrome version (1-4 dot-separated numbers)`);
if ((m.description || '').length > 132) fail('description must be 132 characters or fewer for the Chrome Web Store');

const files = new Set();
Object.values(m.icons || {}).forEach((f) => files.add(f));
Object.values((m.action && m.action.default_icon) || {}).forEach((f) => files.add(f));
if (m.action && m.action.default_popup) files.add(m.action.default_popup);
if (m.background && m.background.service_worker) files.add(m.background.service_worker);
['board.html', 'board.js', 'board.css', 'overlay.js', 'popup.js'].forEach((f) => files.add(f));

for (const f of files) if (!existsSync(join(dir, f))) fail(`missing file referenced by the extension: ${f}`);

// every <script src> / <link href> in the HTML pages must exist
for (const html of ['board.html', 'popup.html']) {
  const src = readFileSync(join(dir, html), 'utf8');
  for (const [, ref] of src.matchAll(/(?:src|href)="([^"#:]+)"/g)) {
    if (!existsSync(join(dir, ref))) fail(`${html} references missing file: ${ref}`);
  }
  if (/<script>(?!\s*<\/script>)/.test(src)) fail(`${html} has an inline <script>, which Manifest V3 blocks`);
}

const allowed = new Set(['activeTab', 'scripting', 'storage', 'unlimitedStorage', 'contextMenus']);
for (const p of m.permissions || []) if (!allowed.has(p)) fail(`unexpected permission "${p}" – review before adding`);

if (errors.length) {
  console.error('Validation failed:\n - ' + errors.join('\n - '));
  process.exit(1);
}
console.log(`✓ ${m.name} v${m.version}: manifest and ${files.size} referenced files OK`);
