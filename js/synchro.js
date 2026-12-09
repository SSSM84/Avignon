// Synchronisation avec le backend Apps Script.
// - Page servie par Apps Script (HtmlService) : appel par google.script.run.api(...).
// - Page hébergée ailleurs (ex. GitHub Pages) : POST text/plain vers URL_API (l'URL /exec du déploiement).
// - Sans l'un ni l'autre : mode local, rien n'est envoyé (les saisies restent dans la file).
// Principe repris de MySMUR : on envoie d'abord la file d'attente (le serveur ignore un renvoi doublé
// grâce à idSaisie), puis on relit tout ; tant que la file n'est pas vide, l'appareil garde sa version.

import { charger, sauver } from './stockage.js';

export const URL_API = ''; // ex. 'https://script.google.com/macros/s/…/exec' si le front n'est pas servi par Apps Script

export const avecServeur = () => Boolean(window.google && google.script && google.script.run) || Boolean(URL_API);

function appeler(requete) {
  if (window.google && google.script && google.script.run) {
    return new Promise((ok, ko) => google.script.run.withSuccessHandler(ok).withFailureHandler(ko).api(requete));
  }
  return fetch(URL_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(requete) })
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
}

let enCours = null;

/**
 * Envoie la file puis relit le serveur. Renvoie { donnees } (structure + état du serveur) si la file est vide
 * après l'envoi, { donnees: null } sinon ; lève une erreur si le serveur est injoignable.
 */
export function synchroniser() {
  if (!avecServeur()) return Promise.resolve({ donnees: null, local: true });
  if (enCours) return enCours;
  enCours = (async () => {
    const file = charger.file();
    let refuses = [];
    if (file.length) {
      const r = await appeler({ action: 'envoyer', saisies: file });
      if (!r || !r.ok) throw new Error((r && r.erreur) || 'Envoi refusé');
      const faits = new Set(r.traites);
      refuses = r.refuses || [];
      const nonRefuses = new Set(refuses.map((x) => x.idSaisie));
      // Les saisies refusées par le serveur (donnée invalide) sont retirées aussi, pour ne pas bloquer la file.
      sauver.file(charger.file().filter((s) => !faits.has(s.idSaisie) && !nonRefuses.has(s.idSaisie)));
    }
    if (charger.file().length) return { donnees: null, refuses };
    const l = await appeler({ action: 'lire' });
    if (!l || !l.ok) throw new Error((l && l.erreur) || 'Lecture refusée');
    sauver.derniereSynchro(new Date().toISOString());
    return { donnees: { structure: l.structure, etat: l.etat }, refuses };
  })().finally(() => { enCours = null; });
  return enCours;
}
