// Bibliothèque de photos (Louis, 2026-12-20) : le dossier Drive « Photos » et ses sous-dossiers (VLM01, VLMHR,
// PHARMACIE, CONTENANTS TYPES…), proposés dans l'appli avec un aperçu. Toucher une photo l'ouvre en grand dans
// l'écran de recadrage ; « Annuler » y ramène à la bibliothèque. Réservé aux administrateurs (contrôlé par le serveur).
// choisirDansBibliotheque(options de recadrerPhoto) → data: URL JPEG recadrée, ou null.

import { appelerConnecte } from './synchro.js';
import { recadrerPhoto } from './recadrage.js';
import { Photos } from './photos.js';

const pagesBibliotheque = new Map(); // dossier → réponse du serveur (pages ajoutées les unes aux autres)
let dossierBibliotheque = ''; // dernier dossier ouvert : on y revient la fois suivante

const echapper = (s) => String(s ?? '').replace(/[&<>"']/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[x]));

async function demanderBibliotheque(requete) {
  const r = await appelerConnecte({ action: 'bibliotheque', ...requete });
  if (!r || !r.ok) throw new Error((r && r.erreur) || 'Bibliothèque indisponible');
  return r;
}

export function choisirDansBibliotheque(options = {}) {
  const ecran = document.createElement('div');
  ecran.className = 'bibliotheque';
  ecran.setAttribute('role', 'dialog');
  ecran.setAttribute('aria-modal', 'true');
  ecran.setAttribute('aria-label', 'Bibliothèque de photos');
  document.body.appendChild(ecran);
  document.body.classList.add('sans-defilement');
  let courant = null; // réponse affichée
  let message = '';
  let occupe = false;

  function afficher() {
    const d = courant;
    ecran.innerHTML = `
      <div class="recadrage-haut"><button type="button" class="bouton" data-b="fermer">Fermer</button>
        <strong>Bibliothèque de photos</strong>
        <button type="button" class="bouton" data-b="actualiser" aria-label="Actualiser la liste" title="Actualiser">↻</button></div>
      <div class="bibliotheque-corps">
        ${d ? `<nav class="fil" aria-label="Dossier">${d.chemin.map((x, i) => (i === d.chemin.length - 1
    ? `<strong>${echapper(x.nom)}</strong>` : `<button type="button" class="lien" data-dossier="${echapper(x.id)}">${echapper(x.nom)}</button> ›`)).join(' ')}</nav>` : ''}
        ${message ? `<p class="avis ${occupe ? '' : 'erreur'}" role="status">${echapper(message)}</p>` : ''}
        ${d && d.dossiers.length ? `<div class="bibliotheque-dossiers">${d.dossiers.map((x) => `<button type="button" class="dossier" data-dossier="${echapper(x.id)}"><span aria-hidden="true">📁</span> ${echapper(x.nom)}</button>`).join('')}</div>` : ''}
        ${d ? (d.images.length ? `<div class="bibliotheque-grille">${d.images.map((x) => `<button type="button" class="vignette-biblio" data-image="${echapper(x.id)}" title="${echapper(x.nom)}">
            ${x.apercu ? `<img src="${x.apercu}" alt="${echapper(x.nom)}" loading="lazy">` : `<span class="sans-apercu">${echapper(x.nom)}</span>`}</button>`).join('')}</div>`
    : (d.dossiers.length ? '' : '<p class="aide">Aucune photo dans ce dossier.</p>')) : ''}
        ${d && d.suite ? '<button type="button" class="bouton" data-b="plus">Afficher plus de photos</button>' : ''}
        <p class="aide">Touchez une photo pour l'ouvrir en grand, la recadrer et la redresser. La photo de la bibliothèque n'est pas modifiée.</p>
      </div>`;
  }

  async function ouvrir(dossier, { forcer = false } = {}) {
    if (!forcer && pagesBibliotheque.has(dossier)) { courant = pagesBibliotheque.get(dossier); message = ''; afficher(); return; }
    // Dossier déjà ouvert sur cet appareil : aperçus gardés en cache, affichés sans attendre (↻ pour actualiser).
    const garde = forcer ? null : await Photos.lire(`biblio:${dossier}`);
    if (garde && garde.dossier) {
      pagesBibliotheque.set(dossier, garde); courant = garde; dossierBibliotheque = garde.dossier.id; message = ''; afficher(); return;
    }
    occupe = true; message = 'Chargement des aperçus…'; afficher();
    try {
      const r = await demanderBibliotheque(dossier ? { dossier } : {});
      pagesBibliotheque.set(dossier, r); if (!dossier) pagesBibliotheque.set(r.dossier.id, r);
      Photos.ecrire(`biblio:${dossier}`, r); if (!dossier) Photos.ecrire(`biblio:${r.dossier.id}`, r);
      courant = r; dossierBibliotheque = r.dossier.id; message = '';
    } catch (err) { message = `Bibliothèque indisponible : ${err.message}`; }
    occupe = false; afficher();
  }

  return new Promise((ok) => {
    function fermer(resultat) {
      document.removeEventListener('keydown', clavier);
      ecran.remove();
      if (!document.querySelector('.recadrage, .bibliotheque')) document.body.classList.remove('sans-defilement');
      ok(resultat);
    }
    function clavier(ev) { if (ev.key === 'Escape' && !document.querySelector('.recadrage')) fermer(null); }
    document.addEventListener('keydown', clavier);
    ecran.addEventListener('click', async (ev) => {
      if (occupe) return;
      const t = ev.target.closest('[data-b], [data-dossier], [data-image]');
      if (!t) return;
      if (t.dataset.b === 'fermer') { fermer(null); return; }
      if (t.dataset.b === 'actualiser') { ouvrir(courant ? courant.dossier.id : dossierBibliotheque, { forcer: true }); return; }
      if (t.dataset.dossier) { ouvrir(t.dataset.dossier); return; }
      if (t.dataset.b === 'plus' && courant) {
        occupe = true; message = 'Chargement des aperçus…'; afficher();
        try {
          const r = await demanderBibliotheque({ dossier: courant.dossier.id, suite: courant.suite });
          courant = { ...courant, images: [...courant.images, ...r.images], suite: r.suite };
          pagesBibliotheque.set(courant.dossier.id, courant); Photos.ecrire(`biblio:${courant.dossier.id}`, courant); message = '';
        } catch (err) { message = `Bibliothèque indisponible : ${err.message}`; }
        occupe = false; afficher(); return;
      }
      if (t.dataset.image) {
        occupe = true; message = 'Ouverture de la photo…'; afficher();
        let photo = await Photos.lire(`biblio-photo:${t.dataset.image}`); // photo déjà ouverte sur cet appareil
        if (!photo) {
          try {
            const r = await appelerConnecte({ action: 'lireBibliotheque', id: t.dataset.image });
            if (!r || !r.ok) throw new Error((r && r.erreur) || 'Photo indisponible');
            photo = r.photo;
            Photos.ecrire(`biblio-photo:${t.dataset.image}`, photo);
          } catch (err) { message = `Photo indisponible : ${err.message}`; }
        }
        occupe = false; afficher();
        if (!photo) return;
        try {
          const resultat = await recadrerPhoto(photo, options);
          if (resultat) fermer(resultat);
        } catch (err) { message = `Photo impossible : ${err.message}`; afficher(); }
      }
    });
    ouvrir(dossierBibliotheque);
  });
}
