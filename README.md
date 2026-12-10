# R-CONSTRUCT : application de gestion de chantiers

Application web mobile-first de gestion de chantiers : chantiers, photos, réserves, rapports journaliers, pointage et portail client en lecture seule. Conçue pour le terrain.

![statut](https://img.shields.io/badge/statut-prototype-yellow)
![licence](https://img.shields.io/badge/licence-propri%C3%A9taire-lightgrey)

---

## Sommaire

1. État du projet
2. Publics & personas
3. Fonctionnalités
4. Stack technique : prototype actuel et cible
5. Lancer le prototype
6. Données et stockage
7. Personnalisation
8. Sécurité (cible)
9. Protection des données personnelles (cible)
10. Design system & direction artistique
11. Recherche utilisateur & UX terrain
12. Modèle de données (cible)
13. Tests & qualité
14. Accessibilité
15. Contribution
16. Feuille de route
17. Licence & contact

---

## 1. État du projet

Le dépôt contient toujours un **prototype front-end actif** en HTML, CSS et JavaScript : l'interface utilise des profils de démonstration et `localStorage`. En parallèle, des fondations techniques ont été ajoutées : schéma PostgreSQL/RLS et stockage privé Supabase, durcissement du pointage, moteur de synchronisation hors ligne, adaptateurs et tests automatisés. Ces fondations ne sont **pas encore raccordées à l'interface**, et les migrations ne sont pas réputées appliquées au projet Supabase de production.

La cible produit reste une migration progressive. Les éléments présents dans le dépôt mais non activés dans l'application sont signalés comme tels.

Légende : ✅ présent dans le prototype · 🟡 en cours · 🔜 cible, non implémenté

## 2. Publics & personas

| Persona | Rôle | Besoins principaux | Contraintes terrain |
|---|---|---|---|
| Direction | Pilotage, arbitrage, reporting | Vue consolidée multi-chantiers, exports PDF, indicateurs | Usage bureau + mobile, sessions courtes |
| Conducteur de travaux | Coordination, planification | Création de chantiers, assignation des réserves, validation des rapports | Déplacements fréquents, notifications critiques |
| Compagnon | Exécution | Prise de photo rapide, pointage, signalement d'incident | Gants, luminosité, réseau intermittent, téléphone personnel |
| Client | Suivi en lecture seule | Visibilité sur l'avancement, photos publiées, réserves levées | Accès occasionnel, aucune formation |

**Note d'usage** : le compagnon utilise souvent son propre téléphone. Ce point conditionne les choix de sécurité (pas d'installation obligatoire, session courte, déconnexion automatique) et de protection des données (minimisation stricte).

## 3. Fonctionnalités

### 3.1 Connexion

- ✅ Sélection d'un profil au démarrage (direction, conducteur, compagnon, client). **Simulation sans mot de passe.**
- 🔜 Connexion réelle par lien magique ou code à usage unique (OTP). Voir §8.1.
- 🔜 Rôle imposé par le serveur ; sessions courtes ; déconnexion après inactivité ; révocation d'accès.

### 3.2 Accueil « Mes chantiers »

- ✅ Liste des chantiers avec compteurs.
- 🟡 Tri par proximité ou récence, filtre par statut.
- 🔜 Vue « Aujourd'hui » (mes actions, mes échéances).

### 3.3 Photos

- ✅ Prise de photo depuis le téléphone, choix de la zone, commentaire.
- ✅ Publication au client désactivée par défaut.
- ✅ Galerie filtrable par zone.
- 🟡 Moteur de synchronisation hors ligne présent et testé dans le dépôt ; intégration à l'interface encore à réaliser (voir §4.4).
- 🔜 Annotations sur la photo.

### 3.4 Réserves (punch list)

- ✅ Description, zone, photo, assignation, échéance, marquage « levée ».
- 🔜 Horodatage et auteur serveur ; visibilité client appliquée par la base (voir §8.2).
- 🔜 Notifications d'échéance ; export PDF du registre.

### 3.5 Rapports journaliers

- ✅ Météo, effectif, travaux réalisés, incidents, historique par date.
- 🔜 Validation par le conducteur avant transmission au client.
- 🔜 Génération PDF et envoi automatique.

### 3.6 Pointage

- ✅ Check-in / check-out avec chronomètre et historique des durées.
- 🔜 Horodatage serveur de référence (anti-fraude), voir §8.3.
- 🟡 File de synchronisation et moteur de rejeu présents ; pointage hors ligne non activé dans l'interface et validation terrain requise.
- 🔜 Export paie.

### 3.7 Portail client

- ✅ Vue en lecture seule, limitée aux éléments marqués visibles et aux réserves levées (filtrage à l'affichage).
- 🔜 Accès par lien nominatif, révocable et expirable.
- 🔜 Fil d'actualité, téléchargement des rapports validés.

### 3.8 Notifications

- 🔜 Notifications push (réserves assignées, échéances, publications client).
- 🔜 E-mails transactionnels conformes RGPD (voir §9.6).

### 3.9 Tableau de bord & exports

- 🟡 Tableau de bord direction : avancement, réserves ouvertes et levées, effectif pointé.
- 🔜 Exports PDF (rapports, réserves, pointage) avec en-tête et mention de confidentialité.
- 🔜 Export des données personnelles (voir §9.5).

## 4. Stack technique : prototype actuel et cible

### 4.1 Prototype actuel

| Élément | Technologie |
|---|---|
| Structure | `index.html` |
| Style | `style.css` (variables CSS dans `:root`) |
| Logique | `app.js` (JavaScript sans framework) |
| Stockage | `localStorage` du navigateur |
| Build | Aucun |

Arborescence :

```
index.html   structure de l'application (écrans, feuilles modales, navigation)
style.css    charte graphique (bleu nuit #1A365D, orange #DD6B20)
app.js       logique, données de démonstration, stockage localStorage
logo.jpg     logo de l'entreprise
logo.png     icône de l'application
```

### 4.2 Cible (à valider avant migration)

| Couche | Technologie visée |
|---|---|
| Frontend | React, Vite, TypeScript |
| PWA | Service Worker (Workbox), IndexedDB (idb), manifest |
| Backend | Supabase : Postgres, Auth, Storage, Edge Functions |
| Tests | Vitest, Testing Library, Playwright |
| CI/CD | GitHub Actions |
| Hébergement | À préciser (UE) |

La migration vers la cible fera l'objet d'un découpage en lots (authentification et base de données d'abord, puis synchronisation hors ligne, puis interface).

### 4.3 Architecture cible

```
PWA (React + Vite + Workbox)
  ├─ UI mobile-first (design system maison)
  ├─ Service Worker : cache + app shell
  ├─ IndexedDB : file d'attente hors ligne
  └─ Client Supabase (auth, data, storage)
            │ HTTPS / WSS
Supabase
  ├─ Auth (magic link / OTP)
  ├─ PostgreSQL + Row Level Security (RLS)
  ├─ Storage (photos, documents) — buckets privés
  └─ Edge Functions (PDF, notifications, webhooks)
```

### 4.4 Synchronisation hors ligne (module présent, intégration en cours)

- Chaque action (photo, réserve, pointage) est enregistrée localement avec un identifiant client (UUID).
- Rejeu idempotent à la reconnexion : clé `client_id` unique côté serveur.
- Conflits : last-write-wins par entité ; pour les réserves, versionnement optimiste et signalement à l'utilisateur.
- Indicateur d'état visible : En ligne / Hors ligne, nombre d'actions en attente.

Choix : synchronisation maison (file et rejeu) plutôt qu'un moteur tiers. Ce choix sera réévalué au moment de la migration.

### 4.5 Stockage des photos (cible)

- Compression côté client avant envoi.
- Purge des métadonnées EXIF, en particulier la géolocalisation, sauf exigence métier documentée.
- Objets nommés par UUID, jamais par nom d'utilisateur ou de client.
- Rétention définie par chantier (voir §9.4).

## 5. Lancer le prototype

Aucune installation n'est nécessaire.

- **En local** : ouvrez `index.html` dans un navigateur.
- **Sur GitHub Pages** : déposez les fichiers à la racine du dépôt, puis activez *Settings → Pages → Deploy from a branch → main / (root)*. L'application est alors accessible à `https://tatyipanga98-cpu.github.io/r-construct/`.

Cloner le dépôt :

```bash
git clone https://github.com/tatyipanga98-cpu/r-construct.git
cd r-construct
```

## 6. Données et stockage

- Les données sont stockées dans le `localStorage` du navigateur : elles restent sur chaque appareil et ne sont pas partagées.
- Les photos sont stockées en base64 ; la limite du navigateur (environ 5 Mo) peut être atteinte rapidement, et un avertissement s'affiche alors.
- Pour réinitialiser les données de démonstration, videz le stockage du site dans les paramètres du navigateur.

## 7. Personnalisation

- **Chantiers, zones, utilisateurs** : modifiez l'objet `SEED` au début de `app.js`.
- **Couleurs** : modifiez les variables CSS dans le bloc `:root` de `style.css`.

## 8. Sécurité (cible)

Cette section est normative pour la version de production. Le prototype actuel ne la respecte pas encore.

### 8.1 Authentification sans mot de passe

- Lien magique ou code à usage unique, valable 10 minutes, à usage unique.
- Invalidation de tous les liens et codes d'un compte à la déconnexion, à la révocation d'accès ou en cas de suspicion.
- Limitation de débit par compte et par IP ; verrouillage temporaire après tentatives répétées.
- Sessions : jetons courts signés, rafraîchissement silencieux, déconnexion après inactivité (plus courte pour le client).
- Aucune clé de service dans le client : seule la clé publique est utilisée, protégée par la RLS.

Ce qui n'est pas retenu : mot de passe partagé, compte générique de chantier, lien permanent.

### 8.2 Rôles et Row Level Security

- Rôles stockés en base, jamais choisis côté client.
- RLS activée sur toutes les tables ; politique « refus par défaut ».
- Un compagnon n'accède qu'à ses chantiers ; un client n'accède qu'à son chantier et aux contenus marqués visibles.
- La visibilité client est un attribut de la base (`is_published`, `status = 'levee'`), contrôlé par la RLS et non par l'affichage.
- Tests automatisés d'accès croisés entre rôles.

### 8.3 Sécurité applicative

Objectif : OWASP ASVS niveau 2 au minimum.

- HTTPS obligatoire, en-têtes de sécurité (CSP, HSTS, etc.), caméra limitée à l'usage photo.
- Validation côté serveur, jamais uniquement côté client.
- Pointage : horodatage serveur de référence ; toute incohérence avec l'heure locale est signalée.
- Secrets hors du dépôt ; rotation documentée.
- Scan automatique des dépendances.
- Journalisation des actions sensibles : publication client, levée de réserve, modification de rôle, export.

## 9. Protection des données personnelles (cible)

Le prototype ne collecte pas de données réelles. Ce cadre s'applique avant toute mise en production avec des données de compagnons ou de clients. Il doit être validé par le référent RGPD et le juriste.

### 9.1 Registre des traitements

| Traitement | Finalité | Base légale | Personnes concernées |
|---|---|---|---|
| Gestion des chantiers | Suivi opérationnel | Contrat / intérêt légitime | Compagnons, conducteurs, clients |
| Pointage | Temps de travail, paie | Contrat / obligation légale | Compagnons |
| Photos de chantier | Traçabilité, information client | Contrat / intérêt légitime | Compagnons, clients |
| Réserves | Qualité, levée des non-conformités | Contrat | Compagnons, clients |
| Portail client | Information du client | Contrat | Clients |

### 9.2 Principes

- **Minimisation** : pas de date de naissance, pas d'adresse personnelle, pas de données de santé. Les photos ne doivent pas exposer de personnes non concernées.
- **Finalité** : chaque donnée a une finalité documentée.
- **Limitation de conservation** : durées définies, purge automatisée.

### 9.3 Sous-traitants et AIPD

- Un contrat de sous-traitance (DPA) est signé avec chaque sous-traitant, hébergement dans l'UE privilégié.
- Une analyse d'impact (AIPD) est requise avant la mise en production du pointage : suivi systématique de personnes en situation de subordination.
- La géolocalisation n'est pas collectée. Si elle est ajoutée, elle sera optionnelle, à consentement explicite et révocable.

### 9.4 Durées de conservation

| Donnée | Durée |
|---|---|
| Comptes utilisateurs | Durée de la relation + 12 mois |
| Pointages | 5 ans |
| Photos de chantier | Durée du chantier + 2 ans |
| Réserves et rapports | Durée du chantier + 5 ans |
| Journaux de sécurité | 12 mois |

### 9.5 Droits des personnes

Accès, rectification, effacement, limitation, opposition, portabilité. Contact : donnees-personnelles@r-construct.fr (adresse à confirmer). Délai de réponse : 1 mois.

### 9.6 Violation de données

Notification à la CNIL sous 72 h en cas de risque pour les droits et libertés ; information des personnes concernées si le risque est élevé.

## 10. Design system & direction artistique

- **Lisibilité en plein soleil** : contraste élevé, typographie généreuse.
- **Geste unique** : prise de photo, pointage et levée de réserve accessibles depuis l'écran principal du module.
- **Sobriété** : pas d'illustration ni d'animation non fonctionnelle.
- **Confiance** : les actions sensibles (publication client) sont marquées et jamais pré-cochées.

Couleurs de référence : primaire `#1A365D` (bleu nuit) et accent `#DD6B20` (orange), telles que définies dans `style.css`. Les tokens seront consolidés lors du design system.

Thème clair uniquement pour l'instant ; le thème sombre est reporté.

## 11. Recherche utilisateur & UX terrain

- Observation sur chantier : au moins 3 sessions (gros œuvre, second œuvre, livraison).
- Entretiens avec direction, conducteurs, compagnons, clients.
- Tests d'utilisabilité en conditions réelles : gants, soleil, réseau faible.

Hypothèses à valider :
- Un compagnon prend une photo en moins de 15 secondes, sans formation.
- Un pointage se fait en moins de 5 secondes, y compris hors ligne.
- Un client comprend l'état de son chantier sans explication.
- La publication au client reste une décision explicite du conducteur.

## 12. Modèle de données (cible)

```
profiles       (id, role, nom, email, telephone?, created_at)
sites          (id, nom, adresse, statut, client_id, created_by)
site_members   (site_id, user_id, role)
zones          (id, site_id, nom)
photos         (id, site_id, zone_id, author_id, storage_path,
                comment, is_published, taken_at, client_uuid)
reserves       (id, site_id, zone_id, description, photo_id,
                assignee_id, due_date, status, closed_at, closed_by,
                client_uuid)
daily_reports  (id, site_id, date, weather, headcount,
                work_done, incidents, validated_by)
time_entries   (id, site_id, user_id, check_in_at, check_out_at,
                client_uuid, server_recorded_at)
audit_log      (id, actor_id, action, entity, entity_id, payload, at)
```

## 13. Tests & qualité

- ✅ Tests automatisés du moteur de synchronisation hors ligne (Node.js) et tests RLS exécutés sur PostgreSQL local en CI.
- 🟡 Tests unitaires des adaptateurs de lecture Supabase vers le modèle de l'interface.
- 🔜 Tests d'intégration contre un projet Supabase isolé, tests E2E et essais terrain.
- Les tests CI valident les modules présents ; ils ne prouvent ni l'application des migrations en production ni le fonctionnement complet de l'interface connectée.

## 14. Accessibilité

- Objectif RGAA / WCAG 2.1 AA.
- Contraste ≥ 4,5:1 pour le texte, ≥ 3:1 pour les composants.
- Cibles tactiles ≥ 44 px.
- Messages d'erreur explicites, en français, avec action de correction.
- Aucune information portée par la couleur seule.

## 15. Contribution

1. Créer une branche depuis `main`.
2. Respecter les principes de §8 et §9 pour tout changement touchant aux données ou à la sécurité.
3. Ouvrir une PR avec description, captures et impact sécurité / RGPD.
4. Revue obligatoire par un pair, et par le référent sécurité / RGPD si le changement touche ces domaines.

Convention de commit : Conventional Commits.

## 16. Feuille de route

| Échéance | Objectif | Statut |
|---|---|---|
| M1 | Décision sur la migration (React / Vite / TypeScript) | 🔜 |
| M1 | Authentification réelle et RLS sur Supabase | 🔜 |
| M1 | Purge EXIF, politique de rétention automatisée | 🔜 |
| M2 | Notice d'information, recueil de consentements | 🔜 |
| M2 | DPA sous-traitants signés, AIPD du pointage | 🔜 |
| M2 | Synchronisation hors ligne | 🔜 |
| M3 | Notifications push, exports PDF, tableau de bord | 🔜 |
| M4 | Audit de sécurité externe, chantier pilote | 🔜 |

## 17. Licence & contact

- Licence : propriétaire — © R-CONSTRUCT. Toute reproduction interdite sans autorisation.
- Contact produit : produit@r-construct.fr
- Contact données personnelles : donnees-personnelles@r-construct.fr (à confirmer)
- Référent sécurité et RGPD : à désigner

---

*Ce README est un document vivant. Toute évolution du produit doit être répercutée ici, en particulier sur les sections Sécurité et RGPD.*
