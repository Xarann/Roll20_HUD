# Evolution HUD Next

## Objectif

Passer sur une base **vanilla modulaire** durable, avec 3 priorités:

1. **Efficacité** (livrer vite sans régression).
2. **Simplicité** (code lisible, règles claires).
3. **Maintenabilité** (debug/release/test prévisibles).

Le multilingue est traité **en dernier prérequis**.

## Décision d’architecture

### Cap cible

- Rester en **vanilla JS modulaire** (pas React maintenant).
- Limiter les dépendances externes.
- Garder un seul userscript final (`roll20_hud_next.user.js`) généré depuis `dev/src/full/sections`.

### Pourquoi pas React tout de suite

- Le coût de migration et de runtime est élevé dans le contexte Roll20/Tampermonkey.
- Le vrai gain immédiat est surtout dans la structure, pas dans le framework.
- Vanilla modulaire couvre déjà le besoin avec moins de friction.

## Plan d’action de transition (exécutable)

## Phase 0 - Gel de base (1 session)

Objectif: sécuriser l’existant avant refacto.

- Créer une baseline de validation manuelle PJ/MJ.
- Vérifier build/check:
  - `npm run build:full`
  - `npm run check:full`
- Figer une “liste de non-régression” minimale:
  - HP Current +/- (et Shift +/-10),
  - sorts restants,
  - dons/capacités (catégories + envoi chat),
  - équipement (coche/décoche + poids),
  - mode MJ (sélection token map + blocages UI).

Livrable: checklist validée et reproductible.

## Phase 1 - Modularisation stricte (2 à 4 sessions)

Objectif: rendre le code prédictible.

- Clarifier la frontière des modules:
  - `state` (lecture/écriture état),
  - `selectors` (accès DOM Roll20),
  - `adapters` (traduction données fiche/token -> HUD),
  - `render` (HTML/CSS HUD),
  - `events` (bindings + délégation),
  - `actions` (mutations Roll20: click/input/dispatch).
- Éliminer le couplage direct “render -> DOM Roll20”.
- Définir un contrat de données interne (types “de fait” documentés).
- Ajouter commentaires ciblés sur zones fragiles (token sync, repeating fields, slots).

Livrable: modules plus petits, interfaces stables entre modules.

## Phase 2 - Stabilisation technique (2 à 3 sessions)

Objectif: réduire les bugs intermittents.

- Centraliser constantes UI:
  - labels,
  - tooltips,
  - clés de config,
  - couleurs par typologie.
- Ajouter mode debug contrôlé:
  - `localStorage tm_hud_debug=1`,
  - logs ciblés et lisibles.
- Encapsuler les écritures sensibles Roll20:
  - helper unique `setInputValueAndDispatch(...)`,
  - helper unique `toggleCheckboxAndSyncHidden(...)`.

Livrable: moins de duplications et moins de comportements divergents.

## Phase 3 - Performance pragmatique (1 à 2 sessions)

Objectif: garder le HUD fluide.

- Limiter rerenders complets d’accordéons.
- Utiliser diff local/patch plutôt que rebuild complet quand possible.
- Débouncer les watchers de sélection token/map.
- Réduire les query selectors lourds répétés.

Livrable: interactions stables en parties chargées (MJ + nombreux tokens).

## Phase 4 - i18n (dernier prérequis)

Objectif: multilingue sans casser la logique métier.

- Ajouter dictionnaires:
  - `i18n/fr.json`
  - `i18n/en.json`
- Ajouter helper `t(key, vars?)` avec fallback FR.
- Migrer d’abord textes HUD statiques.
- Migrer ensuite tooltips/messages système.
- Ne pas traduire les contenus issus des fiches (sorts, items, traits).

Livrable: HUD FR/EN stable sans impact sur données Roll20.

## Skills recommandés (détaillés)

## Skill 1 - `roll20-hud-maintainer` (obligatoire)

But: standardiser toutes les interventions.

Contenu du skill:

- Règles de lecture/édition du projet.
- Checklist de non-régression PJ/MJ.
- Procédure build/check/release.
- Convention de nommage (fonctions, sections, constantes).
- Règles de commentaires (où/documenter quoi).
- Policy “pas de changement visuel involontaire”.

Entrée type:

- Demande utilisateur + zone concernée (`spells`, `equipment`, `mode_mj`, etc.).

Sortie attendue:

- patch minimal,
- résumé risque,
- liste de vérifications manuelles exécutées.

## Skill 2 - `roll20-hud-bugfix` (fortement recommandé)

But: corriger vite sans casser l’existant.

Contenu du skill:

- Protocole de repro:
  - contexte (PJ/MJ),
  - action,
  - attendu,
  - observé.
- Matrice de causes probables:
  - hidden input non sync,
  - mauvais selector repeating,
  - render non rafraîchi,
  - inversion “used vs remaining”.
- Procédure de fix:
  - patch local,
  - test minimal associé,
  - vérif cross-mode PJ/MJ.

## Skill 3 - `roll20-hud-release` (recommandé)

But: fiabiliser les livraisons.

Contenu du skill:

- Ordre exact:
  1. `npm run build:full`
  2. `npm run check:full`
  3. tests manuels critiques
  4. mise à jour docs/changelog/version.
- Template de release notes.
- Critères “go/no-go”.

## Skill 4 - `roll20-hud-i18n` (à activer en dernier)

But: exécuter la migration multilingue de façon sûre.

Contenu du skill:

- Convention de clés (`hud.section.action`).
- Règles de fallback.
- Règle stricte “jamais traduire le contenu fiche”.
- Checklist de migration par lots.

## Agents (uniquement si utile)

## Agent A - `release-assistant` (optionnel)

À utiliser quand:

- tu fais des releases fréquentes et tu veux un pipeline répétable.

Rôle:

- lancer build/check,
- vérifier présence docs/version,
- générer résumé de release prêt à publier.

Limite:

- ne pas modifier la logique métier sans validation.

## Agent B - `regression-scout` (optionnel)

À utiliser quand:

- une modif touche plusieurs modules (ex: mode MJ + token sync + HP).

Rôle:

- parcourir rapidement les zones à risque,
- signaler effets de bord probables,
- proposer une liste de tests ciblés.

Limite:

- pas de refacto large autonome.

## Quand ne pas utiliser d’agent

- Correctif local simple.
- Changement de wording/UI mineur.
- Ajustement CSS isolé.

Dans ces cas, le **skill seul** est plus rapide et plus simple.

## Backlog d’optimisation (ordre conseillé)

1. Normaliser les helpers d’écriture Roll20 (input/checkbox/events).
2. Réduire les selectors fragiles dans repeating sections.
3. Isoler complètement la logique MJ dans un module dédié.
4. Ajouter des “fixtures DOM” minimales pour cas PJ/PNJ/token.
5. Finaliser i18n FR/EN.

## Definition of Done (DoD)

Une évolution est “done” si:

- build et check OK,
- non-régression validée sur scénarios PJ + MJ,
- pas de régression visuelle évidente,
- doc mise à jour (README ou docs ciblées),
- version incrémentée si comportement utilisateur modifié.

## Résumé stratégique

Pour ton objectif (efficacité + simplicité + maintenabilité):

1. **Vanilla modulaire** maintenant.
2. **Skills projet** pour standardiser les interventions.
3. **Agents optionnels** seulement pour la release/régression transverse.
4. **Multilingue en dernier**, une fois la base vraiment stable.
