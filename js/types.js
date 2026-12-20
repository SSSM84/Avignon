// Inventaires types et exemplaires : un tronc commun (le type) et ses copies, avec adaptations locales.
// Repris de MySMUR (instantane, vueExemplaire, personnalisations, copierDepuisModele, fusionnerArticles,
// repercuter, repercuterEnChaine), sans photos ni gommettes, et sans question à l'utilisateur :
// en cas de conflit, l'adaptation locale est toujours conservée (et comptée).
//
// Principe : chaque contenant d'un exemplaire garde `source` (le contenant du type qu'il copie) et `base`
// (l'état du type à la dernière répercussion). Fusion à trois voies, champ par champ et article par article :
//   - l'exemplaire est resté égal à `base` : il prend la nouvelle valeur du type ;
//   - il a été modifié localement : on garde sa valeur (adaptation locale).
// Toutes les fonctions travaillent sur la table `contenants` (id → contenant), modifiée sur place.

import { nouvelId, normaliser } from './arbre.js';

/** JSON aux clés triées : même contenu, même texte. */
export function canonique(v) {
  if (Array.isArray(v)) return `[${v.map(canonique).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonique(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
const egal = (a, b) => canonique(a === undefined ? null : a) === canonique(b === undefined ? null : b);
const copie = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

const vivant = (t, id) => (t[id] && !t[id].supprime ? t[id] : null);
const enfantsDe = (t, id) => Object.values(t).filter((c) => !c.supprime && (c.parent || '') === (id || ''))
  .sort((a, b) => a.ordre - b.ordre || a.nom.localeCompare(b.nom, 'fr'));
function chemin(t, id) {
  const suite = []; const vus = new Set();
  for (let c = vivant(t, id); c && !vus.has(c.id); c = vivant(t, c.parent)) { vus.add(c.id); suite.unshift(c); }
  return suite;
}
function descendants(t, id, vus = new Set()) {
  const c = vivant(t, id);
  if (!c || vus.has(id)) return [];
  vus.add(id);
  return [c, ...enfantsDe(t, id).flatMap((f) => descendants(t, f.id, vus))];
}

export const dansUnModele = (t, id) => chemin(t, id).some((x) => x.modele);
export const racineModele = (t, id) => chemin(t, id).find((x) => x.modele) || null;
/** Racines des exemplaires d'un type. */
export const exemplairesDe = (t, idModele) => Object.values(t).filter((x) => !x.supprime && x.source === idModele);

/** Exemplaires réels (hors types) d'un type, y compris ceux atteints via un autre type qui le contient. */
export function exemplairesReels(t, idModele) {
  const vus = new Set();
  const reels = (e, profondeur) => {
    if (!dansUnModele(t, e.id)) return [e];
    if (profondeur > 10) return [];
    const hote = racineModele(t, e.id);
    return exemplairesDe(t, hote.id).flatMap((r) => descendants(t, r.id).filter((d) => d.source === e.id))
      .flatMap((d) => reels(d, profondeur + 1));
  };
  return exemplairesDe(t, idModele).flatMap((e) => reels(e, 0)).filter((x) => !vus.has(x.id) && vus.add(x.id));
}

/** Racine de l'exemplaire auquel appartient ce contenant (null s'il n'en fait pas partie). */
export function racineExemplaire(t, id) {
  const ch = chemin(t, id);
  for (let i = ch.length - 1; i >= 0; i--) {
    const src = vivant(t, ch[i].source);
    if (src && src.modele) return ch[i];
  }
  return null;
}

/** Article réduit à ce qui se répercute. */
export const sigArticle = (a) => (a.separateur ? { separateur: true, nom: a.nom, vue: a.vue || undefined }
  : { vue: a.vue || undefined, controle: a.controle, unite: a.unite, min: a.min, max: a.max, seuil: a.seuil, vigilance: a.vigilance, nom: a.nom, quantite: String(a.quantite || ''), peremption: a.peremption === true, quantiteMin: a.quantiteMin === true || undefined, facultatif: a.facultatif === true || undefined, commentaire: a.commentaire || undefined });

/** Gommette réduite à ce qui se répercute. */
const sigPoint = (p) => ({ cible: p.cible, x: p.x, y: p.y, ...(p.texte ? { texte: p.texte } : {}) });

/** Vues supplémentaires et flèches réduites à ce qui se répercute (`cible` : traduit les cibles des gommettes). */
const sigVues = (c, cible = (x) => x) => ({
  nomVue: c.nomVue || '', fleches: (c.fleches || []).map((f) => ({ ...f })),
  vues: (c.vues || []).map((v) => ({ id: v.id, nom: v.nom, photo: v.photo || '', points: (v.points || []).map((p) => sigPoint({ ...p, cible: cible(p.cible) })), fleches: (v.fleches || []).map((f) => ({ ...f })) })),
});
const SANS_VUES = { nomVue: '', fleches: [], vues: [] };

/** Gommettes du type traduites vers les sous-contenants de l'exemplaire (celles dont la cible manque sont retirées). */
function traduirePoints(t, points, e) {
  return (points || []).map((p) => {
    const f = enfantsDe(t, e.id).find((x) => x.source === p.cible);
    return f ? { ...p, cible: f.id } : null;
  }).filter(Boolean);
}

/** Instantané d'un contenant du type : ce que ses exemplaires doivent reproduire. */
export function instantane(t, m) {
  return {
    nom: m.nom, ordre: m.ordre, categorie: m.categorie, scellable: m.scellable === true,
    photo: m.photo || '', points: (m.points || []).map(sigPoint), vues: sigVues(m),
    articles: m.articles.map((a) => ({ id: a.id, ...sigArticle(a) })),
    enfants: enfantsDe(t, m.id).map((x) => x.id),
  };
}

/** Le même instantané, vu depuis un contenant d'exemplaire (enfants traduits vers les ids du type). */
export function vueExemplaire(t, e) {
  return {
    nom: e.nom, ordre: e.ordre, categorie: e.categorie, scellable: e.scellable === true,
    photo: e.photo || '',
    points: (e.points || []).map((p) => sigPoint({ ...p, cible: (vivant(t, p.cible) || {}).source || p.cible })),
    vues: sigVues(e, (id) => (vivant(t, id) || {}).source || id),
    articles: e.articles.map((a) => ({ id: a.id, ...sigArticle(a) })),
    // Un exemplaire d'un autre type rangé ici à la main n'est pas une copie d'un enfant du type.
    enfants: enfantsDe(t, e.id).filter((x) => !(vivant(t, x.source) || {}).modele).map((x) => x.source).filter(Boolean),
  };
}

export const LIBELLES = { nom: 'nom', ordre: 'place', categorie: 'type de contenant', scellable: 'scellé', photo: 'photo', points: 'gommettes', vues: 'autres vues', articles: 'liste d\'articles', enfants: 'sous-contenants' };

/** Champs adaptés localement (différents de l'état du type à la dernière répercussion). */
export function personnalisations(t, e) {
  if (!e.base) return [];
  const v = vueExemplaire(t, e);
  const racine = !vivant(t, e.parent) || !vivant(t, e.parent).source;
  return Object.keys(LIBELLES).filter((k) => !(racine && (k === 'nom' || k === 'ordre')))
    // Base d'avant la v0.4 : pas de photo ni de gommettes gardées, l'exemplaire n'en avait pas non plus.
    .filter((k) => !egal(v[k], e.base[k] !== undefined ? e.base[k] : ({ photo: '', points: [], vues: SANS_VUES })[k]));
}
export const toutPersonnalise = (t, e) => personnalisations(t, e).length > 0 || enfantsDe(t, e.id).some((f) => toutPersonnalise(t, f));

/** L'exemplaire est-il en retard sur le type (le type a changé depuis la dernière répercussion) ? */
export function enRetard(t, e) {
  const m = vivant(t, e.source);
  if (!m || !e.base) return false;
  if (!egal(instantane(t, m), { vues: SANS_VUES, ...e.base })) return true; // base d'avant la v0.8 : sans vues
  return enfantsDe(t, e.id).some((f) => f.source && vivant(t, f.source) && !vivant(t, f.source).modele && enRetard(t, f));
}

/** Vues du type copiées sur l'exemplaire (mêmes clés de vue, gommettes traduites vers ses sous-contenants). */
function copierVues(t, m, e) {
  if (m.nomVue) e.nomVue = m.nomVue; else delete e.nomVue;
  if ((m.fleches || []).length) e.fleches = copie(m.fleches); else delete e.fleches;
  if ((m.vues || []).length) e.vues = m.vues.map((v) => ({ ...copie(v), points: traduirePoints(t, v.points, e) })); else delete e.vues;
}

/** Copie d'un contenant du type (et de tout ce qu'il contient) dans un exemplaire. */
export function copierDepuisModele(t, m, parent, ordre) {
  const c = normaliser({ ...copie(m), id: nouvelId(), parent, ordre, source: m.id, base: instantane(t, m) });
  delete c.modele;
  t[c.id] = c;
  enfantsDe(t, m.id).forEach((f) => copierDepuisModele(t, f, c.id, f.ordre));
  c.points = traduirePoints(t, m.points, c);
  copierVues(t, m, c);
  return c;
}

/** Fusion des articles : type (nouveau), base (ancien type), exemplaire. Renvoie [articles, nb d'adaptations conservées]. */
export function fusionnerArticles(e, base, m, forcer) {
  const parId = (l) => Object.fromEntries((l || []).map((a) => [a.id, a]));
  const I = parId(e.articles); const B = parId(base); const M = parId(m.articles);
  let conserves = 0;
  const idsI = e.articles.map((a) => a.id);
  const ordreInchange = egal(idsI, (base || []).map((a) => a.id));
  const communs = (l) => l.map((a) => a.id).filter((id) => I[id] && M[id]);
  const ordreConflit = !forcer && !ordreInchange && !egal(communs(e.articles), communs(m.articles));
  const ordreModele = forcer || ordreInchange;
  const ordre = ordreModele
    ? [...m.articles.map((a) => a.id), ...idsI.filter((id) => !M[id])]
    : [...idsI, ...m.articles.map((a) => a.id).filter((id) => !I[id] && !B[id])];
  if (ordreConflit) conserves += 1;
  const resultat = [];
  ordre.forEach((id) => {
    const i = I[id]; const b = B[id]; const mm = M[id];
    if (i && mm) {
      if (forcer || (b && egal(sigArticle(i), sigArticle(b)))) resultat.push(copie(mm));
      else { resultat.push(i); if (!egal(sigArticle(i), sigArticle(mm))) conserves += 1; }
    } else if (i && !mm) {
      if (b && (forcer || egal(sigArticle(i), sigArticle(b)))) return; // retiré du type
      if (forcer && !b) return; // ajouté localement : « Revenir au type » le retire
      resultat.push(i);
      if (b) conserves += 1; // retiré du type mais modifié ici : conservé
    } else if (!i && mm) {
      if (!b || forcer) resultat.push(copie(mm)); // nouveau dans le type
      else conserves += 1; // retiré localement : reste retiré
    }
  });
  return [resultat, conserves];
}

function supprimerAvecContenu(t, c) { descendants(t, c.id).forEach((x) => { x.supprime = true; }); }

/**
 * Répercute le contenant `m` du type sur le contenant `e` de l'exemplaire, et récursivement.
 * `forcer` : « Revenir au type » (ce contenant et tout son contenu). `racine` : le sac garde son nom et sa place.
 */
export function repercuter(t, e, m, forcer = false, racine = false) {
  const r = { modifies: 0, conserves: 0 };
  const base = e.base || instantane(t, m);
  const v = vueExemplaire(t, e);
  const nm = instantane(t, m);
  const avant = canonique(e);
  ['nom', 'ordre', 'categorie', 'scellable', 'photo'].forEach((k) => {
    if (racine && (k === 'nom' || k === 'ordre')) return;
    if (forcer || egal(v[k], base[k] === undefined && k === 'photo' ? '' : base[k])) e[k] = copie(m[k]);
    else if (!egal(v[k], nm[k])) r.conserves += 1;
  });
  if (!e.scellable) delete e.scellable;
  if (!e.photo) delete e.photo;
  enfantsDe(t, m.id).forEach((mf) => {
    const ef = enfantsDe(t, e.id).find((x) => x.source === mf.id);
    if (ef) {
      const rf = repercuter(t, ef, mf, forcer, false);
      r.modifies += rf.modifies; r.conserves += rf.conserves;
    } else if (forcer || !base.enfants.includes(mf.id)) {
      copierDepuisModele(t, mf, e.id, mf.ordre); r.modifies += 1;
    } else r.conserves += 1; // retiré de ce sac localement : reste retiré
  });
  enfantsDe(t, e.id).forEach((ef) => {
    if (!ef.source || nm.enfants.includes(ef.source) || (vivant(t, ef.source) || {}).modele) return;
    if (base.enfants.includes(ef.source) && (forcer || !toutPersonnalise(t, ef))) { supprimerAvecContenu(t, ef); r.modifies += 1; }
    else if (base.enfants.includes(ef.source)) r.conserves += 1; // retiré du type mais adapté ici : conservé
  });
  if (forcer) enfantsDe(t, e.id).filter((x) => !x.source).forEach((x) => { supprimerAvecContenu(t, x); });
  // Gommettes : l'ensemble suit le type tant que l'exemplaire ne les a pas déplacées (après les sous-contenants, créés plus haut).
  const pointsBase = base.points || [];
  const pointsIci = vueExemplaire(t, e).points;
  if (forcer || egal(pointsIci, pointsBase)) e.points = traduirePoints(t, m.points, e);
  else if (!egal(pointsIci, nm.points)) r.conserves += 1;
  else e.points = e.points.filter((p) => vivant(t, p.cible));
  // Vues et flèches : même règle que les gommettes.
  if (forcer || egal(vueExemplaire(t, e).vues, base.vues || SANS_VUES)) copierVues(t, m, e);
  else if (!egal(vueExemplaire(t, e).vues, nm.vues)) r.conserves += 1;
  const [articles, conserves] = fusionnerArticles(e, base.articles, m, forcer);
  e.articles = articles;
  r.conserves += conserves;
  e.base = nm;
  if (canonique(e) !== avant) r.modifies += 1;
  return r;
}

/**
 * Répercute le type `m` sur ses exemplaires, puis, si ces exemplaires sont eux-mêmes rangés dans un autre type
 * (ex. une pochette type dans le sac type), répercute ce type-là sur ses exemplaires, et ainsi de suite.
 */
export function repercuterEnChaine(t, m, choisis = exemplairesDe(t, m.id)) {
  const bilan = { modifies: 0, conserves: 0, etapes: [] };
  const vus = new Set([m.id]);
  const file = [{ modele: m.id, ids: choisis.map((x) => x.id) }];
  for (let n = 0; file.length && n < 20; n++) {
    const { modele, ids } = file.shift();
    const mm = vivant(t, modele);
    if (!mm) continue;
    const racines = ids.map((id) => vivant(t, id)).filter(Boolean);
    racines.forEach((e) => { const r = repercuter(t, e, mm, false, true); bilan.modifies += r.modifies; bilan.conserves += r.conserves; });
    bilan.etapes.push({ type: mm.nom, exemplaires: racines.map((x) => x.nom) });
    racines.forEach((e) => {
      const parent = racineModele(t, e.id);
      if (!parent || parent.id === e.id || vus.has(parent.id)) return;
      vus.add(parent.id);
      file.push({ modele: parent.id, ids: exemplairesDe(t, parent.id).map((x) => x.id) });
    });
  }
  return bilan;
}

/** Exemplaire « racine » d'un type (un sac, pas une de ses poches) : c'est lui qui porte un numéro. */
export const estExemplaireNumerote = (t, c) => Boolean(c && !c.supprime && c.source && t[c.source] && t[c.source].modele && !dansUnModele(t, c.id));

/**
 * Donne un numéro aux exemplaires de chaque type qui n'en ont pas : à la suite du plus grand, dans l'ordre de
 * leurs identifiants (même résultat sur tous les appareils). Rend les contenants modifiés.
 */
export function numeroterExemplaires(t) {
  const parType = new Map();
  Object.values(t).filter((c) => estExemplaireNumerote(t, c)).forEach((c) => {
    if (!parType.has(c.source)) parType.set(c.source, []);
    parType.get(c.source).push(c);
  });
  const modifies = [];
  parType.forEach((liste) => {
    let max = Math.max(0, ...liste.map((c) => c.numero || 0));
    liste.filter((c) => !c.numero).sort((a, b) => a.id.localeCompare(b.id)).forEach((c) => { max += 1; c.numero = max; modifies.push(c); });
  });
  return modifies;
}
