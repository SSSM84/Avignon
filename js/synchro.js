// Synchronisation avec le backend Apps Script.
// - Page servie par Apps Script (HtmlService) : appel par google.script.run.api(...).
// - Page hébergée ailleurs (ex. GitHub Pages) : POST text/plain vers URL_API (l'URL /exec du déploiement).
// - Sans l'un ni l'autre : mode local, rien n'est envoyé (les saisies restent dans la file).
// Principe repris de MySMUR : on envoie d'abord la file d'attente (le serveur ignore un renvoi doublé
// grâce à idSaisie), puis on relit tout ; tant que la file n'est pas vide, l'appareil garde sa version.

import { charger, sauver } from './stockage.js';
import { Photos, estLocale } from './photos.js';

import { URL_API } from './config.js';

export const avecServeur = () => Boolean(window.google && google.script && google.script.run) || Boolean(URL_API);

/** Appel brut (actions publiques : infos, demanderAcces, connexion, creerMotDePasse, oubli, et l'accès temporaire des conducteurs). */
export function appelerApi(requete) {
  if (window.google && google.script && google.script.run) {
    return new Promise((ok, ko) => google.script.run.withSuccessHandler(ok).withFailureHandler(ko).api(requete));
  }
  return fetch(URL_API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(requete), redirect: 'follow' })
    .catch(() => {
      // « Failed to fetch » : réponse sans autorisation CORS, presque toujours une page Google au lieu du JSON
      // (déploiement pas ouvert à « Tout le monde », URL d'un ancien déploiement, ou erreur du script).
      throw new Error(navigator.onLine ? 'Serveur injoignable : vérifiez que le déploiement Apps Script est ouvert à « Tout le monde » et que l\'adresse /exec est la bonne.' : 'Pas de réseau.');
    })
    .then((r) => { if (!r.ok) throw new Error(`Serveur : erreur HTTP ${r.status}`); return r.json(); })
    .catch((err) => { throw err instanceof SyntaxError ? new Error('Le serveur a répondu une page au lieu des données : vérifiez le déploiement Apps Script.') : err; });
}

/** Erreur levée quand le serveur refuse la session (jeton expiré, compte désactivé) : l'appli redemande la connexion. */
export class SessionRefusee extends Error {}

/** Appel avec la session de l'appareil. */
async function appeler(requete) {
  const session = charger.session();
  if (!session) throw new SessionRefusee('Non connecté');
  const r = await appelerApi({ ...requete, jeton: session.jeton });
  if (r && r.code === 'SESSION') throw new SessionRefusee(r.erreur || 'Session expirée');
  return r;
}

/** Actions d'administration et autres appels ponctuels avec la session. */
export const appelerConnecte = appeler;

let enCours = null;

/**
 * Envoie la file puis relit le serveur. Renvoie { donnees } (structure + état du serveur) si la file est vide
 * après l'envoi, { donnees: null } sinon ; lève une erreur si le serveur est injoignable.
 */
/**
 * Envoie d'abord les photos prises sur l'appareil ('local-…') que la file d'attente mentionne, puis remplace
 * leur identifiant par celui de Drive dans la file. Renvoie la table locale → Drive, que l'appli applique à sa structure.
 */
async function envoyerPhotos() {
  const traductions = {};
  const texte = JSON.stringify(charger.file());
  const locales = [...new Set(texte.match(/local-[a-z0-9]{6,40}/g) || [])];
  for (const locale of locales) {
    const donnees = await Photos.lire(locale);
    let distante = '';
    if (donnees) {
      const r = await appeler({ action: 'envoyerPhoto', donnees });
      if (!r || !r.ok) throw new Error((r && r.erreur) || 'Photo refusée');
      distante = r.id;
      await Photos.ecrire(distante, donnees);
    }
    traductions[locale] = distante; // photo perdue sur l'appareil : retirée plutôt que de bloquer la file
    // La file a pu grossir pendant l'envoi : on relit avant de remplacer.
    sauver.file(JSON.parse(JSON.stringify(charger.file()).split(`"${locale}"`).join(JSON.stringify(distante))));
    await Photos.supprimer(locale);
  }
  return traductions;
}

const enTelechargement = new Map(); // id → promesse : une photo demandée deux fois n'est téléchargée qu'une fois

/**
 * Photo d'un contenant : celle gardée sur l'appareil (IndexedDB), sinon téléchargée une fois depuis Drive puis gardée.
 * Rend la data: URL, ou '' (pas de réseau, photo absente).
 */
export async function obtenirPhoto(id) {
  if (!id) return '';
  const locale = await Photos.lire(id);
  if (locale || estLocale(id) || !avecServeur() || !charger.session()) return locale;
  if (!enTelechargement.has(id)) {
    enTelechargement.set(id, appeler({ action: 'lirePhoto', id })
      .then(async (r) => { if (r && r.ok && r.photo) { await Photos.ecrire(id, r.photo); return r.photo; } return ''; })
      .catch(() => '')
      .finally(() => enTelechargement.delete(id)));
  }
  return enTelechargement.get(id);
}

/** Clés du stockage des photos qui ne sont pas des photos de contenants (cache de la bibliothèque) : jamais purgées ici. */
const horsStructure = (cle) => String(cle).startsWith('biblio');

/**
 * Garde sur l'appareil toutes les photos de la structure, pour le hors ligne (3 téléchargements à la fois),
 * puis oublie celles qui ne servent plus. `apresChaque` est appelé à chaque photo arrivée (affichage au fil de l'eau).
 */
export async function prechargerPhotos(utiles, apresChaque = () => {}) {
  const presentes = new Set(await Photos.cles());
  const manquantes = [...utiles].filter((id) => !presentes.has(id) && !estLocale(id));
  const travailler = async () => {
    while (manquantes.length) {
      const id = manquantes.shift();
      if (await obtenirPhoto(id)) apresChaque(id); // échec : réessayé à la prochaine synchronisation
    }
  };
  await Promise.all([travailler(), travailler(), travailler()]);
  for (const id of presentes) if (!utiles.has(id) && !estLocale(id) && !horsStructure(id)) await Photos.supprimer(id);
}

export function synchroniser() {
  if (!avecServeur()) return Promise.resolve({ donnees: null, local: true });
  if (enCours) return enCours;
  enCours = (async () => {
    const traductions = await envoyerPhotos();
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
    if (charger.file().length) return { donnees: null, refuses, traductions };
    const l = await appeler({ action: 'lire' });
    if (!l || !l.ok) throw new Error((l && l.erreur) || 'Lecture refusée');
    // Saisie faite pendant la lecture : la copie du serveur est déjà dépassée. L'appliquer effacerait cette saisie
    // à l'écran, et la modification suivante renverrait le contenant sans elle. On garde la version de l'appareil.
    if (charger.file().length) return { donnees: null, refuses, traductions };
    sauver.derniereSynchro(new Date().toISOString());
    if (l.jeton && charger.session()) sauver.session({ jeton: l.jeton, moi: l.moi }); // session prolongée, droits à jour
    return { donnees: { structure: l.structure, etat: l.etat, pharmacie: l.pharmacie || null }, refuses, traductions, moi: l.moi, demandes: l.demandes || 0, acces: l.acces || 0 };
  })().finally(() => { enCours = null; });
  return enCours;
}
