# Checklist de validation — R-CONSTRUCT V2

## Intégration vérifiée dans le code
- [x] Formulaire sans mailto, champs et consentement explicite.
- [x] Endpoint serveur avec validation, honeypot et limitation de débit locale.
- [x] Bouton WhatsApp flottant et appel téléphonique.
- [x] Portfolio avec illustrations explicitement marquées, en attente des photos réelles.
- [x] Mentions légales et politique de confidentialité reliées depuis le pied de page.
- [x] JSON-LD ConstructionBusiness présent.
- [x] sitemap.xml, robots.txt, manifeste et favicon SVG.
- [x] En-têtes HSTS, CSP, Referrer-Policy, Permissions-Policy et cache dans vercel.json.

## À effectuer avant acceptation et mise en production
- [ ] Configurer et vérifier RESEND_API_KEY, RESEND_FROM_EMAIL et CONTACT_TO_EMAIL dans Vercel.
- [ ] Envoyer un vrai message de test et vérifier sa réception.
- [ ] Tester Chrome Android et navigateur intégré Facebook/WhatsApp.
- [ ] Vérifier les pages sur un téléphone réel.
- [ ] Remplacer les illustrations par des photos autorisées des chantiers et optimiser en WebP/JPEG.
- [ ] Ajouter favicon-32x32.png et apple-touch-icon-180x180.png.
- [ ] Générer une image hero WebP responsive (768/1600 px) avec fetchpriority=high.
- [ ] Configurer Speed Insights et Vercel Analytics ou une solution de mesure sans cookie.
- [ ] Vérifier les transferts et clauses contractuelles avec les fournisseurs.
- [ ] Compléter la forme juridique, le directeur de publication et le concepteur du site.
- [ ] Confirmer que contact@r-construct.cd reçoit les messages et que le domaine est valide.
- [ ] Valider le JSON-LD dans Google Rich Results Test.
- [ ] Passer Lighthouse mobile et viser Performance ≥ 90, Accessibilité ≥ 95, Bonnes pratiques ≥ 95, SEO ≥ 95.
- [ ] Passer l’audit WAVE.
- [ ] Tester les contrastes, la navigation clavier et les lecteurs d’écran.

Les tests mobiles, Lighthouse, WAVE, Rich Results et l’envoi réel ne sont pas réputés effectués par la seule présence du code.