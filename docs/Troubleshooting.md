# Troubleshooting

**No games** — Add the Steam root or the library containing steamapps. Verify drive availability. For a moved game select the new installation. Old paths can remain in the list. Use a manual installation if registry discovery fails.

**Empty inventory** — Select a mod parent, not the Workshop root for every game. For Workshop content select steamapps/workshop/content followed by the numeric game folder. Avoid indexing the same content twice through overlapping roots. Links are skipped. Redirected Documents paths may need a user data override. Review Dashboard coverage and run a full scan.

**Unexpected disabled state** — Check the actual launcher. Reset overrides and configure the correct activation file, or save the checklist explicitly in Load Order. Automatic lists can be stale. Do not use a test result if the game loaded a different set.

**Missing dependencies** — Confirm exact IDs and external base content. The Lab blocks unresolved requirements. Do not mark a trial failed merely because its configuration was invalid. Use a clean new campaign if your usual save needs a mod removed for the trial.

**Log not found** — Use Open log, or add the specific folder under Settings and rescan. Monitoring observes file changes while ModScope is open. Choose Analyse selected to parse. Copy locked files after closing the game. For a crash without useful messages try a repeated baseline and compare against a known working profile.

**Access or storage errors** — Free space, use a writable private destination outside the game and choose a new export filename. Exports refuse overwrites. Avoid network drives. Check activity.jsonl in the app data directory. If recovery stops, do not use the partial output. Retry in a new staging folder from the original verified archive.
