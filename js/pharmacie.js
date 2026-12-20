// Dotation pharmacie : base des produits et des lots, importée de PharmSap (logiciel pharmacie du SDIS,
// écran « Traçabilité / Inventaire »). Fonctions pures, sans DOM : lecture de l'export, regroupement par produit.
//
// Deux formes d'export sont reconnues :
//   1. un tableau à tabulations (ou points-virgules) avec sa ligne d'en-tête : copie depuis Excel, ou fichier CSV/TSV ;
//   2. la copie directe de la page web PharmSap : une cellule par ligne, des lignes de tabulations entre elles,
//      les cellules vides ne laissant aucune trace fiable. On reconnaît alors chaque champ à sa forme
//      (date JJ/MM/AAAA, prix à 4 décimales, « LISTE I », nomenclature « 56.01 FT »…).
//
// Une ligne = un lot d'un produit dans un lieu PharmSap (ex. « AVIGNON VLM N° 1 »).

import { etatPeremption, jour } from './dates.js';

const DATE_FR = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const DECIMAL4 = /^-?\d+,\d{3,4}$/;
const ENTIER = /^-?\d+$/;
const TABLEAU = /^(LISTE\b|PAS DE LISTE|HORS LISTE|STUP)/i;
const NOMENCLATURE = /^\d{2}\.\d{2}\b/;
const LETTRE = /[A-Za-zÀ-ÿ]/;

/** « 31/12/2026 » → « 2026-12-31 » ('' si illisible ou impossible, ex. 31/02). */
export function dateIso(texte) {
  const m = DATE_FR.exec(String(texte || '').trim());
  if (!m) return '';
  const [, j, mo, a] = m.map(Number);
  if (mo < 1 || mo > 12 || j < 1 || j > new Date(a, mo, 0).getDate()) return '';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** « 1,2859 » → 1.2859 ; vide ou illisible → null. */
export function nombre(texte) {
  const t = String(texte ?? '').trim().replace(/\s/g, '').replace(',', '.');
  if (!t || !/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

const sansAccents = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// En-têtes PharmSap (sans accents ni ponctuation) → champ de la base.
const COLONNES = {
  lieux: 'lieu', produit: 'produit', date: 'peremption', 'n lot serie': 'lot', qte: 'quantite', 'n lot gaz': 'lotGaz',
  pmp: 'pmp', 'prix d achat': 'prix', 'stock mini': 'stockMini', 'stock maxi': 'stockMaxi', etat: 'etat',
  famille: 'famille', 'sous famille': 'sousFamille', 'lib dci': 'dci', 'lib tableau': 'liste', 'code produit psion': 'code',
};

/** Ligne propre et typée (tout champ inconnu est perdu). */
export function normaliserLigne(l) {
  const texte = (v, max = 120) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
  const n = (v) => (typeof v === 'number' ? v : nombre(v));
  const per = /^\d{4}-\d{2}-\d{2}$/.test(String(l.peremption || '')) ? String(l.peremption) : dateIso(l.peremption);
  return {
    lieu: texte(l.lieu, 80), produit: texte(l.produit, 160), code: texte(l.code, 40),
    dci: texte(l.dci), liste: texte(l.liste, 40), famille: texte(l.famille, 60), sousFamille: texte(l.sousFamille),
    peremption: per, lot: texte(l.lot, 40), quantite: n(l.quantite) ?? 0,
    stockMini: n(l.stockMini), stockMaxi: n(l.stockMaxi), pmp: n(l.pmp), prix: n(l.prix),
  };
}

/** Forme 1 : tableau avec en-tête. Renvoie null si le texte n'en est pas un. */
function lireTableau(lignes) {
  for (let i = 0; i < Math.min(lignes.length, 30); i++) {
    const sep = lignes[i].includes('\t') ? '\t' : ';';
    const tete = lignes[i].split(sep).map(sansAccents);
    if (!tete.includes('produit') || tete.length < 5) continue;
    const champs = tete.map((t) => COLONNES[t] || (t === 'lieu' ? 'lieuCode' : ''));
    if (!champs.includes('peremption') && !champs.includes('quantite')) continue;
    return lignes.slice(i + 1).map((l) => l.split(sep)).filter((cells) => cells.length >= 5).map((cells) => {
      const o = {};
      champs.forEach((c, k) => { if (c && o[c] === undefined) o[c] = (cells[k] || '').trim(); });
      return o;
    }).filter((o) => o.produit);
  }
  return null;
}

/** Début d'enregistrement de la copie web : lieu, produit, puis date de péremption. */
const debut = (t, j) => LETTRE.test(t[j] || '') && t[j] !== '#####' && LETTRE.test(t[j + 1] || '') && DATE_FR.test(t[j + 2] || '');

/** Forme 2 : copie de la page web, une cellule par ligne. */
function lireCopieWeb(lignes) {
  const t = lignes.map((l) => l.trim()).filter((l) => l && l !== 'none');
  // Les lieux se reconnaissent sur les lignes datées ; une ligne sans date (ex. un aimant de test) commence
  // elle aussi par le nom d'un de ces lieux, suivi du produit.
  const lieux = new Set();
  for (let j = 0; j < t.length - 2; j++) if (debut(t, j)) lieux.add(t[j]);
  const debuts = [];
  for (let j = 0; j < t.length - 1; j++) {
    if (lieux.has(t[j]) && LETTRE.test(t[j + 1] || '') && !lieux.has(t[j + 1])) { debuts.push(j); j += 1; }
  }
  return debuts.map((d, k) => {
    const r = t.slice(d, k + 1 < debuts.length ? debuts[k + 1] : t.length);
    const date = DATE_FR.test(r[2] || '');
    const o = { lieu: r[0], produit: r[1], peremption: date ? r[2] : '' };
    const premier = date ? 3 : 2;
    const iPmp = r.findIndex((x, i) => i >= premier && DECIMAL4.test(x));
    const avant = iPmp > 0 ? r.slice(premier, iPmp) : r.slice(premier, premier + 2);
    // Entre la date et le PMP : [lot] quantité [lot gaz]. Un lot peut n'être fait que de chiffres (ex. 816).
    if (avant.length >= 2) { o.lot = avant[0]; o.quantite = avant[1]; } else { o.quantite = avant[0]; }
    if (iPmp > 0) {
      o.pmp = r[iPmp];
      let i = iPmp + 1;
      if (DECIMAL4.test(r[i] || '')) o.prix = r[i++];
      if (ENTIER.test(r[i] || '')) o.stockMini = r[i++];
      if (ENTIER.test(r[i] || '')) o.stockMaxi = r[i++];
    }
    const iTab = r.findIndex((x, i) => i >= premier && TABLEAU.test(x));
    const iNom = r.findIndex((x, i) => i >= premier && NOMENCLATURE.test(x));
    if (iTab > 0) {
      o.liste = r[iTab];
      if (r[iTab + 1] && !LETTRE.test(r[iTab + 1])) o.code = r[iTab + 1];
    }
    if (iNom > 0) {
      if (LETTRE.test(r[iNom - 2] || '') && r[iNom - 2] !== '#####') o.famille = r[iNom - 2];
      if (LETTRE.test(r[iNom - 1] || '')) o.sousFamille = r[iNom - 1];
      // La DCI est la dernière cellule à lettres avant le tableau (après nomenclature et imputation).
      if (iTab > iNom + 2 && LETTRE.test(r[iTab - 1])) o.dci = r[iTab - 1];
    }
    return o;
  });
}

/**
 * Lit un export PharmSap collé ou chargé. Renvoie { lignes, ignorees } ; `ignorees` compte les lignes
 * sans produit ou sans date lisible.
 */
export function analyserExport(texte) {
  if (/<(html|table|tr|div)[\s>]/i.test(String(texte || '').slice(0, 200000))) return analyserHtml(texte);
  const lignes = String(texte || '').replace(/\r\n?/g, '\n').split('\n');
  const brutes = lireTableau(lignes) || lireCopieWeb(lignes);
  const propres = brutes.map(normaliserLigne);
  const bonnes = propres.filter((l) => l.produit && l.lieu);
  return { lignes: bonnes, ignorees: propres.length - bonnes.length, sansDate: bonnes.filter((l) => !l.peremption).length };
}

/** Clé d'un produit : son code PharmSap (Psion), sinon son nom. */
export const cleProduit = (l) => (l.code ? `c:${l.code}` : `n:${sansAccents(l.produit)}`);

/**
 * Regroupe les lots par produit. Pour chaque produit : total, quantité encore valable, état de chaque lot,
 * prochain lot à périmer, écart au stock mini de PharmSap (sur la seule quantité valable).
 */
export function produitsDe(lignes, { seuil = 30, aujourdhui = jour() } = {}) {
  const produits = new Map();
  lignes.forEach((l) => {
    const cle = cleProduit(l);
    if (!produits.has(cle)) {
      produits.set(cle, { cle, nom: l.produit, code: l.code, dci: l.dci, liste: l.liste, famille: l.famille, sousFamille: l.sousFamille,
        stockMini: l.stockMini, stockMaxi: l.stockMaxi, lots: [], total: 0, valable: 0, perimes: 0, proches: 0 });
    }
    const p = produits.get(cle);
    const etat = etatPeremption(l.peremption, seuil, aujourdhui);
    p.lots.push({ lot: l.lot, peremption: l.peremption, quantite: l.quantite, pmp: l.pmp, prix: l.prix, etat });
    if (l.quantite > 0) {
      p.total += l.quantite;
      if (etat.niveau === 'perime') p.perimes += l.quantite; else p.valable += l.quantite;
      if (etat.niveau === 'proche') p.proches += l.quantite;
    }
    ['dci', 'liste', 'famille', 'sousFamille'].forEach((k) => { if (!p[k] && l[k]) p[k] = l[k]; });
    if (p.stockMini == null && l.stockMini != null) p.stockMini = l.stockMini;
    if (p.stockMaxi == null && l.stockMaxi != null) p.stockMaxi = l.stockMaxi;
  });
  return [...produits.values()].map((p) => {
    p.lots.sort((a, b) => (a.peremption || '9999').localeCompare(b.peremption || '9999'));
    p.prochain = p.lots.find((x) => x.quantite > 0 && x.etat.niveau !== 'perime') || null;
    p.manque = p.stockMini ? Math.max(0, p.stockMini - p.valable) : 0;
    return p;
  }).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}

/** Lieux PharmSap présents dans les lignes, triés. */
export const lieuxDe = (lignes) => [...new Set(lignes.map((l) => l.lieu))].sort((a, b) => a.localeCompare(b, 'fr'));

/** Copie sans lots ni dates : ce que voit un compte qui n'a pas accès aux péremptions. */
export const sansPeremptions = (lignes) => lignes.map((l) => ({ ...l, peremption: '', lot: '' }));

/** Noms de produits distincts (catalogue proposé quand on nomme un article). */
export const catalogue = (lignes) => [...new Set(lignes.map((l) => l.produit))].sort((a, b) => a.localeCompare(b, 'fr'));

/**
 * Liste d'articles d'inventaire tirée de la dotation (demande de Louis : la base sert à créer les inventaires).
 * Un article par produit, suivi en péremption, regroupé sous un intertitre par sous-famille. Quantité attendue :
 * le stock mini de PharmSap s'il est renseigné, sinon la quantité encore valable (ou `quantite: 'valable'` pour
 * toujours prendre la quantité valable). Chaque article porte `date` : la péremption du prochain lot valable.
 * `deja` : noms déjà présents dans le contenant (non repris).
 */
export function articlesDepuisDotation(produits, { quantite = 'mini', deja = [], intertitres = true } = {}) {
  const presents = new Set(deja.map(sansAccents));
  const retenus = produits.filter((p) => !presents.has(sansAccents(p.nom)));
  const groupes = new Map();
  retenus.forEach((p) => {
    const g = p.sousFamille || p.famille || 'Autres';
    if (!groupes.has(g)) groupes.set(g, []);
    groupes.get(g).push(p);
  });
  const qte = (p) => (quantite === 'mini' && p.stockMini > 0 ? p.stockMini : p.valable || p.total || 1);
  const article = (p) => ({ nom: p.nom, quantite: String(qte(p)), peremption: true, date: p.prochain ? p.prochain.peremption : '' });
  if (!intertitres || groupes.size < 2) return retenus.map(article);
  return [...groupes.keys()].sort((a, b) => a.localeCompare(b, 'fr'))
    .flatMap((g) => [{ nom: g, separateur: true }, ...groupes.get(g).map(article)]);
}

/**
 * Import par morceaux (PharmSap ne se copie pas toujours d'un bloc) : les produits présents dans le nouvel extrait
 * remplacent leurs anciens lots, les autres produits du lieu restent.
 */
export function completerLignes(anciennes, nouvelles) {
  const remplaces = new Set(nouvelles.map((l) => `${l.lieu}|${cleProduit(l)}`));
  return anciennes.filter((l) => !remplaces.has(`${l.lieu}|${cleProduit(l)}`)).concat(nouvelles);
}

const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', ccedil: 'ç', ocirc: 'ô', deg: '°' };
const decoder = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, c) => {
  if (c[0] === '#') return String.fromCodePoint(c[1] === 'x' || c[1] === 'X' ? parseInt(c.slice(2), 16) : Number(c.slice(1)));
  return ENTITES[c.toLowerCase()] ?? m;
});
const texteBrut = (h) => decoder(h.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/**
 * Page PharmSap enregistrée (Ctrl+S, .html) : on lit le tableau ligne à ligne (cellules vides comprises) ;
 * si la page n'a pas de tableau lisible, on retombe sur son texte, une cellule par ligne, comme une copie web.
 */
export function analyserHtml(html) {
  const h = String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/gi, ' ');
  const rangees = [...h.matchAll(/<tr[\s>][\s\S]*?<\/tr>/gi)].map((m) => [...m[0].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => texteBrut(c[1])))
    .filter((r) => r.some(Boolean));
  if (rangees.length) {
    const r = analyserExport(rangees.map((x) => x.join('\t')).join('\n'));
    if (r.lignes.length) return r;
  }
  const morceaux = decoder(h.replace(/<(br|\/?(div|p|td|th|tr|li|span|table))[^>]*>/gi, '\n').replace(/<[^>]*>/g, ''))
    .split('\n').map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return analyserExport(morceaux.join('\n'));
}
