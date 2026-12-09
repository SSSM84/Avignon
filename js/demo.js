// Données de démonstration, FICTIVES : contenus et quantités inventés pour essayer l'appli,
// pas la dotation réelle des vecteurs du SDIS 84.

import { nouvelId, normaliser } from './arbre.js';
import { jour } from './dates.js';
import { copierDepuisModele } from './types.js';

export function donneesDemo(aujourdhui = new Date()) {
  const contenants = {};
  const peremptions = {};
  const plusJours = (n) => { const d = new Date(aujourdhui); d.setDate(d.getDate() + n); return jour(d); };
  const plusMois = (n) => { const d = new Date(aujourdhui.getFullYear(), aujourdhui.getMonth() + n, 1); return jour(d).slice(0, 7); };

  let ordre = 0;
  function noeud(parent, nom, categorie, articles = [], extra = {}) {
    const id = nouvelId();
    const liste = articles.map((a) => {
      if (typeof a === 'string') return { id: nouvelId(), nom: a, separateur: true };
      const [nomA, quantite, opts = {}] = a;
      const art = { id: nouvelId(), nom: nomA, quantite: String(quantite), peremption: Boolean(opts.per !== undefined), ...(opts.fac ? { facultatif: true } : {}), ...(opts.min ? { quantiteMin: true } : {}) };
      if (opts.per) peremptions[`${id}/${art.id}`] = { date: opts.per, maj: new Date(aujourdhui).toISOString(), agent: 'Démonstration' };
      return art;
    });
    contenants[id] = normaliser({ id, parent, nom, categorie, articles: liste, ordre: ordre++, ...extra });
    return id;
  }

  // ---- CS Avignon : VLI ----
  const vli = noeud('', 'VLI Avignon', 'primaire', [], { centre: 'avignon' });
  const coffre = noeud(vli, 'Coffre', 'immobile', [
    ['Défibrillateur semi-automatique', 1],
    ['Électrodes DSA adulte', 2, { per: plusMois(14) }],
    ['Électrodes DSA pédiatriques', 1, { per: plusJours(-6) }],
    ['Couverture de survie', 2, { min: true }],
    ['Gants nitrile (boîte)', 1],
  ]);
  noeud(vli, 'Cabine', 'immobile', [
    ['Lampe torche', 1], ['Gilet haute visibilité', 2], ['Tablette de transmission', 1, { fac: true }],
  ]);
  // Inventaire type (tronc commun départemental) : le sac ISP. Ses exemplaires sont copiés plus bas.
  const sac = noeud('', 'Sac ISP (type)', 'mobile', [], { scellable: true, modele: true });
  noeud(sac, 'Poche ventilation', '', [
    ['BAVU adulte', 1], ['BAVU pédiatrique', 1],
    ['Masque haute concentration adulte', 2, { per: plusMois(20) }],
    ['Jeu de canules de Guedel', 1, { per: plusMois(9) }],
    ['Aspirateur de mucosités manuel', 1],
  ]);
  noeud(sac, 'Poche perfusion', '', [
    'Cathéters',
    ['Cathéter 14G', 2, { per: plusMois(30) }],
    ['Cathéter 18G', 2, { per: plusMois(30) }],
    ['Cathéter 20G', 4, { min: true, per: plusJours(12) }],
    ['Cathéter 22G', 2, { per: '' }],
    'Solutés et pose',
    ['NaCl 0,9 % 250 mL', 2, { per: plusMois(11) }],
    ['Tubulure de perfusion', 2, { per: plusMois(26) }],
    ['Garrot veineux', 1],
    ['Pansement transparent', 4, { min: true, per: plusMois(18) }],
    ['Compresses stériles (sachet)', 10, { min: true, per: plusJours(25) }],
  ]);
  noeud(sac, 'Poche hémorragie', '', [
    ['Garrot tourniquet', 2], ['Pansement compressif d\'urgence', 2, { per: plusMois(40) }],
    ['Pansement hémostatique', 1, { per: plusJours(-40) }],
  ]);
  // Exemplaires du sac type : les dates saisies sur le type servent de dates de départ, puis le type n'en a plus.
  const exemplaire = (parent, nom) => {
    const racine = copierDepuisModele(contenants, contenants[sac], parent, 0);
    racine.nom = nom;
    const copies = [racine];
    for (let i = 0; i < copies.length; i++) Object.values(contenants).filter((x) => x.parent === copies[i].id).forEach((x) => copies.push(x));
    copies.forEach((x) => x.articles.forEach((a) => {
      const d = peremptions[`${x.source}/${a.id}`];
      if (d) peremptions[`${x.id}/${a.id}`] = { ...d };
    }));
    return racine;
  };
  exemplaire(coffre, 'Sac ISP rouge');

  noeud(coffre, 'Ampoulier ISP', 'mobile', [
    ['Adrénaline 1 mg/1 mL', 10, { per: plusMois(7) }],
    ['Paracétamol 1 g injectable', 2, { per: plusMois(22) }],
    ['Glucose 30 % 10 mL', 2, { per: plusJours(3) }],
    ['Naloxone 0,4 mg/1 mL', 2, { per: plusMois(15) }],
    ['Salbutamol 5 mg nébulisation', 4, { per: plusMois(5) }],
  ], { scellable: true });

  // ---- CS Avignon : VL médecin ----
  const vlm = noeud('', 'VL Médecin Avignon', 'primaire', [], { centre: 'avignon' });
  const coffreM = noeud(vlm, 'Coffre', 'immobile', [['Scope multiparamétrique', 1], ['Bouteille O2 portable', 1]]);
  const sacM = noeud(coffreM, 'Sac médecin', 'mobile', [], { scellable: true });
  noeud(sacM, 'Poche intubation', '', [
    ['Laryngoscope + lames', 1], ['Sonde d\'intubation 7', 1, { per: plusMois(16) }],
    ['Sonde d\'intubation 7,5', 1, { per: plusMois(16) }], ['Mandrin d\'intubation', 1, { per: plusJours(18) }],
    ['Filtre antibactérien', 2, { per: plusMois(28) }],
  ]);
  noeud(sacM, 'Ampoulier médecin', 'mobile', [
    ['Adrénaline 1 mg/1 mL', 10, { per: plusMois(7) }], ['Kétamine 50 mg/5 mL', 2, { per: plusMois(13) }],
    ['Midazolam 5 mg/1 mL', 2, { per: '' }], ['Amiodarone 150 mg/3 mL', 4, { per: plusMois(19) }],
  ], { scellable: true });

  // ---- CS Avignon : pharmacie (lieu de stockage, pas un véhicule) ----
  const pharma = noeud('', 'Pharmacie CS Avignon', 'primaire', [], { centre: 'avignon', lieu: true });
  const armoire = noeud(pharma, 'Armoire A', 'immobile', [
    'Étagère 1 : perfusion',
    ['NaCl 0,9 % 250 mL (carton)', 4, { min: true, per: plusMois(10) }],
    ['Cathéter 20G (boîte de 50)', 2, { min: true, per: plusJours(20) }],
    ['Tubulure de perfusion (sachet de 10)', 3, { min: true, per: plusMois(24) }],
    'Étagère 2 : pansements',
    ['Pansement hémostatique', 6, { min: true, per: plusMois(30) }],
    ['Compresses stériles (boîte)', 5, { min: true, per: plusJours(-2) }],
  ]);
  noeud(armoire, 'Tiroir médicaments', 'immobile', [
    ['Adrénaline 1 mg/1 mL (boîte de 10)', 3, { min: true, per: plusMois(8) }],
    ['Glucose 30 % 10 mL (boîte)', 2, { min: true, per: plusMois(14) }],
    ['Paracétamol 1 g injectable (boîte)', 2, { min: true, per: '' }],
  ]);
  noeud(pharma, 'Sacs de rechange', 'immobile', []);

  // ---- CS Carpentras : un VLI avec le même sac type, adapté localement ----
  const vliC = noeud('', 'VLI Carpentras', 'primaire', [], { centre: 'carpentras' });
  const coffreC = noeud(vliC, 'Coffre', 'immobile', [['Défibrillateur semi-automatique', 1], ['Couverture de survie', 2, { min: true }]]);
  const sacC = exemplaire(coffreC, 'Sac ISP bleu');
  const pocheC = Object.values(contenants).find((x) => x.parent === sacC.id && x.nom === 'Poche perfusion');
  pocheC.articles.find((a) => a.nom === 'Cathéter 20G').quantite = '6'; // adaptation locale
  pocheC.articles.splice(5, 0, { id: nouvelId(), nom: 'Cathéter 24G (pédiatrie)', quantite: '2', peremption: true });

  // Le type ne porte pas de dates : seules ses copies réelles en ont.
  Object.keys(peremptions).forEach((cle) => { const c = contenants[cle.split('/')[0]]; if (c && (c.modele || contenants[c.parent]?.modele)) delete peremptions[cle]; });

  return {
    structure: {
      version: 1,
      centres: {
        avignon: { id: 'avignon', nom: 'CS Avignon', alerteJours: 30, periodicite: 1 },
        carpentras: { id: 'carpentras', nom: 'CS Carpentras', alerteJours: 30, periodicite: 1 },
      },
      contenants,
    },
    etat: { verifs: {}, peremptions, historique: [] },
  };
}
