// The bricks of a test board (docs/specs/brick.md, Baked assets, `pnpm seed`): spread at random
// over a square area sized so the density stays the same whatever their count (one brick every
// 240 × 240 units), rectangles of 80 to 240 by 40 to 120 units, a fill, a border and a text size
// drawn at random, a text of 1 to 4 words from a fixed list. A seeded generator: the same count
// and seed always give the same board.
import {
  ARROW_THICK,
  ARROW_THIN,
  type ArrowFields,
  HEAD_END,
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
} from '@applied/contracts/arrow';
import {
  allocateBricks,
  BORDER_WIDTHS,
  BRICK_FILLS,
  type Bricks,
  TEXT_SIZES,
} from '@applied/contracts/brick';

/** The range of a generated brick's width and height, in board units. */
export const MIN_WIDTH = 80;
export const MAX_WIDTH = 240;
export const MIN_HEIGHT = 40;
export const MAX_HEIGHT = 120;

// The board area a brick gets on average: the side of the area is sqrt(count) times this
const SPACING = 240;

// The share of the borders that are dashed
const DASHED_SHARE = 0.2;

// The words of the texts: 1 to 4 of them a brick
const MAX_WORDS = 4;

/** The words the texts are drawn from: 200 of them. */
export const WORDS = (
  'service paiement commande client compte facture livraison stock produit catalogue ' +
  'panier remise tarif devis contrat avenant échéance relance litige avoir ' +
  'api passerelle base cache file message événement journal index requête ' +
  'serveur réseau domaine certificat clé jeton session profil rôle droit ' +
  'utilisateur équipe projet tâche jalon sprint ticket incident alerte rapport ' +
  'tableau brique flèche cadre note texte icône figure schéma plan ' +
  'entrée sortie validation contrôle règle calcul import export synchro sauvegarde ' +
  'fraude risque score seuil limite quota plafond solde virement prélèvement ' +
  'banque carte terminal caisse boutique magasin entrepôt transport colis retour ' +
  'fournisseur achat vente marge budget prévision bilan clôture audit trace ' +
  'bail locataire patrimoine lot immeuble logement loyer charge quittance dépôt ' +
  'agence secteur région site bureau salle poste accueil support assistance ' +
  'lecture écriture mise jour création suppression archive historique version brouillon ' +
  'nouveau ancien principal secondaire interne externe public privé partagé local ' +
  'rapide lent prioritaire urgent planifié manuel automatique mensuel annuel quotidien ' +
  'web mobile ordinateur tablette email sms courrier appel chat notification ' +
  'moteur rendu affichage zoom vue écran fenêtre panneau menu bouton ' +
  'modèle donnée table colonne ligne champ type format valeur défaut ' +
  'début fin étape phase cycle boucle état transition erreur succès ' +
  'test recette production préprod migration déploiement hébergement cloud cluster nœud'
).split(' ');

// mulberry32's constants
const INCREMENT = 0x6d2b79f5;
const SHIFT_A = 15;
const SHIFT_B = 7;
const SHIFT_C = 14;
const MULTIPLIER = 61;
const UINT32_RANGE = 4_294_967_296;

/**
 * boardSide
 *
 * Args:    count: the number of bricks
 * Returns: the side of the square area the bricks are spread over, in board units
 */
export function boardSide(count: number): number {
  return Math.sqrt(count) * SPACING;
}

/**
 * generateBricks
 *
 * Args:
 *   - count: the number of bricks, a non-negative integer
 *   - seed:  the generator's seed, an integer
 *
 * Returns: the bricks, as columns
 * Purpose: a board to test the engine, the same for the same arguments
 */
export function generateBricks(count: number, seed: number): Bricks {
  const bricks = allocateBricks(count);
  const random = mulberry32(seed);
  const pick = (length: number): number => Math.floor(random() * length);
  const side = boardSide(count);

  for (let i = 0; i < count; i++) {
    bricks.x[i] = random() * side;
    bricks.y[i] = random() * side;
    bricks.width[i] = MIN_WIDTH + random() * (MAX_WIDTH - MIN_WIDTH);
    bricks.height[i] = MIN_HEIGHT + random() * (MAX_HEIGHT - MIN_HEIGHT);
    bricks.fill[i] = pick(BRICK_FILLS.length);
    bricks.border[i] = pick(BORDER_WIDTHS.length);
    bricks.dashed[i] = random() < DASHED_SHARE ? 1 : 0;
    bricks.textSize[i] = pick(TEXT_SIZES.length);
    bricks.text[i] = Array.from({ length: 1 + pick(MAX_WORDS) }, () => WORDS[pick(WORDS.length)])
      .join(' ')
      .replace(/^./u, (first) => first.toUpperCase());
  }

  return bricks;
}

// The arrows' neighbourhood: a cell of this side, an arrow's end in its start's cell or one of
// the eight around it
const NEIGHBOUR_CELL = 1.5 * SPACING;

// The tries to find a brick next to an arrow's start before taking another start
const NEIGHBOUR_TRIES = 8;

// The shares of the arrows that are thick and that are dashed
const THICK_ARROW_SHARE = 0.2;
const DASHED_ARROW_SHARE = 0.1;
// The share of the arrows shaped by hand: two bends, a Z through the middle between the bricks
// (docs/specs/arrow-shaping.md, Tests and benchmark)
const SHAPED_ARROW_SHARE = 0.1;

/**
 * generateArrows
 *
 * Args:
 *   - bricks: the board's bricks (ids from 1 in their order, as the seed stores them)
 *   - count:  the number of arrows
 *   - seed:   the generator's seed
 *
 * Returns: `count` arrows, each from the middle of a brick's side to the facing side's middle of
 * a brick nearby (within a cell or two), a head at its end, a fifth thick, a tenth dashed
 * Purpose: the bench's 100 000 arrows (docs/specs/arrows.md, Seed), the same for the same
 * arguments; none when the board has fewer than two bricks
 */
export function generateArrows(bricks: Bricks, count: number, seed: number): ArrowFields[] {
  const total = bricks.x.length;

  if (total < 2 || count === 0) {
    return [];
  }

  // The bricks by cell, as compressed rows: cellStart[c] .. cellStart[c + 1] in `order`
  const columns = Math.max(1, Math.ceil(boardSide(total) / NEIGHBOUR_CELL));
  const cellOf = (i: number): number => {
    const cx = Math.min(columns - 1, Math.max(0, Math.floor((bricks.x[i] ?? 0) / NEIGHBOUR_CELL)));
    const cy = Math.min(columns - 1, Math.max(0, Math.floor((bricks.y[i] ?? 0) / NEIGHBOUR_CELL)));

    return cy * columns + cx;
  };
  const cellStart = new Uint32Array(columns * columns + 1);

  for (let i = 0; i < total; i++) {
    cellStart[cellOf(i) + 1] = (cellStart[cellOf(i) + 1] ?? 0) + 1;
  }

  for (let c = 0; c < columns * columns; c++) {
    cellStart[c + 1] = (cellStart[c + 1] ?? 0) + (cellStart[c] ?? 0);
  }

  const filled = cellStart.slice(0, -1);
  const order = new Uint32Array(total);

  for (let i = 0; i < total; i++) {
    const c = cellOf(i);
    order[filled[c] ?? 0] = i;
    filled[c] = (filled[c] ?? 0) + 1;
  }

  const random = mulberry32(seed ^ ARROWS_SEED_MASK);
  const pick = (length: number): number => Math.floor(random() * length);
  const arrows: ArrowFields[] = [];

  while (arrows.length < count) {
    const a = pick(total);
    const home = cellOf(a);

    for (let attempt = 0; attempt < NEIGHBOUR_TRIES; attempt++) {
      const cx = (home % columns) + pick(3) - 1;
      const cy = Math.floor(home / columns) + pick(3) - 1;

      if (cx < 0 || cy < 0 || cx >= columns || cy >= columns) {
        continue;
      }

      const c = cy * columns + cx;
      const from = cellStart[c] ?? 0;
      const size = (cellStart[c + 1] ?? 0) - from;
      const b = size > 0 ? (order[from + pick(size)] ?? a) : a;

      if (b !== a) {
        arrows.push(arrowBetween(bricks, a, b, random));
        break;
      }
    }
  }

  return arrows;
}

// Mixed into the seed so the arrows' draws are not the bricks' own sequence again
const ARROWS_SEED_MASK = 0x5eed_a770;

// An arrow from brick a's side facing b to b's side facing a, both at their middles
function arrowBetween(bricks: Bricks, a: number, b: number, random: () => number): ArrowFields {
  const centre = (i: number): [number, number] => [
    (bricks.x[i] ?? 0) + (bricks.width[i] ?? 0) / 2,
    (bricks.y[i] ?? 0) + (bricks.height[i] ?? 0) / 2,
  ];
  const [ax, ay] = centre(a);
  const [bx, by] = centre(b);
  const across = Math.abs(bx - ax) >= Math.abs(by - ay);
  const sideA = across ? (bx >= ax ? SIDE_E : SIDE_W) : by >= ay ? SIDE_S : SIDE_N;
  const sideB = across ? (bx >= ax ? SIDE_W : SIDE_E) : by >= ay ? SIDE_N : SIDE_S;
  const endOf = (i: number, side: number): ArrowFields['start'] => {
    const [x, y] = centre(i);
    const halfWidth = (bricks.width[i] ?? 0) / 2;
    const halfHeight = (bricks.height[i] ?? 0) / 2;

    return {
      brick: i + 1,
      side,
      at: 0.5,
      x: side === SIDE_E ? x + halfWidth : side === SIDE_W ? x - halfWidth : x,
      y: side === SIDE_S ? y + halfHeight : side === SIDE_N ? y - halfHeight : y,
    };
  };

  const start = endOf(a, sideA);
  const end = endOf(b, sideB);
  const width = random() < THICK_ARROW_SHARE ? ARROW_THICK : ARROW_THIN;
  const dashed = random() < DASHED_ARROW_SHARE;
  const middle = across ? (start.x + end.x) / 2 : (start.y + end.y) / 2;
  const bends =
    random() < SHAPED_ARROW_SHARE
      ? across
        ? [middle, start.y, middle, end.y]
        : [start.x, middle, end.x, middle]
      : [];

  return { start, end, width, dashed, heads: HEAD_END, bends };
}

/**
 * mulberry32
 *
 * Args:    seed: an integer
 * Returns: a function giving the next number of the sequence, in [0, 1)
 * Purpose: a small seeded generator, Math.random being unseeded
 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + INCREMENT) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> SHIFT_A), t | 1);
    t ^= t + Math.imul(t ^ (t >>> SHIFT_B), t | MULTIPLIER);

    return ((t ^ (t >>> SHIFT_C)) >>> 0) / UINT32_RANGE;
  };
}
