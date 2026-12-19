# Adapter development

Check the [current matrix](Supported-games.md) and [rule evidence](Diagnostic-rules.md) before extending the scanner.

## Extend

The adapter factory in core/adapters.js returns the interface consumed by inventory and scan. Add a Steam ID in specs and return real directories, configuration candidates, log sources, vanilla root and a precise coverage string. Paths depend on the game installation and user data roots. Implement metadata(m) to normalize id, name, version, requires, optional, before, after, incompatible and replace. Preserve the Workshop identity separately. order() should return ordered aliases, or null for unknown. Never infer enabled status from a Workshop folder. Ensure aliases are unambiguous. For substantially different layouts extend inventory or provide a separate enumerator.

core/formats.js emits key, kind, val digest, short sample and optional line. Scope keys to the actual engine namespace. Emit reference for lookup hints. Preserve repeated statements where possible. Add dedicated base and merge logic only with evidence. Keep readers read-only and bounded. Register a worker operation for any new diagnostic method and expose only available controls in ui/app.js. Add generated fixtures to tests and record limits here.

Rules are local JSON arrays edited in Settings. Use game (numeric ID as a string), mod and other (aliases), and type from requires, optional, before, after, incompatible or patch. The first mod loads before the second for before. A patch lists other as a candidate. range and gameRange gate a rule against coerced semantic versions. otherRange issues a version check. An action can explain a version issue. Source, date and confidence may be retained as notes. Personal rules start empty. Sourced built-in rules are data in core/rules/<app ID>.json, and shared lists can be added as community rules; see [Community rules](Community-rules.md). A message type (text, optional severity) shows a note as an Advice finding. Validation checks shape, ranges and some direct contradictions. Longer cycles appear in the graph.

Keep game-specific passes isolated like core/ck3.js, core/xcom.js and core/rimworld.js. Make precedence explicit in core/layers.js. Use core/evidence.js for shared presentation and fingerprint logic. Include an expected clean control, a conflict, disabled or ambiguous providers and an invalid input. Document the source, retrieval date, supported versions and unknowns. Run the commands in [Testing](Testing.md).
