// The icon sets' making (docs/specs/icon-sets.md, Validation: "the sets' loading, the names'
// prefixes"): logos.json from a few hand-written Simple Icons entries (names of an icon name's
// form, sorted by title, their chips, a slug the map names but Simple Icons lacks refused), a path
// made shorter that draws the same, and the cloud pipeline on the hand-made pack in
// fixtures/cloud/demo (categories from its folders, an icon met twice kept once, its SVG cleaned).
// Run by `node --test`, with no dependency.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  cleanSvg,
  cloudPackOf,
  LOGO_CATEGORIES,
  logosOf,
  MAX_ICON_NAME,
  nameOf,
  shortPath,
  titleOf,
  TRADEMARK_LINE,
} from './icon-sets.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ICON_NAME = /^[a-z0-9-]{1,64}$/;

const SIMPLE = [
  { title: 'PostgreSQL', slug: 'postgresql', hex: '4169E1', path: 'M0 0h24v24H0z' },
  { title: '.NET', slug: 'dotnet', hex: '512bd4', path: 'M1.5 1.5h21v21h-21z' },
  { title: 'Backstage Casting', slug: 'backstage_casting', hex: '000000', path: 'M0 0h1v1z' },
  { title: 'Another Backstage', slug: 'backstage-casting', hex: '111111', path: 'M0 0h1v1z' },
];

describe('nameOf', () => {
  it('writes a name of the icon name form, cut to its longest', () => {
    assert.equal(nameOf('logo', 'backstage_casting'), 'logo-backstage-casting');
    assert.equal(nameOf('azure', 'Ai + Machine Learning'), 'azure-ai-machine-learning');
    assert.equal(nameOf('logo', '___'), null);
    const long = nameOf('azure', 'x'.repeat(80));
    assert.equal(long?.length, MAX_ICON_NAME);
    assert.match(long ?? '', ICON_NAME);
  });
});

describe('logosOf', () => {
  const logos = logosOf(SIMPLE, { '//': 'a comment', postgresql: 'Databases' }, '1.0.0', 'CC0');

  it('names each logo-<slug>, sorted by title, a slug mapped onto a taken name left out', () => {
    assert.deepEqual(
      logos.icons.map((icon) => icon.n),
      ['logo-dotnet', 'logo-backstage-casting', 'logo-postgresql'],
    );

    for (const icon of logos.icons) {
      assert.match(icon.n, ICON_NAME);
    }
  });

  it('keeps the title, the colour in capitals, the path and the chip', () => {
    assert.deepEqual(logos.icons[2], {
      n: 'logo-postgresql',
      title: 'PostgreSQL',
      hex: '4169E1',
      d: 'M0 0h24v24H0z',
      c: [LOGO_CATEGORIES.indexOf('Databases')],
    });
    assert.equal(logos.icons[0]?.hex, '512BD4');
    assert.deepEqual(logos.icons[0]?.c, []);
    assert.deepEqual(logos.categories, LOGO_CATEGORIES);
    assert.ok(logos.licence.startsWith('CC0'));
    assert.ok(logos.licence.endsWith(TRADEMARK_LINE));
  });

  it('refuses a map naming a slug Simple Icons lacks, or an unknown chip', () => {
    assert.throws(() => logosOf(SIMPLE, { mysql: 'Databases' }, '1', ''), /mysql/);
    assert.throws(() => logosOf(SIMPLE, { dotnet: 'Games' }, '1', ''), /Games/);
  });
});

describe('shortPath', () => {
  it('rounds to 2 decimals with the fewest separators', () => {
    assert.equal(
      shortPath('M23.5594 14.7228a.5269.5269 0 0 0-.0563-.1191'),
      'M23.56 14.72a.53.53 0 0 0-.06-.12',
    );
    assert.equal(shortPath('M0.5 0.5L1.996 .5'), 'M.5.5L2 .5');
    assert.equal(shortPath('M 1 , 2 l -0.001 3'), 'M1 2l0 3');
  });

  it("reads an arc's flags as single digits", () => {
    assert.equal(shortPath('M0 0a1 1 0 01.5.5'), 'M0 0a1 1 0 0 1 .5.5');
  });
});

describe('cleanSvg', () => {
  const svg = cleanSvg(
    '<?xml version="1.0"?><!-- c --><svg width="48" height="48" onload="x()"><script>x()</script>' +
      '<foreignObject><p>x</p></foreignObject><a href="https://e.com"><path id="p" d="M0 0" onclick="y()"/></a>' +
      '<use xlink:href="#p"/></svg>',
  );

  it('keeps nothing that runs or fetches, and draws at any size', () => {
    assert.doesNotMatch(svg, /script|foreignObject|onload|onclick|https:|<\?xml|<!--/);
    assert.match(svg, /^<svg viewBox="0 0 48 48" xmlns="http:\/\/www.w3.org\/2000\/svg">/);
    assert.match(svg, /<path id="p" d="M0 0"\/>/);
    assert.match(svg, /<use xlink:href="#p"\/>/);
  });
});

describe('titleOf', () => {
  it('humanises a slug, acronyms in capitals', () => {
    assert.equal(titleOf('cloud-sql-for-ai', '<svg/>'), 'Cloud SQL for AI');
    assert.equal(titleOf('x', '<svg><title>Lambda</title></svg>'), 'Lambda');
    assert.equal(titleOf('lambda', '<svg><title>Arch_Lambda/64</title></svg>'), 'Lambda');
    assert.equal(titleOf('ds', '<svg/>', { ds: 'DaemonSet' }), 'DaemonSet');
  });
});

describe('cloudPackOf', () => {
  const pack = cloudPackOf(join(here, '..', 'fixtures', 'cloud', 'demo'), 'aws');

  it('takes its categories from its folders and its terms from meta.json', () => {
    assert.deepEqual(pack.categories, ['Compute', 'Storage']);
    assert.equal(pack.version, 'fixture 1');
    assert.equal(pack.title, 'Demo');
    assert.ok(pack.licence.startsWith('Made for the tests'));
    assert.ok(pack.licence.endsWith(TRADEMARK_LINE));
  });

  it('names its icons <prefix>-<slug>, by title, one met twice in both categories', () => {
    assert.deepEqual(
      pack.icons.map(({ n, title, c }) => ({ n, title, c })),
      [
        { n: 'aws-function', title: 'Function', c: [0] },
        { n: 'aws-sql-database', title: 'SQL Database', c: [1] },
        { n: 'aws-virtual-machine', title: 'Virtual Machine', c: [0, 1] },
      ],
    );
  });

  it('cleans each SVG: no script, foreignObject, on* nor external reference', () => {
    const svg = pack.icons[0]?.svg ?? '';
    assert.doesNotMatch(svg, /<script|foreignObject|onload|onclick|example\.com|@import|inkscape/);
    assert.doesNotMatch(svg, /<title|<metadata|id="unused"/);
    assert.match(svg, /^<svg [^>]*viewBox="0 0 48 48"/);
    assert.match(svg, /id="fade"/);
    assert.match(svg, /M12\.123 24L36\.988 24/);
  });
});

describe('icon-names.txt', () => {
  it('holds the name of every icon of the sets, for the server', () => {
    const root = join(here, '..');
    const names = readdirSync(root)
      .filter((file) => /^(icons|logos|cloud-[a-z0-9]+)\.json$/.test(file))
      .flatMap((file) => JSON.parse(readFileSync(join(root, file), 'utf8')).icons)
      .map(({ n }) => n);
    const listed = readFileSync(
      join(root, '..', '..', 'crates', 'applied-server', 'src', 'agents', 'icon-names.txt'),
      'utf8',
    )
      .trim()
      .split('\n');

    assert.deepEqual(listed, [...new Set(names)].sort());
  });
});
