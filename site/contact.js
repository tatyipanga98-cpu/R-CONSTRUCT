// Le formulaire ouvre un message prérempli dans la messagerie de l'utilisateur.
// Aucune donnée n'est envoyée ni stockée par le site.
(() => {
  const form = document.getElementById("contact-form");
  if (!form) return;

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const data = new FormData(form);
    const name = String(data.get("nom") || "").trim();
    const contact = String(data.get("contact") || "").trim();
    const project = String(data.get("projet") || "").trim();

    const subject = encodeURIComponent("Demande de devis — R-CONSTRUCT");
    const body = encodeURIComponent(
      "Bonjour R-CONSTRUCT,\n\n" +
      "Nom : " + name + "\n" +
      "Coordonnées : " + contact + "\n\n" +
      "Projet :\n" + project + "\n\n" +
      "Envoyé depuis le site officiel R-CONSTRUCT."
    );

    const status = form.querySelector(".form-status");
    if (status) {
      status.textContent = "Votre messagerie va s’ouvrir avec votre demande préremplie. Vérifiez puis envoyez le message.";
    }
    window.location.href = "mailto:info.rconstruct1@gmail.com?subject=" + subject + "&body=" + body;
  });
})();