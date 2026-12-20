import test from 'node:test';
import assert from 'node:assert/strict';
import { boiteTournee, dansImage, cadreDansImage, cadreMax, ajusterCadre } from '../js/recadrage.js';

const proche = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≠ ${b}`);

test('boîte englobante : quart de tour et 45°', () => {
  const b = boiteTournee(400, 300, 90); proche(b.w, 300); proche(b.h, 400);
  const c = boiteTournee(100, 100, 45); proche(c.w, 100 * Math.SQRT2); proche(c.h, 100 * Math.SQRT2);
});

test('sans rotation, le cadre maximal est la photo entière', () => {
  const m = cadreMax(400, 300, 0); proche(m.x, 0); proche(m.y, 0); proche(m.w, 400); proche(m.h, 300);
  const q = cadreMax(400, 300, 90); proche(q.w, 300); proche(q.h, 400);
});

test('redressée, le cadre maximal garde les proportions et ne montre aucun coin vide', () => {
  for (const deg of [-45, -12.5, 3, 30, 45, 93, 180 + 7, 270 - 20]) {
    const m = cadreMax(400, 300, deg);
    assert.ok(cadreDansImage(m, 400, 300, deg), `cadre hors image à ${deg}°`);
    const quart = Math.round(deg / 90 - 1e-9);
    proche(m.w / m.h, quart % 2 ? 300 / 400 : 400 / 300, 1e-9);
    // Un peu plus grand, il déborde : c'est bien le plus grand.
    const plus = { x: m.x - 1, y: m.y - 1, w: m.w + 2, h: m.h + 2 };
    if (deg % 90) assert.ok(!cadreDansImage(plus, 400, 300, deg), `cadre pas maximal à ${deg}°`);
  }
});

test('point dans l\'image tournée', () => {
  const b = boiteTournee(400, 300, 30);
  assert.ok(dansImage(b.w / 2, b.h / 2, 400, 300, 30));
  assert.ok(!dansImage(0, 0, 400, 300, 30)); // coin de la boîte : vide
});

test('ajuster le cadre après redressement : il reste dans l\'image', () => {
  const r = { x: 0, y: 0, w: 400, h: 300 };
  const a = ajusterCadre(r, 400, 300, 10);
  assert.ok(cadreDansImage(a, 400, 300, 10));
  const petit = { x: 180, y: 130, w: 60, h: 50 };
  const b = boiteTournee(400, 300, 10);
  const decale = { ...petit, x: petit.x + (b.w - 400) / 2, y: petit.y + (b.h - 300) / 2 };
  assert.deepEqual(ajusterCadre(decale, 400, 300, 10), decale); // déjà dans l'image : inchangé
});
