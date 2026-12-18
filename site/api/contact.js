// API Vercel : validation serveur, honeypot, limitation par instance et envoi Resend.
const hits = new Map();
const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({error:'Méthode non autorisée.'}); }
  const ip = String(req.headers['x-forwarded-for'] || 'unknown').split(',')[0].trim();
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(time => now - time < 15 * 60 * 1000);
  if (recent.length >= 5) return res.status(429).json({error:'Trop de demandes. Merci de réessayer dans quelques minutes.'});
  recent.push(now);
  hits.set(ip, recent);
  const body = req.body || {};
  if (body.website) return res.status(200).json({ok:true});
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const name = clean(body.nom), phone = clean(body.telephone), email = clean(body.email);
  const type = clean(body.typeProjet), place = clean(body.localisation), description = clean(body.description);
  const normalizedPhone = phone.replace(/[\s().-]/g, '');
  const phoneOk = /^(?:\+243|0)\d{9}$/.test(normalizedPhone);
  const emailOk = !email || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  if (!name || name.length > 100 || !phoneOk || !emailOk ||
      !['Construction neuve','Rénovation','Génie civil','Autre'].includes(type) ||
      !place || place.length > 100 || !description || description.length > 3000 || body.consentement !== true) {
    return res.status(400).json({error:'Vérifiez les champs obligatoires, le numéro de téléphone et votre consentement.'});
  }
  if (!process.env.RESEND_API_KEY || !process.env.CONTACT_TO_EMAIL || !process.env.RESEND_FROM_EMAIL) {
    return res.status(503).json({error:'Le service de réception des demandes est en cours de configuration.'});
  }
  const text = ['Nouvelle demande de devis R-CONSTRUCT','Nom : '+name,'Téléphone : '+phone,'E-mail : '+(email || 'Non renseigné'),'Type : '+type,'Localisation : '+place,'Description :',description,'Consentement : donné'].join('\n');
  const html = '<h2>Nouvelle demande de devis R-CONSTRUCT</h2><dl>' +
    [['Nom',name],['Téléphone',phone],['E-mail',email || 'Non renseigné'],['Type de projet',type],['Localisation',place]]
      .map(([label,value]) => '<dt><b>'+label+'</b></dt><dd>'+escapeHtml(value)+'</dd>').join('') +
    '</dl><p>'+escapeHtml(description).replace(/\n/g,'<br>')+'</p><p>Consentement : donné</p>';
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method:'POST',
      headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({from:process.env.RESEND_FROM_EMAIL,to:[process.env.CONTACT_TO_EMAIL],reply_to:email || undefined,subject:'Demande de devis – '+name+' – R-CONSTRUCT',text,html})
    });
    if (!response.ok) {
      console.error('Resend error', response.status, await response.text());
      return res.status(502).json({error:'Le service de messagerie est momentanément indisponible.'});
    }
    return res.status(200).json({ok:true});
  } catch (error) {
    console.error('Contact API error', error);
    return res.status(502).json({error:'Impossible de transmettre votre demande pour le moment.'});
  }
};
