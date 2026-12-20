// Interface de Check-list SDS84 : accueil des vecteurs, navigation dans l'arbre (#inv=<id>, l'URL est l'état,
// comme dans MySMUR), liste à cocher avec quantités et péremptions, gestion de la structure, vue transversale
// des péremptions, historique et réglages.

import { jour, analyserDate, afficherDate, etatPeremption, dateValide } from './dates.js';
import {
  Arbre, CATEGORIES, nouvelId, normaliser, aCocher, suiviPeremption, attendue, articleIncomplet,
  bilan, apresValidation, alertesPeremption, verifsParScelle, sousScelle, articlesDeVue, reordonnerPartie, cleVueArticle, datePeremption, verifEnCours, vuesDe, majVue, supprimerVue,
  placerDatesParNom, nomComparable,
} from './arbre.js';
import { charger, sauver, ajouterAFile, mettreToutEnFile, exporter, importer, normaliserStructure, normaliserCentre, toutEffacer } from './stockage.js';
import { synchroniser, avecServeur, prechargerPhotos, obtenirPhoto, appelerApi, appelerConnecte, SessionRefusee } from './synchro.js';
import { Photos, photosDe, estLocale } from './photos.js';
import { recadrerPhoto } from './recadrage.js';
import { choisirDansBibliotheque } from './bibliotheque.js';
import { donneesDemo } from './demo.js';
import { CONTROLES, MODELES_CONTROLE, estControle, evaluer, texteAttente } from './controles.js';
import { lireLigne, lireListe, completerArticle, chercher } from './saisie.js';
import { analyserExport, produitsDe, lieuxDe, catalogue, articlesDepuisDotation, completerLignes } from './pharmacie.js';
import {
  canonique, copierDepuisModele, repercuter, repercuterEnChaine, personnalisations, enRetard,
  exemplairesReels, racineExemplaire, LIBELLES, numeroterExemplaires, estExemplaireNumerote,
} from './types.js';

export const VERSION = '0.14.0';
const QUALITES = ['Infirmier', 'Médecin', 'Sapeur-pompier', 'Pharmacien', 'Autre'];

let structure; let etat; let brouillons; let agent; let prefs; let arbre;
let session = null; // mode serveur : { jeton, moi: { email, nom, prenom, centre, fonction, admin, peremptions } }
let demandesEnAttente = 0; // administrateurs : demandes d'accès à traiter
let infosInscription = null; // centres et fonctions proposés dans le formulaire de demande
let listeComptes = null; // écran Comptes (administrateurs)
let accesEnAttente = 0; // médecins et infirmiers : demandes d'accès temporaire de conducteurs à valider
let listeAcces = null; // écran Accès conducteurs
let referents = null; // conducteur sans compte : personnes de garde proposées
let suiviAcces = null; // minuterie de l'appareil du conducteur qui attend la validation
let gestion = false;
let ouverts = new Set(); // contenants scellables déclarés « ouverts » pendant cette visite : on fait la vérification
let perRapide = false;
let toutesLesVues = false; // mode Modifier : montrer la liste de toutes les vues, pas seulement de la vue active
let rattacherVue = true; // saisie rapide : rattacher les nouveaux articles à la vue active // saisie rapide : péremption cochée par défaut pour les articles hors dotation pharmacie
let dernierRetire = null; // { contenant, article, index } : pour « Annuler » après une suppression d'article
let aPoser = ''; // gestion : « g:<sous-contenant> » (gommette) ou « f:<clé de vue> » (flèche) à poser sur la photo
let angleAPoser = 0; // direction d'une flèche pas encore posée
const vueActive = new Map(); // contenant → clé de la vue affichée (comme MySMUR)
let filtrePer = 'tout'; // péremptions : tout, vecteurs, lieux, mobiles
let confirmer = '';
let avis = null; // { texte, type }
let menuOuvert = false; // menu burger
let menuAutoOuvert = false; // ouvert une fois tout seul tant que la caserne n'est pas choisie
let pharmacie = { lieux: [] }; // dotation pharmacie importée de PharmSap : [{ centre, lieu, importeLe, importePar, lignes }]
let pharma = { lieu: '', filtre: 'tout', apercu: null, envoi: false }; // écran Dotation pharmacie
const zone = document.getElementById('zone');

// ---------- Démarrage ----------

function demarrer() {
  // Photos et données gardées sur l'appareil : on demande au navigateur de ne pas les effacer pour faire de la place.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  const s = charger.structure();
  if (s) { structure = normaliserStructure(s); etat = charger.etat(); } else if (avecServeur()) {
    // Branché sur le serveur : on part vide, la première synchronisation apporte les données.
    structure = normaliserStructure({}); etat = { verifs: {}, peremptions: {}, historique: [] };
  } else {
    // HYPOTHÈSE : sans serveur ni données, on charge la démonstration (fictive) pour pouvoir essayer l'appli.
    const d = donneesDemo();
    structure = normaliserStructure(d.structure); etat = d.etat;
    sauver.structure(structure); sauver.etat(etat);
  }
  brouillons = charger.brouillons();
  pharmacie = charger.pharmacie();
  session = avecServeur() ? charger.session() : null;
  agent = avecServeur() ? agentDeSession() : charger.agent();
  prefs = charger.prefs();
  if (!structure.centres[prefs.centre]) prefs.centre = Object.keys(structure.centres)[0] || '';
  reconstruire();
  window.addEventListener('hashchange', () => {
    confirmer = ''; menuOuvert = false;
    if (route().ecran === 'comptes') listeComptes = null; // liste relue à chaque visite
    if (route().ecran === 'acces') listeAcces = null;
    rendre(); window.scrollTo(0, 0);
  });
  window.addEventListener('online', () => { majEntete(); lancerSynchro(); });
  setInterval(lancerSynchro, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) lancerSynchro(); });
  lancerSynchro();
  window.addEventListener('offline', majEntete);
  zone.addEventListener('click', surClic);
  zone.addEventListener('change', surChangement);
  zone.addEventListener('submit', surEnvoi);
  zone.addEventListener('input', (ev) => {
    if (ev.target.dataset.act === 'pharma-recherche') filtrerProduits(ev.target.value);
    if (ev.target.dataset.act === 'rapide') majSuggestions(ev.target);
  });
  zone.addEventListener('keydown', surTouche);
  zone.addEventListener('pointerdown', surPoignee);
  document.getElementById('bouton-gestion').addEventListener('click', () => { gestion = !gestion; confirmer = ''; rendre({ garder: true }); });
  document.getElementById('bouton-menu').addEventListener('click', () => basculerMenu(!menuOuvert));
  document.getElementById('voile').addEventListener('click', () => basculerMenu(false));
  document.getElementById('menu').addEventListener('click', surClicMenu);
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && menuOuvert) basculerMenu(false); });
  rendre();
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // Nouvelle version installée : on recharge la page dès que personne n'est en train de taper.
    const avaitUneVersion = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!avaitUneVersion) return;
      const recharger = () => { const a = document.activeElement; if (a && ['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName)) setTimeout(recharger, 3000); else location.reload(); };
      recharger();
    });
    navigator.serviceWorker.register('sw.js').then((reg) => {
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    }).catch(() => {});
  }
}

function reconstruire() { arbre = new Arbre(structure.contenants); }

// ---------- Synchronisation ----------

let etatSynchro = { texte: '', erreur: false };
let minuterie = null;
function mettreEnFile(saisie) {
  const ok = ajouterAFile(saisie);
  clearTimeout(minuterie);
  minuterie = setTimeout(lancerSynchro, 1500); // regroupe les saisies rapprochées
  return ok;
}

let synchroEnCours = false;
let synchroARelancer = false; // saisie arrivée pendant une synchro : on en refait une juste après

function lancerSynchro() {
  if (!avecServeur() || !navigator.onLine || !session) { majEntete(); return; }
  if (accesFini() && document.getElementById('zone') && route().ecran !== 'accueil') rendre();
  if (synchroEnCours) { synchroARelancer = true; return; }
  synchroEnCours = true;
  let compteChange = false;
  synchroniser().then(({ donnees, refuses, traductions, moi, demandes, acces }) => {
    etatSynchro = { texte: '', erreur: false };
    if (moi && session) {
      compteChange = JSON.stringify(session.moi) !== JSON.stringify(moi) || demandesEnAttente !== (demandes || 0) || accesEnAttente !== (acces || 0);
      if ((acces || 0) > accesEnAttente) notifierAcces(acces);
      session = charger.session() || session; agent = agentDeSession(); demandesEnAttente = demandes || 0; accesEnAttente = acces || 0;
      if (compteChange) { listeComptes = null; listeAcces = null; }
      if (compteChange && !donnees) rendre({ garder: true });
    }
    if (traductions && Object.keys(traductions).length) {
      // Photos envoyées : leur identifiant Drive remplace l'identifiant provisoire dans la structure.
      let texte = JSON.stringify(structure);
      Object.entries(traductions).forEach(([l, d]) => { texte = texte.split(`"${l}"`).join(JSON.stringify(d)); });
      structure = normaliserStructure(JSON.parse(texte)); sauver.structure(structure); reconstruire();
    }
    if (refuses && refuses.length) avis = { texte: `Refusé par le serveur : ${[...new Set(refuses.map((x) => x.erreur))].join(' ; ')}`, type: 'erreur' };
    if (!donnees) { majEntete(); return; }
    const s = normaliserStructure(donnees.structure);
    const e2 = { verifs: donnees.etat.verifs || {}, peremptions: donnees.etat.peremptions || {}, historique: donnees.etat.historique || [] };
    if (!Object.keys(s.centres).length && peutModifier()) {
      // Serveur neuf : on y crée le premier centre.
      const id = 'avignon';
      s.centres[id] = normaliserCentre({ id, nom: 'CS Avignon' });
      mettreEnFile({ action: 'enregistrerCentre', centre: s.centres[id] });
    }
    let changePharma = false;
    if (donnees.pharmacie) {
      changePharma = canonique(donnees.pharmacie) !== canonique(pharmacie);
      pharmacie = { lieux: Array.isArray(donnees.pharmacie.lieux) ? donnees.pharmacie.lieux : [] }; sauver.pharmacie(pharmacie);
    }
    const change = compteChange || changePharma || canonique(s) !== canonique(structure) || canonique(e2) !== canonique(etat);
    structure = s; etat = e2;
    sauver.structure(structure); sauver.etat(etat);
    if (!structure.centres[prefs.centre]) { prefs.centre = Object.keys(structure.centres)[0] || ''; sauver.prefs(prefs); }
    reconstruire();
    prechargerPhotos(new Set(photosDe(structure.contenants)), afficherPhoto);
    // On ne redessine pas sous les doigts de quelqu'un qui tape.
    const saisie = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (change && !saisie) rendre({ garder: true }); else majEntete();
  }).catch((err) => {
    if (err instanceof SessionRefusee) {
      finirSession(session && session.moi.temporaire ? 'Votre accès temporaire est terminé.' : 'Votre session a expiré ou votre compte a été désactivé. Reconnectez-vous.');
      return;
    }
    etatSynchro = { texte: `Serveur injoignable (${err.message || err})`, erreur: true }; majEntete();
  }).finally(() => {
    synchroEnCours = false;
    if (synchroARelancer) { synchroARelancer = false; lancerSynchro(); }
  });
}

/** Va à l'écran demandé ; si on y est déjà, redessine (sinon l'avis serait consommé par un double rendu). */
function aller(hash) {
  if (location.hash === hash || (hash === '#' && !location.hash)) rendre(); else location.hash = hash;
}

// ---------- Comptes (mode serveur) ----------

function agentDeSession() {
  if (!session || !session.moi) return null;
  const m = session.moi;
  return { nom: `${m.prenom} ${m.nom.toUpperCase()}`, qualite: m.fonction };
}

function ouvrirSession(r) {
  session = { jeton: r.jeton, moi: r.moi }; sauver.session(session); agent = agentDeSession();
  // Centre affiché par défaut : celui d'affectation, s'il existe déjà.
  const c = Object.values(structure.centres).find((x) => x.id === r.moi.centre || x.nom.toLowerCase() === r.moi.centre.toLowerCase());
  if (c) { prefs.centre = c.id; sauver.prefs(prefs); }
  // Conducteur : la caserne est celle de sa demande (l'appareil n'a peut-être encore rien reçu du serveur).
  if (r.moi.temporaire) { prefs.centre = c ? c.id : r.moi.centre; prefs.choisi = true; menuAutoOuvert = true; sauver.prefs(prefs); }
  avis = { texte: r.moi.temporaire ? `Bonjour ${r.moi.prenom}. Accès aux vérifications jusqu'à ${heure(r.moi.fin)}, validé par ${r.moi.validePar}.` : `Bonjour ${r.moi.prenom}.`, type: 'ok' };
  aller('#'); lancerSynchro();
}

function finirSession(texte, type = 'erreur') {
  // Accès temporaire terminé ou retiré : ses saisies non envoyées ne doivent pas partir plus tard sous le nom d'un autre compte.
  if (session && session.moi.temporaire) sauver.file([]);
  session = null; agent = null; demandesEnAttente = 0; accesEnAttente = 0; listeComptes = null; listeAcces = null; gestion = false;
  sauver.session(null);
  avis = texte ? { texte, type } : null;
  aller('#connexion');
}

/** Appel public (connexion, demande…) depuis un formulaire : bouton occupé pendant l'appel, erreur affichée. */
function envoyerFormulaire(f, requete, suite) {
  const bouton = f.querySelector('button');
  if (bouton) { bouton.disabled = true; bouton.dataset.texte = bouton.textContent; bouton.textContent = 'Patientez…'; }
  appelerApi(requete).then((r) => {
    if (!r || !r.ok) throw new Error((r && r.erreur) || 'Refusé par le serveur');
    suite(r);
  }).catch((err) => {
    avis = { texte: navigator.onLine ? (err.message || String(err)) : 'Pas de réseau : réessayez une fois connecté.', type: 'erreur' };
    rendre({ garder: true });
  });
}

function actionCompte(action, email, compte) {
  appelerConnecte({ action, email, compte }).then((r) => {
    if (!r || !r.ok) throw new Error((r && r.erreur) || 'Refusé');
    listeComptes = r.comptes; demandesEnAttente = r.comptes.filter((x) => x.statut === 'en attente').length;
    avis = { texte: { validerCompte: 'Compte validé : un mail lui a été envoyé pour créer son mot de passe.', refuserCompte: 'Fait.',
      renvoyerLien: 'Lien renvoyé par mail.', modifierCompte: 'Compte modifié.' }[action], type: 'ok' };
  }).catch((err) => {
    if (err instanceof SessionRefusee) { finirSession('Session expirée : reconnectez-vous.'); return; }
    avis = { texte: err.message || String(err), type: 'erreur' };
  }).finally(() => { if (route().ecran === 'comptes') rendre({ garder: true }); });
}

const SAISIE_MAIL = 'type="email" name="email" required autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false"';

function ecranConnexion() {
  return `${blocAvis()}<div class="titre-ecran"><h1>Connexion</h1></div>
    <form class="panneau" data-form="connexion">
      <label>Adresse mail <input ${SAISIE_MAIL}></label>
      <label>Mot de passe <input type="password" name="mdp" required autocomplete="current-password"></label>
      <button class="bouton principal">Se connecter</button>
    </form>
    <nav class="liens"><a class="bouton" href="#demande">Première fois ? Demander un accès</a><a class="bouton" href="#oubli">Mot de passe oublié</a></nav>
    <section class="panneau conducteur-entree">
      <h2>Conducteur VLM/VLI sans compte</h2>
      <p class="aide">Demandez au médecin ou à l'infirmier de garde un accès aux vérifications pendant 12 heures.</p>
      <a class="bouton principal" href="#conducteur">Je suis conducteur VLM/VLI</a>
    </section>`;
}

function ecranDemande() {
  if (!infosInscription) {
    appelerApi({ action: 'infos' }).then((r) => { if (r && r.ok) { infosInscription = r; if (route().ecran === 'demande') rendre({ garder: true }); } }).catch(() => {});
  }
  const i = infosInscription || { centres: [], fonctions: ['Médecin', 'Infirmier', 'Conducteur VLM/VLI'] };
  return `${blocAvis()}<nav class="fil"><a href="#connexion">Connexion</a></nav><div class="titre-ecran"><h1>Demander un accès</h1></div>
    <form class="panneau" data-form="demande">
      <p class="aide">Votre demande est envoyée aux administrateurs. Une fois validée, vous recevrez un mail pour créer votre mot de passe.</p>
      <label>Nom <input name="nom" required autocomplete="family-name"></label>
      <label>Prénom <input name="prenom" required autocomplete="given-name"></label>
      <label>CS d'affectation <input name="centre" required list="liste-centres" placeholder="ex. CS Avignon"></label>
      <datalist id="liste-centres">${i.centres.map((c) => `<option value="${e(c.nom)}">`).join('')}</datalist>
      <label>Adresse mail <input ${SAISIE_MAIL}></label>
      <label>Fonction <select name="fonction" required><option value="">Choisir…</option>${i.fonctions.map((x) => `<option>${e(x)}</option>`).join('')}</select></label>
      <button class="bouton principal">Envoyer la demande</button>
    </form>`;
}

function ecranOubli() {
  return `${blocAvis()}<nav class="fil"><a href="#connexion">Connexion</a></nav><div class="titre-ecran"><h1>Mot de passe oublié</h1></div>
    <form class="panneau" data-form="oubli">
      <p class="aide">Vous recevrez un mail avec un lien pour choisir un nouveau mot de passe.</p>
      <label>Adresse mail <input ${SAISIE_MAIL}></label>
      <button class="bouton principal">Recevoir le lien</button>
    </form>`;
}

function ecranMotDePasse() {
  return `${blocAvis()}<div class="titre-ecran"><h1>Créer votre mot de passe</h1></div>
    <form class="panneau" data-form="mdp">
      <p class="aide">Au moins 8 caractères. Il vous sera demandé à chaque connexion sur un nouvel appareil.</p>
      <label>Mot de passe <input type="password" name="mdp" required minlength="8" autocomplete="new-password"></label>
      <label>Confirmation <input type="password" name="mdp2" required minlength="8" autocomplete="new-password"></label>
      <button class="bouton principal">Enregistrer et se connecter</button>
    </form>`;
}

function ecranComptes() {
  const fil = '<nav class="fil"><a href="#">Accueil</a></nav><div class="titre-ecran"><h1>Comptes</h1></div>';
  if (!session || !session.moi.admin) return `${blocAvis()}${fil}<p class="avis">Réservé aux administrateurs.</p>`;
  if (!listeComptes) {
    appelerConnecte({ action: 'comptes' }).then((r) => {
      if (!r || !r.ok) throw new Error((r && r.erreur) || 'Refusé');
      listeComptes = r.comptes; demandesEnAttente = r.comptes.filter((x) => x.statut === 'en attente').length;
    }).catch((err) => {
      if (err instanceof SessionRefusee) { finirSession('Session expirée : reconnectez-vous.'); return; }
      listeComptes = []; avis = { texte: `Liste indisponible (${err.message || err}).`, type: 'erreur' };
    }).finally(() => { if (route().ecran === 'comptes' && session) rendre({ garder: true }); });
    return `${blocAvis()}${fil}<p class="aide">Chargement…</p>`;
  }
  const qui = (x) => `<strong>${e(x.prenom)} ${e(x.nom.toUpperCase())}</strong> <span class="aide">${e(x.fonction)} · ${e(x.centre)} · ${e(x.email)}</span>`;
  const attente = listeComptes.filter((x) => x.statut === 'en attente');
  const actifs = listeComptes.filter((x) => x.statut === 'actif');
  const autres = listeComptes.filter((x) => x.statut !== 'en attente' && x.statut !== 'actif');
  const fonctions = (infosInscription && infosInscription.fonctions) || ['Médecin', 'Infirmier', 'Conducteur VLM/VLI'];
  return `${blocAvis()}${fil}
    <section class="panneau"><h2>Demandes en attente (${attente.length})</h2>
      ${attente.length ? `<ul class="comptes">${attente.map((x) => `<li>${qui(x)}<span class="aide">Demandé le ${dateHeure(x.demande)}</span>
        <span class="actions"><button type="button" class="bouton principal petit" data-act="compte-valider" data-email="${e(x.email)}">Valider</button>
        <button type="button" class="bouton danger petit" data-act="compte-refuser" data-email="${e(x.email)}">Refuser</button></span></li>`).join('')}</ul>` : '<p class="aide">Aucune demande.</p>'}
    </section>
    <section class="panneau"><h2>Comptes actifs (${actifs.length})</h2>
      <ul class="comptes">${actifs.map((x) => `<li>${qui(x)}
        <span class="aide">${x.motDePasse ? (x.connexion ? `Dernière connexion le ${dateHeure(x.connexion)}` : 'Jamais connecté') : 'Mot de passe pas encore créé'}${x.validePar ? ` · validé par ${e(x.validePar)}` : ''}</span>
        <span class="reglages-compte">
          <select data-act="compte-fonction" data-email="${e(x.email)}" aria-label="Fonction">${fonctions.map((f) => `<option ${f === x.fonction ? 'selected' : ''}>${e(f)}</option>`).join('')}</select>
          <label class="case"><input type="checkbox" data-act="compte-per" data-email="${e(x.email)}" ${x.peremptions ? 'checked' : ''}> Péremptions</label>
          <label class="case"><input type="checkbox" data-act="compte-admin" data-email="${e(x.email)}" ${x.admin ? 'checked' : ''} ${x.email === session.moi.email ? 'disabled' : ''}> Administrateur</label>
        </span>
        <span class="actions">${x.motDePasse ? '' : `<button type="button" class="bouton petit" data-act="compte-lien" data-email="${e(x.email)}">Renvoyer le mail</button>`}
        ${x.email === session.moi.email ? '' : `<button type="button" class="bouton danger petit" data-act="compte-refuser" data-email="${e(x.email)}">${confirmer === `refuser:${x.email}` ? 'Confirmer la désactivation' : 'Désactiver'}</button>`}</span>
      </li>`).join('')}</ul>
    </section>
    ${autres.length ? `<details class="panneau"><summary>Refusés ou désactivés (${autres.length})</summary><ul class="comptes">${autres.map((x) => `<li>${qui(x)}<span class="aide">${e(x.statut)}</span>
      <span class="actions"><button type="button" class="bouton petit" data-act="compte-valider" data-email="${e(x.email)}">Réactiver</button></span></li>`).join('')}</ul></details>` : ''}`;
}

function blocMonCompte() {
  const m = session.moi;
  const n = charger.file().length;
  if (m.temporaire) {
    return `<section class="panneau">
    <h2>Mon accès temporaire</h2>
    <p>${e(m.prenom)} ${e(m.nom.toUpperCase())} · ${e(m.fonction)}<br><span class="aide">Vérifications seulement, jusqu'au ${dateHeure(m.fin)} · validé par ${e(m.validePar)}</span></p>
    ${n ? `<p class="avis erreur">${pluriel(n, 'saisie')} pas encore envoyée${n > 1 ? 's' : ''} : attendez le réseau avant de terminer, sinon ${n > 1 ? 'elles seront perdues' : 'elle sera perdue'}.</p>` : ''}
    <button type="button" class="bouton danger" data-act="terminer-acces">${confirmer === 'terminer-acces' ? 'Confirmer : terminer mon accès' : 'Terminer mon accès'}</button>
  </section>`;
  }
  return `<section class="panneau">
    <h2>Mon compte</h2>
    <p>${e(m.prenom)} ${e(m.nom.toUpperCase())} · ${e(m.fonction)} · ${e(m.centre)}<br><span class="aide">${e(m.email)}${m.admin ? ' · administrateur' : ''} · péremptions ${m.peremptions ? 'autorisées' : 'non autorisées'}</span></p>
    ${n ? `<p class="avis erreur">${pluriel(n, 'saisie')} pas encore envoyée${n > 1 ? 's' : ''} : se déconnecter maintenant ${n > 1 ? 'les' : 'la'} perdrait.</p>` : ''}
    <button type="button" class="bouton danger" data-act="deconnexion">${confirmer === 'deconnexion' ? 'Confirmer la déconnexion' : 'Se déconnecter'}</button>
  </section>`;
}

const centreCourant = () => structure.centres[prefs.centre] || normaliserCentre({ id: '', nom: '' });
const centreDuContenant = (id) => structure.centres[arbre.centreDe(id)] || centreCourant();
function ctx(id) {
  const c = id ? centreDuContenant(id) : centreCourant();
  return { etat, seuil: c.alerteJours, periodicite: c.periodicite, aujourdhui: jour() };
}
const nomAgent = () => (agent ? `${agent.nom}${agent.qualite ? ` (${agent.qualite})` : ''}` : '');

// ---------- Utilitaires d'affichage ----------

/** « N° 3 » d'un exemplaire de type, en étiquette. */
const etiquetteNumero = (c) => (c && c.numero && estExemplaireNumerote(structure.contenants, c) ? ` <span class="numero">N° ${c.numero}</span>` : '');
const texteNumero = (c) => (c && c.numero && estExemplaireNumerote(structure.contenants, c) ? ` n° ${c.numero}` : '');

const e = (s) => String(s ?? '').replace(/[&<>"']/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));
const pluriel = (n, mot, motPluriel) => `${n} ${n > 1 ? (motPluriel || `${mot}s`) : mot}`;
const heure = (iso) => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dateHeure = (iso) => new Date(iso).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function texteEtat(b) {
  if (b.classe === 'vide') return 'Aucune liste';
  if (b.complet) return b.anomalie ? 'Vérifié, avec anomalies' : 'Vérifié';
  if (b.faits) return `${b.faits}/${b.total} vérifiés`;
  return 'À vérifier';
}

/**
 * Accès aux péremptions, par qualité (choix de Louis) : infirmiers, médecins et pharmaciens voient et saisissent
 * les dates, les autres non. Ce n'est pas un contrôle d'accès : la qualité est déclarée sur l'appareil.
 */
const QUALITES_PEREMPTIONS = ['Infirmier', 'Médecin', 'Pharmacien'];
/** Modifier les inventaires (structure, centres, photos) : administrateurs seulement (Louis, 2026-12-09). */
const peutModifier = () => !avecServeur() || Boolean(session && session.moi.admin);
const voitPer = () => (avecServeur() ? Boolean(session && session.moi.peremptions) : Boolean(agent && QUALITES_PEREMPTIONS.includes(agent.qualite)));

function badges(b) {
  const l = [];
  if (b.manquants) l.push(`<span class="badge rouge">${pluriel(b.manquants, 'manquant')}</span>`);
  if (!voitPer()) return l.length ? `<span class="badges">${l.join('')}</span>` : '';
  if (b.perimes) l.push(`<span class="badge rouge">${pluriel(b.perimes, 'périmé')}</span>`);
  if (b.proches) l.push(`<span class="badge orange">${pluriel(b.proches, 'date proche', 'dates proches')}</span>`);
  if (b.sansDate) l.push(`<span class="badge gris">${pluriel(b.sansDate, 'date à saisir', 'dates à saisir')}</span>`);
  return l.length ? `<span class="badges">${l.join('')}</span>` : '';
}

function carteType(c) {
  const ex = exemplairesReels(structure.contenants, c.id);
  const retard = c.parent ? 0 : ex.filter((x) => enRetard(structure.contenants, x)).length;
  const nbArt = arbre.descendants(c.id).reduce((n, x) => n + aCocher(x).length, 0);
  return `<a class="carte type" href="#inv=${c.id}">
    <span class="carte-titre">${e(c.nom) || '<em>Sans nom</em>'} <span class="cat">Type</span></span>
    <span class="carte-etat">${pluriel(nbArt, 'article')}${c.parent ? '' : ` · ${pluriel(ex.length, 'exemplaire')}`}</span>
    ${retard ? `<span class="badges"><span class="badge orange">${retard} à mettre à jour</span></span>` : ''}
  </a>`;
}

function carte(c, ctxC) {
  if (arbre.dansUnModele(c.id)) return carteType(c);
  const b = bilan(arbre, c.id, ctxC);
  const pct = b.total ? Math.round((100 * b.faits) / b.total) : 0;
  const cat = CATEGORIES[c.categorie] && c.categorie !== 'primaire' ? `<span class="cat">${e(CATEGORIES[c.categorie].nom)}</span>` : '';
  return `<a class="carte ${b.classe}${vignetteDe(c) ? ' avec-photo' : ''}" href="#inv=${c.id}">
    ${vignetteDe(c) ? `<img class="vignette" data-photo="${e(vignetteDe(c))}" alt="">` : ''}
    <span class="carte-titre">${e(c.nom) || '<em>Sans nom</em>'}${etiquetteNumero(c)} ${cat}${sousScelle(arbre, c, ctxC) ? ' <span class="cat">🔒 Scellé</span>' : ''}</span>
    <span class="carte-etat">${texteEtat(b)}</span>
    ${b.total ? `<span class="barre"><span style="width:${pct}%"></span></span>` : ''}
    ${badges(b)}
  </a>`;
}

function blocAvis() {
  if (!avis) return '';
  const h = `<p class="avis ${avis.type || ''}" role="status">${e(avis.texte)}${avis.annuler ? ` <button type="button" class="lien-bouton" data-act="${avis.annuler}">Annuler</button>` : ''}</p>`;
  avis = null;
  return h;
}
// ---------- Accès temporaire des conducteurs VLM/VLI sans compte (demande de Louis, 2026-12-20) ----------

const peutValiderAcces = () => Boolean(session && !session.moi.temporaire && (session.moi.admin || ['Médecin', 'Infirmier'].includes(session.moi.fonction)));
const accesFini = () => Boolean(session && session.moi.temporaire && new Date(session.moi.fin).getTime() < Date.now());

/** Accès échu : plus de vérifications, seulement l'envoi des saisies restées sur l'appareil. */
function ecranAccesFini() {
  const n = charger.file().length;
  return `${blocAvis()}<div class="titre-ecran"><h1>Accès terminé</h1></div>
    <section class="panneau">
      <p>Votre accès temporaire aux vérifications a pris fin le ${dateHeure(session.moi.fin)}.</p>
      ${n ? `<p class="avis attention">${pluriel(n, 'saisie')} encore à envoyer : restez sur cette page avec du réseau, l'envoi est automatique.</p>
        <button type="button" class="bouton principal" data-act="synchro">Envoyer maintenant</button>` : ''}
      <button type="button" class="bouton" data-act="terminer-acces">Revenir à l'accueil</button>
    </section>`;
}

/** Conducteur : formulaire de demande, puis attente de la validation par la personne de garde. */
function ecranConducteur() {
  const fil = '<nav class="fil"><a href="#connexion">Connexion</a></nav><div class="titre-ecran"><h1>Conducteur VLM/VLI</h1></div>';
  const attente = charger.accesTemp();
  if (attente) {
    suivreDemandeAcces();
    return `${blocAvis()}${fil}<section class="panneau attente-acces">
      <h2>Demande envoyée</h2>
      <p>${e(attente.prenom)} ${e(attente.nom.toUpperCase())}, votre demande attend la validation de <strong>${e(attente.referent)}</strong>.</p>
      <p class="aide">Cette page s'ouvre toute seule sur les vérifications dès que la demande est validée. Gardez-la ouverte.</p>
      <button type="button" class="bouton danger" data-act="conducteur-annuler">Annuler la demande</button>
    </section>`;
  }
  if (!infosInscription) {
    appelerApi({ action: 'infos' }).then((r) => { if (r && r.ok) { infosInscription = r; if (route().ecran === 'conducteur') rendre({ garder: true }); } }).catch(() => {});
  }
  const centres = (infosInscription && infosInscription.centres) || [];
  const centre = prefs.centre || (centres[0] && centres[0].id) || '';
  if (!referents || referents.centre !== centre) {
    referents = { centre, liste: null };
    appelerApi({ action: 'referents', centre }).then((r) => {
      if (r && r.ok && referents.centre === centre) { referents.liste = r.referents; if (route().ecran === 'conducteur') rendre({ garder: true }); }
    }).catch((err) => { avis = { texte: err.message || String(err), type: 'erreur' }; if (route().ecran === 'conducteur') rendre({ garder: true }); });
  }
  const liste = referents.liste;
  const ici = (liste || []).filter((x) => x.ici);
  const ailleurs = (liste || []).filter((x) => !x.ici);
  const options = (l) => l.map((x) => `<option value="${e(x.id)}">${e(x.nom)} (${e(x.fonction)})</option>`).join('');
  const der = prefs.conducteur || {};
  return `${blocAvis()}${fil}
    <form class="panneau" data-form="conducteur">
      <p class="aide">Sans compte, vous pouvez faire les vérifications pendant 12 heures, une fois votre demande validée par le médecin ou l'infirmier de garde.</p>
      <label>Nom <input name="nom" required autocomplete="family-name" value="${e(der.nom || '')}"></label>
      <label>Prénom <input name="prenom" required autocomplete="given-name" value="${e(der.prenom || '')}"></label>
      <label>Caserne <select name="centre" data-act="conducteur-centre" required>${centres.length ? centres.map((c) => `<option value="${e(c.id)}" ${c.id === centre ? 'selected' : ''}>${e(c.nom)}</option>`).join('') : '<option value="">Chargement…</option>'}</select></label>
      <label>Médecin ou infirmier de garde <select name="referent" required>
        ${liste ? `<option value="">Choisir…</option>${ici.length && ailleurs.length ? `<optgroup label="De cette caserne">${options(ici)}</optgroup><optgroup label="Autres">${options(ailleurs)}</optgroup>` : options(liste)}`
          : '<option value="">Chargement…</option>'}
      </select></label>
      ${liste && !liste.length ? '<p class="avis erreur">Aucun médecin ni infirmier n\'a encore de compte : l\'accès temporaire n\'est pas possible.</p>' : ''}
      <button class="bouton principal">Envoyer la demande</button>
    </form>`;
}

/** Interroge le serveur toutes les 5 s tant que la demande attend ; ouvre la session dès qu'elle est validée. */
function suivreDemandeAcces() {
  if (suiviAcces) return;
  suiviAcces = setTimeout(() => {
    const attente = charger.accesTemp();
    if (!attente || session || route().ecran !== 'conducteur') { suiviAcces = null; return; }
    appelerApi({ action: 'etatAccesTemporaire', demande: attente.demande, cle: attente.cle }).then((r) => {
      suiviAcces = null;
      if (!r || !r.ok) throw new Error((r && r.erreur) || 'Refusé');
      if (r.statut === 'en attente') { if (route().ecran === 'conducteur') suivreDemandeAcces(); return; }
      sauver.accesTemp(null);
      if (r.statut === 'validé' && r.jeton) { ouvrirSession(r); return; }
      avis = { texte: { refusé: `${attente.referent} a refusé la demande.`, 'sans réponse': 'Pas de réponse depuis 2 heures : la demande est abandonnée. Vous pouvez en refaire une.' }[r.statut] || `Demande ${r.statut}.`, type: 'erreur' };
      rendre();
    }).catch((err) => {
      suiviAcces = null;
      if (/introuvable/i.test(err.message || '')) { sauver.accesTemp(null); avis = { texte: 'Demande introuvable : refaites-la.', type: 'erreur' }; rendre(); return; }
      if (route().ecran === 'conducteur') suivreDemandeAcces(); // réseau : on réessaie
    });
  }, 5000);
}

function ecranAcces() {
  const fil = '<nav class="fil"><a href="#">Accueil</a></nav><div class="titre-ecran"><h1>Accès conducteurs</h1></div>';
  if (!peutValiderAcces()) return `${blocAvis()}${fil}<p class="avis">Réservé aux médecins, infirmiers et administrateurs.</p>`;
  if (!listeAcces) {
    appelerConnecte({ action: 'accesTemporaires' }).then((r) => {
      if (!r || !r.ok) throw new Error((r && r.erreur) || 'Refusé');
      listeAcces = r.acces; accesEnAttente = r.acces.filter((x) => x.pourMoi && x.statut === 'en attente').length;
    }).catch((err) => {
      if (err instanceof SessionRefusee) { finirSession('Session expirée : reconnectez-vous.'); return; }
      listeAcces = []; avis = { texte: `Liste indisponible (${err.message || err}).`, type: 'erreur' };
    }).finally(() => { if (route().ecran === 'acces' && session) rendre({ garder: true }); });
    return `${blocAvis()}${fil}<p class="aide">Chargement…</p>`;
  }
  const qui = (x) => `<strong>${e(x.prenom)} ${e(x.nom.toUpperCase())}</strong> <span class="aide">Conducteur VLM/VLI · ${e((structure.centres[x.centre] || { nom: x.centre }).nom)}${x.pourMoi ? '' : ` · demandé à ${e(x.referent)}`}</span>`;
  const attente = listeAcces.filter((x) => x.statut === 'en attente');
  const actifs = listeAcces.filter((x) => x.statut === 'validé');
  const autres = listeAcces.filter((x) => !['en attente', 'validé'].includes(x.statut));
  const notif = 'Notification' in window && Notification.permission === 'default'
    ? '<button type="button" class="bouton petit" data-act="acces-notifications">Être prévenu sur cet appareil quand l\'appli est ouverte</button>' : '';
  return `${blocAvis()}${fil}
    <p class="aide">Les conducteurs VLM/VLI sans compte vous choisissent comme personne de garde. Une fois validé, leur accès aux vérifications dure 12 heures (ni péremptions, ni modification des inventaires). Vous recevez aussi un mail à chaque demande.</p>
    ${notif}
    <section class="panneau"><h2>À valider (${attente.length})</h2>
      ${attente.length ? `<ul class="comptes">${attente.map((x) => `<li>${qui(x)}<span class="aide">Demandé à ${heure(x.demande)}</span>
        <span class="actions"><button type="button" class="bouton principal petit" data-act="acces-valider" data-id="${e(x.id)}">Valider pour 12 h</button>
        <button type="button" class="bouton danger petit" data-act="acces-refuser" data-id="${e(x.id)}">Refuser</button></span></li>`).join('')}</ul>` : '<p class="aide">Aucune demande.</p>'}
    </section>
    <section class="panneau"><h2>Accès en cours (${actifs.length})</h2>
      ${actifs.length ? `<ul class="comptes">${actifs.map((x) => `<li>${qui(x)}<span class="aide">Jusqu'à ${heure(x.fin)} · validé par ${e(x.decidePar)}</span>
        <span class="actions"><button type="button" class="bouton danger petit" data-act="acces-retirer" data-id="${e(x.id)}">${confirmer === `retirer:${x.id}` ? 'Confirmer le retrait' : 'Retirer l\'accès'}</button></span></li>`).join('')}</ul>` : '<p class="aide">Aucun accès en cours.</p>'}
    </section>
    ${autres.length ? `<details class="panneau"><summary>Dernières 48 heures (${autres.length})</summary><ul class="comptes">${autres.map((x) => `<li>${qui(x)}<span class="aide">${e(x.statut)} · demandé le ${dateHeure(x.demande)}${x.decidePar ? ` · ${e(x.decidePar)}` : ''}</span></li>`).join('')}</ul></details>` : ''}`;
}

function actionAcces(action, id) {
  appelerConnecte({ action, id }).then((r) => {
    if (!r || !r.ok) throw new Error((r && r.erreur) || 'Refusé');
    listeAcces = r.acces; accesEnAttente = r.acces.filter((x) => x.pourMoi && x.statut === 'en attente').length;
    avis = { texte: { validerAccesTemporaire: 'Accès validé pour 12 heures : l\'appareil du conducteur s\'ouvre tout seul.', refuserAccesTemporaire: 'Demande refusée.',
      revoquerAccesTemporaire: 'Accès retiré.' }[action], type: 'ok' };
  }).catch((err) => {
    if (err instanceof SessionRefusee) { finirSession('Session expirée : reconnectez-vous.'); return; }
    avis = { texte: err.message || String(err), type: 'erreur' }; listeAcces = null;
  }).finally(() => { if (route().ecran === 'acces') rendre({ garder: true }); });
}

/** Nouvelle demande d'accès pendant que l'appli est ouverte : notification de l'appareil, si la personne l'a permise. */
function notifierAcces(n) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !navigator.serviceWorker) return;
  navigator.serviceWorker.getRegistration().then((reg) => reg && reg.showNotification('Check-list SDS84', {
    body: n > 1 ? `${n} conducteurs demandent l'accès aux vérifications.` : 'Un conducteur demande l\'accès aux vérifications.',
    icon: 'icons/icone-192.png', tag: 'acces-conducteurs', data: { url: '#acces' },
  })).catch(() => {});
}


// ---------- Rendu ----------

function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('inv=')) return { ecran: 'inv', id: h.slice(4) };
  if (h.startsWith('mdp=')) return { ecran: 'mdp', lien: h.slice(4) };
  if (['per', 'pharma', 'hist', 'reglages', 'types', 'mobiles', 'comptes', 'acces', 'connexion', 'demande', 'oubli', 'conducteur'].includes(h)) return { ecran: h };
  return { ecran: 'accueil' };
}

/** Exemplaires de types sans numéro : on leur en donne un (administrateurs seulement, le serveur le refuse aux autres). */
function numeroterSiBesoin() {
  if (!peutModifier()) return;
  numeroterExemplaires(structure.contenants).forEach((c) => enregistrer(c, false));
}

function rendre({ garder = false } = {}) {
  numeroterSiBesoin();
  const y = window.scrollY;
  const r = route();
  let html;
  const hors = avecServeur() && !session; // mode serveur sans connexion : seuls les écrans de compte
  if (r.ecran === 'mdp') html = ecranMotDePasse();
  else if (r.ecran === 'demande' && hors) html = ecranDemande();
  else if (r.ecran === 'oubli' && hors) html = ecranOubli();
  else if (r.ecran === 'conducteur' && hors) html = ecranConducteur();
  else if (hors) html = ecranConnexion();
  else if (accesFini()) html = ecranAccesFini();
  else if (r.ecran === 'comptes') html = ecranComptes();
  else if (r.ecran === 'acces') html = ecranAcces();
  else if (r.ecran === 'inv') html = ecranInventaire(r.id);
  else if (r.ecran === 'per') html = ecranPeremptions();
  else if (r.ecran === 'pharma') html = ecranPharmacie();
  else if (r.ecran === 'hist') html = ecranHistorique();
  else if (r.ecran === 'reglages') html = ecranReglages();
  else if (r.ecran === 'types') html = ecranTypes();
  else if (r.ecran === 'mobiles') html = ecranMobiles();
  else html = ecranAccueil();
  zone.innerHTML = html;
  afficherPhotos();
  majEntete();
  if (garder) window.scrollTo(0, y);
}

/** Flèche retour de l'en-tête : remonte au contenant parent (demande de Louis), sinon à l'écran d'où l'on vient. */
function cibleRetour(r) {
  if (r.ecran === 'inv') {
    const c = arbre.contenant(r.id);
    if (!c) return { hash: '#', nom: 'Accueil' };
    const p = c.parent && arbre.contenant(c.parent);
    if (p) return { hash: `#inv=${p.id}`, nom: p.nom || 'Sans nom' };
    return arbre.dansUnModele(c.id) ? { hash: '#types', nom: 'Inventaires types' } : { hash: '#', nom: 'Accueil' };
  }
  if (['demande', 'oubli', 'conducteur'].includes(r.ecran)) return { hash: '#connexion', nom: 'Connexion' };
  if (['accueil', 'connexion', 'mdp'].includes(r.ecran)) return null;
  return { hash: '#', nom: 'Accueil' };
}

function majRetour(r, hors) {
  const b = document.getElementById('bouton-retour');
  const cible = cibleRetour(r);
  b.hidden = !cible || (hors && !['demande', 'oubli', 'conducteur'].includes(r.ecran));
  if (!cible) return;
  b.href = cible.hash;
  b.setAttribute('aria-label', `Retour : ${cible.nom}`);
  b.title = `Retour : ${cible.nom}`;
}

function majEntete() {
  const r = route();
  document.getElementById('nom-centre').textContent = prefs.choisi ? centreCourant().nom : '';
  const hors = avecServeur() && !session;
  if (!hors && !prefs.choisi && !menuAutoOuvert && Object.keys(structure.centres).length) { menuAutoOuvert = true; menuOuvert = true; }
  majMenu();
  majRetour(r, hors);
  const bg = document.getElementById('bouton-gestion');
  if (gestion && !peutModifier()) gestion = false;
  bg.hidden = !['inv', 'accueil', 'types'].includes(r.ecran) || !peutModifier();
  bg.setAttribute('aria-pressed', String(gestion));
  bg.textContent = gestion ? 'Terminer' : 'Modifier';
  document.body.classList.toggle('mode-gestion', gestion);
  const n = charger.file().length;
  const pied = document.getElementById('etat-reseau');
  if (!avecServeur()) {
    pied.textContent = `Mode local · ${pluriel(n, 'saisie')} sur l'appareil`;
    pied.title = 'Aucun serveur configuré : les saisies restent sur cet appareil.';
  } else {
    const der = charger.derniereSynchro();
    pied.textContent = [navigator.onLine ? 'En ligne' : 'Hors ligne', n ? `${pluriel(n, 'saisie')} à envoyer` : 'Tout est envoyé',
      etatSynchro.texte || (der ? `synchronisé à ${heure(der)}` : '')].filter(Boolean).join(' · ');
    pied.title = '';
  }
  pied.classList.toggle('erreur', etatSynchro.erreur);
}

function blocIdentification() {
  return `<form class="panneau identification" data-form="agent">
    <h2>Qui fait l'inventaire ?</h2>
    <p class="aide">Votre nom est enregistré avec chaque vérification. Il reste sur cet appareil.</p>
    <label>Nom et prénom <input name="nom" required autocomplete="name" value="${e(agent ? agent.nom : '')}"></label>
    <label>Qualité <select name="qualite">${QUALITES.map((q) => `<option ${agent && agent.qualite === q ? 'selected' : ''}>${q}</option>`).join('')}</select></label>
    <button class="bouton principal">Enregistrer</button>
  </form>`;
}

/** Tant que la caserne n'est pas choisie sur l'appareil, l'accueil ne propose que ce choix (demande de Louis). */
function ecranChoixCaserne() {
  const centres = Object.values(structure.centres);
  return `${blocAvis()}<div class="titre-ecran"><h1>Choisir la caserne</h1></div>
    <section class="panneau">
      <p>Dans quelle caserne faites-vous l'inventaire ?</p>
      ${listeCasernes()}
      <p class="aide">Vous pourrez en changer à tout moment dans le menu ☰.</p>
    </section>`;
}

function listeCasernes() {
  const centres = Object.values(structure.centres).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  if (!centres.length) return `<p class="aide">${avecServeur() ? 'Chargement des casernes…' : 'Aucune caserne pour l\'instant.'}</p>`;
  return `<ul class="casernes">${centres.map((x) => `<li><button type="button" class="caserne${prefs.choisi && x.id === prefs.centre ? ' choisie' : ''}"
    data-act="choisir-caserne" data-centre="${e(x.id)}" ${prefs.choisi && x.id === prefs.centre ? 'aria-current="true"' : ''}>${e(x.nom)}</button></li>`).join('')}</ul>`;
}

function choisirCaserne(id) {
  if (!structure.centres[id]) return;
  const change = id !== prefs.centre;
  prefs.centre = id; prefs.choisi = true; sauver.prefs(prefs);
  menuOuvert = false;
  if (change) gestion = false;
  // Changer de caserne ramène à l'accueil : l'écran ouvert appartenait à l'autre caserne.
  if (change || route().ecran === 'accueil') aller('#'); else rendre({ garder: true });
}

// ---------- Menu burger ----------

function basculerMenu(ouvrir) {
  menuOuvert = ouvrir;
  majMenu();
  if (ouvrir) document.querySelector('#menu .caserne.choisie, #menu .caserne, #menu a')?.focus();
  else document.getElementById('bouton-menu').focus();
}

function contenuMenu() {
  const r = route();
  const lien = (hash, ecran, texte) => `<a href="${hash}" class="${r.ecran === ecran ? 'actif' : ''}" ${r.ecran === ecran ? 'aria-current="page"' : ''}>${texte}</a>`;
  const choisi = prefs.choisi && structure.centres[prefs.centre];
  const m = session && session.moi;
  return `<button type="button" class="menu-fermer" data-act="fermer-menu" aria-label="Fermer le menu">×</button>
    <div class="menu-tete">${m ? `<strong>${e(m.prenom)} ${e(m.nom.toUpperCase())}</strong><small>${e(m.fonction)}${m.temporaire ? ` · accès jusqu'à ${heure(m.fin)}` : ''}</small>`
    : agent ? `<strong>${e(agent.nom)}</strong><small>${e(agent.qualite)}</small>` : '<strong>Check-list SDS84</strong>'}</div>
    <section class="menu-section">
      <h2>Caserne</h2>
      ${listeCasernes()}
    </section>
    ${choisi ? blocVehiculesMenu(r) : ''}
    ${choisi ? `<section class="menu-section liens-menu">
      ${lien('#', 'accueil', 'Accueil')}
      ${voitPer() ? lien('#per', 'per', 'Péremptions') : ''}
      ${lien('#pharma', 'pharma', 'Dotation pharmacie')}
      ${mobilesHauts(prefs.centre).length ? lien('#mobiles', 'mobiles', 'Contenants mobiles') : ''}
      ${lien('#types', 'types', 'Inventaires types')}
      ${lien('#hist', 'hist', 'Historique')}
      ${m && peutValiderAcces() ? lien('#acces', 'acces', `Accès conducteurs${accesEnAttente ? ` <span class="badge orange">${accesEnAttente}</span>` : ''}`) : ''}
      ${m && m.admin ? lien('#comptes', 'comptes', `Comptes${demandesEnAttente ? ` <span class="badge orange">${demandesEnAttente}</span>` : ''}`) : ''}
      ${lien('#reglages', 'reglages', m && m.temporaire ? 'Mon accès' : 'Réglages')}
    </section>` : ''}
    <p class="aide menu-pied">Version ${VERSION}</p>`;
}

/** Véhicules (et lieux de stockage) rattachés à la caserne choisie (demande de Louis). */
function blocVehiculesMenu(r) {
  const ouvert = r.ecran === 'inv' ? arbre.chemin(r.id)[0]?.id : '';
  const lien = (v) => `<a href="#inv=${e(v.id)}" class="vehicule${v.id === ouvert ? ' actif' : ''}" ${v.id === ouvert ? 'aria-current="page"' : ''}>
    ${vignetteDe(v) ? `<img class="mini" data-photo="${e(vignetteDe(v))}" alt="">` : `<span class="mini sans" aria-hidden="true">${v.lieu ? '✚' : '🚑'}</span>`}<span class="nom">${e(v.nom) || '<em>Sans nom</em>'}</span></a>`;
  const vecteurs = arbre.vecteurs(prefs.centre);
  const lieux = arbre.lieux(prefs.centre);
  return `<section class="menu-section liens-menu">
      <h2>Véhicules</h2>
      ${vecteurs.map(lien).join('') || '<p class="aide">Aucun véhicule dans cette caserne.</p>'}
    </section>
    ${lieux.length ? `<section class="menu-section liens-menu"><h2>Pharmacie et réserves</h2>${lieux.map(lien).join('')}</section>` : ''}`;
}

function majMenu() {
  const hors = avecServeur() && !session;
  const bouton = document.getElementById('bouton-menu');
  const menu = document.getElementById('menu');
  bouton.hidden = hors;
  if (hors) menuOuvert = false;
  bouton.setAttribute('aria-expanded', String(menuOuvert));
  if (menuOuvert) { menu.innerHTML = contenuMenu(); afficherPhotos(); }
  menu.hidden = !menuOuvert;
  document.getElementById('voile').hidden = !menuOuvert;
  document.body.classList.toggle('menu-ouvert', menuOuvert);
}

function surClicMenu(ev) {
  const b = ev.target.closest('[data-act="choisir-caserne"]');
  if (b) { choisirCaserne(b.dataset.centre); return; }
  if (ev.target.closest('[data-act="fermer-menu"]')) { basculerMenu(false); return; }
  const a = ev.target.closest('a');
  if (a && (a.getAttribute('href') === location.hash || (a.getAttribute('href') === '#' && !location.hash))) basculerMenu(false);
}

function ecranAccueil() {
  if (!prefs.choisi || !structure.centres[prefs.centre]) return ecranChoixCaserne();
  const centre = centreCourant();
  const c = ctx();
  const vecteurs = arbre.vecteurs(centre.id);
  const lieux = arbre.lieux(centre.id);
  const alertes = alertesPeremption(arbre, arbre.racines(centre.id), c);
  const perimes = alertes.filter((x) => x.p.niveau === 'perime').length;
  const centres = Object.values(structure.centres);
  const nbMobiles = mobilesHauts(centre.id).length;
  return `${blocAvis()}
    ${agent || avecServeur() ? '' : blocIdentification()}
    ${accesEnAttente && peutValiderAcces() ? `<a class="alerte-peremption orange" href="#acces"><strong>Accès conducteurs</strong> : ${pluriel(accesEnAttente, 'demande', 'demandes')} à valider ›</a>` : ''}
    ${session && session.moi.temporaire ? `<p class="avis">Accès temporaire aux vérifications jusqu'à ${heure(session.moi.fin)}, validé par ${e(session.moi.validePar)}.</p>` : ''}
    ${demandesEnAttente && session && session.moi.admin ? `<a class="alerte-peremption orange" href="#comptes"><strong>Comptes</strong> : ${pluriel(demandesEnAttente, 'demande d\'accès', 'demandes d\'accès')} à valider ›</a>` : ''}
    <div class="titre-ecran">
      <h1>Vecteurs</h1>
      ${centres.length > 1 ? `<button type="button" class="bouton" data-act="ouvrir-menu">${e(centre.nom)} ▾</button>` : ''}
    </div>
    ${alertes.length && voitPer() ? `<a class="alerte-peremption ${perimes ? 'rouge' : 'orange'}" href="#per">
      <strong>Péremptions</strong> : ${[perimes ? pluriel(perimes, 'article périmé', 'articles périmés') : '', alertes.length - perimes ? `${alertes.length - perimes} à moins de ${c.seuil} jours` : ''].filter(Boolean).join(', ')} ›</a>` : ''}
    <div class="grille">${vecteurs.map((v) => carte(v, c)).join('') || '<p class="aide">Aucun vecteur dans ce centre. Appuyez sur « Modifier » pour en ajouter un.</p>'}</div>
    ${gestion ? `<form class="panneau ajout" data-form="ajout-vecteur"><label>Nouveau vecteur <input name="nom" placeholder="ex. VLI Avignon 2" required></label><button class="bouton">Ajouter</button></form>` : ''}
    ${lieux.length || gestion ? `<h2 class="titre-section">Pharmacie et réserves</h2>
      <div class="grille">${lieux.map((v) => carte(v, c)).join('') || '<p class="aide">Aucun lieu de stockage. Ajoutez la pharmacie ci-dessous.</p>'}</div>` : ''}
    ${gestion ? `<form class="panneau ajout" data-form="ajout-lieu"><label>Nouveau lieu (pharmacie, réserve) <input name="nom" placeholder="ex. Pharmacie CS Avignon" required></label><button class="bouton">Ajouter</button></form>` : ''}
    <nav class="liens">
      ${voitPer() ? '<a class="bouton" href="#per">Toutes les péremptions</a>' : ''}
      <a class="bouton" href="#pharma">Dotation pharmacie</a>
      ${session && session.moi.admin ? '<a class="bouton" href="#comptes">Comptes</a>' : ''}
      ${nbMobiles ? `<a class="bouton" href="#mobiles">Contenants mobiles (${nbMobiles})</a>` : ''}
      <a class="bouton" href="#types">Inventaires types</a>
      <a class="bouton" href="#hist">Historique</a>
      <a class="bouton" href="#reglages">Réglages</a>
    </nav>`;
}

// ---------- Inventaire d'un contenant ----------

function brouillonsDuJour() {
  if (brouillons.jour !== jour()) brouillons = { jour: jour(), liste: {} };
  return brouillons;
}

function brouillon(c) {
  brouillonsDuJour();
  if (!brouillons.liste[c.id]) {
    const v = verifEnCours(etat.verifs[c.id], jour(), centreDuContenant(c.id).periodicite);
    const coches = {};
    if (v) {
      const manquants = new Set(v.manquants.map((m) => m.id));
      aCocher(c).forEach((a) => { if (!manquants.has(a.id) && !estControle(a)) coches[a.id] = true; }); // un contrôle se relève à chaque fois
    }
    brouillons.liste[c.id] = { coches, quantites: {}, dates: {}, invalides: {}, valeurs: {}, remarque: v ? v.remarque : '' };
  }
  if (!brouillons.liste[c.id].valeurs) brouillons.liste[c.id].valeurs = {};
  return brouillons.liste[c.id];
}

const dateCourante = (c, a, b) => (b.dates[a.id] !== undefined ? b.dates[a.id] : datePeremption(etat, c.id, a.id));

function trouvee(a, b) {
  const q = b.quantites[a.id];
  if (q === undefined || q === '') return b.coches[a.id] ? attendue(a) : 0;
  return Number(q);
}

function texteQuantite(trouve, attendu, min) { return `${trouve}/${min ? '≥' : ''}${attendu}`; }

/** Ce que la vérification en cours relève pour un article. */
function articleDuJour(c, a, b) {
  if (estControle(a)) {
    const valeur = (b.valeurs || {})[a.id] ?? '';
    const r = evaluer(a, valeur);
    return { id: a.id, nom: a.nom, controle: a.controle, valeur: String(valeur), libelle: r.libelle, ok: r.ok, ...(a.facultatif ? { facultatif: true } : {}) };
  }
  const att = attendue(a);
  return {
    id: a.id, nom: a.nom, ok: Boolean(b.coches[a.id]), ...(a.facultatif ? { facultatif: true } : {}),
    ...(att !== null ? { attendu: att, quantite: trouvee(a, b) ?? 0, ...(a.quantiteMin ? { min: true } : {}) } : {}),
    ...(suiviPeremption(a) && voitPer() ? { peremption: dateCourante(c, a, b) } : {}),
  };
}
const libelleManquant = (a) => (a.controle ? `${a.nom} (${a.libelle || 'non relevé'})` : a.ok && a.attendu !== undefined ? `${a.nom} (${texteQuantite(a.quantite, a.attendu, a.min)})` : a.nom);

/** Ligne d'un contrôle à la vérification : la valeur à relever à la place de la case et de la quantité. */
function ligneControle(c, a, b) {
  const valeur = (b.valeurs || {})[a.id] ?? '';
  const r = evaluer(a, valeur);
  const etatV = r.vide ? '' : !r.ok ? 'ecart' : r.attention ? 'attention' : 'ok';
  const attente = texteAttente(a);
  let champ;
  if (a.controle === 'oui') {
    champ = `<span class="oui-non" role="group" aria-label="${e(a.nom)}">
      <button type="button" class="bouton petit${valeur === 'oui' ? ' choisi-oui' : ''}" data-act="ctl-choix" data-art="${a.id}" data-valeur="oui" aria-pressed="${valeur === 'oui'}">Oui</button>
      <button type="button" class="bouton petit${valeur === 'non' ? ' choisi-non' : ''}" data-act="ctl-choix" data-art="${a.id}" data-valeur="non" aria-pressed="${valeur === 'non'}">Non</button></span>`;
  } else {
    const num = a.controle !== 'texte';
    champ = `<span class="ctl-valeur"><input class="champ-ctl${num ? '' : ' libre'}" data-act="ctl" data-art="${a.id}" value="${e(valeur)}" ${num ? 'inputmode="decimal"' : ''} placeholder="${num ? '—' : 'Valeur'}" aria-label="${e(a.nom)}">${a.controle === 'niveau' ? '<span class="unite">%</span>' : a.unite ? `<span class="unite">${e(a.unite)}</span>` : ''}</span>`;
  }
  return `<li class="art controle ${etatV === 'ok' ? 'coche' : ''} ${etatV === 'ecart' ? 'ecart' : ''} ${etatV === 'attention' ? 'attention' : ''}" data-ligne="${a.id}">
    <span class="case"><span class="picto-ctl" aria-hidden="true">◎</span>
      <span class="nom">${e(a.nom)}${attente && a.controle !== 'oui' ? ` <span class="attendu">${e(attente)}</span>` : ''}${a.facultatif ? ' <span class="fac">facultatif</span>' : ''}</span></span>
    <span class="saisies">${champ}${etatV === 'ecart' ? `<span class="ctl-txt">${r.invalide ? 'Valeur non reconnue' : 'Hors norme'}</span>` : etatV === 'attention' ? '<span class="ctl-txt">À surveiller</span>' : ''}</span>
  </li>`;
}

function ligneArticle(c, a, b, seuil) {
  if (estControle(a)) return ligneControle(c, a, b);
  if (a.separateur) return `<li class="sep${a.nom ? '' : ' sep-vide'}" ${a.nom ? '' : 'aria-hidden="true"'}>${e(a.nom)}</li>`;
  const att = attendue(a);
  const coche = Boolean(b.coches[a.id]);
  const art = articleDuJour(c, a, b);
  const incomplet = coche && articleIncomplet(art);
  let per = '';
  if (suiviPeremption(a) && voitPer()) {
    const d = dateCourante(c, a, b);
    const p = b.invalides[a.id] ? { niveau: 'invalide', texte: 'Date non reconnue' } : etatPeremption(d, seuil);
    per = `<span class="per ${p.niveau}">
      <input class="champ-date" inputmode="numeric" placeholder="MM/AA" aria-label="Péremption de ${e(a.nom)}" data-act="date" data-art="${a.id}" value="${e(b.invalides[a.id] ? b.dates['_saisie_' + a.id] || '' : afficherDate(d))}">
      <span class="per-txt">${e(p.texte)}</span></span>`;
  }
  const qte = att !== null && att !== 1
    ? `<input class="champ-qte" type="number" min="0" inputmode="numeric" placeholder="${att}" aria-label="Quantité trouvée de ${e(a.nom)}" data-act="qte" data-art="${a.id}" value="${e(b.quantites[a.id] ?? '')}">`
    : '';
  return `<li class="art ${coche ? 'coche' : ''} ${incomplet ? 'ecart' : ''}" data-ligne="${a.id}">
    <label class="case"><input type="checkbox" data-act="coche" data-art="${a.id}" ${coche ? 'checked' : ''}>
      <span class="nom">${e(a.nom)}${att !== null ? ` <span class="attendu">× ${a.quantiteMin ? '≥ ' : ''}${e(a.quantite)}</span>` : ''}${a.facultatif ? ' <span class="fac">facultatif</span>' : ''}</span></label>
    <span class="saisies">${qte}${per}</span>
    ${a.commentaire ? `<span class="commentaire">${e(a.commentaire)}</span>` : ''}
  </li>`;
}

/** Choix de la vue d'un article, si le contenant en a plusieurs. */
function choixVue(a, c) {
  const vues = vuesDe(c);
  if (vues.length < 2) return '';
  return `<select class="ed-vue" data-act="art-vue" data-art="${a.id}" aria-label="Vue de ${e(a.nom)}">
    <option value="" ${a.vue ? '' : 'selected'}>Toutes les vues</option>
    ${vues.map((v) => `<option value="${e(cleVueArticle(v.cle))}" ${a.vue === cleVueArticle(v.cle) ? 'selected' : ''}>${e(v.nom)}</option>`).join('')}
  </select>`;
}

const puce = (act, a, cle, texte, titre) => `<label class="puce" title="${titre}"><input type="checkbox" data-act="${act}" data-art="${a.id}" ${a[cle] ? 'checked' : ''}><span>${texte}</span></label>`;

function ligneEdition(a, c) {
  const poignee = `<button type="button" class="poignee" data-act="art-glisser" data-art="${a.id}" aria-label="Déplacer ${e(a.nom)} (glisser, ou flèches haut/bas)" title="Glisser pour déplacer">⠿</button>`;
  const suppr = `<button type="button" class="mini danger" data-act="art-suppr" data-art="${a.id}" aria-label="Supprimer ${e(a.nom)}">✕</button>`;
  if (a.separateur) {
    return `<li class="edition sep-edition${a.nom ? '' : ' sans-titre'}" data-art-li="${a.id}">${poignee}<input class="ed-nom" data-act="art-nom" data-art="${a.id}" value="${e(a.nom)}" aria-label="Intertitre" placeholder="Séparation (titre facultatif)" enterkeyhint="next">${suppr}${choixVue(a, c) ? `<span class="options">${choixVue(a, c)}</span>` : ''}</li>`;
  }
  if (estControle(a)) {
    const nombre = (cle, lib, ph) => `<label class="ed-param">${lib} <input data-act="art-param" data-cle="${cle}" data-art="${a.id}" value="${e(a[cle] ?? '')}" inputmode="decimal" placeholder="${ph}"></label>`;
    const params = a.controle === 'mesure' ? `<label class="ed-param">Unité <input data-act="art-param" data-cle="unite" data-art="${a.id}" value="${e(a.unite || '')}" placeholder="°C, km…"></label>${nombre('min', 'Rouge sous', '—')}${nombre('vigilance', 'Jaune sous', '—')}${nombre('max', 'Max', '—')}`
      : a.controle === 'niveau' ? `${nombre('seuil', 'Rouge sous', '%')}${nombre('vigilance', 'Jaune sous', '%')}` : '';
    return `<li class="edition edition-controle" data-art-li="${a.id}">${poignee}
      <input class="ed-nom" data-act="art-nom" data-art="${a.id}" value="${e(a.nom)}" aria-label="Contrôle" placeholder="Contrôle" enterkeyhint="next">
      ${suppr}
      <span class="options"><span class="type-ctl">◎ ${e(CONTROLES[a.controle].nom)}</span>${params}${puce('art-fac', a, 'facultatif', 'Facultatif', 'Absence non comptée comme manquant')}${choixVue(a, c)}</span>
    </li>`;
  }
  return `<li class="edition" data-art-li="${a.id}">${poignee}
    <input class="ed-nom" data-act="art-nom" data-art="${a.id}" value="${e(a.nom)}" aria-label="Article" placeholder="Article" list="catalogue-pharma" enterkeyhint="next">
    ${suppr}
    <span class="options"><label class="ed-qte-l"><input class="ed-qte" data-act="art-qte" data-art="${a.id}" value="${e(a.quantite)}" aria-label="Quantité de ${e(a.nom)}" placeholder="Qté" inputmode="numeric" enterkeyhint="next"></label>${puce('art-per', a, 'peremption', 'Péremption', 'Date de péremption à relever')}${puce('art-min', a, 'quantiteMin', '≥ Min.', 'La quantité est un minimum')}${puce('art-fac', a, 'facultatif', 'Facultatif', 'Absence non comptée comme manquant')}${choixVue(a, c)}</span>
  </li>`;
}

function blocSaisieRapide(c) {
  return `<form class="saisie-rapide" data-form="art-rapide" autocomplete="off">
      <div class="ligne-rapide">
        <input name="ligne" data-act="rapide" placeholder="Ajouter : ex. 2 Cathéter 18G" aria-label="Ajouter un article" enterkeyhint="done" autocapitalize="sentences">
        <button class="bouton principal">Ajouter</button>
      </div>
      <ul class="suggestions" id="suggestions" role="listbox" hidden></ul>
      <div class="actions ajout-sep">
        <button type="button" class="bouton petit" data-act="art-sep" data-titre="1">＋ Intertitre</button>
        <button type="button" class="bouton petit" data-act="art-sep">＋ Séparation</button>
        <details class="menu-controles"><summary class="bouton petit">＋ Contrôle</summary>
          <div class="liste-controles">${MODELES_CONTROLE.map((m, i) => `<button type="button" class="bouton petit" data-act="ctl-ajout" data-modele="${i}">${e(m.libelle)}</button>`).join('')}</div>
        </details>
      </div>
      <div class="options-rapide"><label class="puce"><input type="checkbox" data-act="rapide-per" ${perRapide ? 'checked' : ''}><span>Péremption par défaut</span></label>
      ${c && vuesDe(c).length > 1 ? `<label class="puce"><input type="checkbox" data-act="rapide-vue" ${rattacherVue ? 'checked' : ''}><span>Rattacher à « ${e(vueCourante(c).nom)} »</span></label>` : ''}</div>
    </form>
    <details class="aide-saisie"><summary>Astuces de saisie</summary>
      <ul>
        <li>Tapez le début des mots : « cath 18 » propose les produits de la dotation pharmacie. Un produit de la dotation est suivi en péremption.</li>
        <li>Quantité devant ou derrière : « 2 Garrot », « Garrot x2 ». Minimum : « ≥10 Compresses » ou « 10+ Compresses ».</li>
        <li>« Ciseaux (fac) » : facultatif. « Lampe * » : avec péremption.</li>
        <li>« # Cathéters » ou « Cathéters : » : intertitre. « --- » : simple séparation, sans titre.</li>
        <li>Glissez la poignée ⠿ pour changer l'ordre.</li>
      </ul>
    </details>
    <details class="coller-liste"><summary>Coller une liste (une ligne par article)</summary>
      <form data-form="art-liste">
        <textarea name="liste" rows="6" placeholder="# Cathéters&#10;2 Cathéter 14G&#10;2 Cathéter 18G&#10;# Solutés&#10;NaCl 0,9 % 250 mL x2"></textarea>
        <button class="bouton">Ajouter la liste</button>
      </form>
    </details>`;
}

function produitsCatalogue() { return produitsDe(lignesPharmacie()); }

/** Ajoute les articles lus à la fin du contenant ; rend le nombre d'articles (hors intertitres) ajoutés. */
function ajouterArticles(c, lus) {
  const produits = produitsCatalogue();
  const nouveaux = lus.map((x) => completerArticle(x, { produits, peremption: perRapide }))
    .map((x) => (x.separateur ? { id: nouvelId(), nom: x.nom, separateur: true } : { id: nouvelId(), ...x }))
    .map((x) => (vuesDe(c).length > 1 && rattacherVue ? { ...x, vue: cleVueArticle(vueCourante(c).cle) } : x));
  if (!nouveaux.length) return 0;
  c.articles.push(...nouveaux);
  enregistrer(c);
  return nouveaux.filter((x) => !x.separateur).length;
}

function majSuggestions(champ) {
  const ul = document.getElementById('suggestions');
  if (!ul) return;
  const noms = chercher(catalogue(lignesPharmacie()), champ.value);
  ul.innerHTML = noms.map((n) => `<li role="option"><button type="button" data-act="suggestion" data-nom="${e(n)}">${e(n)}</button></li>`).join('');
  ul.hidden = !noms.length;
}

function choisirSuggestion(nom) {
  const champ = zone.querySelector('[data-act="rapide"]');
  if (!champ) return;
  const lu = lireLigne(champ.value);
  const avant = lu && !lu.separateur && lu.quantite ? `${lu.quantiteMin ? '≥' : ''}${lu.quantite} ` : '';
  champ.value = `${avant}${nom}`;
  majSuggestions(champ);
  const ul = document.getElementById('suggestions'); if (ul) ul.hidden = true;
  champ.focus();
}

function outilsContenant(c) {
  const parentsPossibles = Object.values(structure.contenants)
    .filter((x) => !x.supprime && !arbre.creeraitCycle(c.id, x.id) && x.id !== c.parent)
    .map((x) => ({ id: x.id, nom: arbre.cheminNoms(x.id) }))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const freres = arbre.enfants(c.parent);
  const i = freres.findIndex((x) => x.id === c.id);
  const estVecteur = !c.parent && !c.modele;
  return `<section class="panneau gestion">
    <h2>Modifier ce contenant</h2>
    <label>Nom <input data-act="c-nom" value="${e(c.nom)}"></label>
    ${estVecteur ? `<label>Nature <select data-act="c-lieu"><option value="" ${c.lieu ? '' : 'selected'}>Véhicule</option><option value="1" ${c.lieu ? 'selected' : ''}>Pharmacie, réserve, local</option></select></label>` : ''}
    ${estVecteur ? `<label>Centre <select data-act="c-centre">${Object.values(structure.centres).map((x) => `<option value="${x.id}" ${x.id === c.centre ? 'selected' : ''}>${e(x.nom)}</option>`).join('')}</select></label>`
    : c.modele ? `<label class="option-ligne"><input type="checkbox" data-act="c-scel" ${c.scellable ? 'checked' : ''}> Scellable : chaque exemplaire est fermé par un scellé une fois vérifié</label>
      <p class="aide">Le réglage part dans les exemplaires quand on répercute le type.</p>` : `<label>Type <select data-act="c-cat">
      <option value="" ${!c.categorie ? 'selected' : ''}>Poche, compartiment</option>
      <option value="immobile" ${c.categorie === 'immobile' ? 'selected' : ''}>Fixe (coffre, tiroir, placard)</option>
      <option value="mobile" ${c.categorie === 'mobile' ? 'selected' : ''}>Mobile (sac, ampoulier)</option></select></label>
    <label class="option-ligne"><input type="checkbox" data-act="c-scel" ${c.scellable ? 'checked' : ''}> Scellable : fermé par un scellé une fois vérifié</label>
    <label>Déplacer dans <select data-act="c-parent"><option value="">— garder ici —</option>${parentsPossibles.map((x) => `<option value="${x.id}">${e(x.nom)}</option>`).join('')}</select></label>`}
    <div class="actions">
      <button type="button" class="bouton" data-act="c-monter" ${i <= 0 ? 'disabled' : ''}>Monter</button>
      <button type="button" class="bouton" data-act="c-descendre" ${i < 0 || i >= freres.length - 1 ? 'disabled' : ''}>Descendre</button>
      <button type="button" class="bouton danger" data-act="c-suppr">${confirmer === `suppr-${c.id}` ? 'Confirmer la suppression' : 'Supprimer'}</button>
    </div>
    <form class="ajout" data-form="ajout-enfant"><label>Ajouter un sous-contenant <input name="nom" placeholder="ex. Poche perfusion" required></label><button class="bouton">Ajouter</button></form>
    ${typesPossibles(c).length ? `<form class="ajout" data-form="ajout-exemplaire">
      <label>Ranger ici un exemplaire d'un type <select name="type">${typesPossibles(c).map((x) => `<option value="${x.id}">${e(x.nom)}</option>`).join('')}</select></label>
      <label>Nom <input name="nom" placeholder="ex. Sac adulte (le numéro est ajouté seul)" required></label><button class="bouton">Ajouter</button></form>` : ''}
    ${estExemplaireNumerote(structure.contenants, c) ? `<label>Numéro <input data-act="c-numero" type="number" min="1" inputmode="numeric" value="${e(c.numero || '')}"></label>
      <p class="aide">Le numéro identifie ce ${e(arbre.contenant(c.source).nom)} : déplacé dans un autre véhicule, il garde ses péremptions et son historique.</p>` : ''}
    ${blocRangerExistant(c)}
    ${blocExemplaireGestion(c)}
  </section>
  ${outilsPhoto(c)}`;
}

/** Ranger ici un exemplaire numéroté qui est ailleurs (ex. le sac n° 3 passe de la réserve à la VLM 1). */
function blocRangerExistant(c) {
  if (arbre.dansUnModele(c.id)) return '';
  const t = structure.contenants;
  const possibles = Object.values(t)
    .filter((x) => estExemplaireNumerote(t, x) && x.parent !== c.id && x.id !== c.id && !arbre.creeraitCycle(x.id, c.id))
    .sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || (a.numero || 0) - (b.numero || 0));
  if (!possibles.length) return '';
  return `<form class="ajout" data-form="ranger-existant">
    <label>Ranger ici un contenant existant <select name="id">${possibles.map((x) => `<option value="${x.id}">${e(x.nom)}${e(texteNumero(x))} (${e(x.parent ? arbre.cheminNoms(x.parent) : 'nulle part')})</option>`).join('')}</select></label>
    <button class="bouton">Ranger ici</button></form>`;
}

// ---------- Photos et gommettes ----------

/** Badge de péremption d'une gommette : le plus grave seulement (comme MySMUR). */
function badgePer(b) {
  if (!b) return '';
  const [classe, texte, titre] = b.perimes ? ['perime', '!', pluriel(b.perimes, 'article périmé', 'articles périmés')]
    : b.proches ? ['proche', '!', pluriel(b.proches, 'date proche', 'dates proches')]
      : b.sansDate ? ['sans-date', '?', pluriel(b.sansDate, 'date à saisir', 'dates à saisir')] : [];
  return classe ? `<span class="gom-per ${classe}" title="${titre}" aria-label="${titre}">${texte}</span>` : '';
}

/** Vue affichée : celle choisie (flèche, onglet), sinon la première qui a une photo. */
function vueCourante(c) {
  const vues = vuesDe(c);
  if (vueActive.has(c.id)) { const v = vues.find((x) => x.cle === vueActive.get(c.id)); if (v) return v; }
  return vues.find((v) => v.photo) || vues[0];
}

/** Vignette d'un contenant (menu, cartes) : la sienne, sinon la photo de sa première vue. */
const vignetteDe = (c) => c.vignette || vuesDe(c).map((v) => v.photo).find(Boolean) || '';

/** Cadenas à la place du texte de la gommette : contenant validé par son scellé intact (comme MySMUR). */
const CADENAS = '<span class="gom-cadenas" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5Zm-3 8V7a3 3 0 0 1 6 0v3H9Z"/></svg></span>';

function blocPhoto(c, cx) {
  const vues = vuesDe(c);
  const vc = vueCourante(c);
  if (!vues.some((v) => v.photo) && !gestion) return '';
  const points = vc.points.filter((p) => arbre.contenant(p.cible));
  const fleches = vc.fleches.filter((f) => gestion || vues.some((v) => v.cle === f.vers));
  const onglets = gestion ? `<div class="onglets-vues" role="tablist" aria-label="Vues">
    ${vues.map((v) => `<button type="button" role="tab" class="onglet-vue" data-act="vue-choix" data-vue="${e(v.cle)}" aria-selected="${v.cle === vc.cle}">${e(v.nom)}${v.photo ? '' : ' (sans photo)'}</button>`).join('')}
    <button type="button" class="onglet-vue ajout-vue" data-act="vue-ajout">＋ Vue</button></div>` : '';
  if (!vc.photo) return `${onglets}<p class="aide">${gestion ? 'Pas encore de photo sur cette vue : ajoutez-en une ci-dessous.' : ''}</p>`;
  return `${onglets}<figure class="photo${gestion ? ' edition' : ''}" id="photo">
    <img data-photo="${e(vc.photo)}" alt="Photo : ${e(c.nom)}${vues.length > 1 ? `, ${e(vc.nom)}` : ''}">
    ${points.map((p) => {
    const cible = arbre.contenant(p.cible);
    const b = arbre.dansUnModele(cible.id) ? null : bilan(arbre, cible.id, cx);
    return `<a class="gommette ${b ? b.classe : 'type'}${gestion && aPoser === `g:${p.cible}` ? ' choisie' : ''}" href="#inv=${p.cible}" data-gommette="${p.cible}"
      style="left:${(p.x * 100).toFixed(2)}%;top:${(p.y * 100).toFixed(2)}%" title="${e(cible.nom)}${e(texteNumero(cible))}${b && sousScelle(arbre, cible, cx) ? ' (scellé, non ouvert)' : ''}" aria-label="${e(cible.nom)}${e(texteNumero(cible))}${b && sousScelle(arbre, cible, cx) ? ', scellé' : ''}">${b && sousScelle(arbre, cible, cx) ? CADENAS : e(p.texte || '')}${voitPer() ? badgePer(b) : ''}</a>`;
  }).join('')}
    ${fleches.map((f) => {
    const dest = vues.find((v) => v.cle === f.vers);
    return `<button type="button" class="fleche${gestion && aPoser === `f:${f.vers}` ? ' choisie' : ''}${dest ? '' : ' orpheline'}" data-fleche="${e(f.vers)}"
      style="left:${(f.x * 100).toFixed(2)}%;top:${(f.y * 100).toFixed(2)}%;--a:${f.angle || 0}deg"
      aria-label="${dest ? `Aller à la vue « ${e(dest.nom)} »` : 'Flèche sans vue de destination'}" title="${dest ? e(dest.nom) : 'Vue supprimée'}"><span aria-hidden="true">➜</span></button>`;
  }).join('')}
  </figure>
  ${(points.length || fleches.length) && !gestion ? `<p class="aide">${[points.length ? 'Touchez une gommette pour ouvrir ce qu\'elle désigne' : '', fleches.length ? 'une flèche pour changer de vue' : ''].filter(Boolean).join(', ').replace(/^./, (x) => x.toUpperCase())}.</p>` : ''}`;
}

/** Les 8 directions d'une flèche, dans l'ordre de la rose (angle CSS : 0 = droite, 90 = bas). */
const DIRECTIONS = [
  [225, '↖', 'en haut à gauche'], [270, '↑', 'en haut'], [315, '↗', 'en haut à droite'],
  [180, '←', 'à gauche'], null, [0, '→', 'à droite'],
  [135, '↙', 'en bas à gauche'], [90, '↓', 'en bas'], [45, '↘', 'en bas à droite'],
];

/** Rose des directions : un appui oriente la flèche choisie (demande de Louis). */
function choixDirection(angle, posee) {
  return `<fieldset class="directions"><legend>Direction de la flèche${posee ? '' : ' (avant de la poser)'}</legend>
    <div class="rose">${DIRECTIONS.map((d) => (d
    ? `<button type="button" class="direction" data-act="fleche-angle" data-angle="${d[0]}" aria-pressed="${d[0] === angle}" aria-label="Flèche vers ${d[2]}" title="Vers ${d[2]}">${d[1]}</button>`
    : '<span class="rose-centre" aria-hidden="true">✛</span>')).join('')}</div></fieldset>`;
}

function outilsPhoto(c) {
  const enfants = arbre.enfants(c.id);
  const vues = vuesDe(c);
  const vc = vueCourante(c);
  const autres = vues.filter((v) => v.cle !== vc.cle);
  const choix = [...enfants.map((x) => `g:${x.id}`), ...autres.map((v) => `f:${v.cle}`)];
  if (vc.photo && choix.length && !choix.includes(aPoser)) {
    aPoser = (enfants.find((x) => !vc.points.some((p) => p.cible === x.id)) ? `g:${enfants.find((x) => !vc.points.some((p) => p.cible === x.id)).id}` : choix[0]);
  }
  const point = aPoser.startsWith('g:') ? vc.points.find((p) => p.cible === aPoser.slice(2)) : null;
  const fleche = aPoser.startsWith('f:') ? vc.fleches.find((f) => f.vers === aPoser.slice(2)) : null;
  const pose = (ok) => (ok ? ' (posée)' : '');
  return `<section class="panneau gestion">
    <h2>Photo${vues.length > 1 ? ` · ${e(vc.nom)}` : ''}</h2>
    ${avecBibliotheque() ? '' : `<p class="aide">Bibliothèque « Photos » : ${avecServeur() ? 'réservée aux administrateurs.' : 'disponible seulement quand l\'appli est reliée au serveur (adresse Apps Script, ou URL_API renseignée pour GitHub Pages).'}</p>`}
    ${vues.length > 1 ? `<label>Nom de la vue <input data-act="vue-nom" maxlength="40" value="${e(vc.nom)}" placeholder="ex. Côté gauche, tiroir ouvert"></label>` : ''}
    <div class="actions">
      <label class="bouton">${vc.photo ? 'Changer la photo' : 'Prendre une photo'}<input type="file" accept="image/*" capture="environment" data-act="photo" hidden></label>
      <button type="button" class="bouton" data-act="biblio-photo" ${avecBibliotheque() ? '' : 'disabled'}>Choisir dans la bibliothèque</button>
      ${vc.photo ? `<button type="button" class="bouton danger" data-act="photo-suppr">${confirmer === `photo-${c.id}` ? 'Confirmer : retirer la photo' : 'Retirer la photo'}</button>` : ''}
      ${vc.cle ? `<button type="button" class="bouton danger" data-act="vue-suppr">${confirmer === `vue-${c.id}` ? 'Confirmer : supprimer la vue' : 'Supprimer cette vue'}</button>` : ''}
    </div>
    ${vc.photo && choix.length ? `<label>À poser sur la photo <select data-act="pose-choix">
      ${enfants.length ? `<optgroup label="Gommettes">${enfants.map((x) => `<option value="g:${x.id}" ${aPoser === `g:${x.id}` ? 'selected' : ''}>${e(x.nom)}${pose(vc.points.some((p) => p.cible === x.id))}</option>`).join('')}</optgroup>` : ''}
      ${autres.length ? `<optgroup label="Flèches vers une autre vue">${autres.map((v) => `<option value="f:${e(v.cle)}" ${aPoser === `f:${v.cle}` ? 'selected' : ''}>➜ ${e(v.nom)}${pose(vc.fleches.some((f) => f.vers === v.cle))}</option>`).join('')}</optgroup>` : ''}
    </select></label>
      <p class="aide">Touchez la photo pour poser ou déplacer ${aPoser.startsWith('f:') ? 'la flèche' : 'la gommette'} choisie.${vues.length < 2 ? ' Ajoutez une vue (« ＋ Vue ») pour un autre angle ou un tiroir ouvert, puis reliez les vues par des flèches.' : ''}</p>
      ${point ? `<div class="ajout"><label>Texte sur la gommette (4 caractères) <input data-act="gom-texte" maxlength="4" value="${e(point.texte || '')}"></label>
        <button type="button" class="bouton danger" data-act="gom-suppr">Retirer la gommette</button></div>` : ''}
      ${aPoser.startsWith('f:') ? choixDirection(fleche ? fleche.angle || 0 : angleAPoser, Boolean(fleche)) : ''}
      ${fleche ? '<div class="actions"><button type="button" class="bouton danger" data-act="fleche-suppr">Retirer la flèche</button></div>' : ''}`
    : vc.photo ? '<p class="aide">Ajoutez des sous-contenants ou une autre vue pour poser des gommettes ou des flèches sur la photo.</p>' : ''}
  </section>
  ${!c.parent ? `<section class="panneau gestion">
    <h2>Vignette</h2>
    <p class="aide">Petite image du ${c.lieu ? 'lieu' : 'véhicule'} dans le menu et à l'accueil.${c.vignette ? '' : ' Sans vignette, la photo de la première vue est utilisée.'}</p>
    ${c.vignette ? `<img class="vignette-apercu" data-photo="${e(c.vignette)}" alt="">` : ''}
    <div class="actions">
      <label class="bouton">${c.vignette ? 'Changer la vignette' : 'Ajouter une vignette'}<input type="file" accept="image/*" data-act="vignette" hidden></label>
      <button type="button" class="bouton" data-act="biblio-vignette" ${avecBibliotheque() ? '' : 'disabled'}>Bibliothèque</button>
      ${c.vignette ? '<button type="button" class="bouton danger" data-act="vignette-suppr">Retirer la vignette</button>' : ''}
    </div>
  </section>` : ''}`;
}

/** Remplit les images après le rendu (IndexedDB est asynchrone). */
/** Une photo vient d'arriver sur l'appareil : on la met en place là où elle est affichée. */
function afficherPhoto(id) {
  const v = Photos.enMemoire(id);
  if (!v) return;
  document.querySelectorAll('#zone img[data-photo], #menu img[data-photo]').forEach((img) => {
    if (img.dataset.photo === id) { img.src = v; img.classList.remove('attente', 'absente'); }
  });
}

function afficherPhotos() {
  document.querySelectorAll('#zone img[data-photo], #menu img[data-photo]').forEach((img) => {
    const id = img.dataset.photo;
    const v = Photos.enMemoire(id);
    if (v) { img.src = v; return; }
    img.classList.add('attente');
    // Gardée sur l'appareil, sinon téléchargée tout de suite (et gardée) : on n'attend pas le préchargement complet.
    obtenirPhoto(id).then((d) => { if (d) { img.src = d; img.classList.remove('attente', 'absente'); } else img.classList.add('absente'); });
  });
}

/** Bibliothèque de photos (dossier Drive « Photos ») : avec le serveur, pour les administrateurs. */
const avecBibliotheque = () => avecServeur() && Boolean(session && session.moi.admin);

/**
 * `ou` : 'vue' (photo de la vue affichée) ou 'vignette'. `source` : fichier pris ou choisi sur l'appareil,
 * ou 'bibliotheque'. La photo passe toujours par l'écran de recadrage et de redressement (Louis, 2026-12-20).
 */
async function prendrePhoto(c, source, ou = 'vue') {
  if (!source) return;
  try {
    const reglages = ou === 'vignette' ? { cote: 480, qualite: 0.72, titre: 'Recadrer la vignette' } : { cote: 1280, qualite: 0.72 };
    const cle = vueCourante(c).cle;
    const donnees = source === 'bibliotheque' ? await choisirDansBibliotheque(reglages) : await recadrerPhoto(source, reglages);
    if (!donnees) return; // annulé
    c = structure.contenants[c.id] || c; // une synchronisation a pu remplacer la structure pendant le recadrage
    const id = `local-${nouvelId()}${nouvelId()}`;
    await Photos.ecrire(id, donnees);
    if (ou === 'vignette') c.vignette = id; else majVue(c, cle, { photo: id });
    enregistrer(c);
    avis = { texte: avecServeur() ? 'Photo enregistrée. Elle sera envoyée avec la prochaine synchronisation.' : 'Photo enregistrée sur cet appareil.', type: 'ok' };
  } catch (err) { avis = { texte: `Photo impossible : ${err.message}`, type: 'erreur' }; }
  rendre({ garder: true });
}

/**
 * Hors gestion : une flèche change de vue. En gestion : toucher une gommette ou une flèche la choisit,
 * toucher la photo pose (ou déplace) ce qui est choisi.
 */
function clicPhoto(ev) {
  const c = contenantCourant();
  const fig = ev.target.closest('figure.photo');
  if (!c || !fig) return false;
  const fl = ev.target.closest('[data-fleche]');
  if (!gestion) {
    if (!fl) return false;
    vueActive.set(c.id, fl.dataset.fleche); rendre({ garder: true }); return true;
  }
  ev.preventDefault();
  const g = ev.target.closest('[data-gommette]');
  if (g) { aPoser = `g:${g.dataset.gommette}`; rendre({ garder: true }); return true; }
  if (fl) { aPoser = `f:${fl.dataset.fleche}`; rendre({ garder: true }); return true; }
  const vc = vueCourante(c);
  const r = fig.querySelector('img').getBoundingClientRect();
  const x = (ev.clientX - r.left) / r.width; const y = (ev.clientY - r.top) / r.height;
  if (x < 0 || x > 1 || y < 0 || y > 1) return true;
  if (aPoser.startsWith('g:') && arbre.contenant(aPoser.slice(2))) {
    const cible = aPoser.slice(2);
    const ancien = vc.points.find((p) => p.cible === cible);
    majVue(c, vc.cle, { points: [...vc.points.filter((p) => p.cible !== cible), { cible, x, y, ...(ancien && ancien.texte ? { texte: ancien.texte } : {}) }] });
  } else if (aPoser.startsWith('f:') && vuesDe(c).some((v) => v.cle === aPoser.slice(2) && v.cle !== vc.cle)) {
    const vers = aPoser.slice(2);
    const ancien = vc.fleches.find((f) => f.vers === vers);
    const angle = ancien ? ancien.angle || 0 : angleAPoser;
    majVue(c, vc.cle, { fleches: [...vc.fleches.filter((f) => f.vers !== vers), { vers, x, y, ...(angle ? { angle } : {}) }] });
  } else return true;
  enregistrer(c);
  return true;
}

// ---------- Contenants mobiles ----------

/** Contenants mobiles qui ne sont pas eux-mêmes dans un autre mobile (l'ampoulier rangé dans le sac suit le sac). */
const mobilesHauts = (centre) => arbre.mobiles(centre).filter((m) => !arbre.chemin(m.id).slice(0, -1).some((x) => x.categorie === 'mobile'));

function ecranMobiles() {
  const centre = centreCourant();
  const cx = ctx();
  const mobiles = mobilesHauts(centre.id);
  const parRacine = new Map();
  mobiles.forEach((m) => { const r = arbre.chemin(m.id)[0]; if (!parRacine.has(r.id)) parRacine.set(r.id, { r, liste: [] }); parRacine.get(r.id).liste.push(m); });
  return `${blocAvis()}<nav class="fil"><a href="#">Accueil</a></nav>
    <div class="titre-ecran"><h1>Contenants mobiles</h1></div>
    <p class="aide">Sacs, ampouliers et sacoches de ${e(centre.nom)}, où qu'ils soient rangés. Un contenant mobile se déplace avec « Modifier › Déplacer dans ».</p>
    ${[...parRacine.values()].map(({ r, liste }) => `<h2 class="titre-section">${e(r.nom)}</h2>
      <div class="grille">${liste.map((m) => carte(m, cx).replace('<span class="carte-etat">', `<span class="carte-ou">${e(arbre.cheminNoms(m.parent))}</span><span class="carte-etat">`)).join('')}</div>`).join('')
    || '<p class="aide">Aucun contenant mobile. Dans « Modifier », choisissez le type « Mobile » pour un sac ou un ampoulier.</p>'}`;
}

// ---------- Inventaires types ----------

/** Types qu'on peut ranger dans `c` (pas un type qui contient déjà `c` : ce serait une boucle). */
function typesPossibles(c) {
  const dejaAuDessus = new Set(arbre.chemin(c.id).map((x) => x.id));
  return arbre.types().filter((x) => !dejaAuDessus.has(x.id));
}

function blocType(c) {
  const t = structure.contenants;
  const racine = !c.parent;
  if (!racine) return '<p class="bandeau type">Partie d\'un inventaire type : elle ne se vérifie pas. Les changements faits ici partent dans les exemplaires quand on répercute le type.</p>';
  const ex = exemplairesReels(t, c.id);
  const retard = ex.filter((x) => enRetard(t, x));
  return `<section class="bandeau type">
    <p><strong>Inventaire type</strong> (tronc commun) : il ne se vérifie pas. Ses exemplaires en sont des copies, chacune avec ses éventuelles adaptations locales.</p>
    ${ex.length ? `<ul class="exemplaires">${ex.map((x) => {
    const adapte = arbre.descendants(x.id).some((d) => personnalisations(t, d).length);
    return `<li><a href="#inv=${x.id}">${e(arbre.cheminNoms(x.id))}</a>${enRetard(t, x) ? ' <span class="badge orange">à mettre à jour</span>' : ''}${adapte ? ' <span class="badge gris">adapté localement</span>' : ''}</li>`;
  }).join('')}</ul>` : '<p class="aide">Aucun exemplaire pour l\'instant. Ouvrez un vecteur, appuyez sur « Modifier », puis « Ranger ici un exemplaire d\'un type ».</p>'}
    ${ex.length ? `<button type="button" class="bouton ${retard.length ? 'principal' : ''}" data-act="repercuter">Répercuter sur ${pluriel(ex.length, 'exemplaire')}${retard.length ? ` (${retard.length} à mettre à jour)` : ''}</button>
      <p class="aide">Les évolutions du type sont recopiées. Ce qui a été adapté localement dans un exemplaire est conservé.</p>` : ''}
  </section>`;
}

function blocExemplaire(c) {
  const t = structure.contenants;
  const racineEx = racineExemplaire(t, c.id);
  if (!racineEx) return '';
  const pers = personnalisations(t, c);
  const type = arbre.contenant(racineEx.source);
  if (racineEx.id !== c.id && !pers.length) return '';
  return `<p class="bandeau exemplaire">${racineEx.id === c.id ? `Exemplaire de <a href="#inv=${type.id}">${e(type.nom)}</a>.` : ''}
    ${pers.length ? ` Adapté ici : ${pers.map((k) => LIBELLES[k]).join(', ')}.` : ''}
    ${racineEx.id === c.id && enRetard(t, c) ? ' <strong>Le type a changé depuis : à mettre à jour.</strong>' : ''}</p>`;
}

function blocExemplaireGestion(c) {
  const t = structure.contenants;
  if (!c.source || !racineExemplaire(t, c.id)) return '';
  const adapte = arbre.descendants(c.id).some((d) => personnalisations(t, d).length);
  return `<div class="actions">
    ${racineExemplaire(t, c.id).id === c.id ? '<button type="button" class="bouton" data-act="maj-exemplaire">Mettre à jour depuis le type</button>' : ''}
    ${adapte ? `<button type="button" class="bouton danger" data-act="revenir-type">${confirmer === `revenir-${c.id}` ? 'Confirmer : effacer les adaptations' : 'Revenir au type'}</button>` : ''}
  </div>`;
}

/** Applique une opération sur la table des contenants et enregistre ceux qui ont changé. */
function appliquer(operation) {
  const t = structure.contenants;
  const avant = Object.fromEntries(Object.entries(t).map(([id, c]) => [id, canonique(c)]));
  const resultat = operation(t);
  Object.values(t).forEach((c) => { if (avant[c.id] !== canonique(c)) enregistrer(c, false); });
  reconstruire();
  return resultat;
}

function ecranTypes() {
  const types = arbre.types();
  return `${blocAvis()}<nav class="fil"><a href="#">Accueil</a></nav>
    <div class="titre-ecran"><h1>Inventaires types</h1></div>
    <p class="aide">Le tronc commun des sacs et ampouliers, commun à tous les centres. Chaque sac réel en est un exemplaire, qui peut avoir des adaptations locales.</p>
    <div class="grille">${types.map((x) => carteType(x)).join('') || '<p class="aide">Aucun type. Appuyez sur « Modifier » pour en créer un.</p>'}</div>
    ${gestion ? '<form class="panneau ajout" data-form="ajout-type"><label>Nouvel inventaire type <input name="nom" placeholder="ex. Sac ISP (type)" required></label><button class="bouton">Créer</button></form>' : ''}`;
}

function ecranInventaire(id) {
  const c = arbre.contenant(id);
  if (!c) return `<p class="avis erreur">Ce contenant n'existe pas ou a été supprimé.</p><a class="bouton" href="#">Retour à l'accueil</a>`;
  if (c.centre && c.centre !== prefs.centre && structure.centres[c.centre]) { prefs.centre = c.centre; sauver.prefs(prefs); }
  const cx = ctx(c.id);
  const b = bilan(arbre, c.id, cx);
  const chemin = arbre.chemin(c.id);
  const estType = arbre.dansUnModele(c.id);
  const fil = `<nav class="fil" aria-label="Chemin"><a href="#">Accueil</a>${estType ? ' › <a href="#types">Types</a>' : ''}${chemin.slice(0, -1).map((x) => ` › <a href="#inv=${x.id}">${e(x.nom)}</a>`).join('')}</nav>`;
  const enfants = arbre.enfants(c.id);
  // Hors mode Modifier, un sous-contenant placé par une gommette sur une photo (d'une des vues) ne se répète pas en dessous.
  const surPhoto = new Set(vuesDe(c).filter((x) => x.photo).flatMap((x) => x.points.map((p) => p.cible)));
  const grille = gestion ? enfants : enfants.filter((x) => !surPhoto.has(x.id));
  const articles = aCocher(c);
  const br = brouillon(c);
  const v = verifEnCours(etat.verifs[c.id], jour(), cx.periodicite);
  const nbPer = articles.filter(suiviPeremption).length;

  let liste = '';
  if (gestion) {
    liste = `<section class="panneau">
      <h2>Liste du contenant</h2>
      ${c.articles.length ? '' : '<p class="aide">Liste vide : tapez les articles un par un ci-dessous (Entrée pour ajouter), ou collez une liste.</p>'}
      ${vuesDe(c).length > 1 ? `<p class="aide">${toutesLesVues ? 'Articles de toutes les vues.' : `Articles de la vue « ${e(vueCourante(c).nom)} » et de toutes les vues.`}
        <button type="button" class="lien-bouton" data-act="toutes-vues">${toutesLesVues ? 'Seulement la vue active' : 'Voir toutes les vues'}</button></p>` : ''}
      <ul class="liste liste-edition">${(toutesLesVues ? c.articles : articlesDeVue(c, vueCourante(c).cle, { tousIntertitres: true })).map((a) => ligneEdition(a, c)).join('')}</ul>
      <datalist id="catalogue-pharma">${catalogue(lignesPharmacie()).map((n) => `<option value="${e(n)}">`).join('')}</datalist>
      ${blocSaisieRapide(c)}
    </section>`;
  } else if (estType && articles.length) {
    liste = `<section class="panneau"><h2>Liste du type</h2><ul class="liste">${c.articles.map((a) => (a.separateur ? `<li class="sep${a.nom ? '' : ' sep-vide'}">${e(a.nom)}</li>`
      : estControle(a) ? `<li class="art"><span class="nom">◎ ${e(a.nom)} <span class="attendu">${e(texteAttente(a))}</span> <span class="fac">contrôle</span></span></li>`
      : `<li class="art"><span class="nom">${e(a.nom)} <span class="attendu">× ${a.quantiteMin ? '≥ ' : ''}${e(a.quantite)}</span>${a.peremption ? ' <span class="fac">péremption</span>' : ''}${a.facultatif ? ' <span class="fac">facultatif</span>' : ''}</span></li>`)).join('')}</ul></section>`;
  } else if (articles.length) {
    const vc = vueCourante(c);
    const lignes = articlesDeVue(c, vc.cle);
    const ici = lignes.filter((a) => !a.separateur);
    const faits = ici.filter((a) => br.coches[a.id]).length;
    const multi = vuesDe(c).length > 1;
    const autres = multi ? vuesDe(c).filter((x) => x.cle !== vc.cle).map((x) => ({ x, reste: articlesDeVue(c, x.cle).filter((a) => !a.separateur && !br.coches[a.id] && !ici.includes(a)).length })).filter((y) => y.reste) : [];
    liste = `<section class="panneau verification">
      <div class="entete-liste"><h2>À vérifier ici${multi ? ` <span class="vue-liste">· ${e(vc.nom)}</span>` : ''}</h2><span class="compteur" id="compteur">${faits}/${ici.length}</span></div>
      ${ici.some((a) => !estControle(a)) ? `<button type="button" class="bouton petit" data-act="tout-cocher" id="tout-cocher">${ici.filter((a) => !estControle(a)).every((a) => br.coches[a.id]) ? 'Tout décocher' : 'Tout cocher'}</button>` : ''}
      ${autres.length ? `<p class="aide autres-vues">Reste à vérifier : ${autres.map((y) => `<button type="button" class="lien-bouton" data-act="vue-choix" data-vue="${e(y.x.cle)}">${e(y.x.nom)} (${y.reste})</button>`).join(' ')}</p>` : ''}
      ${v ? `<p class="deja">Vérifié ${cx.periodicite === 1 ? 'aujourd\'hui' : `le ${new Date(v.date).toLocaleDateString('fr-FR')}`} à ${heure(v.date)} par ${e(v.agent)}${v.manquants.length ? ` · ${pluriel(v.manquants.length, 'manquant')}` : ''}. Vous pouvez refaire la vérification.</p>` : ''}
      ${nbPer && voitPer() ? '<p class="aide">Dates : tapez « 0327 » pour 03/2027 (valable jusqu\'à la fin du mois) ou « 150327 » pour le 15/03/2027.</p>' : ''}
      <ul class="liste">${lignes.map((a) => ligneArticle(c, a, br, cx.seuil)).join('')}</ul>
      <label class="remarque">Remarque <textarea data-act="remarque" rows="2" placeholder="Facultatif">${e(br.remarque)}</textarea></label>
      <button type="button" class="bouton principal large" data-act="valider">${confirmer === `valider-${c.id}` ? 'Valider quand même' : `Valider « ${e(c.nom)} »`}</button>
    </section>`;
  }

  return `${fil}${blocAvis()}
    <div class="titre-ecran"><h1>${e(c.nom) || 'Sans nom'}${etiquetteNumero(c)}</h1>${c.categorie && c.categorie !== 'primaire' ? `<span class="cat">${e(CATEGORIES[c.categorie].nom)}</span>` : ''}</div>
    ${b.total ? `<div class="resume ${b.classe}"><span>${texteEtat(b)}</span>${enfants.length ? `<span class="barre"><span style="width:${Math.round((100 * b.faits) / b.total)}%"></span></span>` : ''}${badges(b)}
      ${b.listeManquants.length ? `<details><summary>Voir les manquants</summary><ul>${b.listeManquants.map((m) => `<li>${e(m.nom)} <a href="#inv=${m.ou}">${e(arbre.cheminNoms(m.ou))}</a></li>`).join('')}</ul></details>` : ''}
      ${b.remarques.length ? `<details><summary>${pluriel(b.remarques.length, 'remarque')}</summary><ul>${b.remarques.map((r) => `<li>« ${e(r.texte)} » (${e(r.agent)}, <a href="#inv=${r.ou}">${e(arbre.cheminNoms(r.ou))}</a>)</li>`).join('')}</ul></details>` : ''}
    </div>` : ''}
    ${estType ? blocType(c) : blocExemplaire(c)}
    ${!estType && !gestion && c.scellable && b.total && !b.complet && !ouverts.has(c.id) ? blocQuestionScelle(c) : ''}
    ${blocPhoto(c, cx)}
    ${gestion ? liste : ''}
    ${gestion ? outilsContenant(c) : ''}
    ${grille.length ? `<div class="grille">${grille.map((x) => carte(x, cx)).join('')}</div>` : ''}
    ${gestion ? '' : liste}
    ${!enfants.length && !articles.length && !gestion ? '<p class="aide">Ce contenant est vide. Appuyez sur « Modifier » pour ajouter des sous-contenants ou une liste.</p>' : ''}`;
}

function majLigne(c, a) {
  const li = zone.querySelector(`[data-ligne="${a.id}"]`);
  if (!li) return;
  const br = brouillon(c);
  const coche = Boolean(br.coches[a.id]);
  li.classList.toggle('coche', coche);
  li.classList.toggle('ecart', coche && articleIncomplet(articleDuJour(c, a, br)));
  const cb = li.querySelector('[data-act="coche"]');
  if (cb) cb.checked = coche;
  const cpt = document.getElementById('compteur');
  const ici = articlesDeVue(c, vueCourante(c).cle).filter((x) => !x.separateur);
  const faits = ici.filter((x) => br.coches[x.id]).length;
  if (cpt) cpt.textContent = `${faits}/${ici.length}`;
  const tout = document.getElementById('tout-cocher');
  if (tout) tout.textContent = ici.filter((x) => !estControle(x)).every((x) => br.coches[x.id]) ? 'Tout décocher' : 'Tout cocher';
}

/** Coche tous les articles de la vue affichée (quantités attendues), ou les décoche tous s'ils l'étaient déjà. */
function toutCocher(c) {
  const br = brouillon(c);
  const ici = articlesDeVue(c, vueCourante(c).cle).filter((a) => !a.separateur && !estControle(a)); // un contrôle se relève, il ne se coche pas
  const cocher = !ici.every((a) => br.coches[a.id]);
  ici.forEach((a) => { if (cocher) br.coches[a.id] = true; else { delete br.coches[a.id]; delete br.quantites[a.id]; } });
  confirmer = '';
  sauver.brouillons(brouillons);
  rendre({ garder: true });
}

function valider(c) {
  if (!agent) { avis = { texte: 'Indiquez d\'abord votre nom (en haut de l\'accueil ou dans Réglages).', type: 'erreur' }; location.hash = '#'; return; }
  const b = brouillon(c);
  if (aCocher(c).some((a) => b.invalides[a.id])) {
    avis = { texte: 'Une date de péremption n\'est pas reconnue : corrigez-la (ex. 03/2027 ou 15/03/2027).', type: 'erreur' };
    rendre({ garder: true }); return;
  }
  const articles = aCocher(c).map((a) => articleDuJour(c, a, b));
  const manquants = articles.filter(articleIncomplet);
  if (manquants.length && confirmer !== `valider-${c.id}`) {
    confirmer = `valider-${c.id}`;
    avis = { texte: `Sera noté manquant ou en écart : ${manquants.map(libelleManquant).join(' ; ')}. Corrigez, ou appuyez de nouveau pour valider quand même.`, type: 'erreur' };
    rendre({ garder: true });
    zone.querySelector('.avis')?.scrollIntoView({ block: 'center' });
    return;
  }
  const maintenant = new Date().toISOString();
  const chemin = arbre.cheminNoms(c.id, ' > ');
  const saisie = { action: 'verifierInventaire', contenant: c.id, centre: arbre.centreDe(c.id), agent: nomAgent(), detail: { chemin, articles, remarque: b.remarque.trim() } };
  if (!mettreEnFile(saisie)) { avis = { texte: 'Non enregistré : la mémoire de l\'appareil est pleine.', type: 'erreur' }; rendre({ garder: true }); return; }
  const verif = { date: maintenant, agent: nomAgent(), manquants: manquants.map((a) => ({ id: a.id, nom: libelleManquant(a) })), remarque: b.remarque.trim() };
  etat.verifs[c.id] = verif;
  articles.filter((a) => a.peremption !== undefined).forEach((a) => {
    const cle = `${c.id}/${a.id}`;
    if ((etat.peremptions[cle] || {}).date !== a.peremption || !etat.peremptions[cle]) etat.peremptions[cle] = { date: a.peremption, maj: maintenant, agent: nomAgent() };
  });
  etat.historique.unshift({ id: nouvelId(), contenant: c.id, centre: arbre.centreDe(c.id), chemin, ...verif, nbArticles: articles.length });
  etat.historique = etat.historique.slice(0, 3000);
  delete brouillons.liste[c.id];
  sauver.etat(etat); sauver.brouillons(brouillons);
  confirmer = '';
  avis = { texte: `« ${c.nom} » vérifié${manquants.length ? ` : ${pluriel(manquants.length, 'manquant')}` : ''}.`, type: manquants.length ? 'attention' : 'ok' };
  const cible = apresValidation(arbre, c, ctx(c.id));
  if (cible === c.id) rendre(); else location.hash = `#inv=${cible}`;
}

// ---------- Contenants scellables (repris de MySMUR) ----------

function blocQuestionScelle(c) {
  return `<section class="panneau question-scelle">
    <h2>🔒 Ce contenant est-il scellé ?</h2>
    <p>Scellé intact : le contenu est complet, sa vérification est validée sur la base de la dernière réalisée. Scellé rompu ou absent : faites la vérification du contenu.</p>
    <div class="actions">
      <button type="button" class="bouton principal" data-act="scelle-oui">Oui, scellé intact</button>
      <button type="button" class="bouton" data-act="scelle-non">Non, il est ouvert</button>
    </div>
  </section>`;
}

function validerScelle(c) {
  if (!agent) { avis = { texte: 'Indiquez d\'abord votre nom (en haut de l\'accueil ou dans Réglages).', type: 'erreur' }; location.hash = '#'; return; }
  const liste = verifsParScelle(arbre, c, ctx(c.id), voitPer());
  const maintenant = new Date().toISOString();
  for (const x of liste) {
    const d = x.contenant;
    const chemin = arbre.cheminNoms(d.id, ' > ');
    const saisie = { action: 'verifierInventaire', contenant: d.id, centre: arbre.centreDe(d.id), agent: nomAgent(), detail: { chemin, articles: x.articles, remarque: x.remarque, scelle: true } };
    if (!mettreEnFile(saisie)) { avis = { texte: 'Non enregistré : la mémoire de l\'appareil est pleine.', type: 'erreur' }; sauver.etat(etat); rendre({ garder: true }); return; }
    const verif = { date: maintenant, agent: nomAgent(), manquants: x.manquants.map((a) => ({ id: a.id, nom: libelleManquant(a) })), remarque: x.remarque, scelle: true };
    etat.verifs[d.id] = verif;
    etat.historique.unshift({ id: nouvelId(), contenant: d.id, centre: arbre.centreDe(d.id), chemin, ...verif, nbArticles: x.articles.length });
    delete brouillons.liste[d.id];
  }
  etat.historique = etat.historique.slice(0, 3000);
  sauver.etat(etat); sauver.brouillons(brouillons);
  const nbManq = liste.reduce((n, x) => n + x.manquants.length, 0);
  avis = { texte: `« ${c.nom} » scellé : ${pluriel(liste.length, 'liste validée', 'listes validées')} sur la base de la dernière vérification${nbManq ? `, ${pluriel(nbManq, 'manquant')} déjà connu${nbManq > 1 ? 's' : ''}` : ''}.`, type: nbManq ? 'attention' : 'ok' };
  const cible = apresValidation(arbre, c, ctx(c.id));
  if (cible === c.id) rendre(); else location.hash = `#inv=${cible}`;
}

// ---------- Gestion de la structure ----------

function enregistrer(c, rendu = true) {
  c.maj = new Date().toISOString();
  structure.contenants[c.id] = normaliser(c);
  sauver.structure(structure);
  mettreEnFile({ action: 'enregistrerContenant', contenant: structure.contenants[c.id] });
  reconstruire();
  if (rendu) rendre({ garder: true });
}

function deplacerDansListe(liste, i, sens) {
  const j = i + sens;
  if (i < 0 || j < 0 || j >= liste.length) return false;
  [liste[i], liste[j]] = [liste[j], liste[i]];
  return true;
}

function changerOrdre(c, sens) {
  const freres = [...arbre.enfants(c.parent)];
  if (!deplacerDansListe(freres, freres.findIndex((x) => x.id === c.id), sens)) return;
  freres.forEach((x, k) => { if (x.ordre !== k) { x.ordre = k; enregistrer(x, false); } });
  rendre({ garder: true });
}

function ajouterContenant(parent, nom, extra = {}) {
  const id = nouvelId();
  const freres = arbre.enfants(parent);
  const c = { id, parent, nom, ordre: freres.length ? Math.max(...freres.map((x) => x.ordre)) + 1 : 0, articles: [],
    categorie: parent ? '' : 'primaire', ...(parent ? {} : { centre: prefs.centre }), ...extra };
  enregistrer(c, false);
  return id;
}

// ---------- Péremptions (vue transversale) ----------

function majPeremption(idC, idA, saisie) {
  const d = analyserDate(saisie);
  if (d === null) { avis = { texte: `Date non reconnue : « ${saisie} ». Exemple : 03/2027 ou 15/03/2027.`, type: 'erreur' }; rendre({ garder: true }); return; }
  const c = arbre.contenant(idC);
  const a = c && c.articles.find((x) => x.id === idA);
  if (!a) return;
  etat.peremptions[`${idC}/${idA}`] = { date: d, maj: new Date().toISOString(), agent: nomAgent() };
  sauver.etat(etat);
  mettreEnFile({ action: 'majPeremption', contenant: idC, article: idA, agent: nomAgent(), detail: { nom: a.nom, peremption: d } });
  avis = { texte: `${a.nom} (${arbre.cheminNoms(idC)}) : ${d ? `nouvelle date ${afficherDate(d)}` : 'date effacée'}.`, type: 'ok' };
  rendre({ garder: true });
}

function blocAccesPer() {
  if (avecServeur()) return '<p class="avis">Votre compte n\'a pas accès aux péremptions. Un administrateur peut vous l\'ouvrir (écran « Comptes »).</p>';
  return `<p class="avis">Les péremptions sont réservées aux ${QUALITES_PEREMPTIONS.map((q) => q.toLowerCase() + 's').join(', ').replace(/, ([^,]*)$/, ' et $1')}. Votre qualité se règle dans <a href="#reglages">Réglages</a>.</p>`;
}

function ecranPeremptions() {
  if (!voitPer()) return `${blocAvis()}<nav class="fil"><a href="#">Accueil</a></nav><div class="titre-ecran"><h1>Péremptions</h1></div>${blocAccesPer()}`;
  const centre = centreCourant();
  const c = ctx();
  const racines = { tout: arbre.racines(centre.id), vecteurs: arbre.vecteurs(centre.id), lieux: arbre.lieux(centre.id), mobiles: arbre.mobiles(centre.id) }[filtrePer] || [];
  const vus = new Set(); // un ampoulier mobile rangé dans un sac mobile ne compte qu'une fois
  const unique = (x) => { const k = `${x.c.id}/${x.a.id}`; if (vus.has(k)) return false; vus.add(k); return true; };
  const alertes = alertesPeremption(arbre, racines, c).filter(unique);
  const sansDate = [];
  racines.forEach((v) => arbre.descendants(v.id).filter((x) => !arbre.dansUnModele(x.id)).forEach((x) => aCocher(x).filter(suiviPeremption).forEach((a) => {
    if (!datePeremption(etat, x.id, a.id)) sansDate.push({ c: x, a });
  })));
  vus.clear();
  const sansDateUniques = sansDate.filter(unique);
  sansDate.length = 0; sansDate.push(...sansDateUniques);
  // Regroupement par produit, pour préparer une commande à la pharmacie (vue absente de MySMUR).
  const groupes = new Map();
  alertes.forEach((x) => {
    const cle = x.a.nom.trim().toLowerCase();
    if (!groupes.has(cle)) groupes.set(cle, { nom: x.a.nom, lignes: [], quantite: 0 });
    const g = groupes.get(cle);
    g.lignes.push(x);
    g.quantite += attendue(x.a) || 0;
  });
  const ligne = (x) => `<li class="${x.p.niveau}">
      <a href="#inv=${x.c.id}">${e(arbre.cheminNoms(x.c.id))}</a>
      <span class="per-date">${e(afficherDate(x.date))} · ${e(x.p.texte)}</span>
      <form class="remplacer" data-form="majper" data-c="${x.c.id}" data-a="${x.a.id}">
        <input name="date" inputmode="numeric" placeholder="Nouvelle date" aria-label="Nouvelle date pour ${e(x.a.nom)}"><button class="bouton petit">Remplacé</button></form>
    </li>`;
  return `${blocAvis()}<nav class="fil"><a href="#">Accueil</a></nav>
    <div class="titre-ecran"><h1>Péremptions</h1><button type="button" class="bouton petit" data-act="imprimer">Imprimer</button></div>
    <div class="filtres" role="group" aria-label="Où chercher">${[['tout', 'Tout'], ['vecteurs', 'Vecteurs'], ['lieux', 'Pharmacie et réserves'], ['mobiles', 'Contenants mobiles']]
    .map(([v, t]) => `<button type="button" class="filtre" data-act="per-filtre" data-valeur="${v}" aria-pressed="${filtrePer === v}">${t}</button>`).join('')}</div>
    <p class="aide">${e(centre.nom)} · alerte ${c.seuil} jours avant la date · ${pluriel(alertes.length, 'article')} à remplacer, regroupés par produit pour la commande.</p>
    ${groupes.size ? [...groupes.values()].map((g) => `<section class="panneau groupe-per">
      <h2>${e(g.nom)} <span class="aide">${g.quantite ? `${g.quantite} à commander` : ''}</span></h2>
      <ul class="liste-per">${g.lignes.map(ligne).join('')}</ul></section>`).join('') : '<p class="avis ok">Rien de périmé ni de proche.</p>'}
    ${sansDate.length ? `<details class="panneau"><summary>${pluriel(sansDate.length, 'date à saisir', 'dates à saisir')}</summary>
      <ul class="liste-per">${sansDate.map((x) => `<li class="sans-date"><strong>${e(x.a.nom)}</strong> <a href="#inv=${x.c.id}">${e(arbre.cheminNoms(x.c.id))}</a>
        <form class="remplacer" data-form="majper" data-c="${x.c.id}" data-a="${x.a.id}"><input name="date" inputmode="numeric" placeholder="MM/AA" aria-label="Date pour ${e(x.a.nom)}"><button class="bouton petit">Enregistrer</button></form></li>`).join('')}</ul></details>` : ''}`;
}

// ---------- Dotation pharmacie (import PharmSap) ----------

/** Lieux PharmSap importés pour la caserne choisie (ex. « AVIGNON VLM N° 1 »). */
const lieuxPharmacie = () => pharmacie.lieux.filter((x) => !x.centre || x.centre === prefs.centre)
  .sort((a, b) => a.lieu.localeCompare(b.lieu, 'fr'));
const lignesPharmacie = () => lieuxPharmacie().flatMap((x) => x.lignes || []);
const quantite = (n) => (n == null ? '' : String(n).replace('.', ','));

const FILTRES_PHARMA = [['tout', 'Tout'], ['perime', 'Lots périmés'], ['proche', 'Bientôt périmés'], ['manque', 'Sous le stock mini']];

function ligneProduit(p, per, seuil) {
  const badgesP = [
    per && p.perimes ? `<span class="badge rouge">${p.perimes} périmé${p.perimes > 1 ? 's' : ''}</span>` : '',
    per && p.proches ? `<span class="badge orange">${p.proches} à moins de ${seuil} j</span>` : '',
    p.manque ? `<span class="badge orange">manque ${p.manque}</span>` : '',
  ].join('');
  const sous = [p.dci, p.liste, p.sousFamille].filter(Boolean).map(e).join(' · ');
  const stock = per ? `${p.valable}${p.stockMini ? ` / mini ${p.stockMini}` : ''}` : `${p.total}${p.stockMini ? ` / mini ${p.stockMini}` : ''}`;
  const lots = p.lots.filter((x) => x.quantite > 0 || x.lot);
  return `<details class="panneau produit" data-texte="${e(`${p.nom} ${p.dci} ${p.code}`.toLowerCase())}">
    <summary><span class="produit-nom"><strong>${e(p.nom)}</strong>${sous ? `<small>${sous}</small>` : ''}</span>
      <span class="produit-stock" title="${per ? 'Quantité encore valable' : 'Quantité'}${p.stockMini ? ' / stock mini PharmSap' : ''}">${stock}</span>
      <span class="badges">${badgesP}</span></summary>
    ${per ? `<table class="lots"><thead><tr><th>Lot</th><th>Péremption</th><th>Qté</th></tr></thead><tbody>
      ${lots.map((x) => `<tr class="${x.etat.niveau}"><td>${e(x.lot) || '—'}</td><td>${e(afficherDate(x.peremption)) || '—'}${x.etat.texte && x.etat.niveau !== 'ok' ? ` <span class="per-date">${e(x.etat.texte)}</span>` : ''}</td><td>${quantite(x.quantite)}</td></tr>`).join('')}
    </tbody></table>` : '<p class="aide">Lots et dates réservés aux comptes qui ont accès aux péremptions.</p>'}
    <p class="aide">${[p.code ? `Code PharmSap ${e(p.code)}` : '', p.stockMaxi ? `stock maxi ${p.stockMaxi}` : ''].filter(Boolean).join(' · ')}</p>
  </details>`;
}

function blocImportPharmacie() {
  const a = pharma.apercu;
  const centre = centreCourant();
  return `<details class="panneau" ${a || !lieuxPharmacie().length ? 'open' : ''}><summary><strong>Importer un export PharmSap</strong></summary>
    <p class="aide">Dans PharmSap, ouvrir <em>Traçabilité / Inventaire</em>, filtrer sur le lieu (ex. AVIGNON VLM N° 1),
      tout sélectionner dans le tableau et coller ici. Un tableau copié depuis Excel, ou un fichier CSV / TSV, convient aussi.
      Sans export Excel : enregistrer la page avec Ctrl+S (format « page web complète » ou « HTML ») et choisir ce fichier.
      L'export peut être collé en plusieurs fois : « Compléter » remplace seulement les produits de l'extrait et garde les autres ;
      « Tout remplacer » efface d'abord tout le lieu PharmSap (${e(centre.nom)}).</p>
    <form data-form="pharma-lire">
      <label>Export collé <textarea name="texte" rows="5" placeholder="Coller ici le tableau PharmSap"></textarea></label>
      <label>ou fichier <input type="file" data-act="pharma-fichier" accept=".csv,.tsv,.txt,.html,.htm,text/plain,text/csv,text/html"></label>
      <button class="bouton">Lire l'export</button>
    </form>
    ${a ? `<div class="apercu">
      ${a.lignes.length ? `<p><strong>${pluriel(a.lignes.length, 'lot')}</strong>, ${pluriel(produitsDe(a.lignes).length, 'produit')},
        lieu${lieuxDe(a.lignes).length > 1 ? 'x' : ''} ${lieuxDe(a.lignes).map(e).join(', ')}${a.sansDate ? ` · ${a.sansDate} sans date lisible` : ''}${a.ignorees ? ` · ${a.ignorees} ligne(s) ignorée(s)` : ''}.</p>
      <div class="actions"><button type="button" class="bouton principal" data-act="pharma-importer" data-mode="completer" ${pharma.envoi ? 'disabled' : ''}>${pharma.envoi ? 'Import en cours…' : 'Compléter la base'}</button>
        <button type="button" class="bouton danger" data-act="pharma-importer" data-mode="remplacer" ${pharma.envoi ? 'disabled' : ''}>Tout remplacer</button>
        <button type="button" class="bouton" data-act="pharma-annuler">Annuler</button></div>`
    : '<p class="avis erreur">Aucune ligne reconnue dans cet export.</p>'}
    </div>` : ''}
  </details>`;
}

function ecranPharmacie() {
  const fil = '<nav class="fil"><a href="#">Accueil</a></nav>';
  const lieux = lieuxPharmacie();
  const per = voitPer();
  const seuil = ctx().seuil;
  const admin = peutModifier();
  if (!lieux.length) {
    return `${blocAvis()}${fil}<div class="titre-ecran"><h1>Dotation pharmacie</h1></div>
      <p class="avis">Aucune dotation importée pour ${e(centreCourant().nom)}.${admin ? '' : ' Un administrateur l\'importe depuis PharmSap.'}</p>
      ${admin ? blocImportPharmacie() : ''}`;
  }
  if (!lieux.some((x) => x.lieu === pharma.lieu)) pharma.lieu = lieux[0].lieu;
  const lieu = lieux.find((x) => x.lieu === pharma.lieu);
  const produits = produitsDe(lieu.lignes || [], { seuil });
  const garder = {
    tout: () => true, perime: (p) => p.perimes > 0, proche: (p) => p.proches > 0, manque: (p) => p.manque > 0,
  }[per || pharma.filtre === 'manque' ? pharma.filtre : 'tout'] || (() => true);
  const visibles = produits.filter(garder);
  const nbPerimes = produits.filter((p) => p.perimes).length;
  const nbProches = produits.filter((p) => p.proches).length;
  const nbManque = produits.filter((p) => p.manque).length;
  return `${blocAvis()}${fil}
    <div class="titre-ecran"><h1>Dotation pharmacie</h1><button type="button" class="bouton petit" data-act="imprimer">Imprimer</button></div>
    ${lieux.length > 1 ? `<div class="filtres" role="group" aria-label="Lieu PharmSap">${lieux.map((x) => `<button type="button" class="filtre" data-act="pharma-lieu" data-valeur="${e(x.lieu)}" aria-pressed="${x.lieu === lieu.lieu}">${e(x.lieu)}</button>`).join('')}</div>` : ''}
    <p class="aide"><strong>${e(lieu.lieu)}</strong> · ${pluriel(produits.length, 'produit')}${per ? ` · ${pluriel(nbPerimes, 'produit')} avec des lots périmés · ${nbProches} à moins de ${seuil} jours` : ''} · ${nbManque} sous le stock mini<br>
      Export PharmSap${lieu.importeLe ? ` importé le ${e(dateHeure(lieu.importeLe))}` : ''}${lieu.importePar ? ` par ${e(lieu.importePar)}` : ''}.</p>
    <div class="filtres" role="group" aria-label="Filtrer">${FILTRES_PHARMA.filter(([v]) => per || v === 'tout' || v === 'manque')
    .map(([v, t]) => `<button type="button" class="filtre" data-act="pharma-filtre" data-valeur="${v}" aria-pressed="${pharma.filtre === v}">${t}</button>`).join('')}</div>
    <label class="recherche"><span class="sr">Rechercher</span><input type="search" data-act="pharma-recherche" placeholder="Rechercher un produit, une DCI…" autocomplete="off"></label>
    <div class="produits">${visibles.map((p) => ligneProduit(p, per, seuil)).join('') || '<p class="avis ok">Aucun produit dans ce filtre.</p>'}</div>
    ${admin ? blocCreerInventaire(lieu, produits) : ''}
    ${admin ? blocImportPharmacie() : ''}`;
}

/** La base sert à créer les inventaires (Louis, 2026-12-20) : un article par produit, dans un nouveau vecteur ou un contenant existant. */
function blocCreerInventaire(lieu, produits) {
  const contenants = arbre.racines(prefs.centre).flatMap((r) => arbre.descendants(r.id)).filter((x) => !arbre.dansUnModele(x.id));
  return `<details class="panneau"><summary><strong>Créer un inventaire avec cette dotation</strong></summary>
    <p class="aide">Ajoute un article par produit (${pluriel(produits.length, 'produit')}), suivi en péremption, rangé par sous-famille.
      ${voitPer() ? 'La date de chaque article est celle du prochain lot valable.' : ''} Les produits déjà présents dans le contenant ne sont pas repris.</p>
    <form data-form="pharma-inventaire">
      <label>Où <select name="cible">
        <option value="">Nouveau vecteur « ${e(lieu.lieu)} »</option>
        ${contenants.map((x) => `<option value="${e(x.id)}">${e(arbre.cheminNoms(x.id))}</option>`).join('')}
      </select></label>
      <label>Quantité attendue <select name="quantite">
        <option value="mini">Stock mini PharmSap (sinon quantité valable)</option>
        <option value="valable">Quantité valable en stock</option>
      </select></label>
      <button class="bouton principal">Créer l'inventaire</button>
    </form>
  </details>`;
}

function creerInventaire(donnees) {
  if (!peutModifier()) return;
  const lieu = lieuxPharmacie().find((x) => x.lieu === pharma.lieu);
  if (!lieu) return;
  const produits = produitsDe(lieu.lignes || [], { seuil: ctx().seuil });
  let c = donnees.cible ? arbre.contenant(donnees.cible) : null;
  if (donnees.cible && !c) return;
  if (!c) c = arbre.contenant(ajouterContenant('', lieu.lieu));
  const liste = articlesDepuisDotation(produits, { quantite: donnees.quantite === 'valable' ? 'valable' : 'mini', deja: c.articles.map((a) => a.nom) });
  const nouveaux = liste.map((a) => (a.separateur ? { id: nouvelId(), nom: a.nom, separateur: true }
    : { id: nouvelId(), nom: a.nom, quantite: a.quantite, peremption: true, date: a.date }));
  const n = nouveaux.filter((a) => !a.separateur).length;
  if (!n) { avis = { texte: `Tous les produits sont déjà dans « ${c.nom} ».`, type: 'attention' }; location.hash = `#inv=${c.id}`; return; }
  const copie = JSON.parse(JSON.stringify(c));
  copie.articles.push(...nouveaux.map(({ date, ...a }) => a));
  enregistrer(copie, false);
  if (voitPer()) {
    const maintenant = new Date().toISOString();
    nouveaux.filter((a) => a.date).forEach((a) => {
      etat.peremptions[`${c.id}/${a.id}`] = { date: a.date, maj: maintenant, agent: nomAgent() };
      mettreEnFile({ action: 'majPeremption', contenant: c.id, article: a.id, agent: nomAgent(), detail: { nom: a.nom, peremption: a.date } });
    });
    sauver.etat(etat);
  }
  avis = { texte: `${pluriel(n, 'article')} de la dotation ${lieu.lieu} ajouté${n > 1 ? 's' : ''} à « ${c.nom} ».`, type: 'ok' };
  location.hash = `#inv=${c.id}`;
}

function lirePharmaSap(texte) {
  const r = analyserExport(texte);
  pharma.apercu = r;
  rendre({ garder: true });
}

/** Import : envoyé tout de suite au serveur (gros volume, administrateur en ligne), ou gardé sur l'appareil en mode local. */
function importerPharmacie(mode) {
  const completer = mode !== 'remplacer';
  const a = pharma.apercu;
  if (!a || !a.lignes.length || !peutModifier() || pharma.envoi) return;
  const centre = prefs.centre;
  const remplaces = new Set(lieuxDe(a.lignes));
  const quand = new Date().toISOString();
  const anciennes = (lieu) => (completer ? (pharmacie.lieux.find((x) => x.centre === centre && x.lieu === lieu) || {}).lignes || [] : []);
  const nouveaux = lieuxDe(a.lignes).map((lieu) => ({ centre, lieu, importeLe: quand, importePar: nomAgent(),
    lignes: completerLignes(anciennes(lieu), a.lignes.filter((l) => l.lieu === lieu)) }));
  const finir = () => {
    pharmacie = { lieux: pharmacie.lieux.filter((x) => !(x.centre === centre && remplaces.has(x.lieu))).concat(nouveaux) };
    sauver.pharmacie(pharmacie);
    pharma.apercu = null; pharma.lieu = nouveaux[0].lieu;
    const total = nouveaux.reduce((s, x) => s + x.lignes.length, 0);
    avis = { texte: `Dotation ${completer ? 'complétée' : 'remplacée'} : ${pluriel(a.lignes.length, 'lot')} importé${a.lignes.length > 1 ? 's' : ''}, ${total} dans la base (${[...remplaces].join(', ')}).`, type: 'ok' };
  };
  if (!avecServeur()) { finir(); rendre(); return; }
  if (!navigator.onLine) { avis = { texte: 'Import impossible hors ligne : réessayez une fois connecté.', type: 'erreur' }; rendre({ garder: true }); return; }
  pharma.envoi = true; rendre({ garder: true });
  appelerConnecte({ action: 'importerPharmacie', centre, mode: completer ? 'completer' : 'remplacer', lignes: a.lignes }).then((r) => {
    if (!r || !r.ok) throw new Error((r && r.erreur) || 'Import refusé');
    finir(); lancerSynchro();
  }).catch((err) => {
    if (err instanceof SessionRefusee) { finirSession('Votre session a expiré. Reconnectez-vous.'); return; }
    avis = { texte: `Import impossible : ${err.message || err}`, type: 'erreur' };
  }).finally(() => { pharma.envoi = false; if (route().ecran === 'pharma') rendre(); });
}

/** Recherche sans redessiner (le clavier reste ouvert) : on masque les produits qui ne correspondent pas. */
function filtrerProduits(texte) {
  const mots = texte.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(/\s+/).filter(Boolean);
  zone.querySelectorAll('.produit').forEach((d) => {
    const t = d.dataset.texte.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    d.hidden = !mots.every((m) => t.includes(m));
  });
}

// ---------- Historique ----------

function ecranHistorique() {
  const centre = centreCourant();
  const lignes = etat.historique.filter((h) => !h.centre || h.centre === centre.id).slice(0, 300);
  return `<nav class="fil"><a href="#">Accueil</a></nav><div class="titre-ecran"><h1>Historique</h1></div>
    <p class="aide">Vérifications enregistrées sur cet appareil (${e(centre.nom)}).</p>
    ${lignes.length ? `<ul class="historique">${lignes.map((h) => `<li class="${h.manquants.length ? 'anomalie' : ''}">
      <span class="h-date">${dateHeure(h.date)}</span>
      <a href="#inv=${h.contenant}">${e(h.chemin.replace(/ > /g, ' › '))}</a>
      <span class="h-agent">${e(h.agent)}</span>
      ${h.manquants.length ? `<details><summary>${pluriel(h.manquants.length, 'manquant')}</summary><ul>${h.manquants.map((m) => `<li>${e(m.nom)}</li>`).join('')}</ul></details>` : '<span class="h-ok">Complet</span>'}
      ${h.remarque ? `<span class="h-rem">« ${e(h.remarque)} »</span>` : ''}
    </li>`).join('')}</ul>` : '<p class="aide">Aucune vérification pour l\'instant.</p>'}`;
}

// ---------- Réglages ----------

function ecranReglages() {
  const centre = centreCourant();
  const file = charger.file();
  return `${blocAvis()}<nav class="fil"><a href="#">Accueil</a></nav><div class="titre-ecran"><h1>Réglages</h1></div>
    ${avecServeur() ? blocMonCompte() : blocIdentification()}
    <section class="panneau">
      <h2>Centre</h2>
      <label>Centre affiché <select data-act="centre">${Object.values(structure.centres).map((x) => `<option value="${x.id}" ${x.id === centre.id ? 'selected' : ''}>${e(x.nom)}</option>`).join('')}</select></label>
      ${peutModifier() ? `<label>Nom du centre <input data-act="centre-nom" value="${e(centre.nom)}"></label>
      <label>Alerte de péremption (jours avant la date) <input type="number" min="1" max="365" inputmode="numeric" class="court" data-act="centre-seuil" value="${centre.alerteJours}"></label>
      <label>Une vérification reste valable (jours) <input type="number" min="1" max="90" inputmode="numeric" class="court" data-act="centre-periodicite" value="${centre.periodicite}"></label>
      <p class="aide">1 = l'inventaire repart de zéro chaque jour (comme MySMUR). 7 = une vérification compte pendant une semaine.</p>
      <form class="ajout" data-form="ajout-centre"><label>Ajouter un centre <input name="nom" placeholder="ex. CS Carpentras" required></label><button class="bouton">Ajouter</button></form>`
    : `<p class="aide">Alerte de péremption ${centre.alerteJours} jours avant la date · vérification valable ${pluriel(centre.periodicite, 'jour')}. Seuls les administrateurs modifient les inventaires et les centres.</p>`}
    </section>
    <section class="panneau">
      <h2>Données de l'appareil</h2>
      <p class="aide">${avecServeur() ? `Branché sur le serveur (Google Sheet). ${pluriel(file.length, 'saisie')} en attente d'envoi.` : `Aucun serveur branché : tout reste sur cet appareil. ${pluriel(file.length, 'saisie')} en file d'attente.`}</p>
      ${avecServeur() ? '<button type="button" class="bouton" data-act="synchro">Synchroniser maintenant</button>' : ''}
      <div class="actions">
        <button type="button" class="bouton" data-act="exporter">Exporter une sauvegarde</button>
        ${peutModifier() ? '<label class="bouton">Importer une sauvegarde ou des inventaires<input type="file" accept="application/json,.json" data-act="importer" hidden></label>' : ''}
        ${avecServeur() && !session.moi.admin ? '' : `<button type="button" class="bouton danger" data-act="demo">${confirmer === 'demo' ? (avecServeur() ? 'Confirmer : envoyer la démo au serveur' : 'Confirmer : tout remplacer') : 'Charger la démonstration'}</button>`}
      </div>
    </section>
    <p class="aide">Check-list SDS84 · version ${VERSION}</p>`;
}

// ---------- Événements ----------

/** Clavier dans la liste en mode Modifier : Entrée passe à la ligne suivante, flèches sur la poignée = déplacer. */
function surTouche(ev) {
  const t = ev.target;
  const act = t.dataset && t.dataset.act;
  if (act === 'art-glisser' && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
    const c = contenantCourant();
    const i = c ? c.articles.findIndex((a) => a.id === t.dataset.art) : -1;
    if (i < 0 || !deplacerDansListe(c.articles, i, ev.key === 'ArrowUp' ? -1 : 1)) return;
    ev.preventDefault(); enregistrer(c);
    zone.querySelector(`[data-act="art-glisser"][data-art="${t.dataset.art}"]`)?.focus();
    return;
  }
  if (act === 'rapide' && ev.key === 'Escape') { const ul = document.getElementById('suggestions'); if (ul) ul.hidden = true; return; }
  if (act === 'rapide' && ev.key === 'ArrowDown') { const b = zone.querySelector('#suggestions:not([hidden]) button'); if (b) { ev.preventDefault(); b.focus(); } return; }
  if (act === 'suggestion' && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
    ev.preventDefault();
    const li = t.closest('li');
    const autre = ev.key === 'ArrowDown' ? li.nextElementSibling : li.previousElementSibling;
    if (autre) autre.querySelector('button').focus(); else if (ev.key === 'ArrowUp') zone.querySelector('[data-act="rapide"]')?.focus();
    return;
  }
  if (ev.key === 'Enter' && (act === 'art-nom' || act === 'art-qte')) {
    ev.preventDefault();
    t.blur(); // enregistre la ligne (événement change)
    const lignes = [...zone.querySelectorAll('.liste-edition [data-act="art-nom"]')];
    const suivant = lignes[lignes.indexOf(t.closest('li').querySelector('[data-act="art-nom"]')) + 1];
    (suivant || zone.querySelector('[data-act="rapide"]'))?.focus();
  }
}

/** Glisser-déposer d'un article par sa poignée (doigt ou souris). */
function surPoignee(ev) {
  const poignee = ev.target.closest('[data-act="art-glisser"]');
  if (!poignee || !gestion) return;
  const c = contenantCourant();
  const li = poignee.closest('li');
  const ul = li && li.parentElement;
  if (!c || !ul) return;
  ev.preventDefault();
  // Écoute sur le document : déplacer la ligne dans le DOM ferait perdre la capture du pointeur.
  li.classList.add('glisse'); document.body.classList.add('glisse-en-cours');
  const bouger = (e2) => {
    const sous = document.elementFromPoint(e2.clientX, e2.clientY)?.closest('.liste-edition > li');
    if (!sous || sous === li || sous.parentElement !== ul) return;
    const r = sous.getBoundingClientRect();
    ul.insertBefore(li, e2.clientY > r.top + r.height / 2 ? sous.nextSibling : sous);
  };
  const lacher = () => {
    document.removeEventListener('pointermove', bouger);
    document.removeEventListener('pointerup', lacher);
    document.removeEventListener('pointercancel', lacher);
    li.classList.remove('glisse'); document.body.classList.remove('glisse-en-cours');
    const ordre = [...ul.children].map((x) => x.dataset.artLi);
    const avant = c.articles.map((a) => a.id).filter((id) => ordre.includes(id));
    if (ordre.join() === avant.join()) return;
    c.articles = reordonnerPartie(c.articles, ordre); // la liste affichée peut n'être qu'une vue
    enregistrer(c);
  };
  document.addEventListener('pointermove', bouger);
  document.addEventListener('pointerup', lacher);
  document.addEventListener('pointercancel', lacher);
}

function contenantCourant() { const r = route(); return r.ecran === 'inv' ? arbre.contenant(r.id) : null; }

function surClic(ev) {
  if (clicPhoto(ev)) return;
  const cible = ev.target.closest('[data-act]');
  if (!cible || cible.tagName === 'INPUT' || cible.tagName === 'SELECT' || cible.tagName === 'TEXTAREA') return;
  const act = cible.dataset.act;
  const c = contenantCourant();
  const idA = cible.dataset.art;
  if (act === 'valider' && c) return valider(c);
  if (act === 'scelle-oui' && c) return validerScelle(c);
  if (act === 'scelle-non' && c) { ouverts.add(c.id); rendre({ garder: true }); return; }
  if (act === 'imprimer') return window.print();
  if (act === 'exporter') return telecharger();
  if (act === 'per-filtre') { filtrePer = cible.dataset.valeur; rendre({ garder: true }); return; }
  if (act === 'pharma-filtre') { pharma.filtre = cible.dataset.valeur; rendre({ garder: true }); return; }
  if (act === 'pharma-lieu') { pharma.lieu = cible.dataset.valeur; rendre({ garder: true }); return; }
  if (act === 'pharma-importer') { importerPharmacie(cible.dataset.mode); return; }
  if (act === 'pharma-annuler') { pharma.apercu = null; rendre({ garder: true }); return; }
  if (act === 'synchro') { lancerSynchro(); return; }
  if (act === 'choisir-caserne') { choisirCaserne(cible.dataset.centre); return; }
  if (act === 'ouvrir-menu') { basculerMenu(true); return; }
  if (act === 'deconnexion') {
    if (confirmer !== 'deconnexion') { confirmer = 'deconnexion'; rendre({ garder: true }); return; }
    confirmer = '';
    // On efface tout ce que l'appareil garde (données, dates, file non envoyée) : la personne suivante repart de zéro.
    toutEffacer();
    structure = normaliserStructure({}); etat = { verifs: {}, peremptions: {}, historique: [] }; brouillons = { jour: '', liste: {} };
    prefs = { centre: '', choisi: false }; menuAutoOuvert = false; reconstruire();
    finirSession('Vous êtes déconnecté.', 'ok'); return;
  }
  if (act === 'compte-valider') { actionCompte('validerCompte', cible.dataset.email); return; }
  if (act === 'acces-valider') { actionAcces('validerAccesTemporaire', cible.dataset.id); return; }
  if (act === 'acces-refuser') { actionAcces('refuserAccesTemporaire', cible.dataset.id); return; }
  if (act === 'acces-retirer') {
    if (confirmer !== `retirer:${cible.dataset.id}`) { confirmer = `retirer:${cible.dataset.id}`; rendre({ garder: true }); return; }
    confirmer = ''; actionAcces('revoquerAccesTemporaire', cible.dataset.id); return;
  }
  if (act === 'acces-notifications') { Notification.requestPermission().finally(() => rendre({ garder: true })); return; }
  if (act === 'conducteur-annuler') {
    const attente = charger.accesTemp();
    sauver.accesTemp(null); clearTimeout(suiviAcces); suiviAcces = null;
    if (attente) appelerApi({ action: 'annulerAccesTemporaire', demande: attente.demande, cle: attente.cle }).catch(() => {});
    avis = { texte: 'Demande annulée.', type: 'ok' }; rendre(); return;
  }
  if (act === 'terminer-acces') {
    if (!accesFini() && confirmer !== 'terminer-acces') { confirmer = 'terminer-acces'; rendre({ garder: true }); return; }
    confirmer = '';
    if (!accesFini()) appelerConnecte({ action: 'terminerAcces' }).catch(() => {});
    const garde = { centre: prefs.centre, choisi: prefs.choisi, conducteur: prefs.conducteur };
    toutEffacer();
    structure = normaliserStructure({}); etat = { verifs: {}, peremptions: {}, historique: [] }; brouillons = { jour: '', liste: {} };
    prefs = garde; sauver.prefs(prefs); reconstruire();
    finirSession('Accès terminé. Merci !', 'ok'); return;
  }
  if (act === 'compte-lien') { actionCompte('renvoyerLien', cible.dataset.email); return; }
  if (act === 'compte-refuser') {
    const x = (listeComptes || []).find((y) => y.email === cible.dataset.email);
    if (x && x.statut === 'actif' && confirmer !== `refuser:${x.email}`) { confirmer = `refuser:${x.email}`; rendre({ garder: true }); return; }
    confirmer = ''; actionCompte('refuserCompte', cible.dataset.email); return;
  }
  if (act === 'demo') {
    if (confirmer !== 'demo') { confirmer = 'demo'; rendre({ garder: true }); return; }
    toutEffacer(); confirmer = '';
    const agentGarde = agent; const d = donneesDemo();
    structure = normaliserStructure(d.structure); etat = d.etat; brouillons = { jour: '', liste: {} };
    prefs = { centre: 'avignon' };
    sauver.structure(structure); sauver.etat(etat); sauver.prefs(prefs); if (agentGarde) { agent = agentGarde; sauver.agent(agentGarde); }
    if (session) sauver.session(session); // la démo ne déconnecte pas
    if (avecServeur()) { mettreToutEnFile(structure, etat); lancerSynchro(); }
    reconstruire(); avis = { texte: avecServeur() ? 'Démonstration chargée et envoyée au serveur.' : 'Données de démonstration rechargées.', type: 'ok' }; location.hash = '#'; rendre(); return;
  }
  if (!c) return;
  if (act === 'repercuter') {
    const r = appliquer((t) => repercuterEnChaine(t, t[c.id]));
    avis = { texte: `Répercuté : ${pluriel(r.modifies, 'changement')}${r.conserves ? `, ${pluriel(r.conserves, 'adaptation locale conservée', 'adaptations locales conservées')}` : ''}.`, type: 'ok' };
    rendre({ garder: true }); return;
  }
  if (act === 'maj-exemplaire') {
    const r = appliquer((t) => repercuter(t, t[c.id], t[c.source], false, true));
    avis = { texte: r.modifies ? `Mis à jour depuis le type${r.conserves ? `, ${pluriel(r.conserves, 'adaptation locale conservée', 'adaptations locales conservées')}` : ''}.` : 'Déjà à jour.', type: 'ok' };
    rendre({ garder: true }); return;
  }
  if (act === 'revenir-type') {
    if (confirmer !== `revenir-${c.id}`) { confirmer = `revenir-${c.id}`; rendre({ garder: true }); return; }
    confirmer = '';
    appliquer((t) => repercuter(t, t[c.id], t[c.source], true, racineExemplaire(t, c.id).id === c.id));
    avis = { texte: 'Adaptations locales effacées : le contenant est revenu au type.', type: 'ok' };
    rendre({ garder: true }); return;
  }
  if (act === 'photo-suppr') {
    if (confirmer !== `photo-${c.id}`) { confirmer = `photo-${c.id}`; rendre({ garder: true }); return; }
    confirmer = ''; majVue(c, vueCourante(c).cle, { photo: '', points: [], fleches: [] }); enregistrer(c); return;
  }
  if (act === 'vue-choix') { vueActive.set(c.id, cible.dataset.vue); aPoser = ''; confirmer = ''; rendre({ garder: true }); return; }
  if (act === 'vue-ajout') {
    const v = { id: nouvelId(), nom: `Vue ${vuesDe(c).length + 1}`, points: [], fleches: [] };
    c.vues = [...(c.vues || []), v]; vueActive.set(c.id, v.id); aPoser = ''; enregistrer(c); return;
  }
  if (act === 'vue-suppr') {
    if (confirmer !== `vue-${c.id}`) { confirmer = `vue-${c.id}`; rendre({ garder: true }); return; }
    confirmer = ''; supprimerVue(c, vueCourante(c).cle); vueActive.delete(c.id); enregistrer(c); return;
  }
  if (act === 'vignette-suppr') { delete c.vignette; enregistrer(c); return; }
  if (act === 'biblio-photo') { prendrePhoto(c, 'bibliotheque'); return; }
  if (act === 'biblio-vignette') { prendrePhoto(c, 'bibliotheque', 'vignette'); return; }
  if (act === 'gom-suppr') { const vc = vueCourante(c); majVue(c, vc.cle, { points: vc.points.filter((p) => `g:${p.cible}` !== aPoser) }); enregistrer(c); return; }
  if (act === 'fleche-suppr') { const vc = vueCourante(c); majVue(c, vc.cle, { fleches: vc.fleches.filter((f) => `f:${f.vers}` !== aPoser) }); enregistrer(c); return; }
  if (act === 'fleche-angle') {
    const vc = vueCourante(c); const angle = Number(cible.dataset.angle);
    angleAPoser = angle;
    if (!vc.fleches.some((f) => `f:${f.vers}` === aPoser)) { rendre({ garder: true }); return; }
    majVue(c, vc.cle, { fleches: vc.fleches.map((f) => (`f:${f.vers}` === aPoser ? { ...f, angle } : f)) });
    enregistrer(c); return;
  }
  if (act === 'c-monter') return changerOrdre(c, -1);
  if (act === 'c-descendre') return changerOrdre(c, 1);
  if (act === 'c-suppr') {
    if (confirmer !== `suppr-${c.id}`) { confirmer = `suppr-${c.id}`; rendre({ garder: true }); return; }
    confirmer = '';
    const parent = c.parent;
    arbre.descendants(c.id).forEach((x) => { x.supprime = true; enregistrer(x, false); });
    avis = { texte: `« ${c.nom} » supprimé.`, type: 'ok' };
    location.hash = parent ? `#inv=${parent}` : '#';
    return;
  }
  if (act === 'suggestion') { choisirSuggestion(cible.dataset.nom); return; }
  if (act === 'art-sep') {
    const sep = { id: nouvelId(), nom: '', separateur: true };
    if (vuesDe(c).length > 1 && rattacherVue) sep.vue = cleVueArticle(vueCourante(c).cle);
    c.articles.push(sep);
    enregistrer(c);
    if (cible.dataset.titre) zone.querySelector(`[data-act="art-nom"][data-art="${sep.id}"]`)?.focus();
    return;
  }
  if (act === 'ctl-ajout') {
    const m = MODELES_CONTROLE[Number(cible.dataset.modele)];
    if (!m) return;
    const { libelle, ...champs } = m;
    const ctl = { id: nouvelId(), quantite: '', peremption: false, ...champs };
    if (vuesDe(c).length > 1 && rattacherVue) ctl.vue = cleVueArticle(vueCourante(c).cle);
    c.articles.push(ctl);
    enregistrer(c);
    zone.querySelector(`[data-act="art-nom"][data-art="${ctl.id}"]`)?.select();
    return;
  }
  if (act === 'ctl-choix') {
    const br = brouillon(c);
    const a = c.articles.find((x) => x.id === idA);
    if (!a) return;
    br.valeurs[idA] = br.valeurs[idA] === cible.dataset.valeur ? '' : cible.dataset.valeur; // retoucher le choix l'annule
    if (br.valeurs[idA]) br.coches[idA] = true; else delete br.coches[idA];
    confirmer = ''; sauver.brouillons(brouillons);
    rendre({ garder: true }); return;
  }
  if (act === 'toutes-vues') { toutesLesVues = !toutesLesVues; rendre({ garder: true }); return; }
  if (act === 'tout-cocher') { toutCocher(c); return; }
  if (act === 'art-annuler') {
    const r = dernierRetire;
    dernierRetire = null;
    if (r && r.contenant === c.id && !c.articles.some((x) => x.id === r.article.id)) {
      c.articles.splice(Math.min(r.index, c.articles.length), 0, r.article);
      avis = { texte: `« ${r.article.nom || 'Intertitre'} » remis.`, type: 'ok' };
      enregistrer(c);
    }
    return;
  }
  const i = c.articles.findIndex((a) => a.id === idA);
  if (act === 'art-suppr' && i >= 0) {
    const [retire] = c.articles.splice(i, 1);
    dernierRetire = { contenant: c.id, article: retire, index: i };
    avis = { texte: `« ${retire.nom || 'Ligne vide'} » retiré.`, type: 'ok', annuler: 'art-annuler' };
    enregistrer(c);
  }
}

function surChangement(ev) {
  const t = ev.target;
  const act = t.dataset.act;
  if (!act) return;
  if (act === 'centre') { choisirCaserne(t.value); return; }
  if (act === 'conducteur-centre') {
    const f = t.form;
    prefs.conducteur = { nom: f.nom.value.trim(), prenom: f.prenom.value.trim() }; prefs.centre = t.value; sauver.prefs(prefs);
    rendre({ garder: true }); return;
  }
  if ((act === 'importer' || act.startsWith('centre-') || act.startsWith('c-') || act.startsWith('art-')) && !peutModifier()) return;
  if (act === 'importer') return lireSauvegarde(t.files[0]);
  if (act === 'pharma-fichier') { if (peutModifier() && t.files[0]) lireFichierPharma(t.files[0]); return; }
  if (act === 'compte-fonction') { actionCompte('modifierCompte', t.dataset.email, { fonction: t.value }); return; }
  if (act === 'compte-per') { actionCompte('modifierCompte', t.dataset.email, { peremptions: t.checked }); return; }
  if (act === 'compte-admin') { actionCompte('modifierCompte', t.dataset.email, { admin: t.checked }); return; }
  if (act.startsWith('centre-')) {
    const centre = structure.centres[prefs.centre];
    if (!centre) return;
    if (act === 'centre-nom' && t.value.trim()) centre.nom = t.value.trim();
    if (act === 'centre-seuil') centre.alerteJours = Number(t.value);
    if (act === 'centre-periodicite') centre.periodicite = Number(t.value);
    structure.centres[centre.id] = normaliserCentre(centre);
    sauver.structure(structure);
    mettreEnFile({ action: 'enregistrerCentre', centre: structure.centres[centre.id] });
    avis = { texte: 'Réglage enregistré.', type: 'ok' };
    rendre({ garder: true });
    return;
  }
  const c = contenantCourant();
  if (!c) return;
  if (act === 'photo') { const f = t.files[0]; t.value = ''; prendrePhoto(c, f); return; }
  if (act === 'vignette') { const f = t.files[0]; t.value = ''; prendrePhoto(c, f, 'vignette'); return; }
  if (act === 'rapide-per') { perRapide = t.checked; return; }
  if (act === 'rapide-vue') { rattacherVue = t.checked; return; }
  if (act === 'pose-choix') { aPoser = t.value; rendre({ garder: true }); return; }
  if (act === 'vue-nom') { majVue(c, vueCourante(c).cle, { nom: t.value.trim().slice(0, 40) }); enregistrer(c); return; }
  if (act === 'gom-texte') {
    const p = vueCourante(c).points.find((x) => `g:${x.cible}` === aPoser);
    if (p) { if (t.value.trim()) p.texte = t.value.trim().slice(0, 4); else delete p.texte; enregistrer(c); }
    return;
  }
  const idA = t.dataset.art;
  const a = c.articles.find((x) => x.id === idA);
  const br = brouillon(c);
  // Saisie de la vérification : on ne redessine que la ligne, pour garder le fil de la saisie.
  if (act === 'ctl') {
    br.valeurs[idA] = t.value.trim();
    if (br.valeurs[idA]) br.coches[idA] = true; else delete br.coches[idA];
    confirmer = ''; sauver.brouillons(brouillons);
    // On redessine (conforme / hors norme) sans perdre le champ où l'on vient d'aller.
    // (après coup : le changement part avant que le curseur arrive dans le champ suivant)
    setTimeout(() => {
      const f = document.activeElement;
      const cle = f && f.dataset && f.dataset.act ? `[data-act="${f.dataset.act}"]${f.dataset.art ? `[data-art="${f.dataset.art}"]` : ''}` : '';
      rendre({ garder: true });
      if (cle) zone.querySelector(cle)?.focus({ preventScroll: true });
    }, 0);
    return;
  }
  if (act === 'coche') { br.coches[idA] = t.checked; if (!t.checked) delete br.quantites[idA]; }
  else if (act === 'qte') { br.quantites[idA] = t.value === '' ? '' : Math.max(0, Number(t.value)); if (t.value !== '') br.coches[idA] = true; }
  else if (act === 'date') {
    const d = analyserDate(t.value);
    const span = t.closest('.per');
    if (d === null) { br.invalides[idA] = true; br.dates[`_saisie_${idA}`] = t.value; } else {
      delete br.invalides[idA]; delete br.dates[`_saisie_${idA}`]; br.dates[idA] = d; t.value = afficherDate(d);
    }
    const p = d === null ? { niveau: 'invalide', texte: 'Date non reconnue' } : etatPeremption(d, centreDuContenant(c.id).alerteJours);
    span.className = `per ${p.niveau}`;
    span.querySelector('.per-txt').textContent = p.texte;
  } else if (act === 'remarque') br.remarque = t.value;
  if (['coche', 'qte', 'date', 'remarque'].includes(act)) {
    confirmer = '';
    const bouton = zone.querySelector('[data-act="valider"]');
    if (bouton) bouton.textContent = `Valider « ${c.nom} »`;
    sauver.brouillons(brouillons);
    if (a) majLigne(c, a);
    return;
  }
  // Gestion
  if (act === 'c-nom') { c.nom = t.value.trim(); enregistrer(c, false); return; }
  if (act === 'c-cat') { c.categorie = t.value; enregistrer(c, false); return; }
  if (act === 'c-numero') {
    const n = Number(t.value);
    if (!Number.isInteger(n) || n < 1) { t.value = c.numero || ''; return; }
    const doublon = Object.values(structure.contenants).find((x) => x.id !== c.id && x.source === c.source && x.numero === n && estExemplaireNumerote(structure.contenants, x));
    if (doublon) { avis = { texte: `Le n° ${n} est déjà pris par « ${doublon.nom} » (${arbre.cheminNoms(doublon.parent)}).`, type: 'erreur' }; rendre({ garder: true }); return; }
    c.numero = n; enregistrer(c); return;
  }
  if (act === 'c-scel') { if (t.checked) c.scellable = true; else delete c.scellable; enregistrer(c); return; }
  if (act === 'c-lieu') { if (t.value) c.lieu = true; else delete c.lieu; enregistrer(c); return; }
  if (act === 'c-centre') { c.centre = t.value; enregistrer(c); return; }
  if (act === 'c-parent' && t.value) {
    if (arbre.creeraitCycle(c.id, t.value)) return;
    c.parent = t.value; c.ordre = arbre.enfants(t.value).length; enregistrer(c);
    avis = { texte: `Déplacé dans ${arbre.cheminNoms(t.value)}.`, type: 'ok' }; rendre({ garder: true }); return;
  }
  if (!a) return;
  if (act === 'art-nom') a.nom = t.value.trim();
  if (act === 'art-qte') a.quantite = t.value.trim();
  if (act === 'art-per') a.peremption = t.checked;
  if (act === 'art-min') { if (t.checked) a.quantiteMin = true; else delete a.quantiteMin; }
  if (act === 'art-fac') { if (t.checked) a.facultatif = true; else delete a.facultatif; }
  if (act === 'art-param') {
    const cle = t.dataset.cle;
    if (cle === 'unite') { if (t.value.trim()) a.unite = t.value.trim(); else delete a.unite; } else {
      const n = Number(t.value.replace(',', '.'));
      if (t.value.trim() === '' || !Number.isFinite(n)) delete a[cle]; else a[cle] = n;
    }
    enregistrer(c); return;
  }
  if (act === 'art-vue') { if (t.value) a.vue = t.value; else delete a.vue; enregistrer(c); return; }
  enregistrer(c, false);
}

function surEnvoi(ev) {
  ev.preventDefault();
  const f = ev.target;
  const donnees = Object.fromEntries(new FormData(f));
  const nom = String(donnees.nom || '').trim();
  switch (f.dataset.form) {
    case 'connexion':
      envoyerFormulaire(f, { action: 'connexion', email: donnees.email, mdp: donnees.mdp }, ouvrirSession); break;
    case 'demande':
      envoyerFormulaire(f, { action: 'demanderAcces', nom, prenom: donnees.prenom, centre: donnees.centre, email: donnees.email, fonction: donnees.fonction }, (r) => {
        avis = { texte: r.message, type: 'ok' }; aller('#connexion');
      }); break;
    case 'conducteur': {
      const conducteur = { nom, prenom: String(donnees.prenom || '').trim() };
      prefs.conducteur = conducteur; prefs.centre = donnees.centre; sauver.prefs(prefs);
      envoyerFormulaire(f, { action: 'demanderAccesTemporaire', ...conducteur, centre: donnees.centre, referent: donnees.referent }, (r) => {
        sauver.accesTemp({ demande: r.demande, cle: r.cle, referent: r.referent, ...conducteur });
        avis = { texte: r.message, type: 'ok' }; rendre();
      }); break;
    }
    case 'oubli':
      envoyerFormulaire(f, { action: 'oubli', email: donnees.email }, (r) => { avis = { texte: r.message, type: 'ok' }; aller('#connexion'); }); break;
    case 'mdp': {
      if (donnees.mdp !== donnees.mdp2) { avis = { texte: 'Les deux mots de passe ne sont pas identiques.', type: 'erreur' }; rendre(); return; }
      const r = route();
      envoyerFormulaire(f, { action: 'creerMotDePasse', lien: r.lien, mdp: donnees.mdp }, (x) => {
        history.replaceState(null, '', location.pathname); // le lien ne sert qu'une fois : on l'enlève de l'adresse
        ouvrirSession(x);
      }); break;
    }
    case 'agent':
      if (!nom) return;
      agent = { nom, qualite: donnees.qualite || '' }; sauver.agent(agent);
      avis = { texte: `Bonjour ${nom}.`, type: 'ok' }; rendre(); break;
    case 'ajout-lieu': {
      if (!nom) return;
      const id = ajouterContenant('', nom, { lieu: true }); location.hash = `#inv=${id}`; break;
    }
    case 'ajout-vecteur': {
      if (!nom) return;
      const id = ajouterContenant('', nom); location.hash = `#inv=${id}`; break;
    }
    case 'ajout-exemplaire': {
      const c = contenantCourant();
      const type = arbre.contenant(donnees.type);
      if (!c || !nom || !type || !typesPossibles(c).some((x) => x.id === type.id)) return;
      const ex = appliquer((t) => {
        const freres = arbre.enfants(c.id);
        const x = copierDepuisModele(t, type, c.id, freres.length ? Math.max(...freres.map((y) => y.ordre)) + 1 : 0);
        x.nom = nom;
        if (!x.categorie) x.categorie = 'mobile';
        return x;
      });
      avis = { texte: `« ${nom} » ajouté, copie de « ${type.nom} ».`, type: 'ok' };
      location.hash = `#inv=${ex.id}`; break;
    }
    case 'ajout-type': {
      if (!nom) return;
      const id = nouvelId();
      enregistrer({ id, parent: '', nom, ordre: arbre.types().length, categorie: 'mobile', modele: true, articles: [] }, false);
      location.hash = `#inv=${id}`; break;
    }
    case 'ranger-existant': {
      const c = contenantCourant();
      const x = arbre.contenant(donnees.id);
      if (!c || !x || !peutModifier() || arbre.creeraitCycle(x.id, c.id)) return;
      const avant = x.parent ? arbre.cheminNoms(x.parent) : '';
      x.parent = c.id; x.ordre = arbre.enfants(c.id).length;
      enregistrer(x, false);
      avis = { texte: `« ${x.nom}${texteNumero(x)} » rangé ici${avant ? ` (il était dans ${avant})` : ''}. Ses péremptions et son historique le suivent.`, type: 'ok' };
      rendre({ garder: true }); break;
    }
    case 'ajout-enfant': {
      const c = contenantCourant();
      if (!c || !nom) return;
      ajouterContenant(c.id, nom); avis = { texte: `« ${nom} » ajouté.`, type: 'ok' }; rendre({ garder: true }); break;
    }
    case 'ajout-centre': {
      if (!nom) return;
      const id = nouvelId();
      structure.centres[id] = normaliserCentre({ id, nom }); prefs.centre = id; prefs.choisi = true;
      sauver.structure(structure); sauver.prefs(prefs);
      mettreEnFile({ action: 'enregistrerCentre', centre: structure.centres[id] });
      avis = { texte: `Centre « ${nom} » ajouté.`, type: 'ok' }; rendre(); break;
    }
    case 'art-rapide': {
      const c = contenantCourant();
      if (!c || !peutModifier()) return;
      const lu = lireLigne(donnees.ligne);
      if (!lu) return;
      ajouterArticles(c, [lu]);
      const champ = zone.querySelector('[data-act="rapide"]');
      if (champ) { champ.focus({ preventScroll: true }); champ.scrollIntoView({ block: 'center' }); }
      break;
    }
    case 'art-liste': {
      const c = contenantCourant();
      if (!c || !peutModifier()) return;
      const n = ajouterArticles(c, lireListe(donnees.liste));
      if (n) { avis = { texte: `${pluriel(n, 'article')} ajouté${n > 1 ? 's' : ''}.`, type: 'ok' }; rendre({ garder: true }); }
      break;
    }
    case 'majper': majPeremption(f.dataset.c, f.dataset.a, String(donnees.date || '')); break;
    case 'pharma-lire': if (peutModifier()) lirePharmaSap(String(donnees.texte || '')); break;
    case 'pharma-inventaire': creerInventaire(donnees); break;
    default:
  }
}

function telecharger() {
  const blob = new Blob([exporter(structure, etat)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `checklist-sds84-${jour()}.json`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Export PharmSap en fichier : UTF-8, ou Windows-1252 (Excel) si le texte contient des caractères illisibles. */
function lireFichierPharma(fichier) {
  fichier.arrayBuffer().then((b) => {
    let texte = new TextDecoder('utf-8').decode(b);
    if (texte.includes('\uFFFD')) texte = new TextDecoder('windows-1252').decode(b);
    lirePharmaSap(texte);
  }).catch((err) => { avis = { texte: `Fichier illisible : ${err.message}`, type: 'erreur' }; rendre(); });
}

/** Ajoute les contenants d'un fichier d'ajout ; les vecteurs qu'il contient sont rattachés à la caserne choisie. */
function ajouterDepuisFichier(d) {
  const nouveaux = Object.values(d.structure.contenants).filter((c) => !structure.contenants[c.id]);
  nouveaux.forEach((c) => {
    if (c.categorie === 'primaire' && !c.parent) c.centre = prefs.centre;
    structure.contenants[c.id] = normaliser(c);
    mettreEnFile({ action: 'enregistrerContenant', contenant: structure.contenants[c.id] });
  });
  sauver.structure(structure); reconstruire();
  const vecteurs = nouveaux.filter((c) => c.categorie === 'primaire' && !c.parent).map((c) => c.nom);
  const texte = `${pluriel(nouveaux.length, 'contenant')} ajouté${nouveaux.length > 1 ? 's' : ''} à ${centreCourant().nom}${vecteurs.length ? ` (${vecteurs.join(', ')})` : ''}.`;
  avis = { texte, type: 'ok' };
  if (d.datesParNom) appliquerDatesParNom(d.datesParNom, nouveaux.length ? texte : '');
}

/** Dates de péremption d'un fichier, retrouvées par les noms (vecteur › contenants › article) dans le centre choisi. */
function appliquerDatesParNom({ vecteur, lignes }, avant) {
  if (!voitPer()) { avis = { texte: `${avant} Dates de péremption non reprises : votre compte n'y a pas accès.`, type: 'attention' }; return; }
  const v = arbre.racines(prefs.centre).find((x) => nomComparable(x.nom) === nomComparable(vecteur));
  if (!v) { avis = { texte: `${avant} Dates non reprises : « ${vecteur} » n'existe pas dans ${centreCourant().nom}.`, type: 'attention' }; return; }
  const { trouves, manquants } = placerDatesParNom(arbre, v.id, lignes);
  const maintenant = new Date().toISOString();
  let changees = 0;
  for (const x of trouves) {
    const date = dateValide(String(x.date)) ? String(x.date) : analyserDate(String(x.date));
    if (!date) { manquants.push(x); continue; }
    const cle = `${x.contenant}/${x.article}`;
    if ((etat.peremptions[cle] || {}).date === date) continue;
    etat.peremptions[cle] = { date, maj: maintenant, agent: nomAgent() };
    mettreEnFile({ action: 'majPeremption', contenant: x.contenant, article: x.article, agent: nomAgent(), detail: { nom: x.nom, peremption: date } });
    changees++;
  }
  sauver.etat(etat);
  if (manquants.length) console.warn('Dates sans article correspondant :', manquants);
  const liste = manquants.slice(0, 5).map((l) => `« ${l.article} »`).join(', ');
  avis = {
    texte: `${avant ? `${avant} ` : ''}${v.nom} : ${pluriel(changees, 'date de péremption mise', 'dates de péremption mises')} à jour${trouves.length > changees ? ` (${trouves.length - changees} déjà à jour)` : ''}.${manquants.length ? ` ${pluriel(manquants.length, 'ligne')} sans article correspondant : ${liste}${manquants.length > 5 ? '…' : ''}.` : ''}`,
    type: manquants.length ? 'attention' : 'ok',
  };
}

function lireSauvegarde(fichier) {
  if (!fichier) return;
  fichier.text().then((texte) => {
    const d = importer(texte);
    if (d.ajout) { ajouterDepuisFichier(d); return; }
    structure = d.structure; etat = d.etat;
    if (!structure.centres[prefs.centre]) prefs.centre = Object.keys(structure.centres)[0] || '';
    sauver.structure(structure); sauver.etat(etat); sauver.prefs(prefs);
    if (avecServeur()) { mettreToutEnFile(structure, etat); lancerSynchro(); }
    reconstruire(); avis = { texte: avecServeur() ? 'Sauvegarde importée et envoyée au serveur.' : 'Sauvegarde importée.', type: 'ok' };
  }).catch((err) => { avis = { texte: `Import impossible : ${err.message}`, type: 'erreur' }; }).finally(() => rendre());
}

demarrer();
