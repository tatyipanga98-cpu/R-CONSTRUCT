# Opérations d'écriture Supabase — état de l'intégration

## Opérations actuellement reliées à l'interface

Les formulaires ci-dessous écrivent dans Supabase et relisent ensuite l'espace de travail depuis la base :

- création d'un chantier par un administrateur ;
- création d'une zone par un administrateur ou un conducteur affecté ;
- téléversement d'une photo dans le bucket privé `photos`, puis création de ses métadonnées ;
- création d'une réserve par la direction ou un conducteur ;
- changement de statut d'une réserve avec contrôle optimiste de `version` ;
- publication / dépublication des photos, réserves et rapports par le staff ;
- création de rapports journaliers ;
- check-in et check-out, avec horodatages de référence générés par PostgreSQL.

Les contrôles de rôle dans l'interface servent à guider l'utilisateur ; la RLS, les fonctions et les triggers PostgreSQL restent la seule autorité.

## Précautions

- Aucun enregistrement local n'est présenté comme réussi avant la réponse positive de Supabase.
- Les formulaires ne modifient plus les tableaux en mémoire comme source de vérité.
- Les photos sont privées et affichées avec des URL signées à durée limitée.
- Le pointage terrain ne transmet pas d'heure locale faisant autorité.
- Les opérations sensibles de publication restent réservées à la direction / aux conducteurs selon les politiques SQL.
- Un échec d'insertion des métadonnées après téléversement peut laisser un objet privé orphelin dans Storage ; le message d'erreur le signale.

## Éléments restant à finaliser avant mise en production complète

1. Gestion des comptes Auth, des fiches profils et des affectations aux chantiers depuis une interface d'administration (la création initiale des comptes Auth reste dans Supabase Dashboard).
2. Modification et archivage des chantiers, zones, réserves, rapports et profils.
3. Reprise d'upload et nettoyage automatisé des objets Storage orphelins.
4. Connexion réelle du moteur de synchronisation hors ligne aux formulaires, avec reprise après coupure et gestion visible des conflits.
5. Exports professionnels et essais terrain multi-rôles.
6. Tests navigateur sur mobile et desktop, puis validation de bout en bout avec un chantier réel.

## État de livraison

- Branche : `integration/phase-1`.
- Les opérations d'écriture de base sont intégrées dans cette branche.
- La CI Node (syntaxe et tests) a réussi après intégration.
- Les migrations de sécurité et indexation sont déjà appliquées au projet Supabase `r-construct`.
- Aucun déploiement et aucune fusion vers `main` ne sont inclus dans cette phase.
