# Changelog & Journal de bord — R-CONSTRUCT

Consigne les décisions, les tests terrain et les blocages rencontrés.
Entrées les plus récentes en haut.

## Conventions

- **Date** : AAAA-MM-JJ
- **Type** : DÉCISION · TEST · BLOCAGE · CORRECTION · NOTE
- **Statut** : Ouvert · Résolu · Abandonné

---

## 2026-12-10 — Intégration du moteur de synchronisation hors ligne

**Type** : INTÉGRATION
**Statut** : CI validée ; tests terrain à faire

- Import du module autonome IndexedDB, du moteur de rejeu idempotent et de l'adaptateur supabase-js v2.
- Les actions hors ligne sont conservées dans l'ordre ; les refus RLS, conflits de version et erreurs réseau sont distingués.
- Le module reste non branché à l'interface HTML actuelle : aucune bascule du stockage localStorage n'est effectuée.
- Tests Node ajoutés ; validation CI en cours.

---

## 2026-12-10 — Durcissement anti-fraude du pointage

**Type** : CORRECTION
**Statut** : CI RLS validée ; tests terrain à faire

- Ajout de la migration `0003_harden_time_entry_guard.sql`.
- Pour les compagnons et sous-traitants, l'identité, l'heure d'arrivée, l'état initial et l'archivage sont imposés côté serveur.
- À la clôture, l'heure de sortie et l'horodatage serveur sont générés par PostgreSQL ; un pointage clôturé ne peut plus être modifié par l'utilisateur terrain.
- Tests de régression ajoutés pour les tentatives d'antidatage, d'usurpation d'identité et de falsification de l'heure de sortie.
- Exécution locale non disponible dans l'environnement actuel ; ne pas considérer ces tests comme validés avant le passage de la CI.

---

## 2026-12-09 — Schéma Supabase et tests RLS (lot 1)

**Type** : DÉCISION
**Statut** : Ouvert

- Migrations SQL écrites d'après la matrice de permissions (5 rôles, archivage seul, `visible_client` à `false`).
- 75 tests d'accès croisés passent sur PostgreSQL local ; non appliqué à un projet Supabase.
- Trois écarts entre documents à trancher (géolocalisation, rôles, purge RGPD) : voir `04-schema-supabase.md`.

---

## 2026-11-06 — Initialisation du projet

**Type** : DÉCISION
**Statut** : Résolu

- Plateforme choisie : **Glide** (no-code, mobile-first, PWA).
- Construction assistée par **Claude via MCP Glide**.
- Découpage en **6 blocs** (A à F), test après chaque bloc.
- Dépôt GitHub créé pour la documentation et les données de test.
- Décision : **aucune suppression définitive**, archivage uniquement.

**Prochaine étape** : préparer les jeux de données, lancer le Bloc A.

---

## 2026-11-06 — Limites de Glide acceptées

**Type** : DÉCISION
**Statut** : Résolu

- Modification hors ligne non supportée : lever une réserve ou clôturer un
  pointage nécessite le réseau. Accepté pour le prototype.
- Pas de notifications push : contournement par email / WhatsApp manuel.
- Code source non exportable vers GitHub : duplication manuelle datée du
  projet Glide avant chaque modification majeure.

**Si ces limites deviennent bloquantes en usage réel** → envisager migration
vers FlutterFlow + Supabase.

---

## Questions ouvertes avant le Bloc A

| # | Question | Réponse |
|---|---|---|
| 1 | Liste réelle des zones par chantier ? | ⬜ |
| 2 | Noms et emails des conducteurs ? | ⬜ |
| 3 | Emails des clients à inviter ? | ⬜ |
| 4 | Chantier pilote choisi ? | ⬜ |
| 5 | 8 à 10 testeurs identifiés ? | ⬜ |

---

## Modèle d'entrée à copier

```markdown
## AAAA-MM-JJ — [Titre]

**Type** : DÉCISION / TEST / BLOCAGE / CORRECTION / NOTE
**Statut** : Ouvert / Résolu / Abandonné
**Bloc** : A / B / C / D / E / F

- Contexte : …
- Fait : …
- Résultat : …
- Suite : …


## 2026-12-10 — Écritures métier Supabase

- PR #6 fusionnée dans `integration/phase-1` : Authentification et lecture sécurisée.
- PR #7 fusionnée dans `integration/phase-1` : création de chantiers / zones, photos privées, réserves, rapports et pointages.
- Relecture depuis Supabase après chaque écriture confirmée ; le navigateur ne persiste plus les données métier localement.
- Tests Node et vérification syntaxique CI réussis sur la version intégrée.
- Test transactionnel de flux d'écriture sur Supabase terminé avec `ROLLBACK` ; aucune donnée d'essai conservée.
- Gestion des comptes, affectations, archivage / édition, synchronisation hors ligne et exports restent à finaliser.
- Aucun merge vers `main` et aucun déploiement.
