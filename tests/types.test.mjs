// Tests des inventaires types et de la répercussion avec adaptations locales.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliser, Arbre, bilan } from '../js/arbre.js';
import { copierDepuisModele, repercuter, repercuterEnChaine, personnalisations, enRetard, exemplairesReels, racineExemplaire } from '../js/types.js';

function table() {
  const t = {};
  const ajout = (c) => { t[c.id] = normaliser(c); return t[c.id]; };
  ajout({ id: 'typesaca', parent: '', nom: 'Sac ISP type', categorie: 'mobile', modele: true });
  ajout({ id: 'typpocha', parent: 'typesaca', nom: 'Poche perfusion', ordre: 0, articles: [
    { id: 'a1', nom: 'KT 18G', quantite: '2', peremption: true },
    { id: 'a2', nom: 'KT 20G', quantite: '4', peremption: true },
    { id: 'a3', nom: 'Garrot', quantite: '1' }] });
  ajout({ id: 'typpochb', parent: 'typesaca', nom: 'Poche ventilation', ordre: 1, articles: [{ id: 'b1', nom: 'BAVU', quantite: '1' }] });
  ajout({ id: 'vliavign', parent: '', nom: 'VLI Avignon', categorie: 'primaire', centre: 'avignon' });
  ajout({ id: 'vlicarpe', parent: '', nom: 'VLI Carpentras', categorie: 'primaire', centre: 'carpentras' });
  return t;
}
const enfantNomme = (t, parent, nom) => Object.values(t).find((x) => !x.supprime && x.parent === parent && x.nom === nom);

test('copie d\'un type : mêmes ids d\'articles, contenants nouveaux, type jamais compté', () => {
  const t = table();
  const sac = copierDepuisModele(t, t.typesaca, 'vliavign', 0);
  sac.nom = 'Sac ISP';
  const poche = enfantNomme(t, sac.id, 'Poche perfusion');
  assert.ok(poche && poche.id !== 'typpocha');
  assert.equal(poche.source, 'typpocha');
  assert.deepEqual(poche.articles.map((a) => a.id), ['a1', 'a2', 'a3']);
  assert.equal(racineExemplaire(t, poche.id).id, sac.id);
  assert.deepEqual(personnalisations(t, sac), []);
  const a = new Arbre(t);
  assert.deepEqual(a.vecteurs().map((x) => x.id), ['vliavign', 'vlicarpe']);
  assert.equal(bilan(a, 'typesaca', { etat: { verifs: {}, peremptions: {} }, aujourdhui: '2026-11-29' }).total, 0);
  assert.equal(bilan(a, 'vliavign', { etat: { verifs: {}, peremptions: {} }, aujourdhui: '2026-11-29' }).total, 2);
});

test('répercussion : les évolutions du type passent, les adaptations locales restent', () => {
  const t = table();
  const sacA = copierDepuisModele(t, t.typesaca, 'vliavign', 0);
  const sacC = copierDepuisModele(t, t.typesaca, 'vlicarpe', 0);
  // Adaptation locale à Carpentras : 6 KT 20G au lieu de 4, un article en plus, la ventilation renommée.
  const pocheC = enfantNomme(t, sacC.id, 'Poche perfusion');
  pocheC.articles.find((x) => x.id === 'a2').quantite = '6';
  pocheC.articles.push({ id: 'loc1', nom: 'KT 24G', quantite: '2', peremption: true });
  enfantNomme(t, sacC.id, 'Poche ventilation').nom = 'Poche ventilation (Carpentras)';
  assert.deepEqual(personnalisations(t, pocheC), ['articles']);

  // Évolution du type : KT 20G passe à 5, KT 18G à 3, garrot retiré, une poche ajoutée.
  t.typpocha.articles.find((x) => x.id === 'a2').quantite = '5';
  t.typpocha.articles.find((x) => x.id === 'a1').quantite = '3';
  t.typpocha.articles = t.typpocha.articles.filter((x) => x.id !== 'a3');
  t.typpochc = normaliser({ id: 'typpochc', parent: 'typesaca', nom: 'Poche hémorragie', ordre: 2, articles: [{ id: 'c1', nom: 'Garrot tourniquet', quantite: '2' }] });
  assert.equal(enRetard(t, sacA), true);

  const r = repercuterEnChaine(t, t.typesaca);
  assert.ok(r.modifies > 0);
  assert.equal(r.conserves, 2); // KT 20G à 6 + nom de la poche ventilation

  const pocheA = enfantNomme(t, sacA.id, 'Poche perfusion');
  assert.deepEqual(pocheA.articles.map((x) => [x.id, x.quantite]), [['a1', '3'], ['a2', '5']]);
  assert.ok(enfantNomme(t, sacA.id, 'Poche hémorragie'));

  assert.deepEqual(pocheC.articles.map((x) => [x.id, x.quantite]), [['a1', '3'], ['a2', '6'], ['loc1', '2']]);
  assert.ok(enfantNomme(t, sacC.id, 'Poche ventilation (Carpentras)'));
  assert.ok(enfantNomme(t, sacC.id, 'Poche hémorragie'));
  assert.equal(enRetard(t, sacA), false);
  assert.equal(enRetard(t, sacC), false);
  // Deuxième répercussion : rien ne bouge.
  assert.equal(repercuterEnChaine(t, t.typesaca).modifies, 0);
});

test('une poche retirée localement reste retirée ; retirée du type, elle disparaît sauf si adaptée', () => {
  const t = table();
  const sacA = copierDepuisModele(t, t.typesaca, 'vliavign', 0);
  const sacC = copierDepuisModele(t, t.typesaca, 'vlicarpe', 0);
  enfantNomme(t, sacA.id, 'Poche ventilation').supprime = true;
  enfantNomme(t, sacC.id, 'Poche ventilation').articles[0].quantite = '2';
  t.typpochb.supprime = true;
  repercuterEnChaine(t, t.typesaca);
  assert.equal(enfantNomme(t, sacA.id, 'Poche ventilation'), undefined);
  assert.ok(enfantNomme(t, sacC.id, 'Poche ventilation'), 'adaptée localement : conservée');
});

test('revenir au type efface les adaptations', () => {
  const t = table();
  const sac = copierDepuisModele(t, t.typesaca, 'vlicarpe', 0);
  const poche = enfantNomme(t, sac.id, 'Poche perfusion');
  poche.articles.push({ id: 'loc1', nom: 'KT 24G', quantite: '2' });
  poche.articles[0].quantite = '9';
  repercuter(t, poche, t.typpocha, true);
  assert.deepEqual(poche.articles.map((x) => [x.id, x.quantite]), [['a1', '2'], ['a2', '4'], ['a3', '1']]);
  assert.deepEqual(personnalisations(t, poche), []);
});

test('types imbriqués : la pochette type répercutée jusque dans les sacs réels', () => {
  const t = table();
  t.typpoch2 = normaliser({ id: 'typpoch2', parent: '', nom: 'Pochette pansement type', modele: true, articles: [{ id: 'p1', nom: 'Compresses', quantite: '10' }] });
  copierDepuisModele(t, t.typpoch2, 'typesaca', 5); // la pochette type rangée dans le sac type
  const sac = copierDepuisModele(t, t.typesaca, 'vliavign', 0);
  const pochetteReelle = Object.values(t).find((x) => x.parent === sac.id && x.nom === 'Pochette pansement type');
  assert.ok(pochetteReelle);
  assert.deepEqual(exemplairesReels(t, 'typpoch2').map((x) => x.id), [pochetteReelle.id]);
  t.typpoch2.articles[0].quantite = '12';
  const r = repercuterEnChaine(t, t.typpoch2);
  assert.equal(r.etapes.length, 2);
  assert.equal(pochetteReelle.articles[0].quantite, '12');
});

test('photo et gommettes du type : copiées, traduites, répercutées, adaptation conservée', () => {
  const t = table();
  t.typesaca.photo = 'local-photosac1';
  t.typesaca.points = [{ cible: 'typpocha', x: 0.2, y: 0.3, texte: 'P' }, { cible: 'typpochb', x: 0.7, y: 0.3 }];
  const sacA = copierDepuisModele(t, t.typesaca, 'vliavign', 0);
  const sacC = copierDepuisModele(t, t.typesaca, 'vlicarpe', 0);
  const pocheA = enfantNomme(t, sacA.id, 'Poche perfusion');
  assert.equal(sacA.photo, 'local-photosac1');
  assert.deepEqual(sacA.points.map((p) => p.cible), [pocheA.id, enfantNomme(t, sacA.id, 'Poche ventilation').id]);
  assert.deepEqual(personnalisations(t, sacA), []);
  // Carpentras déplace une gommette ; le type change de photo et déplace l'autre.
  sacC.points[1].x = 0.9;
  t.typesaca.photo = 'drive-photo-sac-12345';
  t.typesaca.points[0].y = 0.5;
  repercuterEnChaine(t, t.typesaca);
  assert.equal(sacA.photo, 'drive-photo-sac-12345');
  assert.equal(sacA.points[0].y, 0.5);
  assert.equal(sacA.points[0].cible, pocheA.id);
  assert.equal(sacC.photo, 'drive-photo-sac-12345');
  assert.equal(sacC.points[0].y, 0.3, 'gommettes adaptées : conservées');
  assert.equal(sacC.points[1].x, 0.9);
});

test('base sans photo (v0.3) : pas prise pour une adaptation', () => {
  const t = table();
  const sac = copierDepuisModele(t, t.typesaca, 'vliavign', 0);
  delete sac.base.photo; delete sac.base.points;
  assert.deepEqual(personnalisations(t, sac), []);
});

test('vues et flèches : copiées et répercutées sur les exemplaires, gommettes traduites', async () => {
  const { vuesDe, majVue, supprimerVue } = await import('../js/arbre.js');
  const t = table();
  const m = t.typesaca;
  m.photo = 'local-aaaaaaaa';
  m.vues = [{ id: 'vueouver', nom: 'Ouvert', photo: 'local-bbbbbbbb', points: [{ cible: 'typpocha', x: 0.5, y: 0.5 }], fleches: [{ vers: '', x: 0.1, y: 0.1 }] }];
  m.fleches = [{ vers: 'vueouver', x: 0.9, y: 0.5, angle: 90 }];
  t.typesaca = normaliser(m);
  assert.equal(t.typesaca.fleches[0].angle, 90);
  const e = copierDepuisModele(t, t.typesaca, 'vliavign', 0);
  const pocheIci = enfantNomme(t, e.id, 'Poche perfusion');
  assert.equal(vuesDe(e).length, 2);
  assert.equal(e.vues[0].points[0].cible, pocheIci.id);
  assert.equal(e.fleches[0].vers, 'vueouver');
  assert.equal(enRetard(t, e), false);
  // Le type gagne une flèche : elle passe sur l'exemplaire.
  majVue(t.typesaca, 'vueouver', { fleches: [{ vers: '', x: 0.2, y: 0.2, angle: 180 }] });
  assert.equal(enRetard(t, e), true);
  repercuter(t, e, t.typesaca, false, true);
  assert.equal(e.vues[0].fleches[0].angle, 180);
  assert.equal(e.vues[0].points[0].cible, pocheIci.id);
  // Supprimer une vue retire les flèches qui y menaient.
  supprimerVue(e, 'vueouver');
  assert.equal(e.vues, undefined);
  assert.equal(e.fleches, undefined);
});

test('articles rattachés à une vue : filtrés par vue, répercutés sur les exemplaires', async () => {
  const { articlesDeVue, reordonnerPartie, supprimerVue } = await import('../js/arbre.js');
  const t = table();
  const p = t.typpocha;
  p.vues = [{ id: 'vuedessu', nom: 'Dessus', points: [], fleches: [] }];
  p.articles = [
    { id: 's1', nom: 'Cathéters', separateur: true },
    { id: 'a1', nom: 'KT 18G', quantite: '2', vue: 'principale' },
    { id: 'a2', nom: 'KT 20G', quantite: '4', vue: 'vuedessu' },
    { id: 's2', nom: 'Divers', separateur: true },
    { id: 'a3', nom: 'Garrot', quantite: '1' },
    { id: 's3', nom: 'Dessus seulement', separateur: true, vue: 'vuedessu' },
  ];
  t.typpocha = normaliser(p);
  const ids = (l) => l.map((a) => a.id).join(',');
  assert.equal(ids(articlesDeVue(t.typpocha, '')), 's1,a1,s2,a3');
  assert.equal(ids(articlesDeVue(t.typpocha, 'vuedessu')), 's1,a2,s2,a3,s3');
  // Un exemplaire reçoit le rattachement, et ses évolutions dans le type.
  const e = copierDepuisModele(t, t.typesaca, 'vliavign', 0);
  const poche = enfantNomme(t, e.id, 'Poche perfusion');
  assert.equal(poche.articles.find((a) => a.id === 'a2').vue, 'vuedessu');
  t.typpocha.articles.find((a) => a.id === 'a3').vue = 'vuedessu';
  repercuter(t, e, t.typesaca, false, true);
  assert.equal(enfantNomme(t, e.id, 'Poche perfusion').articles.find((a) => a.id === 'a3').vue, 'vuedessu');
  // Glisser dans une vue : les articles cachés gardent leur place.
  assert.deepEqual(reordonnerPartie(t.typpocha.articles, ['s1', 'a3', 's2', 'a1']).map((a) => a.id), ['s1', 'a3', 'a2', 's2', 'a1', 's3']);
  // Vue supprimée : ses articles reviennent dans toutes les vues.
  supprimerVue(t.typpocha, 'vuedessu');
  assert.equal(t.typpocha.articles.find((a) => a.id === 'a2').vue, undefined);
});

test('exemplaires numérotés par type, numéros existants gardés', async () => {
  const { numeroterExemplaires, estExemplaireNumerote } = await import('../js/types.js');
  const t = table();
  const e1 = copierDepuisModele(t, t.typesaca, 'vliavign', 0);
  const e2 = copierDepuisModele(t, t.typesaca, 'vlicarpe', 0);
  e2.numero = 5;
  const poche = enfantNomme(t, e1.id, 'Poche perfusion');
  assert.equal(estExemplaireNumerote(t, poche), false);
  assert.equal(estExemplaireNumerote(t, t.typesaca), false);
  const m = numeroterExemplaires(t);
  assert.deepEqual(m.map((c) => c.id), [e1.id]);
  assert.equal(e1.numero, 6);
  assert.equal(numeroterExemplaires(t).length, 0);
  // Déplacé dans un autre véhicule : même contenant, même numéro (les péremptions, rangées par id, suivent).
  e1.parent = 'vlicarpe';
  assert.equal(normaliser(e1).numero, 6);
});

test('scellable réglé sur le type : répercuté sur les exemplaires', () => {
  const t = table();
  const e = copierDepuisModele(t, t.typesaca, 'vliavign', 0);
  assert.equal(e.scellable, undefined);
  t.typesaca.scellable = true;
  assert.equal(enRetard(t, e), true);
  repercuter(t, e, t.typesaca, false, true);
  assert.equal(e.scellable, true);
});
