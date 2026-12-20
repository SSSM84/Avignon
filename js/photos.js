// Photos des contenants, repris de MySMUR (Photos, obtenirPhoto, prechargerPhotos).
// Une photo est une data: URL JPEG gardée dans IndexedDB sous son identifiant :
// 'local-…' tant qu'elle n'est pas envoyée, puis l'identifiant du fichier Drive.

const memoire = new Map();
let base = null;

function ouvrir() {
  if (!base) {
    base = new Promise((ok, ko) => {
      const r = indexedDB.open('checklist-sds84', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('photos');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ko(r.error);
    });
  }
  return base;
}

function transaction(mode, faire) {
  return ouvrir().then((db) => new Promise((ok, ko) => {
    const t = db.transaction('photos', mode);
    const r = faire(t.objectStore('photos'));
    t.oncomplete = () => ok(r.result);
    t.onerror = () => ko(t.error);
    t.onabort = () => ko(t.error);
  }));
}

export const Photos = {
  /** Photo déjà chargée : affichée sans attente. */
  enMemoire: (id) => memoire.get(id) || '',
  async lire(id) {
    if (!id) return '';
    if (memoire.has(id)) return memoire.get(id);
    try {
      const v = await transaction('readonly', (m) => m.get(id));
      if (v) memoire.set(id, v);
      return v || '';
    } catch (e) { return ''; }
  },
  async ecrire(id, donnees) {
    memoire.set(id, donnees); // au pire, la photo reste disponible jusqu'à la fermeture de l'appli
    try { await transaction('readwrite', (m) => m.put(donnees, id)); } catch (e) { /* stockage indisponible */ }
  },
  async supprimer(id) {
    memoire.delete(id);
    try { await transaction('readwrite', (m) => m.delete(id)); } catch (e) { /* stockage indisponible */ }
  },
  async cles() {
    try { return await transaction('readonly', (m) => m.getAllKeys()); } catch (e) { return [...memoire.keys()]; }
  },
};

export const estLocale = (id) => String(id || '').startsWith('local-');

/** Réduit une photo prise au téléphone (plus grand côté 1280 px, JPEG 0,72) : environ 150 à 300 Ko. */
export function reduire(fichier, cote = 1280, qualite = 0.72) {
  return new Promise((ok, ko) => {
    const url = URL.createObjectURL(fichier);
    const img = new Image();
    img.onload = () => {
      const r = Math.min(1, cote / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * r);
      c.height = Math.round(img.naturalHeight * r);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', qualite));
    };
    img.onerror = () => { URL.revokeObjectURL(url); ko(new Error('Image illisible')); };
    img.src = url;
  });
}

/** Identifiants des photos utilisées par la structure. */
export const photosDe = (contenants) => Object.values(contenants).filter((c) => !c.supprime)
  .flatMap((c) => [c.photo, c.vignette, ...(c.vues || []).map((v) => v.photo)]).filter(Boolean);
