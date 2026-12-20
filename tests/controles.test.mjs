// Tests des contrôles (valeurs à relever) : node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluer, texteAttente, champsControle } from '../js/controles.js';
import { normaliserArticle, Arbre, verifsParScelle, articleIncomplet } from '../js/arbre.js';

test('oui / non', () => {
  const a = { controle: 'oui' };
  assert.equal(evaluer(a, 'oui').ok, true);
  assert.equal(evaluer(a, 'non').ok, false);
  assert.equal(evaluer(a, '').vide, true);
});

test('niveau avec seuil, mesure avec plage', () => {
  const bat = { controle: 'niveau', seuil: 50 };
  assert.deepEqual(evaluer(bat, '80'), { ok: true, libelle: '80 %' });
  assert.equal(evaluer(bat, '30').ok, false);
  assert.equal(evaluer(bat, '130').invalide, true);
  const temp = { controle: 'mesure', unite: '°C', min: 2, max: 8 };
  assert.deepEqual(evaluer(temp, '4,5'), { ok: true, libelle: '4,5 °C' });
  assert.equal(evaluer(temp, '12').ok, false);
  assert.equal(evaluer(temp, 'abc').invalide, true);
  assert.equal(texteAttente(temp), '2 à 8 °C');
  assert.equal(texteAttente(bat), '≥ 50 %');
  assert.equal(evaluer({ controle: 'mesure', unite: 'km' }, '123456').ok, true);
});

test('normalisé avec l\'article, compté manquant hors norme', () => {
  const a = normaliserArticle({ id: 'ctl00001', nom: 'Température', controle: 'mesure', unite: '°C', min: '2', max: 8, quantite: '' });
  assert.deepEqual(champsControle(a), { controle: 'mesure', unite: '°C', min: 2, max: 8 });
  assert.equal(a.min, 2);
  assert.equal(articleIncomplet({ ...evaluer(a, '12'), controle: 'mesure' }), true);
  assert.equal(normaliserArticle({ id: 'x1234567', nom: 'X', controle: 'inconnu' }).controle, undefined);
});

test('scellé : un contrôle n\'est pas relevé', () => {
  const C = { sacaaaa1: { id: 'sacaaaa1', parent: '', nom: 'Sac', ordre: 0, scellable: true, articles: [{ id: 'ctl00001', nom: 'Batterie', controle: 'niveau', seuil: 50 }] } };
  const [x] = verifsParScelle(new Arbre(C), C.sacaaaa1, { etat: { verifs: {}, peremptions: {}, historique: [] }, aujourdhui: '2026-12-20' });
  assert.equal(x.articles[0].controle, 'niveau');
  assert.equal(x.manquants.length, 0);
});

test('oxygène : vert, jaune, rouge (Louis)', () => {
  const o2 = { controle: 'mesure', unite: 'bar', min: 50, vigilance: 100 };
  assert.deepEqual(evaluer(o2, '180'), { ok: true, libelle: '180 bar' });
  assert.deepEqual(evaluer(o2, '80'), { ok: true, libelle: '80 bar', attention: true });
  assert.equal(evaluer(o2, '40').ok, false);
  assert.equal(evaluer(o2, '40').attention, undefined);
  assert.equal(champsControle({ ...o2, vigilance: '100' }).vigilance, 100);
  assert.equal(texteAttente(o2), 'vert ≥ 100 bar, rouge < 50');
});
