# Journal des modifications — R-CONSTRUCT V2

- Mise à jour des titres et métadonnées SEO pour la recherche locale à Kinshasa.
- Ajout des données structurées JSON-LD de type ConstructionBusiness.
- Ajout d’un formulaire structuré avec consentement explicite, validation côté navigateur et soumission asynchrone.
- Création d’un endpoint Vercel avec validation serveur, honeypot, limitation de débit indicative par instance et envoi via Resend.
- Ajout du bouton WhatsApp flottant et du lien d’appel téléphonique.
- Ajout des pages Mentions légales et Politique de confidentialité.
- Ajout du sitemap, du fichier robots et du manifeste web.
- Ajout d’un favicon SVG et renforcement des en-têtes de sécurité et des règles de cache.
- Ajout d’une section « Pourquoi R-CONSTRUCT » et identification explicite des illustrations de références.
- Conservation des identifiants d’entreprise, de l’adresse et des deux numéros de téléphone déjà publiés.

## Paramètres nécessaires avant activation de l’envoi réel

Configurer dans Vercel (environnements Preview et Production) :
- RESEND_API_KEY : clé API Resend.
- RESEND_FROM_EMAIL : adresse expéditrice vérifiée chez Resend.
- CONTACT_TO_EMAIL : boîte de réception réellement surveillée par R-CONSTRUCT.

La limitation de débit actuelle est locale à chaque instance serverless. Pour une protection distribuée et persistante, connecter un stockage de limitation (par exemple Redis/Upstash) ou activer une protection anti-robot gérée. Ne pas annoncer l’API comme opérationnelle avant test d’envoi réel.