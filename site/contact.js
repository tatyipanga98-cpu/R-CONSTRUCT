// Le formulaire ouvre le message dans la messagerie de l'utilisateur : aucun serveur ni donnée stockée.
document.getElementById('contact-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const corps = `Nom : ${f.get('nom')}\nContact : ${f.get('contact')}\n\nProjet :\n${f.get('projet')}`;
  const url = `mailto:info.rconstruct1@gmail.com?subject=${encodeURIComponent('Demande de devis - site R-CONSTRUCT')}&body=${encodeURIComponent(corps)}`;
  window.location.href = url;
});
