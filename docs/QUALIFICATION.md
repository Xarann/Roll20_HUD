# Roll20 HUD v9 — qualification / réception

## Status

The development branch contains the historical 8.21 script and a separately named React 9 alpha. Both are built and tested from the same commit. The alpha is not a production release until the real campaign gate passes. Keep the existing production script available for rollback.

## Reproduce the build

Node 22, Python 3.13, Chromium. From a clean checkout of the exact candidate:

```sh
npm ci --ignore-scripts
npm test
npm run build:react
python -m pip install -r requirements-test.txt
python -m playwright install chromium
```

Run `python tests/test_hud.py`, `test_business.py`, `test_equipment.py`, `test_tokens.py`, `test_sheets.py`, `test_panels.py`, `test_lifecycle.py` (all under tests/), first with the default stable script and then with HUD_SCRIPT=dist/roll20-hud-react.user.js and HUD_EXPECTED_VERSION set to the alpha version in the userscript header. CI runs both. The CI artifact is the installable script, lockfile, comparative fixture measurements and SHA-256 checksum. CI rebuilds the exact source and checks that the produced script is byte-identical. No npm CDN is loaded at runtime. The Roll20 icon URLs still point to the existing repository.

## Real Roll20 gate (authorized disposable campaign only)

1. Record commit, Tampermonkey version, browser/version, Roll20 engine (Jumpgate or legacy), D&D 5e sheet variant. Disable the existing script before installing the alpha; never run both. Save a copy of the previous userscript.
2. PJ: verify character picker, search, roll modes, all ability/save/skill rolls, combat and chat, HP/temporary HP/hit dice, AC modifiers, resource caps, currency, inventory categories and weight, traits, prepared spells and spell slots, rest actions.
3. Two open sheets: use same-named fields and repeated rows; verify only the active authorized sheet receives actions. Capture the actual character ownership markers if native controls/workers are unavailable. Do not invent markers or relax the boundary to a first-match heuristic.
4. MJ: select one token, two tokens, no token, a token with no sheet, linked and unlinked bars, same-sheet NPC duplicates and fast selection changes. Verify displayed target and no writes to another token or sheet.
5. Inventory: mix native and model fallback checkbox operations, rapidly toggle two rows, switch sheet during pending retries; compare the sheet worker's actual weight, not only the HUD estimate.
6. Verify all 12 popups and toolbar at normal, reduced and enlarged viewport; keyboard/focus, popup close/open, drag and reset shortcut, reload persistence. Check console and diagnostic history.
7. Compare script startup time, popup open latency and interaction responsiveness against the same 8.21 fixture/campaign. Record actual measurements and any regressions.
8. Rollback: disable alpha, re-enable previous script, reload. Do not delete saved Roll20 campaign data. Check both character and token state.

Any misdirected write, missing essential behavior, native worker incompatibility, uncaught exception or significant regression is a release blocker. The simulated suites do not prove Roll20's server authorization or its undocumented API/DOM contracts.

## Architecture notes

- `src/roll20/`: typed model, token, sheet-ownership and equipment retry adapters.
- `src/react/`: typed serializable presentation models, toolbar state and components.
- `roll20_hud.user.js`: preserved compatibility build and transitional legacy domain/action controller.
- `scripts/build.mjs`: verifies generated typed regions.
- `scripts/build-react.mjs`: embeds React/Vite output at one explicit view-adapter marker in the compatibility controller; the source itself owns the integration branches.
- `tests/`: unit tests and offline browser fixtures. No live campaign is contacted.

The visual migration does not imply a complete TypeScript rewrite of the domain. The remaining legacy controller can be split and typed incrementally once real integration parity is established.
