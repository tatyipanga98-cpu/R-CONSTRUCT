# Opérations d'écriture Supabase — état de l'intégration

## Opérations actuellement reliées à l'interface

Les formulaires ci-dessous écrivent dans Supabase et relisent ensuite l'espace de travail depuis la base :

- création d'un chantier par un administrateur ;
- création d'une zone par un administrateur ou un conducteur affecté ;
- téléversement d'une photo dans le bucket privé `photos`, puis création de ses métadonnées ;
- dépôt de documents de chantier dans le bucket privé `documents` (PDF, Word, Excel, PowerPoint, images, DWG/DXF), avec classement par catégorie et zone ;
- création de nouvelles versions documentaires sans écraser les fichiers antérieurs ;
- partage client contrôlé et archivage logique de toutes les versions d'un document ;
- création d'une réserve par la direction ou un conducteur ;
- changement de statut d'une réserve avec contrôle optimiste de `version` ;
- publication / dépublication des photos, réserves et rapports par le staff ;
- création de rapports journaliers ;
- check-in et check-out, avec horodatages de référence générés par PostgreSQL.

Les contrôles de rôle dans l'interface servent à guider l'utilisateur ; la RLS, les fonctions et les triggers PostgreSQL restent la seule autorité.

## Précautions

- Aucun enregistrement local n'est présenté comme réussi avant la réponse positive de Supabase.
- Les formulaires ne modifient plus les tableaux en mémoire comme source de vérité.
- Les photos et documents sont privés et affichés avec des URL signées à durée limitée.
- Le bucket `documents` limite les fichiers à 50 Mo ; les dépôts sont réservés à la direction et aux conducteurs affectés.
- Les clients ne voient que les documents explicitement publiés ; l'accès Storage est contrôlé par RLS et lié aux métadonnées documentaires.
- Les compagnons peuvent consulter les documents de leur chantier sans en déposer ; les sous-traitants ne voient que les documents rattachés à leur zone/lot.
- Une nouvelle révision crée une nouvelle ligne versionnée ; les versions antérieures sont conservées. DWG/DXF sont téléchargeables, sans prévisualiseur CAO intégré.
- Le pointage terrain ne transmet pas d'heure locale faisant autorité.
- Les opérations sensibles de publication restent réservées à la direction / aux conducteurs selon les politiques SQL.
- Un échec d'insertion des métadonnées après téléversement peut laisser un objet privé orphelin dans Storage ; le message d'erreur le signale.

## Bibliothèque documentaire — migration à appliquer

La migration `0006_document_library.sql` crée la table `documents`, ses index, ses règles RLS et le bucket privé `documents`. Elle n'est pas encore appliquée au projet Supabase de production. Elle doit être validée sur un environnement de test avant toute application en production.

## Éléments restant à finaliser avant mise en production complète

1. Gestion des comptes Auth, des fiches profils et des affectations aux chantiers depuis une interface d'administration (la création initiale des comptes Auth reste dans Supabase Dashboard).
2. Modification et archivage des chantiers, zones, réserves, rapports et profils.
3. Reprise d'upload et nettoyage automatisé des objets Storage orphelins.
4. Connexion réelle du moteur de synchronisation hors ligne aux formulaires, avec reprise après coupure et gestion visible des conflits.
5. Exports professionnels et essais terrain multi-rôles.
6. Tests navigateur sur mobile et desktop, puis validation de bout en bout avec un chantier réel.
7. Tester les dépôts, les téléchargements signés et les permissions des documents avec les rôles direction, conducteur, compagnon et client.

## État de livraison

- Branche de cette évolution : `feat/site-document-library` (basée sur la refonte premium).
- Les opérations d'écriture de base sont intégrées dans cette branche.
- La CI Node (syntaxe et tests) a réussi après intégration.
- Les migrations de sécurité et indexation sont déjà appliquées au projet Supabase `r-construct`.
- Aucun déploiement et aucune fusion vers `main` ne sont inclus dans cette phase.
