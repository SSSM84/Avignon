// Tests du modèle : node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyserDate, afficherDate, joursRestants, etatPeremption, dateValide } from '../js/dates.js';
import { Arbre, bilan, apresValidation, articleIncomplet, alertesPeremption, normaliser, verifEnCours, placerDatesParNom } from '../js/arbre.js';

const AUJ = '2026-11-29';

test('saisie des dates (matrice de l\'annexe A du document MySMUR)', () => {
  for (const s of ['0327', '03/2027', '032027']) assert.equal(analyserDate(s), '2027-03');
  for (const s of ['15032027', '15/03/27']) assert.equal(analyserDate(s), '2027-03-15');
  assert.equal(analyserDate('29022028'), '2028-02-29');
  assert.equal(analyserDate('31022027'), null);
  assert.equal(analyserDate('1326'), null);
  assert.equal(analyserDate('abc'), null);
  assert.equal(analyserDate(''), '');
  assert.equal(analyserDate('  '), '');
  assert.equal(analyserDate('0199'), '2099-01');
  assert.equal(afficherDate('2027-03'), '03/2027');
  assert.equal(afficherDate('2027-03-15'), '15/03/2027');
});

test('jours restants et niveaux (seuil 30 j, aujourd\'hui 29/11/2026)', () => {
  const cas = [['2026-10', -29, 'perime'], ['2026-11-28', -1, 'perime'], ['2026-11-29', 0, 'proche'],
    ['2026-11', 1, 'proche'], ['2026-12-29', 30, 'proche'], ['2026-12-30', 31, 'ok'], ['2027-03', 122, 'ok']];
  for (const [iso, jours, niveau] of cas) {
    assert.equal(joursRestants(iso, AUJ), jours, iso);
    assert.equal(etatPeremption(iso, 30, AUJ).niveau, niveau, iso);
  }
  assert.equal(etatPeremption('', 30, AUJ).niveau, 'sans-date');
  assert.equal(etatPeremption('2026-11-29', 30, AUJ).texte, 'Expire aujourd\'hui');
});

test('validation calendaire', () => {
  assert.equal(dateValide('2027-02-31'), false);
  assert.equal(dateValide('2028-02-29'), true);
  assert.equal(dateValide('2027-13'), false);
  assert.equal(dateValide(''), true);
});

// Arbre à 4 niveaux : vecteur › cellule › sac › poche
function arbreTest() {
  const t = {};
  const ajout = (c) => { t[c.id] = normaliser(c); };
  ajout({ id: 'vli1aaaa', parent: '', nom: 'VLI 1', categorie: 'primaire', centre: 'avignon' });
  ajout({ id: 'cel1aaaa', parent: 'vli1aaaa', nom: 'Coffre', categorie: 'immobile', articles: [{ id: 'a1', nom: 'Couverture', quantite: '2' }] });
  ajout({ id: 'sac1aaaa', parent: 'cel1aaaa', nom: 'Sac ISP', categorie: 'mobile' });
  ajout({ id: 'poc1aaaa', parent: 'sac1aaaa', nom: 'Poche perfusion', ordre: 1, articles: [
    { id: 'p1', nom: 'NaCl 250 mL', quantite: '2', peremption: true },
    { id: 's1', nom: 'Cathéters', separateur: true },
    { id: 'p2', nom: 'KT 20G', quantite: '4', quantiteMin: true, peremption: true }] });
  ajout({ id: 'poc2aaaa', parent: 'sac1aaaa', nom: 'Poche ventilation', ordre: 0, articles: [{ id: 'v1', nom: 'BAVU', quantite: '1' }] });
  ajout({ id: 'vieuxaaa', parent: 'sac1aaaa', nom: 'Supprimée', supprime: true, articles: [{ id: 'x', nom: 'x' }] });
  return new Arbre(t);
}

test('parcours : enfants triés, chemin, descendants, vecteur et centre', () => {
  const a = arbreTest();
  assert.deepEqual(a.enfants('sac1aaaa').map((c) => c.id), ['poc2aaaa', 'poc1aaaa']);
  assert.equal(a.cheminNoms('poc1aaaa'), 'VLI 1 › Coffre › Sac ISP › Poche perfusion');
  assert.equal(a.descendants('vli1aaaa').length, 5);
  assert.equal(a.primaireDe('poc1aaaa').id, 'vli1aaaa');
  assert.equal(a.centreDe('poc1aaaa'), 'avignon');
  assert.equal(a.creeraitCycle('cel1aaaa', 'poc1aaaa'), true);
  assert.equal(a.creeraitCycle('poc1aaaa', 'cel1aaaa'), false);
});

test('bilan récursif, avancement et remontée après validation', () => {
  const a = arbreTest();
  const etat = { verifs: {}, peremptions: { 'poc1aaaa/p1': { date: '2026-11' } } };
  const ctx = { etat, seuil: 30, aujourdhui: AUJ };
  let b = bilan(a, 'vli1aaaa', ctx);
  assert.equal(b.total, 3);
  assert.equal(b.classe, 'afaire');
  assert.equal(b.proches, 1);
  assert.equal(b.sansDate, 1);

  const v = (manquants = []) => ({ date: '2026-11-29T08:00:00', agent: 'X', manquants, remarque: '' });
  etat.verifs.poc2aaaa = v();
  // Une poche faite, l'autre non : on reste dans le sac.
  assert.equal(apresValidation(a, a.contenant('poc2aaaa'), ctx), 'sac1aaaa');
  etat.verifs.poc1aaaa = v([{ id: 'p2', nom: 'KT 20G (3/≥4)' }]);
  // Le sac est complet, le coffre ne l'est pas (sa propre liste) : on remonte au coffre.
  assert.equal(apresValidation(a, a.contenant('poc1aaaa'), ctx), 'cel1aaaa');
  etat.verifs.cel1aaaa = v();
  assert.equal(apresValidation(a, a.contenant('cel1aaaa'), ctx), 'vli1aaaa');
  b = bilan(a, 'vli1aaaa', ctx);
  assert.equal(b.complet, true);
  assert.equal(b.classe, 'fait anomalie');
  assert.equal(b.manquants, 1);

  // Le lendemain, tout est à refaire (périodicité 1 jour) ; avec une périodicité de 7 jours, non.
  assert.equal(bilan(a, 'vli1aaaa', { ...ctx, aujourdhui: '2026-11-30' }).faits, 0);
  assert.equal(bilan(a, 'vli1aaaa', { ...ctx, aujourdhui: '2026-12-05', periodicite: 7 }).faits, 3);
  assert.equal(verifEnCours(etat.verifs.cel1aaaa, '2026-12-06', 7), null);
});

test('manquant : non coché, quantité exacte ou minimale, facultatif', () => {
  assert.equal(articleIncomplet({ ok: false }), true);
  assert.equal(articleIncomplet({ ok: false, facultatif: true }), false);
  assert.equal(articleIncomplet({ ok: true, attendu: 4, quantite: 3 }), true);
  assert.equal(articleIncomplet({ ok: true, attendu: 4, quantite: 5 }), true);
  assert.equal(articleIncomplet({ ok: true, attendu: 4, quantite: 5, min: true }), false);
  assert.equal(articleIncomplet({ ok: true, attendu: 4, quantite: 4 }), false);
});

test('alertes de péremption triées de la plus urgente', () => {
  const a = arbreTest();
  const etat = { verifs: {}, peremptions: { 'poc1aaaa/p1': { date: '2026-12-20' }, 'poc1aaaa/p2': { date: '2026-10' } } };
  const al = alertesPeremption(a, a.vecteurs('avignon'), { etat, seuil: 30, aujourdhui: AUJ });
  assert.deepEqual(al.map((x) => x.a.id), ['p2', 'p1']);
  assert.equal(alertesPeremption(a, a.vecteurs('autre'), { etat, seuil: 30, aujourdhui: AUJ }).length, 0);
});

test('contenant scellé : validé sur la base de la dernière vérification', async () => {
  const { Arbre, verifsParScelle } = await import('../js/arbre.js');
  const t = {
    sac: { id: 'sacaaaa1', parent: '', nom: 'Sac', ordre: 0, scellable: true, articles: [] },
    p1: { id: 'pocheaa1', parent: 'sacaaaa1', nom: 'Poche 1', ordre: 0, articles: [{ id: 'arta0001', nom: 'Garrot', quantite: '2' }, { id: 'arta0002', nom: 'Adré', quantite: '1', peremption: true }] },
    p2: { id: 'pocheaa2', parent: 'sacaaaa1', nom: 'Poche 2', ordre: 1, articles: [{ id: 'arta0003', nom: 'Ciseaux', quantite: '1' }] },
  };
  const contenants = Object.fromEntries(Object.values(t).map((c) => [c.id, c]));
  const arbre = new Arbre(contenants);
  const etat = { verifs: { pocheaa1: { date: '2026-12-01T08:00:00Z', agent: 'X', manquants: [{ id: 'arta0001', nom: 'Garrot' }] } },
    peremptions: { 'pocheaa1/arta0002': { date: '2027-03-31' } }, historique: [] };
  const r = verifsParScelle(arbre, arbre.contenant('sacaaaa1'), { etat, aujourdhui: '2026-12-20', periodicite: 1 });
  assert.equal(r.length, 2);
  assert.deepEqual(r[0].manquants.map((a) => a.id), ['arta0001']);
  assert.equal(r[0].articles[1].peremption, '2027-03-31');
  assert.match(r[0].remarque, /^Scellé : validé sur la base de la vérification du/);
  assert.equal(r[1].manquants.length, 0);
  assert.match(r[1].remarque, /réputé complet/);
});

test('scellé : cadenas seulement si tout le contenu a été validé par le scellé', async () => {
  const { Arbre, sousScelle, verifsParScelle } = await import('../js/arbre.js');
  const C = {
    sacaaaa1: { id: 'sacaaaa1', parent: '', nom: 'Sac', ordre: 0, scellable: true, articles: [] },
    pocheaa1: { id: 'pocheaa1', parent: 'sacaaaa1', nom: 'Poche', ordre: 0, articles: [{ id: 'arta0001', nom: 'Garrot', quantite: '1' }] },
  };
  const arbre = new Arbre(C);
  const ctx = { etat: { verifs: {}, peremptions: {}, historique: [] }, aujourdhui: '2026-12-20', periodicite: 1 };
  assert.equal(sousScelle(arbre, C.sacaaaa1, ctx), false);
  ctx.etat.verifs.pocheaa1 = { date: '2026-12-20T09:00:00', agent: 'X', manquants: [], remarque: '' };
  assert.equal(sousScelle(arbre, C.sacaaaa1, ctx), false); // ouvert et vérifié
  const [x] = verifsParScelle(arbre, C.sacaaaa1, { ...ctx, etat: { ...ctx.etat, verifs: {} } });
  ctx.etat.verifs.pocheaa1 = { date: '2026-12-20T09:00:00', agent: 'X', manquants: [], remarque: x.remarque }; // relu du serveur
  assert.equal(sousScelle(arbre, C.sacaaaa1, ctx), true);
});

test('dates de péremption désignées par les noms (accents et casse ignorés)', () => {
  const c = (id, parent, nom, articles = []) => normaliser({ id, parent, nom, categorie: parent ? 'mobile' : 'primaire', articles });
  const a = new Arbre({
    vlm001: c('vlm001', '', 'VLM 1'),
    sac001: c('sac001', 'vlm001', 'Sac adulte'),
    amp001: c('amp001', 'sac001', 'Ampoulier VLI', [{ id: 'art001', nom: 'Atropine 1 mg inj', peremption: true }, { id: 'sep001', nom: 'Titre', separateur: true }]),
  });
  const r = placerDatesParNom(a, 'vlm001', [
    { chemin: ['SAC ADULTE', 'Ampoulier  VLI'], article: 'atropine 1 mg INJ', date: '2027-05' },
    { chemin: ['Sac adulte', 'Ampoulier VLI'], article: 'Titre', date: '2027-05' },
    { chemin: ['Sac pédiatrique'], article: 'Atropine 1 mg inj', date: '2027-05' },
    { chemin: ['Ailleurs', 'Ampoulier VLI'], article: 'Atropine 1 mg inj', date: '2027-06' },
  ]);
  assert.deepEqual(r.trouves.map((x) => x.date), ['2027-05', '2027-06']);
  assert.deepEqual(r.trouves[0], { contenant: 'amp001', article: 'art001', nom: 'Atropine 1 mg inj', date: '2027-05' });
  assert.equal(r.manquants.length, 2);
});
