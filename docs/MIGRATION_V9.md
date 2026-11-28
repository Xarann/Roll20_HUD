# Migration 9.0 — checkpoint 1

Status: work in progress. Do not merge as a completed React migration.

## Source and guarantees

- Historical GitHub baseline: `dff18e509265d293a3e5c3a6cd004f64da94d2b3` (8.08).
- Imported user-provided 8.20: `7ef04262e756fa9e6f94f60a4f513c6d12cb066c`, exact original blob `959fb07013302464e7e96be05af81cbd6ddc956a`.
- 8.21 fixes viewport recovery, bounded dragging, reset button and Ctrl+Alt+H, resize and scale validation; debug version is corrected.
- The TypeScript viewport function is now the source of truth for its generated region in the legacy userscript. This is a transitional build, not a React bundle.
- The Tampermonkey metadata and the legacy Roll20 model access are preserved. No production campaign was used for tests.

## Local qualification

Node 22.16.0, TypeScript 5.8.3, Python 3.13, Playwright 1.57.0 with system Chromium.

1. `npm install --ignore-scripts` (requires registry access)
2. `npm run build` — regenerate the typed region
3. `npm test` — generated-source parity, full userscript syntax check, six geometry unit cases
4. `python -m pip install -r requirements-test.txt`
5. `python -m playwright install chromium`
6. `python tests/test_hud.py` — ten isolated browser checks; optionally set CHROMIUM_PATH to an installed executable

The current checkpoint passed 6 unit cases and 10 browser checks. The browser test uses a mock localStorage and an empty document; all network calls are blocked. The local npm registry lookup failed with EAI_AGAIN, so the preinstalled compiler was used via NODE_PATH. Package-lock generation and a fresh dependency install have not yet been verified.

## Next stages and release gates

1. Capture business behavior in fixtures: PJ/MJ selection, HP, rolls, spells, equipment, resources, modifiers and currency.
2. Isolate Roll20 internals behind typed adapters, define explicit read/write and event contracts, and verify asynchronous character and equipment transitions.
3. Extract state and domain logic; keep Roll20's authoritative data and worker behavior intact.
4. Introduce a verified React build using a single bundled userscript, no CDN dependency for React; migrate panels incrementally against existing UI and action contracts.
5. Exercise small/large viewports, keyboard navigation, popup focus, cache invalidation, event cleanup, and performance; qualify actual Roll20 PJ/MJ, including Jumpgate, in an authorized test campaign before release.

Do not claim complete migration or real Roll20 compatibility from the isolated tests.

## Checkpoint 2 — React settings pilot

The legacy 8.21 userscript stays the installation baseline. The alpha is a separately named userscript produced by `npm run build:react` in `dist/roll20-hud-react.user.js`. It embeds React and React DOM through Vite; no React CDN or second runtime file is needed. The settings popup is the first React-owned subtree, mounted synchronously and unmounted on close, with existing delegated actions preserved. The other panels remain legacy. Do not enable both userscripts simultaneously.

CI builds and type-checks the alpha, runs the same Chromium tests on both variants plus React mount/unmount/remount, and uploads the alpha artifact only on success. Initial CI used ubuntu-latest (Ubuntu 26.04, unsupported by Playwright 1.57); the runner is now pinned to Ubuntu 24.04. A live Roll20 campaign is still required for final qualification.

The legacy compiler now uses an empty typeRoots directory to keep its isolated geometry compilation independent of React's ambient type declarations. Six additional local Chromium checks exercise simulated Roll20 character/token models (HP caps, player filtering and character switching, resource cap, currency, advantage mode, GM token HP write without modifying NPC sheet HP). Both legacy and alpha are tested in CI. These fixtures do not emulate live Roll20 worker timing or authorization.

## Checkpoint 3 — typed Roll20 model boundary

`src/roll20/models.ts` owns the first character/attribute boundary: player identity, explicit GM flag interpretation, available character selection, attribute lookup and attribute writes. The generated legacy region is checked by the build. An explicit false GM value takes precedence over stale global hints; unknown values are not GM. The historical fallback exposing every loaded character when no controlled character exists is removed. Delayed writes through the central attribute setter also recheck object membership in the available list. This is a conservative HUD-side policy, not a substitute for Roll20 server authorization. Other direct model writes and token selection hooks still need migration and audit. Attribute mutation return values indicate local operations, not server acknowledgement.

Tests add 9 model contract cases and a restricted-player browser fixture. The npm lockfile from the successful CI build is committed; CI now uses npm ci. The lockfile blob was verified against the previously downloaded CI artifact. The temporary transport step is removed.

Model-boundary CI: [run 46190326976](https://github.com/Xarann/Roll20_HUD/actions/runs/46190326976), candidate `89d91159f7ef6ad452765bc9f880586bb718d062`: 15 unit cases, 17 legacy browser cases and 18 alpha browser cases (50 total). No failures in these suites. The locked install is qualified separately on the next candidate.

## Checkpoint 4 — equipment synchronization

The shared equipment timer is replaced with independently cancellable retry chains keyed by character ID and exact attribute name. A same-key action supersedes its earlier chain; different rows do not cancel each other. The first fallback model write is synchronous and is not replayed by retries, which prevents overwriting a later external model change. Pending UI overrides are character-scoped and cleared on completion, a hard refresh, or selection/model replacement. Retries abort on selection changes, and native sheet-worker paths do not manually recompute weight. A non-confirmed model result is reported in the existing diagnostics instead of keeping a stale optimistic state. The existing fallback weight calculation and global DOM/worker access remain to be qualified with real sheet workers, particularly when native and fallback actions mix. This is not a full Roll20 adapter.

## Checkpoint 5 — explicit token selection and centralized writes

The typed token adapter reads the explicit active canvas selection, using the engine's explicit selection only if the canvas selection API is unavailable. Empty, malformed, failed or multiple selections never authorize a token write. Resolution uses a model or a unique exact ID on the active page, not name, approximate position, editor history or last pointed token. These legacy heuristics remain available for diagnostics. In MJ mode the active sheet is derived from the confirmed token, and current HP never falls back to writing a sheet if no valid bar value exists. HP changes also verify the rendered target, and use the token maximum when available. Automatic link correction is restricted to the confirmed token and no longer overwrites values of already-correct links. All direct character current-attribute writes in HP, hit dice, resources and AC now use the central setter, preserving existing attribute names. Stale resource popups are refreshed rather than writing another character's resources. This intentionally prefers refusing an uncertain action over a guessed target; the real Roll20 selection APIs and linked token behavior must be qualified on a test campaign. Other DOM-based sheet interactions remain outside this boundary.

Follow-up: canonical token bar numbers are accepted only as safe integers; blank, malformed and unreadable values are unknown, not zero. The displayed maximum uses the same token maximum as the adjustment cap (sheet fallback only if the token maximum is unknown). The visible MJ selection label no longer uses approximate or historical hints; diagnostics keep those hints separately from the confirmed ID. Tests cover malformed HP, exact active-page ID resolution, refusal of off-page IDs and stale resource panels.

The first follow-up CI ([46192453682](https://github.com/Xarann/Roll20_HUD/actions/runs/46192453682)) passed unit/build and seven explicit token browser scenarios, but the new stale-resource test attempted to open a deliberately hidden GM panel. Its fixture now exercises the real PJ resource panel and revokes access to the formerly selected sheet while it is open. No production code change or weakening of assertions is needed for this correction.

## Checkpoint 6 — sheet ownership boundary

Native sheet reads and writes now require an explicit matching data-characterid/data-character-id ancestor, including frame ancestry. Conflicting, missing or disconnected ownership is refused. Unverified documents fall back to model operations rather than broadcasting writes; native worker calls require exactly one matching character-owned iframe context, never the global tabletop context. The supported ownership markers are a conservative integration hypothesis, not verified real Roll20 DOM contracts. Legacy sheet action and roll fallbacks remain, but their DOM queries are scoped. A stale popup guard covers click/change and currency focusout; delayed global modifier work rechecks the captured character. Browser fixtures exercise multiple open sheets, conflicting markers and iframe isolation. Real campaign validation remains a release gate; native functions with no discoverable explicit ownership may be unavailable.

## Checkpoint 7 — native React popup migration

All twelve popup sections are implemented as typed React components: settings, three command grids, combat, resources, currency, characters, equipment, modifiers (or NPC traits), traits and spells. The build adapter exposes serializable view models only; components use JSX and escaped text, not injected legacy HTML. The existing delegated action controller is preserved for parity. Each popup root is reconciled on refresh and unmounted on close, preserving its DOM event contracts. The legacy toolbar and its imperative state controller remain transitional; the legacy userscript is still the separate reference implementation. The alpha version is now 9.0.0-alpha.2. The parity suite adds real user interactions with populated mock character, combat, traits, spells and modifier fixtures in both builds. A delayed attack roll now also checks the character before sending.

## Checkpoint 8 — toolbar and lifecycle

React alpha.3 renders the toolbar shell as JSX in addition to all twelve popups. Its one-time static shell deliberately preserves the imperative legacy controller for dynamic HP, status, role and labels; this is a staged boundary, not a fully React-controlled state store. Native DOM listeners share an AbortController; retry timers and animation frames are tracked, canvas hooks and token-editor wrappers have disposal callbacks, late prefetch callbacks are ignored, and duplicate HUD installation is refused. Debug dispose removes DOM, timers, handlers and the React roots. A normal pagehide disposes the instance (bfcache pagehide preserves it). The existing native integration is not assumed to be portable to all Roll20 versions.

## Checkpoint 9 — live React toolbar state and qualification handoff

The toolbar now renders changing vital values, active roll mode, role, confirmed token label, expanded panel and synchronization status from a dedicated typed view state. React owns these attributes in the alpha; separate permanently empty popup hosts isolate popup roots. Native domain actions still run in the compatibility controller. A mixed equipment burst containing native worker activity no longer permits fallback retries to overwrite the authoritative weight. The release gate and rollback procedure are in [QUALIFICATION.md](QUALIFICATION.md). Alpha.4 is intended for final offline qualification, not unconditional production release.

## Checkpoint 10 — simplify build integration and measure offline rendering

The UI adapter is now an explicit optional dependency in the source controller. The React build no longer patches eight legacy function bodies or slices the toolbar markup out of the source; it injects the bundled view adapter at one marker and sets separate userscript metadata. The compatibility build uses the same source with a null view adapter. The CI also records comparable popup-open timings and DOM sizes from a populated offline fixture and verifies byte-identical rebuilds with SHA-256. These measurements are descriptive rather than real-game performance guarantees.

The final static review corrects the fallback popup host identifier and adds three pure view-state tests for independent initial state, no-op identity and immutable updates.

## Alpha.6 — bidirectional roll mode

Real campaign feedback: HUD-to-sheet worked, but sheet-to-HUD did not. The previous controller only synchronized at startup, refresh and after HUD actions. A lifecycle-managed 500 ms read-only polling loop now observes the active PJ model and explicitly owned sheet controls, without writing the observed value back. Numeric zero is preserved, unchecked radios cannot inherit selected state from a parent, and conflicting DOM signals fall back to attributes. Tests exercise delayed external changes, all three modes, ownership and character switching. Real campaign retest is still required.
