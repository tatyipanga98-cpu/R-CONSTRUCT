import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcDevis, money, renderDocHtml, parseListe } from '../src/documents.js';

// Devis « Dépôt Righini » (modèle R-CONSTRUCT) : doit redonner exactement 651,60 $.
const righini = {
  lignes: [
    { qte: 140, pu: 1 }, { qte: 4, pu: 12 }, { qte: 4, pu: 12 }, { qte: 11, pu: 4.8 },
    { qte: 1.13, pu: 40 }, { qte: 2, pu: 3 }, { qte: 4, pu: 12 }, { qte: 6, pu: 12 }, { qte: 1, pu: 12 }
  ],
  mo: [{ qte: 30.8, pu: 2 }],
  moPct: 25
};

test('devis Righini : matériaux 472 $, M.O 179,60 $, total 651,60 $', () => {
  const t = calcDevis(righini);
  assert.equal(t.materiaux, 472);
  assert.equal(t.moPourcentage, 118);
  assert.equal(t.moPrestations, 61.6);
  assert.equal(t.totalMO, 179.6);
  assert.equal(t.total, 651.6);
});

test('devis vide et valeurs saisies incomplètes ne plantent pas', () => {
  assert.deepEqual(calcDevis({}), { materiaux: 0, moPourcentage: 0, moPrestations: 0, totalMO: 0, total: 0 });
  assert.equal(calcDevis({ lignes: [{ qte: '', pu: 'abc' }] }).total, 0);
});

test('montants formatés comme le modèle : 651,60 $ et CDF', () => {
  assert.match(money(651.6), /651,60\s\$/);
  assert.match(money(1000, 'CDF'), /FC$/);
});

test('rendu : échappe le HTML saisi et affiche le total du devis', () => {
  const html = renderDocHtml({ type: 'devis', numero: '0001/R-C/DG/2026', objet: 'Dépôt <script>', destinataire: 'X', devise: 'USD', date_doc: '2026-12-10', contenu: righini, signataire: 'Ir. Test' }, { logoUrl: 'logo.jpg' });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('651,60'));
  assert.ok(html.includes('0001/R-C/DG/2026'));
  assert.ok(html.includes('Kinshasa, le 10 décembre 2026'));
});

test('courrier : corps en paragraphes, pas de tableau de prix', () => {
  const html = renderDocHtml({ type: 'courrier', numero: '0002/R-C/DG/2026', objet: 'Partenariat', destinataire: 'M. Test', devise: 'USD', date_doc: '2026-12-05', contenu: { corps: 'Premier.\n\nDeuxième.' } });
  assert.match(html, /<p>Premier\.<\/p>/);
  assert.match(html, /<p>Deuxième\.<\/p>/);
  assert.ok(!html.includes('TOTAL GÉNÉRAL'));
});

test('liste collée : format libre et format tableau reconnus', () => {
  const { lignes, erreurs } = parseListe(`Bloc 15x20x40 : 140 pcs à 1 $
Ciment maçonnerie 4 sacs à 12 $
Caillasse | t | 1,13 | 40
Texte sans chiffres`);
  assert.equal(lignes.length, 3);
  assert.deepEqual(lignes[0], { designation: 'Bloc 15x20x40', unite: 'pcs', qte: '140', pu: '1' });
  assert.equal(lignes[1].designation, 'Ciment maçonnerie');
  assert.equal(lignes[1].qte, '4');
  assert.equal(lignes[2].qte, '1,13');
  assert.deepEqual(erreurs, ['Texte sans chiffres']);
});
