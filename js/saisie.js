// Saisie rapide des listes d'articles (mode « Modifier ») : une ligne de texte libre devient un article.
// Fonctions pures, sans DOM, testées dans tests/saisie.test.mjs.
//
//   « 2 Cathéter 18G »          → Cathéter 18G, quantité 2
//   « Cathéter 18G x2 », « … (2) », « Cathéter 18G<tab>2 » (copie d'un tableau Word/Excel) → idem
//   « ≥10 Compresses », « 10+ Compresses », « min 10 Compresses » → quantité minimale 10
//   « Ciseaux (fac) », « Ciseaux ? »  → facultatif
//   « Lampe (per) », « Lampe * »     → suivi en péremption
//   « # Cathéters », « Cathéters : », « CATHÉTERS : » → intertitre ; « --- » → séparation sans titre
// Un nombre suivi d'une unité (« 10 mL », « 5 % ») fait partie du nom, ce n'est pas une quantité.

const UNITE = /^(%|m?l\b|ml\b|cl\b|mg\b|g\b|µg\b|mcg\b|ui\b|cm\b|mm\b|ch\b|fr\b|gauge\b|mmol\b|meq\b|kg\b|°)/i;
const PUCE = /^\s*(?:[-–•*·▪►]|\d+[.)](?=\s))\s*/;

export const simplifier = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Lit une ligne. Rend null (ligne vide), { separateur: true, nom } ou
 * { nom, quantite, quantiteMin?, facultatif?, peremption? } — peremption n'est présent que si la ligne le dit.
 */
export function lireLigne(ligne) {
  let t = String(ligne || '').replace(/\u00a0/g, ' ');
  // Tableau collé : « nom<tab>quantité » (les autres colonnes sont ignorées).
  let qteColonne = null;
  if (t.includes('\t')) {
    const cols = t.split('\t').map((x) => x.trim()).filter(Boolean);
    const iQte = cols.findIndex((x, i) => i > 0 && /^(≥|>=)?\s*\d+\s*\+?$/.test(x));
    if (iQte > 0) { qteColonne = cols[iQte]; t = cols.slice(0, iQte).join(' '); } else t = cols.join(' ');
  }
  t = t.trim();
  if (!t) return null;
  if (/^(-{3,}|_{3,}|={3,}|\*{3,})$/.test(t)) return { separateur: true, nom: '' }; // « --- » : séparation sans titre
  if (/^#+/.test(t)) { const nom = t.replace(/^#+\s*/, '').trim(); return nom ? { separateur: true, nom } : null; }
  t = t.replace(PUCE, '').trim();
  if (/^[^:]+:\s*$/.test(t) && !/\d+\s*:\s*$/.test(t)) return { separateur: true, nom: t.replace(/\s*:\s*$/, '') };

  const art = {};
  const drapeau = (re, cle) => { if (re.test(t)) { art[cle] = true; t = t.replace(re, ' ').trim(); } };
  drapeau(/\s*\((?:fac|facultatif|option(?:nel)?)\)\s*$|\s+\?$|\s+facultatif$/i, 'facultatif');
  drapeau(/\s*\((?:per|pér|péremption|peremption|date)\)\s*$|\s+\*$/i, 'peremption');
  drapeau(/\s*\((?:fac|facultatif|option(?:nel)?)\)\s*$|\s+\?$|\s+facultatif$/i, 'facultatif');

  let qte = null; let min = false;
  const lire = (texte) => {
    const m = /^(≥|>=|min\.?)?\s*(\d+)\s*(\+)?$/i.exec(texte.trim());
    if (!m) return false;
    qte = m[2]; min = Boolean(m[1] || m[3]); return true;
  };
  if (qteColonne) lire(qteColonne);
  let m;
  if (qte === null && (m = /^(≥|>=|min\.?\s*)?\s*(\d+)\s*(\+)?\s*(?:[x×*]\s+|[x×]\s*(?=\D)|\s+)(.+)$/i.exec(t)) && !UNITE.test(m[4]) && /[A-Za-zÀ-ÿ]/.test(m[4][0])) {
    qte = m[2]; min = Boolean(m[1] || m[3]); t = m[4];
  } else if (qte === null && (m = /^(.+?)\s*(?:[x×]\s*(≥|>=)?\s*(\d+)\s*(\+)?|\(\s*(≥|>=)?\s*(\d+)\s*(\+)?\s*\))$/i.exec(t))) {
    qte = m[3] || m[6]; min = Boolean(m[2] || m[4] || m[5] || m[7]); t = m[1];
  } else if (qte === null && (m = /^(.+?)\s*[:–-]\s*(≥|>=)?\s*(\d+)\s*(\+)?$/.exec(t))) {
    qte = m[3]; min = Boolean(m[2] || m[4]); t = m[1];
  }
  const nom = t.replace(/\s+/g, ' ').trim();
  if (!nom) return null;
  return { nom, quantite: qte === null ? '' : String(Number(qte)), ...(min ? { quantiteMin: true } : {}), ...art };
}

/** Lit un texte collé (une ligne par article) ; les lignes vides sont sautées. */
export const lireListe = (texte) => String(texte || '').split(/\r?\n/).map(lireLigne).filter(Boolean);

/**
 * Complète un article lu avec la dotation pharmacie et les choix par défaut :
 * produit connu de la base → péremption suivie, quantité = stock mini si la ligne n'en donne pas.
 * produits : [{ nom, stockMini }] ; peremption : réglage par défaut de la saisie rapide.
 */
export function completerArticle(lu, { produits = [], peremption = false } = {}) {
  if (!lu || lu.separateur) return lu;
  const p = produits.find((x) => simplifier(x.nom) === simplifier(lu.nom));
  const quantite = lu.quantite || (p && p.stockMini > 0 ? String(p.stockMini) : '1');
  return { ...lu, nom: p ? p.nom : lu.nom, quantite, peremption: lu.peremption ?? (p ? true : peremption) };
}

/** Déplace l'élément d'identifiant id à la place de celui d'identifiant vers (glisser-déposer). Rend true si l'ordre change. */
export function deplacerVers(liste, id, vers) {
  const i = liste.findIndex((x) => x.id === id);
  const j = liste.findIndex((x) => x.id === vers);
  if (i < 0 || j < 0 || i === j) return false;
  const [x] = liste.splice(i, 1);
  liste.splice(j, 0, x);
  return true;
}

/**
 * Suggestions de noms pour ce qui est en cours de frappe : chaque mot tapé doit commencer un mot du nom
 * (« cath 18 » → « CATHETER IV 18G »), accents et casse ignorés. La quantité tapée devant est ignorée.
 */
export function chercher(noms, saisie, max = 8) {
  const lu = lireLigne(saisie);
  if (!lu || lu.separateur) return [];
  const mots = simplifier(lu.nom).split(' ').filter(Boolean);
  if (!mots.length) return [];
  const debut = mots[0];
  return noms
    .map((n) => ({ n, mots: simplifier(n).split(/[\s/()\-,.]+/).filter(Boolean) }))
    .filter((x) => mots.every((m) => x.mots.some((w) => w.startsWith(m))))
    .sort((a, b) => (b.mots[0].startsWith(debut) - a.mots[0].startsWith(debut)) || a.n.localeCompare(b.n, 'fr'))
    .slice(0, max).map((x) => x.n);
}
