// Stockage local de l'appareil et file d'attente des saisies.
// HYPOTHÈSE : pas encore de serveur. Toutes les saisies (vérifications, dates, changements de structure)
// sont gardées dans une file d'attente horodatée, prête à être envoyée quand un backend sera choisi
// (même principe que la file hors ligne de MySMUR : idSaisie pour ignorer un renvoi doublé, dateSaisie).

import { normaliser, nouvelId } from './arbre.js';

const PREFIXE = 'sds84_v1_';
const CLES = { structure: 'structure', etat: 'etat', brouillons: 'brouillons', file: 'file', agent: 'agent', prefs: 'prefs', synchro: 'synchro', session: 'session', pharmacie: 'pharmacie', accesTemp: 'accesTemp' };

function lire(cle, defaut) {
  try { return JSON.parse(localStorage.getItem(PREFIXE + cle)) || defaut; } catch (e) { return defaut; }
}
function ecrire(cle, valeur) {
  try { localStorage.setItem(PREFIXE + cle, JSON.stringify(valeur)); return true; } catch (e) { return false; }
}

export function normaliserCentre(c) {
  const seuil = Math.round(Number(c.alerteJours));
  const per = Math.round(Number(c.periodicite));
  return {
    id: c.id, nom: String(c.nom || ''),
    alerteJours: seuil >= 1 && seuil <= 365 ? seuil : 30,
    periodicite: per >= 1 && per <= 90 ? per : 1,
  };
}

export function normaliserStructure(s) {
  const centres = {};
  Object.values((s && s.centres) || {}).forEach((c) => { if (c && c.id) centres[c.id] = normaliserCentre(c); });
  const contenants = {};
  Object.values((s && s.contenants) || {}).forEach((c) => { if (c && c.id) contenants[c.id] = normaliser(c); });
  return { version: 1, centres, contenants };
}

export const charger = {
  structure: () => lire(CLES.structure, null),
  etat: () => {
    const e = lire(CLES.etat, {});
    return { verifs: e.verifs || {}, peremptions: e.peremptions || {}, historique: Array.isArray(e.historique) ? e.historique : [] };
  },
  brouillons: () => lire(CLES.brouillons, { jour: '', liste: {} }),
  file: () => lire(CLES.file, []),
  agent: () => lire(CLES.agent, null),
  prefs: () => lire(CLES.prefs, { centre: '' }),
  derniereSynchro: () => lire(CLES.synchro, ''),
  session: () => lire(CLES.session, null), // { jeton, moi } : compte connecté (mode serveur)
  accesTemp: () => lire(CLES.accesTemp, null), // conducteur sans compte : { demande, cle, referent, nom, prenom } en attente de validation
  pharmacie: () => { const p = lire(CLES.pharmacie, {}); return { lieux: Array.isArray(p.lieux) ? p.lieux : [] }; }, // dotation PharmSap
};

export const sauver = {
  structure: (v) => ecrire(CLES.structure, v),
  etat: (v) => ecrire(CLES.etat, v),
  brouillons: (v) => ecrire(CLES.brouillons, v),
  file: (v) => ecrire(CLES.file, v),
  agent: (v) => ecrire(CLES.agent, v),
  prefs: (v) => ecrire(CLES.prefs, v),
  derniereSynchro: (v) => ecrire(CLES.synchro, v),
  session: (v) => ecrire(CLES.session, v),
  accesTemp: (v) => ecrire(CLES.accesTemp, v),
  pharmacie: (v) => ecrire(CLES.pharmacie, v),
};

/** Ajoute une saisie à la file d'attente ; false si la mémoire de l'appareil est pleine. */
export function ajouterAFile(saisie) {
  const file = charger.file();
  file.push({ ...saisie, idSaisie: nouvelId() + nouvelId(), dateSaisie: new Date().toISOString() });
  return sauver.file(file);
}

/** Met en file tout le contenu (centres, contenants, dates) : pour envoyer une démo ou une sauvegarde au serveur. */
export function mettreToutEnFile(structure, etat) {
  Object.values(structure.centres).forEach((centre) => ajouterAFile({ action: 'enregistrerCentre', centre }));
  Object.values(structure.contenants).forEach((contenant) => ajouterAFile({ action: 'enregistrerContenant', contenant }));
  Object.entries(etat.peremptions).forEach(([cle, p]) => {
    const [contenant, article] = cle.split('/');
    const c = structure.contenants[contenant];
    const a = c && c.articles.find((x) => x.id === article);
    if (a) ajouterAFile({ action: 'majPeremption', contenant, article, agent: p.agent || '', detail: { nom: a.nom, peremption: p.date } });
  });
}

export function toutEffacer() {
  Object.values(CLES).forEach((c) => { try { localStorage.removeItem(PREFIXE + c); } catch (e) { /* rien */ } });
}

/** Sauvegarde complète (structure + état), pour transférer d'un appareil à l'autre en attendant un serveur. */
export function exporter(structure, etat) {
  return JSON.stringify({ application: 'checklist-sds84', format: 1, exporteLe: new Date().toISOString(), structure, etat }, null, 1);
}

export function importer(texte) {
  const d = JSON.parse(texte);
  if (!d || d.application !== 'checklist-sds84' || !d.structure) throw new Error('Ce fichier n\'est pas une sauvegarde de Check-list SDS84.');
  const e = d.etat || {};
  return {
    // Fichier d'ajout (ex. inventaires transcrits d'un armement type) : ses contenants s'ajoutent à ceux de l'appareil.
    ajout: d.ajout === true,
    // Dates désignées par les noms : { vecteur: 'VLM 1', lignes: [{ chemin: [...], article, date }] }.
    datesParNom: d.peremptionsParNom && Array.isArray(d.peremptionsParNom.lignes) ? { vecteur: String(d.peremptionsParNom.vecteur || ''), lignes: d.peremptionsParNom.lignes } : null,
    structure: normaliserStructure(d.structure),
    etat: { verifs: e.verifs || {}, peremptions: e.peremptions || {}, historique: Array.isArray(e.historique) ? e.historique : [] },
  };
}
