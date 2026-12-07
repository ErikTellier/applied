// The bricks of a test board (docs/specs/brick.md, Baked assets, `pnpm seed`): spread at random
// over a square area sized so the density stays the same whatever their count (one brick every
// 240 × 240 units), rectangles of 80 to 240 by 40 to 120 units, a fill, a border and a text size
// drawn at random, a text of 1 to 4 words from a fixed list. A seeded generator: the same count
// and seed always give the same board.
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
