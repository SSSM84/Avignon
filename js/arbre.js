// Arbre récursif de contenants. Repris de MySMUR (enfants, chemin, descendants, primaireDe, bilan,
// articleIncomplet, remonterApresValidation), sans les modules propres à MySMUR (ambulancier, désarmement,
// emplacements conditionnels, inventaires types). Fonctions pures : aucune dépendance au DOM.
//
// L'arbre est une table à plat : chaque contenant porte `parent` ('' pour une racine) et `ordre`.
// Amélioration par rapport à MySMUR : un index parent → enfants est construit une fois (classe Arbre),
// au lieu de refiltrer toute la table à chaque appel.

import { etatPeremption } from './dates.js';

import { champsControle, estControle } from './controles.js';

export const ID = /^[a-z0-9]{6,16}$/;
export const CATEGORIES = {
  primaire: { nom: 'Vecteur', aide: 'véhicule ou réserve : point de départ des inventaires' },
  immobile: { nom: 'Fixe', aide: 'coffre, tiroir, placard : ne change jamais de véhicule' },
  mobile: { nom: 'Mobile', aide: 'sac, sacoche, ampoulier : peut changer de véhicule' },
};

/** Identifiant sans l, o, 0, 1 (relisible sur une étiquette), comme dans MySMUR. */
export function nouvelId() {
  const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (o) => alphabet[o % alphabet.length]).join('');
}

/** Vue d'un article : 'principale' (la vue 1) ou l'id d'une vue supplémentaire ; absente = toutes les vues. */
export const VUE_PRINCIPALE = 'principale';
const VUE = /^(principale|[a-z0-9]{6,16})$/;
export const cleVueArticle = (cle) => cle || VUE_PRINCIPALE;

export function normaliserArticle(a) {
  if (a.separateur) return { id: a.id, nom: String(a.nom || ''), separateur: true, ...(VUE.test(String(a.vue || '')) ? { vue: String(a.vue) } : {}) };
  return {
    id: a.id, nom: String(a.nom || ''), quantite: String(a.quantite ?? ''), peremption: a.peremption === true,
    ...(a.facultatif ? { facultatif: true } : {}),
    ...(a.quantiteMin ? { quantiteMin: true } : {}),
    ...(a.commentaire ? { commentaire: String(a.commentaire) } : {}),
    ...(VUE.test(String(a.vue || '')) ? { vue: String(a.vue) } : {}),
    ...champsControle(a), // contrôle : valeur à relever (controles.js)
  };
}

/** Fixe le schéma d'un contenant (tout champ inconnu est perdu). `centre` n'a de sens que sur un vecteur. */
export function normaliser(c) {
  return {
    id: c.id, parent: c.parent || '', nom: String(c.nom || ''), ordre: Number(c.ordre) || 0,
    categorie: CATEGORIES[c.categorie] ? c.categorie : '',
    articles: Array.isArray(c.articles) ? c.articles.map(normaliserArticle) : [],
    ...(c.categorie === 'primaire' && c.centre ? { centre: String(c.centre) } : {}),
    // Racine qui n'est pas un véhicule : pharmacie, réserve, local de stockage.
    ...(c.categorie === 'primaire' && c.lieu ? { lieu: true } : {}),
    // Photo (identifiant Drive, ou 'local-…' tant qu'elle n'est pas envoyée) et gommettes menant aux sous-contenants.
    ...(PHOTO.test(String(c.photo || '')) ? { photo: String(c.photo) } : {}),
    points: pointsPropres(c.points),
    // Vues supplémentaires (autre angle, tiroir ouvert…) et flèches pour passer d'une vue à l'autre (comme MySMUR).
    ...(c.nomVue ? { nomVue: String(c.nomVue).slice(0, 40) } : {}),
    ...(flechesPropres(c.fleches).length ? { fleches: flechesPropres(c.fleches) } : {}),
    ...(vuesPropres(c.vues).length ? { vues: vuesPropres(c.vues) } : {}),
    // Vignette du véhicule (menu, accueil) ; sans elle, la photo de la vue principale en tient lieu.
    ...(PHOTO.test(String(c.vignette || '')) ? { vignette: String(c.vignette) } : {}),
    ...(c.scellable ? { scellable: true } : {}),
    // Numéro d'un exemplaire de type (« Sac adulte n° 3 ») : il l'identifie quand il change de véhicule.
    ...(Number.isInteger(Number(c.numero)) && Number(c.numero) > 0 ? { numero: Number(c.numero) } : {}),
    // Inventaire type (tronc commun) et exemplaires : voir types.js.
    ...(c.modele ? { modele: true } : {}),
    ...(c.source && ID.test(String(c.source)) ? { source: String(c.source) } : {}),
    ...(c.base && typeof c.base === 'object' ? { base: c.base } : {}),
    ...(c.supprime ? { supprime: true } : {}),
    ...(c.maj ? { maj: String(c.maj) } : {}),
  };
}

export const PHOTO = /^(local-[a-z0-9]{6,40}|[\w-]{10,100})$/;

/** Gommettes : cible, position en fraction de la photo (4 décimales), texte de 4 caractères au plus. */
export function pointsPropres(points) {
  if (!Array.isArray(points)) return [];
  const arrondi = (v) => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * 10000) / 10000;
  return points.filter((p) => p && ID.test(String(p.cible))).slice(0, 60).map((p) => ({
    cible: String(p.cible), x: arrondi(p.x), y: arrondi(p.y),
    ...(p.texte ? { texte: String(p.texte).slice(0, 4) } : {}),
  }));
}

/**
 * Flèches posées sur une vue : rond qui mène à une autre vue du même contenant (comme MySMUR).
 * `vers` : clé de la vue ('' = vue principale) ; `angle` : direction en degrés (0 = vers la droite, par pas de 45).
 */
export function flechesPropres(liste) {
  if (!Array.isArray(liste)) return [];
  const arrondi = (v) => Math.round(Math.min(1, Math.max(0, Number(v) || 0)) * 10000) / 10000;
  return liste.filter((f) => f && typeof f.vers === 'string' && (f.vers === '' || ID.test(f.vers))).slice(0, 20).map((f) => {
    const a = ((Math.round((Number(f.angle) || 0) / 45) * 45) % 360 + 360) % 360;
    return { vers: f.vers, x: arrondi(f.x), y: arrondi(f.y), ...(a ? { angle: a } : {}) };
  });
}

/** Vues supplémentaires d'un contenant : { id, nom, photo, points, fleches }. */
export function vuesPropres(vues) {
  if (!Array.isArray(vues)) return [];
  return vues.filter((v) => v && ID.test(String(v.id))).slice(0, 12).map((v) => ({
    id: String(v.id), nom: String(v.nom || '').slice(0, 40),
    ...(PHOTO.test(String(v.photo || '')) ? { photo: String(v.photo) } : {}),
    points: pointsPropres(v.points), fleches: flechesPropres(v.fleches),
  }));
}

/** Toutes les vues d'un contenant : la principale (clé '', champs du contenant) puis les supplémentaires. */
export function vuesDe(c) {
  return [{ cle: '', nom: c.nomVue || 'Vue 1', photo: c.photo || '', points: c.points || [], fleches: c.fleches || [] },
    ...(c.vues || []).map((v, i) => ({ cle: v.id, nom: v.nom || `Vue ${i + 2}`, photo: v.photo || '', points: v.points || [], fleches: v.fleches || [] }))];
}

/** Écrit dans une vue (la principale : champs du contenant). */
export function majVue(c, cle, champs) {
  if (!cle) {
    if ('photo' in champs) { if (champs.photo) c.photo = champs.photo; else delete c.photo; }
    if ('points' in champs) c.points = champs.points;
    if ('fleches' in champs) { if (champs.fleches.length) c.fleches = champs.fleches; else delete c.fleches; }
    if ('nom' in champs) { if (champs.nom) c.nomVue = champs.nom; else delete c.nomVue; }
    return;
  }
  const v = (c.vues || []).find((x) => x.id === cle);
  if (v) { Object.assign(v, champs); if (!v.photo) delete v.photo; }
}

/** Retire une vue supplémentaire, et les flèches qui y menaient. */
export function supprimerVue(c, cle) {
  if (!cle) return;
  c.vues = (c.vues || []).filter((v) => v.id !== cle);
  if (!c.vues.length) delete c.vues;
  (c.articles || []).forEach((a) => { if (a.vue === cle) delete a.vue; }); // ses articles reviennent dans toutes les vues
  vuesDe(c).forEach((v) => majVue(c, v.cle, { fleches: v.fleches.filter((f) => f.vers !== cle) }));
}

export class Arbre {
  constructor(contenants) {
    this.table = contenants; // id → contenant
    this.index = new Map();
    for (const c of Object.values(contenants)) {
      if (c.supprime) continue;
      const p = c.parent || '';
      if (!this.index.has(p)) this.index.set(p, []);
      this.index.get(p).push(c);
    }
    for (const liste of this.index.values()) liste.sort((a, b) => a.ordre - b.ordre || a.nom.localeCompare(b.nom, 'fr'));
  }

  contenant(id) {
    const c = this.table[id];
    return c && !c.supprime ? c : null;
  }

  enfants(idParent) { return this.index.get(idParent || '') || []; }

  /** Du vecteur jusqu'au contenant (garde-fou contre les cycles). */
  chemin(id) {
    const suite = [];
    const vus = new Set();
    for (let c = this.contenant(id); c && !vus.has(c.id); c = this.contenant(c.parent)) { vus.add(c.id); suite.unshift(c); }
    return suite;
  }

  cheminNoms(id, sep = ' › ') { return this.chemin(id).map((x) => x.nom).join(sep); }

  /** Le contenant et tout ce qu'il contient, en profondeur. */
  descendants(id, vus = new Set()) {
    const c = this.contenant(id);
    if (!c || vus.has(id)) return [];
    vus.add(id);
    return [c, ...this.enfants(id).flatMap((f) => this.descendants(f.id, vus))];
  }

  primaireDe(id) { return this.chemin(id).find((x) => x.categorie === 'primaire') || null; }

  centreDe(id) { const p = this.primaireDe(id) || this.chemin(id)[0]; return p ? p.centre || '' : ''; }

  /** Racines d'un centre (véhicules et lieux). */
  racines(centre) {
    return this.enfants('').filter((c) => !c.modele && (!centre || c.centre === centre));
  }

  vecteurs(centre) { return this.racines(centre).filter((c) => !c.lieu); }

  /** Pharmacie, réserves, locaux. */
  lieux(centre) { return this.racines(centre).filter((c) => c.lieu); }

  /** Contenants mobiles réels (hors types), où qu'ils soient. */
  mobiles(centre) {
    return this.racines(centre).flatMap((r) => this.descendants(r.id)).filter((c) => c.categorie === 'mobile');
  }

  /** Inventaires types (tronc commun, communs à tous les centres). */
  types() { return this.enfants('').filter((c) => c.modele); }

  /** Dans un inventaire type (qui ne se vérifie jamais) ? */
  dansUnModele(id) { return this.chemin(id).some((x) => x.modele); }

  /** Déplacer `id` sous `nouveauParent` créerait-il un cycle ? (le serveur MySMUR ne le vérifiait pas) */
  creeraitCycle(id, nouveauParent) {
    return nouveauParent === id || this.descendants(id).some((d) => d.id === nouveauParent);
  }
}

export const aCocher = (c) => (c.articles || []).filter((a) => !a.separateur);
export const suiviPeremption = (a) => a.peremption === true;

/** Quantité attendue (null si la quantité n'est pas un nombre). */
export function attendue(a) {
  const n = Number(String(a.quantite || '').replace(',', '.'));
  return String(a.quantite || '').trim() && Number.isFinite(n) ? n : null;
}

/** Écart de quantité : en dessous, ou au-dessus si la quantité est exacte. */
export const ecartQuantite = (attendu, trouve, min) => trouve < attendu || (!min && trouve > attendu);

/** Manquant : non coché, ou coché avec une quantité hors attente (jamais pour un article facultatif). */
export const articleIncomplet = (a) => !a.facultatif && (!a.ok || (a.attendu !== undefined && ecartQuantite(a.attendu, a.quantite, a.min)));

/**
 * Une vérification compte-t-elle encore ? MySMUR repart de zéro chaque jour (periodicite = 1).
 * HYPOTHÈSE SDS84 : périodicité réglable par centre, en jours ; 1 par défaut.
 */
export function verifEnCours(v, aujourdhui, periodicite = 1) {
  if (!v || !v.date) return null;
  const d = new Date(v.date);
  const jv = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const [a, m, j] = aujourdhui.split('-').map(Number);
  const ecart = Math.round((Date.UTC(a, m - 1, j) - jv) / 86400000);
  return ecart >= 0 && ecart < Math.max(1, periodicite) ? v : null;
}

/**
 * État d'un contenant et de tout ce qu'il contient : compteurs vérifiés / manquants / périmés.
 * ctx = { etat, seuil, aujourdhui, periodicite }.
 */
export function bilan(arbre, id, ctx) {
  const { etat, seuil = 30, aujourdhui, periodicite = 1 } = ctx;
  const b = { total: 0, faits: 0, manquants: 0, perimes: 0, proches: 0, sansDate: 0, listeManquants: [], remarques: [] };
  arbre.descendants(id).forEach((c) => {
    if (arbre.dansUnModele(c.id)) return; // un inventaire type ne se vérifie pas
    if (aCocher(c).length) {
      b.total += 1;
      const v = verifEnCours(etat.verifs[c.id], aujourdhui, periodicite);
      if (v) {
        b.faits += 1;
        b.manquants += v.manquants.length;
        v.manquants.forEach((m) => b.listeManquants.push({ nom: m.nom, ou: c.id }));
        if (v.remarque) b.remarques.push({ texte: v.remarque, ou: c.id, agent: v.agent });
      }
    }
    aCocher(c).filter(suiviPeremption).forEach((a) => {
      const p = etatPeremption(datePeremption(etat, c.id, a.id), seuil, aujourdhui).niveau;
      if (p === 'perime') b.perimes += 1;
      else if (p === 'proche') b.proches += 1;
      else if (p === 'sans-date') b.sansDate += 1;
    });
  });
  b.complet = b.total > 0 && b.faits === b.total;
  b.anomalie = b.manquants > 0 || b.perimes > 0;
  b.classe = b.total === 0 ? 'vide' : (b.complet ? `fait${b.anomalie ? ' anomalie' : ''}` : (b.faits ? 'encours' : 'afaire'));
  return b;
}

export const datePeremption = (etat, idContenant, idArticle) => (etat.peremptions[`${idContenant}/${idArticle}`] || {}).date || '';

/**
 * Après une validation : s'il reste des sous-contenants à faire, on reste ici ; sinon on remonte au premier
 * étage incomplet, ou au vecteur si tout est fait. Renvoie l'id où aller.
 */
export function apresValidation(arbre, c, ctx) {
  const aFinir = (x) => { const bx = bilan(arbre, x.id, ctx); return bx.total > 0 && !bx.complet; };
  if (arbre.enfants(c.id).some(aFinir)) return c.id;
  const etages = arbre.chemin(c.id).slice(0, -1).reverse();
  const cible = etages.find(aFinir) || etages[etages.length - 1];
  return cible ? cible.id : c.id;
}

/** Toutes les péremptions périmées ou proches sous un ensemble de vecteurs, de la plus urgente à la moins urgente. */
export function alertesPeremption(arbre, racines, ctx) {
  const { etat, seuil = 30, aujourdhui } = ctx;
  const alertes = [];
  racines.forEach((r) => arbre.descendants(r.id).filter((c) => !arbre.dansUnModele(c.id)).forEach((c) => aCocher(c).filter(suiviPeremption).forEach((a) => {
    const date = datePeremption(etat, c.id, a.id);
    const p = etatPeremption(date, seuil, aujourdhui);
    if (p.niveau === 'perime' || p.niveau === 'proche') alertes.push({ c, a, date, p, jours: p.jours });
  })));
  return alertes.sort((x, y) => x.jours - y.jours);
}

/**
 * Contenant scellable trouvé scellé (repris de MySMUR) : sa vérification et celle de tout ce qu'il contient
 * sont validées sur la base de la dernière réalisée (mêmes manquants, quantités attendues, dates connues).
 * Sans vérification antérieure, le contenu est réputé complet. Les listes déjà vérifiées sur la période sont laissées.
 * Rend [{ contenant, articles, manquants, remarque }] ; avecPer : relever les dates (droit aux péremptions).
 */
export function verifsParScelle(arbre, c, ctx, avecPer = true) {
  const { etat, aujourdhui, periodicite = 1 } = ctx;
  return arbre.descendants(c.id)
    .filter((d) => aCocher(d).length && !arbre.dansUnModele(d.id) && !verifEnCours(etat.verifs[d.id], aujourdhui, periodicite))
    .map((d) => {
      const derniere = etat.verifs[d.id];
      const absents = new Set(derniere ? (derniere.manquants || []).map((m) => m.id) : []);
      const articles = aCocher(d).map((a) => {
        if (estControle(a)) return { id: a.id, nom: a.nom, controle: a.controle, ok: !absents.has(a.id), valeur: '', libelle: 'non relevé (scellé)', ...(a.facultatif ? { facultatif: true } : {}) };
        const att = attendue(a);
        return {
          id: a.id, nom: a.nom, ok: !absents.has(a.id), ...(a.facultatif ? { facultatif: true } : {}),
          ...(att !== null ? { attendu: att, quantite: absents.has(a.id) ? 0 : att, ...(a.quantiteMin ? { min: true } : {}) } : {}),
          ...(suiviPeremption(a) && avecPer ? { peremption: datePeremption(etat, d.id, a.id) } : {}),
        };
      });
      const remarque = derniere && derniere.date
        ? `Scellé : validé sur la base de la vérification du ${new Date(derniere.date).toLocaleDateString('fr-FR')} (${derniere.agent}).`
        : 'Scellé : aucune vérification antérieure, réputé complet.';
      return { contenant: d, articles, manquants: articles.filter(articleIncomplet), remarque };
    });
}

/** L'article (ou l'intertitre) est-il rattaché à une vue qui existe encore ? Sinon il s'affiche dans toutes. */
const vueDeArticle = (c, a) => (a.vue && (a.vue === VUE_PRINCIPALE || (c.vues || []).some((v) => v.id === a.vue)) ? a.vue : '');

/**
 * Lignes de la liste à montrer dans une vue (cle : '' pour la vue 1, sinon l'id de la vue) : les articles
 * rattachés à cette vue et ceux qui ne le sont à aucune. Un intertitre sans vue n'apparaît que s'il lui reste un article.
 * Contenant à une seule vue : toute la liste.
 */
export function articlesDeVue(c, cle, { tousIntertitres = false } = {}) {
  const articles = c.articles || [];
  if (!(c.vues && c.vues.length)) return articles;
  const k = cleVueArticle(cle);
  const garde = (a) => { const v = vueDeArticle(c, a); return !v || v === k; };
  return articles.filter((a, i) => {
    if (!a.separateur) return garde(a);
    if (vueDeArticle(c, a)) return garde(a);
    if (tousIntertitres) return true; // mode Modifier : un intertitre qu'on vient d'ajouter reste visible
    for (let j = i + 1; j < articles.length && !articles[j].separateur; j += 1) if (garde(articles[j])) return true;
    return false;
  });
}

/** Remet dans la liste complète l'ordre choisi pour une partie (glisser-déposer dans une vue) : les autres gardent leur place. */
export function reordonnerPartie(liste, ordreVisible) {
  const visibles = new Set(ordreVisible);
  const parId = new Map(liste.map((a) => [a.id, a]));
  const file = ordreVisible.filter((id) => parId.has(id));
  return liste.map((a) => (visibles.has(a.id) ? parId.get(file.shift()) : a));
}

/** Vérification faite par le scellé : marquée sur l'appareil, reconnue à sa remarque « Scellé : … » sinon (comme MySMUR). */
export const verifScellee = (v) => Boolean(v) && (v.scelle === true || /^Scellé :/.test(v.remarque || ''));

/** Contenant scellable resté fermé sur la période : toutes ses listes ont été validées par le scellé. */
export function sousScelle(arbre, c, ctx) {
  if (!c || !c.scellable) return false;
  const { etat, aujourdhui, periodicite = 1 } = ctx;
  const listes = arbre.descendants(c.id).filter((d) => aCocher(d).length && !arbre.dansUnModele(d.id));
  return listes.length > 0 && listes.every((d) => verifScellee(verifEnCours(etat.verifs[d.id], aujourdhui, periodicite)));
}

/** Nom comparable : sans accents, casse ni espaces superflus (« Sac adulte » = « SAC  ADULTE »). */
export const nomComparable = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Dates de péremption désignées par les noms (fichier préparé hors de l'appli, ex. tableau de suivi) :
 * lignes [{ chemin: ['Sac adulte', 'Ampoulier VLI'], article: 'Atropine 1 mg inj', date: '2027-05' }],
 * chemin compté depuis la racine `idRacine`. Renvoie les articles trouvés et les lignes restées sans article.
 */
export function placerDatesParNom(arbre, idRacine, lignes) {
  const trouves = [];
  const manquants = [];
  for (const l of lignes || []) {
    let c = arbre.contenant(idRacine);
    for (const nom of l.chemin || []) {
      if (!c) break;
      c = arbre.enfants(c.id).find((x) => nomComparable(x.nom) === nomComparable(nom)) || null;
    }
    // Contenant déplacé ailleurs dans le vecteur : on le retrouve par son nom s'il est unique.
    if (!c && (l.chemin || []).length) {
      const dernier = nomComparable(l.chemin[l.chemin.length - 1]);
      const memes = arbre.descendants(idRacine).filter((x) => nomComparable(x.nom) === dernier);
      if (memes.length === 1) [c] = memes;
    }
    const a = c && aCocher(c).find((x) => nomComparable(x.nom) === nomComparable(l.article));
    if (a && l.date) trouves.push({ contenant: c.id, article: a.id, nom: a.nom, date: l.date });
    else manquants.push(l);
  }
  return { trouves, manquants };
}
