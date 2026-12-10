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

Le dépôt contient une interface HTML/CSS/JavaScript reliée à Supabase Auth et à un premier chargement des données en lecture seule. Le schéma PostgreSQL/RLS, le stockage privé, le durcissement du pointage, le moteur hors ligne et les adaptateurs sont présents dans le dépôt. **Les migrations doivent encore être appliquées et vérifiées dans un projet Supabase de développement ; les écritures applicatives ne sont pas activées.**

Le prototype de démonstration n'est plus le parcours de connexion. Les fonctions de création, modification, publication et pointage restent bloquées tant que leurs opérations serveur et leurs tests d'intégration ne sont pas terminés.

Légende : ✅ présent et raccordé · 🟡 présent mais en validation / lecture seule · 🔜 à construire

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

- ✅ Connexion e-mail / mot de passe via Supabase Auth ; session persistante et rôle lu depuis `profiles`.
- 🟡 Contrôle du profil actif et chargement des données soumis à la RLS ; provisioning des comptes effectué par la direction dans Supabase.
- 🔜 Réinitialisation de mot de passe dans l'interface, gestion des invitations et déconnexion automatique après inactivité.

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
| Logique | `app.js` (interface) et `src/data/` (client Supabase et adaptateurs) |
| Données métier | Supabase Postgres, chargement en lecture seule |
| Session | Supabase Auth (stockage de session géré par le SDK) |
| Build | Aucun ; module ESM Supabase chargé depuis esm.sh |

Arborescence :

```
index.html   structure de l'application (écrans, feuilles modales, navigation)
style.css    charte graphique (bleu nuit #1A365D, orange #DD6B20)
app.js       interface et gestion des écrans
src/data/    initialisation Supabase, authentification et chargement des données
config.example.js modèle de configuration publique Supabase
logo.jpg     logo de l'entreprise
logo.png     icône de l'application
```

### 4.2 État de l'intégration Supabase

| Couche | Technologie visée |
|---|---|
| Frontend | HTML, CSS, JavaScript modulaire (interface actuelle) |
| Backend | Supabase : Postgres, Auth, Storage privé, RLS |
| Authentification | Supabase Auth e-mail / mot de passe |
| Tests | Node.js, tests SQL RLS en CI ; tests navigateur et terrain à compléter |
| CI/CD | GitHub Actions |
| Hébergement | Statique possible, avec configuration Supabase propre à chaque environnement |

La migration vers la cible fera l'objet d'un découpage en lots (authentification et base de données d'abord, puis synchronisation hors ligne, puis interface).

### 4.3 Architecture actuellement raccordée

```
Navigateur (HTML / CSS / JavaScript)
  ├─ Écran de connexion Supabase Auth
  ├─ Adaptateurs de données (modèle Supabase → modèle UI)
  ├─ Chargement des lignes autorisées par RLS
  └─ URL signées pour les photos privées
            │ HTTPS / WSS
Supabase
  ├─ Auth (e-mail / mot de passe)
  ├─ PostgreSQL + Row Level Security (RLS)
  ├─ Storage (photos, documents) — buckets privés
  └─ Edge Functions (PDF, notifications, webhooks)
```

### 4.4 Synchronisation hors ligne (moteur présent, non activé)

- La file IndexedDB, le rejeu idempotent, les reprises après coupure et le traitement des conflits sont présents dans `src/sync/` et couverts par des tests.
- Le moteur n'est pas encore raccordé aux formulaires ni à l'authentification de l'interface.
- Aucun enregistrement hors ligne n'est actuellement présenté comme synchronisé ; l'interface reste en lecture seule.

Le moteur ne sera activé qu'après la mise en place des écritures Supabase et des tests de terrain.

### 4.5 Stockage des photos (cible)

- Compression côté client avant envoi.
- Purge des métadonnées EXIF, en particulier la géolocalisation, sauf exigence métier documentée.
- Objets nommés par UUID, jamais par nom d'utilisateur ou de client.
- Rétention définie par chantier (voir §9.4).

## 5. Lancer l'application en environnement de test

1. Cloner le dépôt et entrer dans le dossier :

```bash
git clone https://github.com/tatyipanga98-cpu/r-construct.git
cd r-construct
```

2. `config.js` est déjà relié au projet Supabase R-CONSTRUCT avec sa clé publique `publishable` (faite pour le navigateur). Pour changer d'environnement, modifiez ce fichier à partir de `config.example.js`.
3. Appliquer les migrations sur le projet Supabase de développement, créer les comptes Auth et leurs profils actifs, puis leurs affectations `site_members`.
4. Démarrer un serveur statique local :

```bash
python -m http.server 8000
```

5. Ouvrir `http://localhost:8000` dans le navigateur.

En production, servir l'application en HTTPS. Le SDK Supabase 2.120.0 est chargé comme module ESM depuis `esm.sh`. Une clé `publishable` est publique par conception ; ne jamais utiliser une clé `service_role` ou `sb_secret_` dans le navigateur.

## 6. Données et stockage

- Les données métier sont chargées depuis Supabase et protégées par les politiques RLS.
- Les photos résident dans le bucket privé `photos` et sont affichées via des URL signées temporaires.
- Les anciennes données de démonstration présentes dans le stockage local ne sont plus utilisées comme source métier.
- L'interface est en lecture seule pendant cette phase : les écritures ne doivent pas être simulées dans `localStorage`.

## 7. Personnalisation

- **URL et clé publique Supabase** : configurez `config.js` à partir de `config.example.js`.
- **Couleurs** : modifiez les variables CSS dans le bloc `:root` de `style.css`.

## 8. Sécurité (cible)

Le modèle de sécurité est appliqué par Supabase Auth, les politiques RLS et les politiques du bucket privé. La connexion et les lectures sont raccordées ; les écritures restent bloquées jusqu'à leur intégration et leur validation.

### 8.1 Authentification

- Connexion e-mail / mot de passe via Supabase Auth ; session persistante et rafraîchissement gérés par le SDK.
- Le rôle et le nom proviennent de `public.profiles` ; aucun rôle n'est sélectionné dans le navigateur.
- Les comptes sont créés et provisionnés par la direction ; aucune inscription publique n'est exposée.
- Aucune clé de service dans le client : seule la clé publique anon / publishable est utilisée, protégée par la RLS.
- La réinitialisation de mot de passe, les invitations et les délais d'inactivité restent à implémenter.

Les identifiants ne doivent jamais être partagés entre plusieurs travailleurs.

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


### Sécurité du portail client

Les RPC publiques `portal_photos()`, `portal_reserves()` et `portal_reports()` sont SECURITY INVOKER et ne renvoient que les colonnes publiables. Le filtrage privilégié est effectué par des fonctions dans le schéma privé `app`. Les anciennes vues publiques SECURITY DEFINER ont été retirées.


### Indexation des relations

La migration `0005_foreign_key_indexes.sql` ajoute les index manquants sur les clés étrangères utilisées par les jointures et les règles RLS. Le conseiller Supabase ne signale plus de clé étrangère non indexée ; les alertes « index inutilisé » restantes sont normales tant que les tables sont vides.


## État actuel de l'intégration

L'authentification Supabase, la lecture sécurisée et les écritures métier de base sont intégrées dans la branche `integration/phase-1`. Les limites restantes et les opérations disponibles sont détaillées dans [`docs/08-operations-ecriture.md`](docs/08-operations-ecriture.md). La branche `main` et le déploiement restent inchangés.
