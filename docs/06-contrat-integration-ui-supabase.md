# Contrat de lecture entre Supabase et l'interface actuelle

## Portée de cette étape

Le dépôt contient deux générations qui ne doivent pas être confondues :

- l'interface HTML/JavaScript actuelle, dont les noms de champs et identifiants viennent d'un prototype local ;
- le schéma Supabase, dont les identifiants sont des UUID et dont les droits sont imposés par Auth, RLS et les RPC du portail client.

`src/data/supabase-mappers.js` est une couche de traduction **en lecture uniquement**. Elle ne crée pas de client Supabase, ne démarre aucune session, ne fait aucune requête et ne pousse aucune donnée. Les tests vérifient les conversions de champs.

## Correspondance des tables

| Table Supabase | Modèle de l'interface | Règle importante |
|---|---|---|
| `profiles` | `users` | Un profil n'a pas un seul chantier ; les affectations viennent de `site_members`. |
| `sites` | `chantiers` | `en_attente` devient `planifie`, `en_cours` devient `en-cours`. |
| `zones` | `zones` | `site_id` devient `chantierId`. |
| `site_members` | affectations | Une personne peut être affectée à plusieurs chantiers et, pour un sous-traitant, à une zone. |
| `photos` | `photos` | `storage_path` n'est jamais une URL publique ; l'interface reçoit une URL signée obtenue via Storage. |
| `reserves` | `reserves` | Conserver `ouverte`, `en_cours`, `levee` et `version` ; ne pas réduire l'état à un booléen. |
| `daily_reports` | `rapports` | `report_date`, `travaux_realises` et `author_id` doivent être traduits. |
| `time_entries` | `pointages` | Les heures serveur restent distinctes des heures affichées ; l'heure client ne fait pas autorité. |

## Garde-fous avant toute activation

1. Ne jamais synchroniser les profils, chantiers, zones ou réserves de démonstration du `SEED` : leurs identifiants (`u1`, `c1`, etc.) ne sont pas des UUID Supabase.
2. Ne jamais utiliser le rôle choisi dans le navigateur pour autoriser une action. Le rôle affiché vient de `profiles`, et les décisions d'accès restent à la RLS.
3. Ne jamais exposer `storage_path` comme URL image. Obtenir des URL signées après contrôle de session et d'accès.
4. Ne pas considérer `site_members` comme un champ `chantierId` unique dans `profiles`.
5. Ne pas synchroniser un pointage hors ligne comme si son heure locale était une heure serveur vérifiée.
6. Ne pas connecter les formulaires d'écriture tant que les opérations Storage + insertion, les clés d'idempotence, les erreurs RLS et les conflits de version ne sont pas traités.
7. Ne pas activer le moteur `autoSync()` dans l'interface tant que l'authentification réelle et la restauration de session ne sont pas intégrées.

## Ce qui est déjà intégré

- Initialisation de `supabase-js`, configuration publique validée et session persistante.
- Connexion réelle via Supabase Auth.
- Chargement des profils, sites, affectations, zones et données autorisées.
- URL Storage signées pour les photos privées.
- Écritures de base : chantiers, zones, photos, réserves, rapports et pointages.
- Relecture de l'espace après chaque écriture confirmée.

## Ce qui reste à construire

- Gestion des comptes, profils et affectations depuis une interface d'administration.
- Modification et archivage des entités.
- Reprise d'upload, nettoyage des objets Storage orphelins et gestion de conflits.
- Branchement du moteur hors ligne aux formulaires.
- Exports, tests navigateur et essais terrain multi-rôles.

**État :** authentification, lecture sécurisée et écritures métier de base intégrées dans `integration/phase-1`. Voir `docs/08-operations-ecriture.md` pour le détail.


## Projection du portail client

Depuis la migration `0004_portal_rpc_functions.sql`, les anciennes vues publiques `portal_*` sont remplacées par des RPC publiques SECURITY INVOKER. Elles délèguent à des fonctions SECURITY DEFINER situées dans le schéma privé `app`, qui ne fait pas partie des schémas exposés par l'API. Les fonctions ne renvoient que les colonnes explicitement autorisées. L'accès Storage aux photos publiées passe par un contrôle privé du chemin.
