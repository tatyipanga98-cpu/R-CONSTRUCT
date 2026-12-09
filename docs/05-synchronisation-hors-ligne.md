# Synchronisation hors ligne (lot 2, première partie)

Code : `src/sync/` (JavaScript ES modules, sans framework). Tests : `npm test` (22 tests).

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

## Adaptateur à écrire (lot 2, avec le projet Supabase)

Le moteur appelle trois fonctions, à brancher sur supabase-js :

```js
uploadFile(path, data, contentType)                 // storage.from('photos').upload(path, data, { contentType })
insertRow(table, row)                               // from(table).insert(row)         -> lever l'erreur si { error }
updateRow(table, match, patch, { expectedVersion }) // from(table).update(patch).match({ ...match, version }).select('id')
                                                    //   -> renvoyer { count: data.length }
```

Cet adaptateur n'est pas encore écrit : il ne pourra être testé que contre un vrai projet.
Les erreurs Supabase sont déjà classées (`errors.js`, testé sur les codes PostgreSQL et statuts HTTP).

## Limites connues

- Un seul onglet à la fois (pas de verrou entre onglets).
- Les photos hors ligne restent dans IndexedDB : compression, purge EXIF et quota de stockage sont à traiter dans le code de prise de photo.
- Aucun contrôle de dérive d'horloge : l'heure de référence du pointage est celle du serveur (`server_recorded_at`).
