// Contrôles (repris de MySMUR) : à la place d'une quantité, une valeur à relever à chaque vérification.
// Fonctions pures, testées dans tests/controles.test.mjs.
//
//   oui    : Oui / Non (branchement secteur, test effectué) ; conforme si « Oui »
//   niveau : pourcentage 0 à 100 (batterie, carburant) ; conforme si ≥ seuil
//   mesure : nombre avec unité (température, pression, kilométrage) ; conforme entre min et max s'ils sont donnés
//   vigilance (niveau, mesure) : sous cette valeur, conforme mais en jaune, « à surveiller »
//     ex. oxygène (Louis) : 100 à 200 bar vert, 50 à 100 jaune, moins de 50 rouge → min 50, vigilance 100
//   texte  : valeur libre (n° de série, remarque) ; conforme dès qu'elle est remplie
//
// Un contrôle est un article : { id, nom, controle, unite?, min?, max?, seuil?, vigilance?, facultatif?, vue? }.

export const CONTROLES = {
  oui: { nom: 'Oui / Non', aide: 'branchement secteur, test effectué' },
  niveau: { nom: 'Niveau (%)', aide: 'batterie, carburant : alerte sous un seuil' },
  mesure: { nom: 'Mesure', aide: 'nombre avec unité, plage facultative' },
  texte: { nom: 'Valeur libre', aide: 'texte à relever' },
};

/** Contrôles proposés en mode Modifier (« + Contrôle »). */
export const MODELES_CONTROLE = [
  { libelle: 'Branchement secteur', nom: 'Branché sur secteur', controle: 'oui' },
  { libelle: 'Pression oxygène', nom: 'Pression bouteille O2', controle: 'mesure', unite: 'bar', min: 50, vigilance: 100 },
  { libelle: 'Niveau de batterie', nom: 'Niveau de batterie', controle: 'niveau', seuil: 50 },
  { libelle: 'Température', nom: 'Température', controle: 'mesure', unite: '°C', min: 2, max: 8 },
  { libelle: 'Niveau de carburant', nom: 'Niveau de carburant', controle: 'niveau', seuil: 25 },
  { libelle: 'Kilométrage', nom: 'Kilométrage', controle: 'mesure', unite: 'km' },
  { libelle: 'Autre mesure', nom: 'Mesure', controle: 'mesure', unite: '' },
  { libelle: 'Oui / Non', nom: 'Test effectué', controle: 'oui' },
  { libelle: 'Valeur libre', nom: 'Valeur', controle: 'texte' },
];

export const estControle = (a) => Boolean(a && CONTROLES[a.controle]);

const nombreOuRien = (v) => {
  if (v === undefined || v === null || String(v).trim() === '') return undefined;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};

/** Champs propres d'un contrôle (normaliserArticle les ajoute à l'article). */
export function champsControle(a) {
  if (!estControle(a)) return {};
  const r = { controle: a.controle };
  if (a.controle === 'mesure') {
    if (a.unite) r.unite = String(a.unite).slice(0, 12);
    const min = nombreOuRien(a.min); const max = nombreOuRien(a.max);
    if (min !== undefined) r.min = min;
    if (max !== undefined) r.max = max;
  }
  if (a.controle === 'niveau') { const s = nombreOuRien(a.seuil); if (s !== undefined) r.seuil = Math.max(0, Math.min(100, s)); }
  if (a.controle === 'niveau' || a.controle === 'mesure') { const v = nombreOuRien(a.vigilance); if (v !== undefined) r.vigilance = v; }
  return r;
}

const fr = (n) => String(n).replace('.', ',');

/** Ce qui est attendu, en clair (« 2 à 8 °C », « ≥ 50 % », « Oui »). */
export function texteAttente(a) {
  if (a.vigilance === undefined || (a.controle !== 'niveau' && a.controle !== 'mesure')) return texteAttenteSimple(a);
  // Trois couleurs : « vert ≥ 100 bar, rouge < 50 »
  const u = a.controle === 'niveau' ? ' %' : a.unite ? ` ${a.unite}` : '';
  const bas = a.controle === 'niveau' ? a.seuil : a.min;
  const rouge = [bas !== undefined ? `< ${fr(bas)}` : '', a.controle === 'mesure' && a.max !== undefined ? `> ${fr(a.max)}` : ''].filter(Boolean).join(' ou ');
  return `vert ≥ ${fr(a.vigilance)}${u}${rouge ? `, rouge ${rouge}` : ''}`;
}

function texteAttenteSimple(a) {
  if (a.controle === 'oui') return 'Oui';
  if (a.controle === 'niveau') return a.seuil !== undefined ? `≥ ${fr(a.seuil)} %` : '%';
  if (a.controle === 'mesure') {
    const u = a.unite ? ` ${a.unite}` : '';
    if (a.min !== undefined && a.max !== undefined) return `${fr(a.min)} à ${fr(a.max)}${u}`;
    if (a.min !== undefined) return `≥ ${fr(a.min)}${u}`;
    if (a.max !== undefined) return `≤ ${fr(a.max)}${u}`;
    return a.unite || '';
  }
  return '';
}

/**
 * Valeur relevée → { ok, libelle, vide, invalide }. Vide : rien de saisi (non conforme, sauf facultatif).
 * Pour « oui », la valeur est 'oui' ou 'non'.
 */
export function evaluer(a, valeur) {
  const v = String(valeur === undefined || valeur === null ? '' : valeur).trim();
  if (!v) return { ok: false, vide: true, libelle: '' };
  if (a.controle === 'oui') return { ok: v === 'oui', libelle: v === 'oui' ? 'Oui' : 'Non' };
  if (a.controle === 'texte') return { ok: true, libelle: v };
  const n = nombreOuRien(v);
  if (n === undefined) return { ok: false, invalide: true, libelle: v };
  const surveiller = (ok) => (ok && a.vigilance !== undefined && n < a.vigilance ? { attention: true } : {});
  if (a.controle === 'niveau') {
    if (n < 0 || n > 100) return { ok: false, invalide: true, libelle: `${fr(n)} %` };
    const ok = a.seuil === undefined || n >= a.seuil;
    return { ok, libelle: `${fr(n)} %`, ...surveiller(ok) };
  }
  const ok = (a.min === undefined || n >= a.min) && (a.max === undefined || n <= a.max);
  return { ok, libelle: `${fr(n)}${a.unite ? ` ${a.unite}` : ''}`, ...surveiller(ok) };
}
