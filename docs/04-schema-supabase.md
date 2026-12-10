# Schéma Supabase et sécurité (lot 1)

Migrations : `supabase/migrations/`. Tests : `supabase/tests/`
(`bash supabase/tests/run-local.sh` lance 75 vérifications sur un PostgreSQL jetable).

**Statut : appliqué au projet Supabase `r-construct`** (réf. `psrtngppaobvvnrkohdi`, région `eu-central-1`
Francfort, créé le 2026-12-09). Les 4 migrations ont été appliquées dans l'ordre (types et tables,
fonctions et triggers, politiques et vues, stockage) et les tests d'accès ont été rejoués sur ce projet
(74 contrôles, 0 échec) dans une transaction annulée : la base est restée vide.
Pour libérer une place sur l'offre gratuite (2 projets actifs), EG2026 a été mis en pause à la demande de la direction.

## Avertissement de sécurité Supabase connu et accepté

Le contrôle de sécurité de Supabase signale 3 erreurs « Security Definer View » : `portal_photos`,
`portal_reserves`, `portal_reports`. C'est voulu. Ces vues doivent contourner la RLS pour exposer
au client **uniquement certaines colonnes** de lignes qu'il ne peut pas lire directement (pas d'auteur,
pas d'assigné, pas d'incidents). Chaque vue filtre elle-même sur `app.my_role() = 'client'`, le
rattachement au chantier et la publication ; les tests le vérifient. Toute nouvelle vue du portail doit
reprendre ce filtre. Les autres contrôles de sécurité ne remontent rien.

## Ce qui est implémenté

| Règle (source) | Mise en œuvre |
|---|---|
| 5 rôles dont sous-traitant (matrice de permissions) | type `app_role`, rôle stocké dans `profiles`, jamais choisi par le client |
| Aucune suppression, archivage seul | colonne `archived`, aucun droit DELETE, trigger `no_delete` (bloque aussi un superutilisateur) |
| `Visible_Client` à Non par défaut, publiable par le staff | défaut `false` + contrôle RLS et triggers |
| Le client ne voit ni réserves nominatives, ni pointages, ni photos brutes | le client n'a **aucun** accès aux tables ; uniquement `portal_photos`, `portal_reserves` (levées + publiées), `portal_reports` (sans incidents ni effectif) |
| Sous-traitant limité à son lot | `site_members.zone_id` ; photos/zones de son lot, réserves qui lui sont assignées |
| Pointage : heure de référence serveur | `server_recorded_at` / `server_closed_at` posées par trigger ; le compagnon ne peut que clôturer ; un seul pointage ouvert par personne |
| Levée de réserve horodatée et attribuée | trigger serveur (`levee_at`, `levee_by`), numéro de `version` |
| Synchronisation hors ligne idempotente | `client_uuid` unique sur photos, réserves, rapports, pointages |
| Traçabilité | `audit_log` écrit par triggers, lecture direction seule, immuable |
| Révocation immédiate d'un accès | `profiles.actif = false` : toutes les politiques deviennent fausses |
| Photos | bucket privé `photos`, dossier par chantier, objets immuables, lecture alignée sur la visibilité des tables |

## Écarts entre documents à trancher

1. **Géolocalisation.** Le cahier des charges collecte latitude/longitude (photos, check-in).
   Le README de l'agence affirme que le pointage ne collecte pas de géolocalisation.
   Les colonnes existent (facultatives). À décider avant toute activation : finalité,
   consentement, AIPD.
2. **Quatre ou cinq rôles.** Le README de l'agence omet le sous-traitant. Le schéma suit la matrice (5 rôles).
3. **« Aucune suppression » et RGPD (effacement, purge de rétention).** Le trigger laisse
   passer une purge seulement si une fonction dédiée pose `app.allow_purge = 'on'`.
   Cette fonction reste à écrire, avec journalisation de chaque purge.

## Hypothèses à valider (la matrice est ambiguë)

- Le compagnon lit **toutes** les réserves de son chantier ; le sous-traitant seulement celles qui lui sont assignées.
- Le compagnon lit toutes les photos de son chantier, mais seulement **ses** rapports et pointages.
- Un rapport est visible du client dès que le conducteur l'a publié (`visible_client`), sans exiger `validated_by`.
- Le compagnon ne voit pas les noms de ses collègues (matrice : Utilisateurs ❌). Une vue annuaire (nom, rôle) sera nécessaire pour afficher auteurs et assignés.

## Pas encore couvert

- Avancement par lot en pourcentage, jalons, documents contractuels du portail client (cahier des charges §5).
- Contrôle de version optimiste : la colonne `version` s'incrémente, mais le refus d'une écriture périmée se fera dans l'API (lot 2).
- Création des comptes (invitation, lien magique, OTP), purge EXIF, compression des photos, politique de rétention automatique (lots 2 et suivants).
