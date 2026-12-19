# Lean textures (experimental, Crusader Kings III)

Compatibility → **Lean textures** lowers the texture memory a large CK3 mod list needs, without removing a mod. It is off until you turn it on.

## Why it works

Direct3D sets aside memory for every texture the game loads, so a big Graphics-heavy collection drives the commit charge up while the game loads its models (on one 128-mod collection, commit climbs from about 10 GB to over 40 GB). CK3 reads only one copy of a file: the one from the last-loaded mod that ships that relative path. Lean textures builds a separate mod, **ModScope Lean Textures**, that you load last. It holds smaller copies of the heaviest textures at the same paths, so the game reads those and the originals stay as they are.

The main change is **mip stripping**. A DDS texture stores the full image followed by smaller versions (mips). Removing the top level of a 4096×4096 texture leaves the 2048×2048 version and everything below it, byte for byte: about three quarters less memory for that texture, with no re-encoding. ModScope only removes levels down to the cap you choose (4096, 2048 or 1024 px for the largest side; default 2048).

## What it never does

- It never writes, moves or deletes a file in a mod, the game, the Workshop or a launcher or Irony data folder. Those are only read. The destination you choose for the lean mod is refused if it is inside any of them.
- It never enables the mod or changes your playset. You add it at the bottom of your Irony collection yourself.
- It never offers a file that failed verification. Each texture is checked after it is made (it parses, has the planned size and format, its data is exactly the original's lower levels) and is written to a temporary name before it is renamed. If a build-wide check fails (the manifest does not match the folder, or a source mod changed during the build), everything is deleted.
- It never touches data or pixel-exact textures: anything under `gfx/map/`, `gfx/interface/`, `gfx/coat_of_arms/`, `gfx/FX/`, fonts, cursors, and any file whose name contains `heightmap`, `province`, `lookup`, `flatmap`, `colormap`, `indirection`, or ends in `_mask`. Cubemaps, volume textures and texture arrays are never touched.
- It never edits `.txt`, `.asset`, `.gfx` or `.gui` files. Only DDS files at the same relative path are written.
- Removal deletes only files listed in the manifest whose SHA-256 still matches. Anything else is listed and left in place.

## Tiers

| Tier            | What                                                                                                                                                                                                                                                        | Default              |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| **Safe**        | Mip strip of a 2D texture in `gfx/models` with an exact file layout and a full mip chain, above the cap, in a format the base game uses for that role                                                                                                       | Pre-selected         |
| **Assisted**    | Mip strip in `gfx/portraits` (clothes, hair, headgear) or other folders; partial mip chains; formats the base game does not use for that role; compression of uncompressed textures; adding missing mips. Each has its own switch, and each mod can opt out | Off until you choose |
| **Report only** | Excluded folders and names, non-2D textures, files whose size does not match their header, textures that cannot reach the cap, identical textures at different paths, copies overridden by a later mod                                                      | Never written        |

Roles come from the file name suffix (`_diffuse`, `_normal`, `_properties`, `_specular`, `_unique`, `_mask`, other) and areas from the folder (`gfx/models`, `gfx/portraits`, and so on). ModScope reads the base game's own `gfx` textures to learn which formats it ships for each area and role. A texture is only written in a format the game itself ships for that role.

## Compression and missing mips (Windows only, opt-in)

Uncompressed textures (A8R8G8B8 and similar) use four times the memory of BC3 and eight times BC1. When you turn on **Compress uncompressed textures**, ModScope uses Microsoft's texconv (DirectXTex, MIT licence). It is downloaded only when you click, from the pinned `may2026` release on GitHub, and kept only if its SHA-256 matches. You can point to your own `texconv.exe` instead. ModScope never encodes BC formats itself.

- Colour and material textures follow the format the game uses most for that role. Where that is BC1, a texture becomes BC1 only when every pixel is opaque, otherwise BC3. UNORM stays UNORM, and sRGB textures are left alone.
- Normal maps are compressed only to plain BC3 (channels unchanged), and only when that is the format the game ships for normal maps.
- A texture without mips that is above the cap gets a full mip chain and the cap in the same step. Mips are never added without the cap, because that alone costs about a third more memory.
- BC3 to BC7 is never offered: they are the same size.
- texconv only ever sees a private copy of each texture in a temporary folder.

## Build, check, remove

1. **Plan lean textures** reads only file headers (the first 148 bytes of each DDS), so planning tens of thousands of textures takes seconds. The summary says how much texture memory the selected changes would save at the chosen cap, then lists mods by saving and the 30 largest textures. Export it as Markdown or JSON.
2. **Build lean mod** asks for a destination; pick a fast local drive, such as an NVMe drive. ModScope checks there is room for the output plus 10%, writes `ModScope-Lean-Textures` with `descriptor.mod` and `modscope-lean.json`, and can also add `ModScope-Lean-Textures.mod` to your CK3 `mod` folder so Irony and the launcher list it (only when you tick that box). Rebuilds reuse every output whose source and settings did not change, and a rebuild for a newer game version updates the registered `.mod`. Cancelling, or quitting, removes the partial build at the next build; if that happened while the new build was being swapped in, the previous build is put back. Remove never deletes a copy inside a Steam library, and only deletes the launcher file at `<user>/mod/ModScope-Lean-Textures.mod`.
3. In Irony, add **ModScope Lean Textures** at the very bottom of the collection, apply it, and start the game.
4. **Check lean mods** reports _Current_, _Stale_ (a source texture changed, another mod now wins one of its paths, a source mod was disabled, the game version changed, or the lean mod is not last in the load order) or _Edited_ (its files were changed by hand). **Rebuild** updates it with the same settings; **Remove** deletes what ModScope wrote.

To undo, disable the mod in Irony. Textures carry no game state, so turning the lean mod on or off never affects saves.

## Measuring

Savings are estimates of texture memory (the sum of each texture's mip levels, which is what Direct3D allocates), not of the game's total memory. Whether they lower the commit peak, and by how much, is only known once you measure a launch. A community mod that downscaled vanilla textures saw no change in RAM, so measure before you rely on it.

**Measure a launch** (Windows) starts the game without the launcher, or waits for you to start it, then samples `ck3.exe` every 2 seconds through PowerShell (`Get-CimInstance Win32_Process`): commit (`PrivatePageCount`), working set, bytes read and CPU time. It stops when CPU stays under about a third of one core for 60 seconds (the main menu), when the game exits, or when you press Stop. Runs are kept side by side with their commit peak, time to idle and data read. Measure a baseline without the lean mod, then a run with it, using the same mod list.

**Texture settings trial** changes `texture_quality` (low, medium, high), `texture_streaming` (yes, no) and `texture_streaming_cache` (MB) in `pdx_settings.txt`, and nothing else in the file. It refuses while the game is running or if the file changed since it was read, backs the file up first, writes a temporary file, renames it and reads it back. **Restore** puts any backup back. A run at Texture quality _Medium_ is a quick way to see how much of the commit jump textures cause on your PC.

## Limits

- Crusader Kings III only, and only for enabled mods with a known load order. The lean mod's own files are never planned from.
- Estimates assume the game keeps every loaded mip level resident. Texture streaming can lower the real number.
- Textures in excluded folders, such as the map, are often among the largest. They stay as they are by design.
- Identical textures at different paths are reported but never merged, because sharing one copy would mean editing the files that point to them.
- Compression and added mips need Windows.
