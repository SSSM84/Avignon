// Tests de la saisie rapide des articles : node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { lireLigne, lireListe, completerArticle, deplacerVers, chercher } from '../js/saisie.js';

test('quantité devant ou derrière le nom', () => {
  assert.deepEqual(lireLigne('2 Cathéter 18G'), { nom: 'Cathéter 18G', quantite: '2' });
  assert.deepEqual(lireLigne('2x Cathéter 18G'), { nom: 'Cathéter 18G', quantite: '2' });
  assert.deepEqual(lireLigne('3 × Garrot'), { nom: 'Garrot', quantite: '3' });
  assert.deepEqual(lireLigne('Cathéter 18G x2'), { nom: 'Cathéter 18G', quantite: '2' });
  assert.deepEqual(lireLigne('Cathéter 18G (2)'), { nom: 'Cathéter 18G', quantite: '2' });
  assert.deepEqual(lireLigne('Cathéter 18G : 2'), { nom: 'Cathéter 18G', quantite: '2' });
  assert.deepEqual(lireLigne('Garrot'), { nom: 'Garrot', quantite: '' });
});

test('un nombre suivi d\'une unité reste dans le nom', () => {
  assert.deepEqual(lireLigne('10 mL seringue'), { nom: '10 mL seringue', quantite: '' });
  assert.deepEqual(lireLigne('5 % glucosé 250 mL'), { nom: '5 % glucosé 250 mL', quantite: '' });
  assert.deepEqual(lireLigne('2 NaCl 0,9 % 250 mL'), { nom: 'NaCl 0,9 % 250 mL', quantite: '2' });
});

test('minimum, facultatif, péremption', () => {
  assert.deepEqual(lireLigne('≥10 Compresses'), { nom: 'Compresses', quantite: '10', quantiteMin: true });
  assert.deepEqual(lireLigne('10+ Compresses'), { nom: 'Compresses', quantite: '10', quantiteMin: true });
  assert.deepEqual(lireLigne('Compresses x ≥10'), { nom: 'Compresses', quantite: '10', quantiteMin: true });
  assert.deepEqual(lireLigne('Ciseaux (fac)'), { nom: 'Ciseaux', quantite: '', facultatif: true });
  assert.deepEqual(lireLigne('2 Lampe *'), { nom: 'Lampe', quantite: '2', peremption: true });
  assert.deepEqual(lireLigne('Lampe (per) (fac)'), { nom: 'Lampe', quantite: '', peremption: true, facultatif: true });
});

test('intertitres, puces, tableau collé', () => {
  assert.deepEqual(lireLigne('# Cathéters'), { separateur: true, nom: 'Cathéters' });
  assert.deepEqual(lireLigne('SOLUTÉS ET POSE :'), { separateur: true, nom: 'SOLUTÉS ET POSE' });
  assert.deepEqual(lireLigne('- 2 Garrot'), { nom: 'Garrot', quantite: '2' });
  assert.deepEqual(lireLigne('Cathéter 18G\t2\tvert'), { nom: 'Cathéter 18G', quantite: '2' });
  assert.equal(lireLigne('   '), null);
  assert.deepEqual(lireLigne('---'), { separateur: true, nom: '' });
  assert.deepEqual(lireLigne('_____'), { separateur: true, nom: '' });
  assert.equal(lireListe('# A\n\n2 B\nC x3\n').length, 3);
});

test('complété par la dotation pharmacie', () => {
  const produits = [{ nom: 'ADRÉNALINE 1 MG/ML', stockMini: 5 }];
  assert.deepEqual(completerArticle(lireLigne('adrenaline 1 mg/ml'), { produits }), { nom: 'ADRÉNALINE 1 MG/ML', quantite: '5', peremption: true });
  assert.deepEqual(completerArticle(lireLigne('2 Garrot'), { produits }), { nom: 'Garrot', quantite: '2', peremption: false });
  assert.deepEqual(completerArticle(lireLigne('Garrot'), { produits, peremption: true }), { nom: 'Garrot', quantite: '1', peremption: true });
});

test('recherche par débuts de mots, sans accents', () => {
  const noms = ['ADRÉNALINE 1 MG/ML', 'CATHETER IV 18G VERT', 'CATHETER IV 20G ROSE', 'ACIDE TRANEXAMIQUE'];
  assert.deepEqual(chercher(noms, 'cath 18'), ['CATHETER IV 18G VERT']);
  assert.deepEqual(chercher(noms, '2 adre'), ['ADRÉNALINE 1 MG/ML']);
  assert.deepEqual(chercher(noms, 'a'), ['ACIDE TRANEXAMIQUE', 'ADRÉNALINE 1 MG/ML']);
  assert.deepEqual(chercher(noms, ''), []);
});

test('glisser-déposer', () => {
  const l = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.equal(deplacerVers(l, 'a', 'c'), true);
  assert.deepEqual(l.map((x) => x.id), ['b', 'c', 'a']);
  assert.equal(deplacerVers(l, 'a', 'a'), false);
});
