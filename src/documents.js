// Documents R-CONSTRUCT : devis et courriers, mis en page sur le modèle officiel.
// Module sans DOM : calculs et HTML d'impression, testables sous Node.
import { esc } from './util.js';

const round2 = n => Math.round((Number(n) || 0) * 100) / 100;
const sum = arr => round2(arr.reduce((s, x) => s + x, 0));

// Règles du modèle : main-d'œuvre = % des matériaux + prestations spécifiques (ex. crépissage).
export function calcDevis({ lignes = [], mo = [], moPct = 25 }) {
  const materiaux = sum(lignes.map(l => (Number(l.qte) || 0) * (Number(l.pu) || 0)));
  const moPourcentage = round2(materiaux * (Number(moPct) || 0) / 100);
  const moPrestations = sum(mo.map(l => (Number(l.qte) || 0) * (Number(l.pu) || 0)));
  const totalMO = round2(moPourcentage + moPrestations);
  return { materiaux, moPourcentage, moPrestations, totalMO, total: round2(materiaux + totalMO) };
}

export function money(n, devise = 'USD') {
  const s = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(n) || 0);
  return devise === 'CDF' ? `${s} FC` : `${s} $`;
}

const dateFr = iso => {
  const d = new Date(iso + 'T12:00:00');
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
};
const nl2p = txt => String(txt ?? '').split(/\n\s*\n/).filter(p => p.trim())
  .map(p => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

const STYLE = `
@page { size: A4; margin: 14mm 16mm; }
* { box-sizing: border-box; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; color: #111; margin: 0; }
.wm { position: fixed; top: 28%; left: 12%; width: 76%; opacity: .07; z-index: -1; }
.lh { display: flex; gap: 14px; align-items: center; border-bottom: 3px solid #1F4E79; padding-bottom: 8px; }
.lh img { width: 112px; height: 112px; object-fit: contain; }
.rdc { font-family: 'Brush Script MT', 'Lucida Handwriting', cursive; font-size: 22pt; margin: 0; }
.brand { font-family: Georgia, 'Times New Roman', serif; color: #1F4E79; font-size: 26pt; margin: 0; font-weight: bold; }
.brand .r { color: #D62828; } .brand .c { color: #1F4E79; }
.sub { font-weight: bold; color: #555; font-size: 9pt; margin: 4px 0 0; }
.small { font-size: 8.5pt; color: #444; margin: 2px 0; }
.date { text-align: right; font-style: italic; margin: 14px 0 0; }
h1.titre { text-align: center; color: #1F4E79; font-family: Georgia, serif; font-size: 22pt; margin: 22px 0 14px; }
table { width: 100%; border-collapse: collapse; margin-top: 8px; }
th, td { border: 1px solid #888; padding: 4px 6px; }
th { background: #DCE6F2; color: #1F4E79; text-align: left; }
.num { text-align: right; }
.recap { width: 56%; margin-left: auto; margin-top: 12px; }
.recap .total td { background: #1F4E79; color: #fff; font-weight: bold; }
.signature { width: 260px; margin: 36px 0 0 auto; text-align: center; }
.signature .pour { font-family: Georgia, serif; font-weight: bold; }
.signature .nom { font-family: Georgia, serif; margin-top: 6px; }
.signature .fonction { font-style: italic; }
.ref { margin: 14px 0 4px 0; font-style: italic; }
.blocs { display: flex; justify-content: space-between; gap: 20px; margin-top: 12px; }
.blocs .dest { width: 50%; white-space: pre-line; }
.objet { font-weight: bold; text-decoration: underline; }
.corps { margin-top: 18px; text-align: justify; }
.corps p { margin: 0 0 10px; }
.formule { margin-top: 16px; }
@media print { .noprint { display: none !important; } }
`;

// Rend un document complet (HTML autonome, imprimable en PDF).
// doc : { type, numero, date_doc, destinataire, objet, devise, signataire, contenu, total }
export function renderDocHtml(doc, { logoUrl = 'logo.jpg', draft = false } = {}) {
  const c = doc.contenu ?? {};
  const devise = doc.devise ?? 'USD';
  const numero = draft ? 'PROJET' : doc.numero;
  const entete = `
    <header class="lh">
      <img src="${esc(logoUrl)}" alt="">
      <div>
        <p class="rdc">République démocratique du Congo</p>
        <h2 class="brand"><span class="r">R</span>-<span class="c">CONSTRUCT</span></h2>
        <p class="sub">ENTREPRISE DE CONSTRUCTION ET DE GÉNIE CIVIL</p>
        <p class="small">35/Abis, Q. Malandi I, C. Matete | Tél. : (+243) 82 59 76 986 – 98 20 74 387</p>
        <p class="small">E-mail : info.rconstruct1@gmail.com | Kinshasa – R.D. Congo</p>
        <p class="small">CD.KIN/RCCM/16-A-33287 ; ID. NAT : 01-93-N09606K ; N° Impôt : A1610665L</p>
      </div>
    </header>`;
  const signature = `
    <div class="signature">
      <p class="pour">POUR R-CONSTRUCT</p>
      <p class="nom">${esc(doc.signataire || 'Ir. Rodrigue MVULA INOKA')}</p>
      <p class="fonction">Directeur Général</p>
      <p class="small">Tél. (+243) 82 59 76 986</p>
    </div>`;
  let corps;
  if (doc.type === 'devis') {
    const t = calcDevis({ lignes: c.lignes, mo: c.mo, moPct: c.moPct });
    const lignes = (c.lignes ?? []).map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.designation)}</td><td>${esc(l.unite || '')}</td>
      <td class="num">${esc(String(l.qte))}</td><td class="num">${money(l.pu, devise)}</td><td class="num">${money((Number(l.qte) || 0) * (Number(l.pu) || 0), devise)}</td></tr>`).join('');
    const mo = (c.mo ?? []).map(l => `<tr><td>M.O ${esc(l.designation)}</td><td class="num">${money((Number(l.qte) || 0) * (Number(l.pu) || 0), devise)}</td></tr>`).join('');
    corps = `
      <h1 class="titre">DEVIS ${esc(doc.objet.toUpperCase())}</h1>
      <p class="small" style="text-align:center">N° ${esc(numero)}</p>
      <table>
        <thead><tr><th>N°</th><th>Désignation</th><th>Unité</th><th class="num">Quantité</th><th class="num">Prix unitaire</th><th class="num">Prix total</th></tr></thead>
        <tbody>${lignes}</tbody>
      </table>
      <table class="recap">
        <thead><tr><th>Récapitulatif</th><th class="num">Montant</th></tr></thead>
        <tbody>
          <tr><td>TOTAL matériaux</td><td class="num">${money(t.materiaux, devise)}</td></tr>
          <tr><td>M.O ${esc(String(c.moPct ?? 25))} %</td><td class="num">${money(t.moPourcentage, devise)}</td></tr>
          ${mo}
          <tr><td>TOTAL M.O</td><td class="num">${money(t.totalMO, devise)}</td></tr>
          <tr class="total"><td>TOTAL GÉNÉRAL</td><td class="num">${money(t.total, devise)}</td></tr>
        </tbody>
      </table>`;
  } else {
    corps = `
      <p class="ref">N/Réf. : ${esc(numero)}</p>
      <div class="blocs">
        <div class="objet">Objet : ${esc(doc.objet)}</div>
        <div class="dest">${esc(doc.destinataire)}</div>
      </div>
      <div class="corps">${nl2p(c.corps)}</div>
      <p class="formule">Veuillez agréer, Monsieur, l'expression de nos salutations distinguées.</p>`;
  }
  const date = doc.date_doc ? `Kinshasa, le ${dateFr(doc.date_doc)}` : '';
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${esc(doc.type === 'devis' ? 'Devis' : 'Courrier')} ${esc(numero)}</title>
    <style>${STYLE}</style></head><body>
    <img class="wm" src="${esc(logoUrl)}" alt="">
    ${entete}
    <p class="date">${esc(date)}</p>
    ${corps}
    ${signature}
    </body></html>`;
}

// Lit une liste collée (WhatsApp, Excel, e-mail) : « Désignation | unité | qté | pu »,
// ou « Désignation : 140 pcs à 1 $ ». Les lignes non reconnues sont renvoyées à part.
const NUM = '\\d+(?:[.,]\\d+)?';
const RE_LIBRE = new RegExp(`^(.+?)\\s*[:–-]?\\s*(${NUM})\\s*([A-Za-zÀ-ÿ²³.\\/]+)?\\s*(?:à|a|x|@|\\*|:)?\\s*(${NUM})$`, 'i');
export function parseListe(txt) {
  const lignes = [], erreurs = [];
  String(txt ?? '').split('\n').map(l => l.trim()).filter(Boolean).forEach(brut => {
    const l = brut.replace(/\$|\bFC\b|\bUSD\b/gi, '').replace(/\s+/g, ' ').trim();
    if (/[|;\t]/.test(l)) {
      const p = l.split(/\s*[|;\t]\s*/);
      if (p.length >= 4 && p[0]) lignes.push({ designation: p[0], unite: p[1], qte: p[2], pu: p[3] });
      else erreurs.push(brut);
      return;
    }
    const m = l.match(RE_LIBRE);
    if (m) lignes.push({ designation: m[1].trim(), unite: m[3] ?? '', qte: m[2], pu: m[4] });
    else erreurs.push(brut);
  });
  return { lignes, erreurs };
}
