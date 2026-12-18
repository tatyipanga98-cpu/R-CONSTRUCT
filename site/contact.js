// Soumission asynchrone du formulaire vers l'API Vercel.
const form=document.getElementById('contact-form');
const statusNode=document.getElementById('form-status');
if(form){
  form.addEventListener('submit',async(event)=>{
    event.preventDefault();
    if(!form.reportValidity())return;
    const submit=form.querySelector('button[type="submit"]');
    const payload=Object.fromEntries(new FormData(form).entries());
    payload.consentement=form.elements.consentement.checked;
    statusNode.className='form-status';statusNode.textContent='Envoi de votre demande…';submit.disabled=true;
    try{
      const response=await fetch('/api/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||'L’envoi n’a pas abouti.');
      statusNode.className='form-status success';statusNode.textContent='Merci, votre demande a bien été envoyée. Nous vous rappelons sous 48 h ouvrées.';
      form.reset();
    }catch(error){
      const message=[
        'Bonjour R-CONSTRUCT, je souhaite transmettre une demande de devis.',
        'Nom : '+payload.nom,
        'Téléphone : '+payload.telephone,
        'E-mail : '+(payload.email||'Non renseigné'),
        'Projet : '+payload.typeProjet,
        'Localisation : '+payload.localisation,
        'Description : '+payload.description
      ].join('\\n');
      const link=document.createElement('a');
      link.href='https://wa.me/243825976986?text='+encodeURIComponent(message);
      link.target='_blank';link.rel='noopener noreferrer';link.textContent='Transmettre ma demande sur WhatsApp';
      statusNode.className='form-status error';
      statusNode.textContent='La réception automatique par e-mail n’est pas encore activée. ';
      statusNode.appendChild(link);
    }finally{submit.disabled=false;}
  });
}
const year=document.getElementById('year');if(year)year.textContent=new Date().getFullYear();
// Fermer le menu mobile après navigation.
document.querySelectorAll('.mobile-nav nav a').forEach(link=>link.addEventListener('click',()=>{const menu=link.closest('details');if(menu)menu.open=false;}));
