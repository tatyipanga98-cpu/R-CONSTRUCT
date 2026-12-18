// Le formulaire prépare un courriel dans la messagerie de l'utilisateur.
// Le site ne collecte ni ne conserve les informations saisies.
const form = document.getElementById('contact-form');
if (form) {
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const body = [
      `Nom : ${data.get('nom')}`,
      `Contact : ${data.get('contact')}`,
      '',
      'Projet :',
      data.get('projet')
    ].join('\n');
    const subject = encodeURIComponent('Demande de contact - R-CONSTRUCT BTP');
    const url = `mailto:info.rconstruct1@gmail.com?subject=${subject}&body=${encodeURIComponent(body)}`;
    window.location.href = url;
  });
}
const year = document.getElementById('year');
if (year) year.textContent = new Date().getFullYear();
