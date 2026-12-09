// Dates de péremption. Repris de MySMUR (inventaires.js : jour, analyserDate, afficherDate,
// joursRestants, etatPeremption), rendu pur : « aujourd'hui » et le seuil sont passés en paramètre.
// Format stocké : '' (aucune date) | 'AAAA-MM' (valable jusqu'au dernier jour du mois) | 'AAAA-MM-JJ'.

export const FORMAT_DATE = /^\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?$/;

/** Jour local au format AAAA-MM-JJ. */
export function jour(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Date saisie au clavier numérique : « 0327 » ou « 03/2027 » (fin de mois),
 * « 15032027 » ou « 15/03/27 » (jour précis). Renvoie « 2027-03 », « 2027-03-15 »,
 * '' (champ vidé) ou null (saisie non reconnue).
 */
export function analyserDate(saisie) {
  const texte = String(saisie || '');
  if (!texte.trim()) return '';
  const chiffres = texte.replace(/\D/g, '');
  if (!chiffres) return null;
  const essais = [];
  if (chiffres.length === 4) essais.push([0, chiffres.slice(0, 2), `20${chiffres.slice(2)}`]);
  if (chiffres.length === 6) {
    essais.push([0, chiffres.slice(0, 2), chiffres.slice(2)]);
    essais.push([chiffres.slice(0, 2), chiffres.slice(2, 4), `20${chiffres.slice(4)}`]);
  }
  if (chiffres.length === 8) essais.push([chiffres.slice(0, 2), chiffres.slice(2, 4), chiffres.slice(4)]);
  for (const [j, m, a] of essais) {
    const mois = Number(m);
    const annee = Number(a);
    const jourMois = Number(j);
    if (mois < 1 || mois > 12 || annee < 2000 || annee > 2100) continue;
    if (!j) return `${a}-${m}`;
    if (jourMois >= 1 && jourMois <= new Date(annee, mois, 0).getDate()) return `${a}-${m}-${j}`;
  }
  return null;
}

/** Vraie date du calendrier (refuse le 31/02, que la seule expression régulière accepterait). */
export function dateValide(iso) {
  if (iso === '') return true;
  if (!FORMAT_DATE.test(String(iso))) return false;
  const [a, m, j] = iso.split('-').map(Number);
  return !j || j <= new Date(a, m, 0).getDate();
}

export function afficherDate(iso) {
  if (!iso) return '';
  const [a, m, j] = iso.split('-');
  return j ? `${j}/${m}/${a}` : `${m}/${a}`;
}

/**
 * Jours avant la fin de validité (négatif : périmé). « 2027-03 » vaut jusqu'au 31 mars.
 * Calcul en jours entiers UTC, indépendant des changements d'heure (amélioration proposée par le document MySMUR).
 */
export function joursRestants(iso, aujourdhui = jour()) {
  const [a, m, j] = iso.split('-').map(Number);
  const fin = j ? Date.UTC(a, m - 1, j) : Date.UTC(a, m, 0);
  const [ra, rm, rj] = aujourdhui.split('-').map(Number);
  return Math.round((fin - Date.UTC(ra, rm - 1, rj)) / 86400000);
}

/** Niveau : 'sans-date' | 'perime' | 'proche' | 'ok'. Le seuil est inclus (30 j restants = proche). */
export function etatPeremption(iso, seuil = 30, aujourdhui = jour()) {
  if (!iso) return { niveau: 'sans-date', texte: 'Date à saisir', jours: null };
  const jours = joursRestants(iso, aujourdhui);
  if (jours < 0) return { niveau: 'perime', texte: 'Périmé', jours };
  if (jours <= seuil) return { niveau: 'proche', texte: jours === 0 ? 'Expire aujourd\'hui' : `Expire dans ${jours} j`, jours };
  return { niveau: 'ok', texte: '', jours };
}
