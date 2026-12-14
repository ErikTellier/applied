// The icon sets beside Lucide (docs/specs/icon-sets.md, Data): the logos made from Simple Icons and
// the cloud providers' packs made from their SVGs, as pure functions of their inputs, so
// build-icons.mjs only reads and writes files and the tests run these on small hand-made inputs.
// Every name made fits an icon name's form (a to z, 0 to 9 and "-", at most 64), so the formats,
// the server and the history take them as they take Lucide's. A cloud SVG is cleaned (nothing that
// runs, nothing fetched from elsewhere) and made smaller (no comment, metadata nor editor data).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The longest icon name (MAX_ICON_NAME in @applied/contracts). */
export const MAX_ICON_NAME = 64;

/** The Logos tab's chips, in their order. */
export const LOGO_CATEGORIES = [
  'Languages',
  'Frameworks',
  'Databases',
  'DevOps',
  'Tools',
  'Services',
];

/** The line added to every set's licence: a mark stays its owner's, whatever its file's licence. */
export const TRADEMARK_LINE =
  "Each mark stays its owner's trademark: it is shown to name the product it stands for, not to suggest any endorsement.";

/**
 * nameOf
 *
 * Args:    prefix: the set's ('logo', 'aws'…); slug: the mark's, as its source names it
 * Returns: '<prefix>-<slug>' in an icon name's form (lowercase, other characters as '-', no '-'
 *          twice nor at an end), cut to MAX_ICON_NAME; null when nothing of the slug is left
 */
export function nameOf(prefix, slug) {
  const clean = slug
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (clean === '') {
    return null;
  }

  return `${prefix}-${clean}`.slice(0, MAX_ICON_NAME).replace(/-+$/, '');
}

/**
 * logosOf
 *
 * Args:
 *   - icons:      Simple Icons' data: [{title, slug, hex, path}]
 *   - categories: a slug to one of LOGO_CATEGORIES (keys starting with '/' are comments)
 *   - version:    simple-icons' version; licence: its licence's text
 *
 * Returns: logos.json's content: {version, licence (with TRADEMARK_LINE), categories,
 *          icons: [{n: 'logo-<slug>', title, hex, d, c}]} sorted by title; a slug that maps onto a
 *          name already taken is left out
 * Purpose: fails on a category map naming a slug Simple Icons does not hold, or an unknown category
 */
export function logosOf(icons, categories, version, licence) {
  const slugs = new Set(icons.map((icon) => icon.slug));

  for (const [slug, category] of Object.entries(categories)) {
    if (slug.startsWith('/')) {
      continue;
    }

    if (!slugs.has(slug)) {
      throw new Error(`logo-categories.json: Simple Icons holds no "${slug}"`);
    }

    if (!LOGO_CATEGORIES.includes(category)) {
      throw new Error(`logo-categories.json: "${slug}" is in an unknown category "${category}"`);
    }
  }

  const taken = new Set();
  const logos = [];

  for (const icon of icons) {
    const n = nameOf('logo', icon.slug);

    if (n === null || taken.has(n)) {
      continue;
    }

    taken.add(n);
    const category = Object.hasOwn(categories, icon.slug) ? categories[icon.slug] : undefined;
    logos.push({
      n,
      title: icon.title,
      hex: icon.hex.toUpperCase(),
      d: shortPath(icon.path),
      c: category === undefined ? [] : [LOGO_CATEGORIES.indexOf(category)],
    });
  }

  logos.sort((a, b) => compareTitles(a.title, b.title) || (a.n < b.n ? -1 : 1));

  return {
    version,
    licence: `${licence.trim()}\n\n${TRADEMARK_LINE}`,
    categories: LOGO_CATEGORIES,
    icons: logos,
  };
}

// A path's number written short: `decimals` at most, no leading 0 ("0.5" as ".5")
function shortNumber(value, decimals) {
  const scale = 10 ** decimals;
  const text = String(Math.round(Number(value) * scale) / scale);

  return text === '-0' ? '0' : text.replace(/^(-?)0\./, '$1.');
}

/**
 * shortPath
 *
 * Args:    d: SVG path data; decimals: the decimals kept (2: a hundredth of the 24 box, a tenth of
 *          a pixel in the largest atlas cell)
 * Returns: the same path, its numbers rounded and its separators the fewest SVG reads right (an
 *          arc's two flags are read as single digits, as SVG reads them)
 * Purpose: Simple Icons' paths carry 4 decimals; half of logos.json's weight is digits nobody sees
 */
export function shortPath(d, decimals = 2) {
  let out = '';
  let i = 0;
  let command = '';
  let index = 0;
  // Whether the last thing written is a number, and holds a '.'
  let lastNumber = false;
  let lastDot = false;
  const number = /-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;

  while (i < d.length) {
    const char = d.charAt(i);

    if (/[\s,]/.test(char)) {
      i += 1;
      continue;
    }

    if (/[a-zA-Z]/.test(char)) {
      out += char;
      command = char.toLowerCase();
      index = 0;
      lastNumber = false;
      i += 1;
      continue;
    }

    let token;

    if (command === 'a' && (index % 7 === 3 || index % 7 === 4)) {
      token = char;
      i += 1;
    } else {
      number.lastIndex = i;
      const match = number.exec(d);

      if (!match) {
        throw new Error(`Path data not understood at ${String(i)}: ${d.slice(i, i + 20)}`);
      }

      token = shortNumber(match[0], decimals);
      i += match[0].length;
    }

    const needsSpace = lastNumber && !token.startsWith('-') && !(token.startsWith('.') && lastDot);
    out += (needsSpace ? ' ' : '') + token;
    lastNumber = true;
    lastDot = token.includes('.');
    index += 1;
  }

  return out;
}

// Titles in a reader's order: case and accents ignored
function compareTitles(a, b) {
  return a.localeCompare(b, 'en', { sensitivity: 'base' });
}

// The namespaces and attributes of drawing editors, dropped
const EDITOR_PREFIXES = /^(?:inkscape|sodipodi|rdf|dc|cc|sketch|serif|i|x|graph|a):/;

/**
 * cleanSvg
 *
 * Args:    svg: an SVG file's text
 * Returns: the SVG with nothing that runs nor fetches: no script, no foreignObject, no on*
 *          attribute, no href but to the file's own ids, no url() but to them, no @import; and made
 *          smaller: no XML prolog, doctype, comment, metadata, title, desc, editor elements or
 *          attributes, id nobody refers to, numbers past 3 decimals, space between tags. The root
 *          keeps a viewBox (made from its width and height when missing) and loses its width and
 *          height, so it is drawn at any size
 */
export function cleanSvg(svg) {
  let text = svg
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\])?\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  // Elements dropped with their content: what runs, what holds other documents, what describes
  for (const tag of [
    'script',
    'foreignObject',
    'metadata',
    'title',
    'desc',
    'sodipodi:namedview',
    'inkscape:[a-z-]+',
  ]) {
    text = text
      .replace(new RegExp(`<(${tag})\\b[^>]*/>`, 'gi'), '')
      .replace(new RegExp(`<(${tag})\\b[\\s\\S]*?</\\1\\s*>`, 'gi'), '');
  }

  // Styles keep their rules, not what they would fetch
  text = text.replace(/@import[^;]*;?/gi, '');
  text = text.replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi, 'none');

  // The ids referred to, kept; the others dropped
  const referred = new Set();

  for (const match of text.matchAll(/(?:url\(\s*['"]?#|href\s*=\s*["']#)([^)'"\s]+)/g)) {
    referred.add(match[1]);
  }

  text = text.replace(
    /<([a-zA-Z][\w:.-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/g,
    (_, tag, attributes, closed) => {
      const kept = [];

      for (const match of attributes.matchAll(/([^\s=]+)(?:\s*=\s*("[^"]*"|'[^']*'))?/g)) {
        const name = match[1];
        const quoted = match[2] ?? '""';
        const value = quoted.slice(1, -1);
        const lower = name.toLowerCase();

        if (
          lower.startsWith('on') ||
          EDITOR_PREFIXES.test(lower) ||
          /^xmlns:(?:inkscape|sodipodi|rdf|dc|cc|sketch|serif|svg|i|x|graph|a)$/.test(lower) ||
          lower === 'data-name' ||
          lower === 'version' ||
          lower === 'xml:space' ||
          (lower === 'id' && !referred.has(value)) ||
          ((lower === 'href' || lower === 'xlink:href') && !value.startsWith('#'))
        ) {
          continue;
        }

        kept.push(`${name}="${shortNumbers(value).replace(/"/g, '&quot;')}"`);
      }

      return `<${tag}${kept.length > 0 ? ` ${kept.join(' ')}` : ''}${closed ? '/' : ''}>`;
    },
  );

  text = text.replace(/>\s+</g, '><').trim();

  return rooted(text);
}

// The numbers of an attribute past 3 decimals rounded (shapes, transforms: a thousandth of a unit
// is far under a pixel of the largest cell)
function shortNumbers(value) {
  return value.replace(/-?\d*\.\d{4,}/g, (number) =>
    String(Math.round(Number(number) * 1000) / 1000),
  );
}

// The root <svg> with a viewBox and the SVG namespace, without width and height
function rooted(text) {
  const start = text.indexOf('<svg');

  if (start < 0) {
    throw new Error('Not an SVG');
  }

  const end = text.indexOf('>', start);
  let root = text.slice(start, end);
  const size = (name) => {
    const match = new RegExp(`\\s${name}="([\\d.]+)`).exec(root);
    return match ? Number(match[1]) : undefined;
  };

  if (!/\sviewBox="/.test(root)) {
    const width = size('width');
    const height = size('height');

    if (width === undefined || height === undefined) {
      throw new Error('An SVG with neither a viewBox nor a size');
    }

    root += ` viewBox="0 0 ${String(width)} ${String(height)}"`;
  }

  root = root.replace(/\s(?:width|height)="[^"]*"/g, '');

  if (!/\sxmlns="/.test(root)) {
    root += ' xmlns="http://www.w3.org/2000/svg"';
  }

  return text.slice(0, start) + root + text.slice(end);
}

// The words a humanised slug writes in capitals ("sql-database" → "SQL Database")
const ACRONYMS = new Set(
  (
    'ai api aks arc aws b2b b2c cdn cli cpu db dcv dns ec2 ecs efs eks emr fsx gke gpu hci hpc ' +
    'hsm http iam id iot ip iq k8s kms lb ml mq nat os qna rds s3 sap sdk sns sql sqs ssd ' +
    'ui vm vpc vpn waf wan'
  ).split(' '),
);

// The words written small, unless first
const SMALL_WORDS = new Set(['and', 'for', 'on', 'to', 'at', 'as', 'of', 'in', 'a']);

/** Kubernetes' icons are named by kubectl's short names: their titles in full. */
export const K8S_TITLES = {
  api: 'API Server',
  'c-c-m': 'Cloud Controller Manager',
  'c-m': 'Controller Manager',
  'c-role': 'Cluster Role',
  ca: 'Cluster Autoscaler',
  cm: 'ConfigMap',
  'control-plane': 'Control Plane',
  crb: 'Cluster Role Binding',
  crd: 'Custom Resource Definition',
  cronjob: 'CronJob',
  deploy: 'Deployment',
  ds: 'DaemonSet',
  ep: 'Endpoints',
  etcd: 'etcd',
  group: 'Group',
  hpa: 'Horizontal Pod Autoscaler',
  ing: 'Ingress',
  job: 'Job',
  'k-proxy': 'kube-proxy',
  kubelet: 'kubelet',
  limits: 'LimitRange',
  netpol: 'Network Policy',
  node: 'Node',
  ns: 'Namespace',
  pod: 'Pod',
  psp: 'Pod Security Policy',
  pv: 'Persistent Volume',
  pvc: 'Persistent Volume Claim',
  quota: 'Resource Quota',
  rb: 'Role Binding',
  role: 'Role',
  rs: 'ReplicaSet',
  sa: 'Service Account',
  sc: 'Storage Class',
  sched: 'Scheduler',
  secret: 'Secret',
  sts: 'StatefulSet',
  svc: 'Service',
  user: 'User',
  vol: 'Volume',
  vpa: 'Vertical Pod Autoscaler',
};

/**
 * titleOf
 *
 * Args:    slug: a file's name without .svg; svg: its text; titles: titles known by slug
 * Returns: the icon's title: the one known, else the file's own <title> when it reads as one
 *          (words, no path nor underscore), else the slug humanised ("cloud-sql" → "Cloud SQL")
 */
export function titleOf(slug, svg, titles = {}) {
  if (Object.hasOwn(titles, slug)) {
    return titles[slug];
  }

  const own = /<title[^>]*>([^<]*)<\/title>/i.exec(svg)?.[1]?.trim();

  if (own && /^[\p{L}\p{N} .&+()'-]+$/u.test(own) && own.length <= 60) {
    return own;
  }

  return slug
    .split(/[-_]+/)
    .filter((word) => word !== '')
    .map((word, index) =>
      ACRONYMS.has(word)
        ? word.toUpperCase()
        : index > 0 && SMALL_WORDS.has(word)
          ? word
          : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(' ');
}

/**
 * cloudPackOf
 *
 * Args:    folder: a provider's folder (<Category>/<slug>.svg and meta.json {title, version,
 *          source, licence}); prefix: its names' ('aws', 'azure', 'gcp', 'k8s')
 * Returns: cloud-<provider>.json's content: {version, title, source, licence (with
 *          TRADEMARK_LINE), categories (the sub-folders, sorted), icons: [{n, title, c, svg}]}
 *          sorted by title; an icon in several categories is one icon, in each of them (its first
 *          file kept)
 */
export function cloudPackOf(folder, prefix) {
  const meta = JSON.parse(readFileSync(join(folder, 'meta.json'), 'utf8'));
  const categories = readdirSync(folder)
    .filter((entry) => statSync(join(folder, entry)).isDirectory())
    .sort(compareTitles);
  const byName = new Map();

  categories.forEach((category, index) => {
    for (const file of readdirSync(join(folder, category)).sort()) {
      if (!file.toLowerCase().endsWith('.svg')) {
        continue;
      }

      const slug = file.slice(0, -4);
      const n = nameOf(prefix, slug);

      if (n === null) {
        continue;
      }

      const known = byName.get(n);

      if (known) {
        known.c.push(index);
        continue;
      }

      const svg = readFileSync(join(folder, category, file), 'utf8');
      byName.set(n, {
        n,
        title: titleOf(slug, svg, prefix === 'k8s' ? K8S_TITLES : {}),
        c: [index],
        svg: cleanSvg(svg),
      });
    }
  });

  const icons = [...byName.values()].sort(
    (a, b) => compareTitles(a.title, b.title) || (a.n < b.n ? -1 : 1),
  );

  return {
    version: String(meta.version ?? ''),
    title: String(meta.title ?? prefix),
    source: String(meta.source ?? ''),
    licence: `${String(meta.licence ?? '').trim()}\n\n${TRADEMARK_LINE}`,
    categories,
    icons,
  };
}
