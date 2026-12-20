// Makes icons.json from the pinned lucide-static (docs/specs/icon-library.md, Front): each icon's
// name, tags, categories and its shapes as SVG path data, so the page draws any icon with Path2D
// alone, at any size. Lucide's shapes (path, rect, circle, ellipse, line, polyline) are all turned
// into paths here, once, rather than on the page. lucide-static carries no categories, so the
// library's chips are made here from the icons' names and tags, by the words below. Its licence
// is copied beside the file, which ships with the front. It also makes the other sets
// (docs/specs/icon-sets.md, icon-sets.mjs): logos.json from the pinned simple-icons, its chips from
// logo-categories.json, and cloud-<provider>.json from each provider's pack in cloud/<provider>/,
// the provider's SVGs as fetched. Run by `pnpm icons` after a pinned version or a pack changes;
// the files are committed.
import {
  copyFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cloudPackOf, logosOf } from './icon-sets.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const lucide = dirname(require.resolve('lucide-static/package.json'));
const nodes = JSON.parse(readFileSync(join(lucide, 'icon-nodes.json'), 'utf8'));
const tags = JSON.parse(readFileSync(join(lucide, 'tags.json'), 'utf8'));
const { version } = JSON.parse(readFileSync(join(lucide, 'package.json'), 'utf8'));

// The library's categories, in the chips' order: an icon is in one when its name or one of its
// tags holds one of its words
const CATEGORIES = [
  [
    'Development',
    [
      'code',
      'database',
      'server',
      'terminal',
      'git',
      'bug',
      'api',
      'cpu',
      'binary',
      'braces',
      'brackets',
      'cloud',
      'network',
      'webhook',
      'container',
      'package',
      'cable',
      'router',
      'workflow',
    ],
  ],
  [
    'Devices',
    [
      'laptop',
      'monitor',
      'smartphone',
      'tablet',
      'phone',
      'printer',
      'keyboard',
      'mouse',
      'tv',
      'watch',
      'camera',
      'speaker',
      'headphones',
      'hard-drive',
      'usb',
      'battery',
      'device',
    ],
  ],
  [
    'People',
    ['user', 'users', 'person', 'people', 'contact', 'account', 'team', 'baby', 'accessibility'],
  ],
  [
    'Files',
    ['file', 'folder', 'document', 'archive', 'clipboard', 'paperclip', 'notebook', 'book'],
  ],
  [
    'Communication',
    ['mail', 'message', 'chat', 'send', 'inbox', 'at-sign', 'bell', 'megaphone', 'voicemail'],
  ],
  ['Charts', ['chart', 'graph', 'trending', 'analytics', 'statistics', 'gauge', 'pie']],
  ['Arrows', ['arrow', 'chevron', 'move', 'corner', 'redo', 'undo', 'refresh', 'repeat']],
  ['Security', ['lock', 'unlock', 'key', 'shield', 'fingerprint', 'scan', 'eye', 'security']],
  [
    'Commerce',
    [
      'shopping',
      'cart',
      'credit-card',
      'wallet',
      'receipt',
      'store',
      'banknote',
      'coins',
      'tag',
      'truck',
    ],
  ],
  [
    'Places',
    [
      'map',
      'pin',
      'globe',
      'building',
      'house',
      'home',
      'factory',
      'landmark',
      'navigation',
      'compass',
    ],
  ],
];

// A number written short: at most three decimals, no trailing zero
const n = (value) => String(Math.round(Number(value) * 1000) / 1000);

// An ellipse's path: two arcs through its left and right ends
function ellipse(cx, cy, rx, ry) {
  return `M${n(cx - rx)} ${n(cy)}a${n(rx)} ${n(ry)} 0 1 0 ${n(2 * rx)} 0a${n(rx)} ${n(ry)} 0 1 0 ${n(-2 * rx)} 0z`;
}

// A shape of Lucide as path data
function pathOf(tag, a) {
  const num = (key, fallback = 0) => (a[key] === undefined ? fallback : Number(a[key]));

  switch (tag) {
    case 'path':
      return a.d;
    case 'line':
      return `M${n(num('x1'))} ${n(num('y1'))}L${n(num('x2'))} ${n(num('y2'))}`;
    case 'polyline': {
      const points = a.points
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      let d = '';

      for (let i = 0; i + 1 < points.length; i += 2) {
        d += `${i === 0 ? 'M' : 'L'}${n(points[i])} ${n(points[i + 1])}`;
      }

      return d;
    }
    case 'circle':
      return ellipse(num('cx'), num('cy'), num('r'), num('r'));
    case 'ellipse':
      return ellipse(num('cx'), num('cy'), num('rx'), num('ry'));
    case 'rect': {
      const x = num('x');
      const y = num('y');
      const w = num('width');
      const h = num('height');
      const rx = Math.min(num('rx', num('ry')), w / 2);
      const ry = Math.min(num('ry', rx), h / 2);

      if (rx === 0 && ry === 0) {
        return `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;
      }

      return (
        `M${n(x + rx)} ${n(y)}h${n(w - 2 * rx)}a${n(rx)} ${n(ry)} 0 0 1 ${n(rx)} ${n(ry)}` +
        `v${n(h - 2 * ry)}a${n(rx)} ${n(ry)} 0 0 1 ${n(-rx)} ${n(ry)}h${n(-(w - 2 * rx))}` +
        `a${n(rx)} ${n(ry)} 0 0 1 ${n(-rx)} ${n(-ry)}v${n(-(h - 2 * ry))}a${n(rx)} ${n(ry)} 0 0 1 ${n(rx)} ${n(-ry)}z`
      );
    }
    default:
      throw new Error(`An unknown shape: ${tag}`);
  }
}

const icons = Object.keys(nodes)
  .sort()
  .map((name) => {
    const words = [name, ...name.split('-'), ...(tags[name] ?? [])].map((word) =>
      word.toLowerCase(),
    );
    const categories = CATEGORIES.flatMap(([, keys], index) =>
      keys.some((key) => words.some((word) => word === key || word.startsWith(`${key}-`)))
        ? [index]
        : [],
    );

    return {
      n: name,
      t: tags[name] ?? [],
      c: categories,
      d: nodes[name].map(([tag, attributes]) => pathOf(tag, attributes)),
    };
  });

writeFileSync(
  join(here, '..', 'icons.json'),
  // The licence travels with the icons it covers: the page shows it in the library's card
  JSON.stringify({
    version,
    licence: readFileSync(join(lucide, 'LICENSE'), 'utf8').trim(),
    categories: CATEGORIES.map(([title]) => title),
    icons,
  }),
);
copyFileSync(join(lucide, 'LICENSE'), join(here, '..', 'LICENSE'));
console.log(`icons.json: ${String(icons.length)} icons of lucide-static ${version}`);

// The logos: every mark of Simple Icons (its module holds their paths, its data file does not),
// their chips from the map kept in the repo
const simple = join(dirname(require.resolve('simple-icons/icons.json')), '..');
const logos = logosOf(
  Object.values(await import('simple-icons')),
  JSON.parse(readFileSync(join(here, '..', 'logo-categories.json'), 'utf8')),
  JSON.parse(readFileSync(join(simple, 'package.json'), 'utf8')).version,
  readFileSync(join(simple, 'LICENSE.md'), 'utf8'),
);
writeFileSync(join(here, '..', 'logos.json'), JSON.stringify(logos));
console.log(`logos.json: ${String(logos.icons.length)} logos of simple-icons ${logos.version}`);

// The cloud packs: one file a provider whose folder is there, and none for one taken away
const PROVIDERS = { aws: 'aws', azure: 'azure', gcp: 'gcp', k8s: 'k8s' };
const cloud = join(here, '..', 'cloud');

for (const [provider, prefix] of Object.entries(PROVIDERS)) {
  const folder = join(cloud, provider);
  const out = join(here, '..', `cloud-${provider}.json`);

  if (!existsSync(join(folder, 'meta.json'))) {
    rmSync(out, { force: true });
    continue;
  }

  const pack = cloudPackOf(folder, prefix);
  writeFileSync(out, JSON.stringify(pack));
  console.log(`cloud-${provider}.json: ${String(pack.icons.length)} icons, ${pack.version}`);
}

// A folder of cloud/ that is no provider is a mistake worth saying
for (const entry of existsSync(cloud) ? readdirSync(cloud) : []) {
  if (!Object.hasOwn(PROVIDERS, entry)) {
    console.warn(`cloud/${entry}: not a provider (${Object.keys(PROVIDERS).join(', ')}), left out`);
  }
}

// Every icon's name, one a line: the server checks the names the agents give against them
// (docs/specs/mcp-visual-settings.md) without carrying the sets themselves
const NAMED = ['icons', 'logos', ...Object.keys(PROVIDERS).map((provider) => `cloud-${provider}`)];
const names = NAMED.map((set) => join(here, '..', `${set}.json`))
  .filter((file) => existsSync(file))
  .flatMap((file) => JSON.parse(readFileSync(file, 'utf8')).icons.map(({ n }) => n));
writeFileSync(
  join(here, '..', '..', '..', 'crates', 'applied-server', 'src', 'agents', 'icon-names.txt'),
  `${[...new Set(names)].sort().join('\n')}\n`,
);
console.log(`icon-names.txt: ${String(names.length)} names`);
