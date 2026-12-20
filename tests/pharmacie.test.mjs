// Tests de la dotation pharmacie (lecture des exports PharmSap) : node --test tests/
// Données FICTIVES (lots, prix et quantités inventés), dans la forme des exports réels.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyserExport, produitsDe, dateIso, nombre, sansPeremptions, catalogue, lieuxDe, articlesDepuisDotation, completerLignes } from '../js/pharmacie.js';

const COLS = ['Lieux', 'Produit', 'Date', 'N° lot/série', 'Qté', 'N° lot gaz', 'PMP', 'Prix d\'achat', 'stock mini', 'stock maxi', 'Etat',
  'Rés.Géo1', 'Rés.Géo2', 'Rés.Géo3', 'type_produit', 'Date d\'achat', 'Famille', 'Sous Famille', 'Nomenclature', 'Imputation',
  'Lib_Marque', 'Lib_modele', 'Lib_DCI', 'Lib_tableau', 'Code_Produit_Psion', 'Lieu', 'Colonne1'];
const ligne = (produit, date, lot, qte, mini, maxi, sf, dci, tab, code, pmp = '1,0000') => ['VLM TEST', produit, date, lot, String(qte), '', pmp, '2,0000',
  String(mini), String(maxi), '', '#####', '#####', '#####', '1', '', 'MEDICAMENT', sf, '56.01 FT', '60661', '', '', dci, tab, code, '4', '0,00'];
const LIGNES = [
  ligne('VENTOLINE (SALBUTAMOL) 100 MCG/DOSE SRAY', '31/12/2026', 'AB1C', 4, 20, 0, 'Pneumologie- Allergologie', 'SALBUTAMOL', 'LISTE I', '1011200001580'),
  ligne('VENTOLINE (SALBUTAMOL) 100 MCG/DOSE SRAY', '31/10/2027', 'ZZ9Y', 6, 20, 0, 'Pneumologie- Allergologie', 'SALBUTAMOL', 'LISTE I', '1011200001580'),
  ligne('VITAMINE A BLACHE POMMADE COLLYRE UNIDOSE', '30/07/2027', '123', 5, 0, 0, 'Ophtalmologie', '', 'PAS DE LISTE', '1920', '4,5300'),
  ligne('VOGALENE (METOPIMAZINE) 10 MG / ML INJECTABLE', '30/01/2021', 'H0001', 9, 1, 1, 'Gastro-Entéro-Hépatologie', '', 'LISTE II', '1028', '0,2620'),
  ligne('VOGALENE (METOPIMAZINE) 10 MG / ML INJECTABLE', '30/09/2027', 'H0002', 3, 1, 1, 'Gastro-Entéro-Hépatologie', '', 'LISTE II', '1028', '0,2620'),
];
const TSV = `${COLS.join('\t')}\n${LIGNES.map((l) => l.join('\t')).join('\n')}\n`;
// Copie directe de la page web : une cellule par ligne, des lignes de tabulations entre elles.
const WEB = ['MOI [CSP TEST] / pharmsap', 'Traçabilité / Inventaire', 'Recherche exacte', 'Date', '\t', 'Num', '\t',
  ...COLS.flatMap((c) => [c, 'none', '\t', '\t']), '\t\t\t\t', '\tnone',
  ...LIGNES.flatMap((l) => l.flatMap((v) => (v ? [v, '\t', '\t'] : ['\t', '\t']))), '\t', 'Nb étiqu.'].join('\n');

test('dates et nombres à la française', () => {
  assert.equal(dateIso('31/12/2026'), '2026-12-31');
  assert.equal(dateIso('29/02/2024'), '2024-02-29');
  assert.equal(dateIso('31/02/2024'), '');
  assert.equal(dateIso('#####'), '');
  assert.equal(nombre('1,2859'), 1.2859);
  assert.equal(nombre(''), null);
});

for (const [forme, texte] of [['tableau avec en-tête', TSV], ['copie de la page web', WEB], ['CSV à points-virgules', TSV.replace(/\t/g, ';')]]) {
  test(`export PharmSap : ${forme}`, () => {
    const { lignes, ignorees } = analyserExport(texte);
    assert.equal(lignes.length, 5);
    assert.equal(ignorees, 0);
    assert.deepEqual(lignes[0], {
      lieu: 'VLM TEST', produit: 'VENTOLINE (SALBUTAMOL) 100 MCG/DOSE SRAY', code: '1011200001580', dci: 'SALBUTAMOL', liste: 'LISTE I',
      famille: 'MEDICAMENT', sousFamille: 'Pneumologie- Allergologie', peremption: '2026-12-31', lot: 'AB1C', quantite: 4,
      stockMini: 20, stockMaxi: 0, pmp: 1, prix: 2,
    });
    // Lot fait de chiffres seulement, DCI absente.
    assert.equal(lignes[2].lot, '123');
    assert.equal(lignes[2].quantite, 5);
    assert.equal(lignes[2].dci, '');
    assert.equal(lignes[2].liste, 'PAS DE LISTE');
    assert.deepEqual(lieuxDe(lignes), ['VLM TEST']);
  });
}

test('regroupement par produit : lots triés, périmés à part, manque au stock mini', () => {
  const p = produitsDe(analyserExport(TSV).lignes, { aujourdhui: '2026-12-20', seuil: 30 });
  assert.deepEqual(p.map((x) => x.nom), ['VENTOLINE (SALBUTAMOL) 100 MCG/DOSE SRAY', 'VITAMINE A BLACHE POMMADE COLLYRE UNIDOSE', 'VOGALENE (METOPIMAZINE) 10 MG / ML INJECTABLE']);
  const [ventoline, , vogalene] = p;
  assert.equal(ventoline.total, 10);
  assert.equal(ventoline.valable, 10);
  assert.equal(ventoline.proches, 4); // le lot du 31/12/2026 expire dans 11 jours
  assert.equal(ventoline.manque, 10);
  assert.equal(ventoline.prochain.lot, 'AB1C');
  assert.equal(vogalene.perimes, 9);
  assert.equal(vogalene.valable, 3);
  assert.equal(vogalene.manque, 0);
  assert.equal(vogalene.prochain.lot, 'H0002');
  assert.equal(vogalene.lots[0].etat.niveau, 'perime');
});

test('sans accès aux péremptions : ni lot ni date', () => {
  const l = sansPeremptions(analyserExport(TSV).lignes);
  assert.ok(l.every((x) => x.peremption === '' && x.lot === ''));
  assert.equal(catalogue(l).length, 3);
});

test('créer un inventaire depuis la dotation : intertitres, quantités, dates du prochain lot', () => {
  const produits = produitsDe(analyserExport(TSV).lignes, { aujourdhui: '2026-12-20' });
  const a = articlesDepuisDotation(produits);
  assert.deepEqual(a.map((x) => (x.separateur ? `# ${x.nom}` : `${x.nom.slice(0, 9)} ${x.quantite} ${x.date}`)), [
    '# Gastro-Entéro-Hépatologie', 'VOGALENE  1 2027-09-30',
    '# Ophtalmologie', 'VITAMINE  5 2027-07-30',
    '# Pneumologie- Allergologie', 'VENTOLINE 20 2026-12-31',
  ]);
  assert.ok(a.filter((x) => !x.separateur).every((x) => x.peremption === true));
  // Quantité valable plutôt que stock mini ; produits déjà présents non repris.
  const b = articlesDepuisDotation(produits, { quantite: 'valable', deja: ['Ventoline (salbutamol) 100 mcg/dose spray'.replace('spray', 'sray')], intertitres: false });
  assert.deepEqual(b.map((x) => [x.nom.slice(0, 9), x.quantite]), [['VITAMINE ', '5'], ['VOGALENE ', '3']]);
});

test('copie web : ligne sans date (aimant de test) reconnue, sans se coller au produit précédent', () => {
  const sansDate = ['VLM TEST', 'AIMANT TEST', '', '329580001', '2', '', '38,0000', '38,0000', '0', '0', '', '#####', '#####', '#####', '1', '',
    'DM NON STERILE', 'Monitorage', '76.01 FT', '60628', '', '', '', 'PAS DE LISTE', '1032400000000', '4', '0,00'];
  const lignes = [LIGNES[0], sansDate, LIGNES[2]];
  const web = ['MOI [CSP TEST] / pharmsap', 'Traçabilité / Inventaire', ...COLS.flatMap((c) => [c, 'none']), ...lignes.flatMap((l) => l.filter(Boolean)), 'Nb étiqu.\t', '1'].join('\n');
  const r = analyserExport(web);
  assert.equal(r.lignes.length, 3);
  assert.equal(r.sansDate, 1);
  assert.deepEqual([r.lignes[1].produit, r.lignes[1].peremption, r.lignes[1].lot, r.lignes[1].quantite, r.lignes[1].code], ['AIMANT TEST', '', '329580001', 2, '1032400000000']);
  assert.equal(r.lignes[0].quantite, 4);
});

test('compléter la base avec un nouvel extrait', () => {
  const [a, b, c, d, e] = analyserExport(TSV).lignes;
  const base = completerLignes([a, b, c], [d, e, { ...a, lot: 'NOUVEAU', quantite: 1 }]);
  assert.deepEqual(base.map((l) => l.lot), ['123', 'H0001', 'H0002', 'NOUVEAU']); // Ventoline remplacée, Vitamine A gardée
});

test('page PharmSap enregistrée en HTML (Ctrl+S) : tableau ou simples blocs', () => {
  const td = (v) => `<td class="x">${v.replace('&', '&amp;') || '&nbsp;'}</td>`;
  const table = `<html><body><script>var a = "<tr><td>piège</td></tr>";</script><table><tr>${COLS.map((c) => `<th>${c}</th>`).join('')}</tr>
    ${LIGNES.map((l) => `<tr>${l.map(td).join('')}</tr>`).join('\n')}</table></body></html>`;
  assert.equal(analyserExport(table).lignes.length, 5);
  assert.equal(analyserExport(table).lignes[2].lot, '123');
  const blocs = `<html><body><div>Traçabilité / Inventaire</div>${LIGNES.map((l) => l.map((v) => `<div class="cel">${v}</div>`).join('')).join('')}</body></html>`;
  const r = analyserExport(blocs);
  assert.equal(r.lignes.length, 5);
  assert.equal(r.lignes[0].code, '1011200001580');
});
