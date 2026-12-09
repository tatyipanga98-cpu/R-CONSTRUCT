# Synchronisation hors ligne (lot 2, première partie)

Code : `src/sync/` (JavaScript ES modules, sans framework). Tests : `npm test` (28 tests).

**Statut : module autonome, non branché.** Le prototype (`app.js`) utilise toujours
`localStorage`. Ce module sert à la migration PWA et se teste sans Supabase.

## Principe

Chaque action hors ligne (photo, réserve, pointage) entre dans une file persistante (IndexedDB)
avec un UUID client. Au retour du réseau, le moteur rejoue la file **dans l'ordre**.
Cet UUID est écrit dans la colonne `client_uuid` (unique en base) : rejouer deux fois la
même action ne crée jamais de doublon.

| Situation | Comportement |
|---|---|
| Pas de réseau | rien n'est envoyé ; tout est conservé sans limite de durée |
| Coupure pendant l'envoi | arrêt, l'ordre est gardé, nouvel essai avec recul exponentiel plafonné (1 s, 2 s, 4 s… 5 min) |
| Ligne déjà reçue (crash après envoi) | doublon sur `client_uuid` = succès |
| Autre contrainte unique (ex. un seul pointage ouvert) | **refus visible**, jamais traité comme un succès |
| Photo | fichier envoyé d'abord, puis la ligne ; si la ligne échoue, le fichier n'est pas renvoyé |
| Refus RLS / donnée invalide | action marquée « échec », les suivantes continuent ; `retry` ou `discard` |
| Réserve modifiée ailleurs (`version` différente) | action marquée « conflit », rien n'est écrasé |
| Session expirée | tout est conservé, `authRequired` passe à vrai |
| Erreurs serveur répétées (5xx) | abandon après 8 essais ; une coupure réseau n'abandonne jamais |

L'état (`en ligne`, `en attente`, `échecs`, `conflits`, `dernière synchro`) est lisible via
`engine.status()` et `engine.onChange()` pour l'indicateur permanent de l'interface.

## Adaptateur Supabase

`src/sync/supabase-api.js` : `createSupabaseApi(supabase)` branche le moteur sur supabase-js v2
(`storage.upload` sans écrasement, `insert`, `update ... match + eq('version')`). Il relève les
erreurs `{ error }` de supabase-js en conservant code, détails et statut, pour que le moteur
distingue coupure réseau, refus RLS, doublon de `client_uuid` et conflit de version.

```js
const engine = createSyncEngine({ queue, api: createSupabaseApi(supabase), isOnline: () => navigator.onLine });
```

**Vérifié seulement contre un faux client** qui reproduit la forme des réponses de supabase-js.
Il reste à le faire tourner contre un vrai projet Supabase (messages d'erreur exacts, comportement
de la RLS sur `update`), ce qui attend la création du projet.

## Limites connues

- Un seul onglet à la fois (pas de verrou entre onglets).
- Les photos hors ligne restent dans IndexedDB : compression, purge EXIF et quota de stockage sont à traiter dans le code de prise de photo.
- Aucun contrôle de dérive d'horloge : l'heure de référence du pointage est celle du serveur (`server_recorded_at`).
