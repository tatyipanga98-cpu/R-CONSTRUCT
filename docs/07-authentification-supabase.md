# Authentification Supabase et premier chargement réel

## État livré dans cette branche

L'écran de sélection de profils de démonstration a été remplacé par une connexion e-mail / mot de passe Supabase Auth. Après authentification, l'application charge le profil actif, les chantiers accessibles par RLS, les zones, les photos, les réserves, les rapports et les pointages autorisés pour le rôle connecté.

Les photos restent dans le bucket privé `photos`. L'interface reçoit des URL signées à durée limitée ; elle ne transforme jamais `storage_path` en URL publique. La politique Storage valide l'accès client au chemin via une fonction privée qui contrôle publication, archivage et appartenance au chantier.

Le chargement client utilise exclusivement les RPC `portal_photos()`, `portal_reserves()` et `portal_reports()`. Les wrappers publics sont `SECURITY INVOKER` ; les fonctions `SECURITY DEFINER` qui filtrent les lignes restent dans le schéma privé `app`, non exposé par PostgREST. Le client n'interroge jamais les tables privées de photos, réserves ou rapports.

**Mode actuel : lecture seule.** Les boutons d'ajout, de modification, de publication et de pointage sont désactivés et les gestionnaires d'événements refusent aussi ces écritures. Le moteur hors ligne n'est pas démarré. Il n'y a donc pas de fausse confirmation d'enregistrement ni de double source de vérité locale / distante.

## Configuration du navigateur

1. Le fichier `config.js` est déjà renseigné avec l'URL du projet R-CONSTRUCT et sa clé publique `publishable`.
2. Pour un autre environnement, reprenez `config.example.js` et remplacez l'URL et la clé publique.
3. Ne jamais mettre la clé `service_role` ou une clé `sb_secret_` dans le navigateur.
4. Servir le site en HTTPS (ou localhost pour les essais).
5. Vérifier que le navigateur peut charger le module Supabase 2.120.0 depuis `esm.sh`.

La clé `publishable` est destinée à être exposée dans le navigateur ; les contrôles de sécurité reposent sur Auth, RLS et Storage. Le fichier `config.js` peut donc être versionné. Aucune clé secrète n'y figure.

## Préparation du projet Supabase

Sur un projet de développement isolé :

1. Appliquer dans l'ordre les migrations `0001_schema_rls.sql`, `0002_storage.sql` puis `0003_harden_time_entry_guard.sql`.
2. Créer chaque compte dans Supabase Auth (e-mail + mot de passe). Il n'existe pas d'inscription publique depuis l'application.
3. Créer une ligne `public.profiles` dont `id` est exactement l'UUID de l'utilisateur Auth, avec un rôle et un nom valides, et `actif = true`.
4. Pour chaque chantier autorisé, créer une ligne `public.site_members` reliant l'UUID du profil au chantier ; pour un sous-traitant, renseigner aussi sa zone.
5. Vérifier le bucket privé `photos` et les politiques Storage créées par la migration 0002.

Pour le tout premier administrateur, créer le profil depuis l'éditeur SQL Supabase après avoir créé son utilisateur Auth. Cette opération initiale est une opération d'administration de la base, pas une fonction exposée au navigateur.

## Accès par rôle

- Direction : chantiers et données autorisés par les fonctions RLS ; accès aux profils et affectations selon les politiques.
- Conducteur : chantiers où il est membre et données des chantiers accessibles.
- Compagnon : données selon ses politiques et son affectation.
- Sous-traitant : données limitées par les politiques à ses affectations et à sa zone.
- Client : chantiers autorisés et vues de portail uniquement ; les vues ne renvoient pas les incidents, les auteurs, les affectations ou les pointages.

Le rôle affiché vient de `profiles`, jamais d'un choix envoyé par le navigateur.

## Contrôles à effectuer avant activation des écritures

- Tester chaque rôle avec un compte dédié dans un projet Supabase non productif.
- Vérifier refus d'accès aux lignes d'un autre chantier et aux données non publiées du portail client.
- Vérifier expiration et renouvellement des URL signées.
- Implémenter des opérations d'écriture séparées pour Storage + métadonnées, réserves avec contrôle `version`, rapports et pointages.
- Rendre les écritures idempotentes avec `client_uuid` et traiter explicitement les erreurs RLS / conflits.
- Connecter ensuite la file hors ligne, sans considérer une heure locale comme une heure serveur.

## Limites connues

- Le compte doit déjà exister dans Supabase Auth et posséder un profil actif ; aucun parcours de création ou de réinitialisation de mot de passe n'est fourni dans l'interface.
- Les migrations présentes dans Git ne sont pas automatiquement appliquées au projet Supabase.
- La clé publique anon/publishable est publique par conception ; la sécurité repose sur Auth, RLS et les politiques Storage.
- Les essais réels doivent être effectués sur le projet Supabase de développement avant toute bascule de production.


## Revue des alertes Supabase

Les vues publiques initiales ont été remplacées par des RPC publiques SECURITY INVOKER et des fonctions de projection dans le schéma privé `app`. Cela évite d'exposer des vues SECURITY DEFINER dans le schéma API public. La fonction `public.needs_bootstrap()` n'est plus exécutable par `anon` ou `authenticated` ; le contrôle de bootstrap reste réservé au serveur.


### Indexation des relations

La migration `0005_foreign_key_indexes.sql` ajoute les index manquants sur les clés étrangères utilisées par les jointures et les règles RLS. Le conseiller Supabase ne signale plus de clé étrangère non indexée ; les alertes « index inutilisé » restantes sont normales tant que les tables sont vides.
