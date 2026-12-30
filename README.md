# Ketsu Koi

The Nako Native browser editor and native `koi` use the same Blood engine. Use Blood 0.0.27, `git submodule update --init --recursive` and `blood pkg fetch`. `./koi` builds on first use. Set `BLOOD` to override the pinned compiler path. `bash build.sh` builds the web player and editor in `dist/`; serve it over HTTP. A game is one `.ketsukoi` file that carries its own story, art and sound, and lives outside this repository. Import one in the browser, or run `bash build.sh path/to/my-game.ketsukoi` to give it a page at `/my-game/`, with a separate editor draft at `/my-game/edit/`.

## Agent workflow

```sh
game=path/to/my-game.ketsukoi
./koi inspect "$game"                 # links, designs and asset IDs, no binary payloads
./koi inspect "$game" hall          # one screen with actions and conditions
./koi check "$game"                   # paths from the start and issues
./koi play "$game" click:key click:door wait:2200
./koi render "$game" ending.png click:key click:door wait:2200
./koi render "$game" door.png --from hall --flags key
```

`play` returns a JSON trace. Use `available` from the last frame to choose the next step. `choice:0` indexes the original choices, not just the visible ones. `click:door` activates a local target, `button:seal` a layout button. `wait:N` advances to the next timer deadline in milliseconds. `--from` and `--flags` let you inspect a state without claiming it's reachable. `render` freezes that state in the real Wasm player and writes a new 1600x900 PNG. Only PNG capture needs Python 3, Playwright and installed Chrome. It uses a disposable browser with local assets, not a server or your drafts.

`check` explores from the first screen, not the title menu. Each `paths` entry gives replayable `steps`. It reports unreachable screens, blocked actions and states with no way forward. Mark intentional finishes with `ending`. The search follows logical inputs, not pixel occlusion or reaction time. It stops at 10,000 states or 100,000 inputs. `truncated` or `unsupported` (e.g. hover-dependent flags or history-dependent buttons) means coverage is incomplete. Exit 0 is clean, 1 means findings or incomplete coverage, 2 means invalid input or failure. Diagnostics go to stderr.

## Edit a copy

`patch` and `asset` write a validated project to stdout. Always use a new file: redirecting to the input truncates it before the tool starts. A patch is one JSON array, checked as a whole, so new links can reference screens defined later in the batch.

```sh
./koi patch "$game" - > bonus.ketsukoi <<'JSON'
[
  {"op":"set","path":"/screens/hall/triggers/attic","value":{
    "id":"attic","x":68,"y":16,"w":15,"h":10,
    "action":{"label":"Climb the stairs","when":"key","sound":"bell","next":"attic"}}},
  {"op":"set","path":"/screens/attic","value":{
    "id":"attic","kind":"canvas","scene":"loft","ending":"Attic"}}
]
JSON
./koi check bonus.ketsukoi
./koi play bonus.ketsukoi click:key click:attic
./koi render bonus.ketsukoi attic.png click:key click:attic
```

Use IDs for `screens`, `triggers`, `assets`, `buttons` and `templates`. Set a whole record with its matching ID to add or replace it. Use indices for ordered lists (`/screens/start/choices/0/next`), or `+` to append. Delete with `{"op":"remove","path":"/screens/hall/triggers/attic"}`. Edit references in the same batch. `./koi asset bonus.ketsukoi art hall my-hall.png > reskinned.ketsukoi` replaces an asset or adds it for a later patch. Kinds: `art`, `expression`, `texture` (PNG, JPEG, WebP), `audio` (MP3, OGG, WAV). Use the asset ID for `scene`, `pose`, `sound` or `music`.

## Screens and actions

`.ketsukoi` is JSON. Version 2 uses `screens`; version 1 `dialogue` imports as dialogue screens with the original IDs. The first screen starts the game. `kind: "dialogue"` inherits the story layout. `kind: "canvas"` needs no text, choices or layout. An explicit `layout` names a template with layers in paint order. Layer and click rectangles use `x`, `y`, `w`, `h` in percentages by default. Give a template a `width` and `height` to fit that aspect ratio and place layers in design units. Trigger rectangles still use percentages of the fitted stage.

On a story screen, an art layer can play a row-major sprite sheet with `"sheet": {"columns": 4, "frames": 8, "ms": 80, "looping": true}`. Omit `looping` to hold the final frame. `track_x` and `track_y` set how far a layer follows the pointer in design units.

Give a click trigger a `gesture` instead of a button: `move`, `dwell` (still for `ms`), `wave` (back and forth), `drag` or `circle` (release a drag after a loop). Mark the drag handle, layers and moving click targets `draggable: true` to move as one group. A template `anchor` with `x`, `y` and `ms` slides that point of the group to the pointer on entry. Keep a plain click alternative for taps. The CLI uses `click:ID` for both.

To launch a packaged game without editor controls or drafts, set `data-mode="play"` alongside `data-game` on its HTML element.

A local trigger has an `id`, `on` and `action`. `click` is the default; `hidden: true` keeps the area interactive without drawing it. `enter` runs on arrival and cannot navigate. `after` fires once per visit at `ms`. Timers at the same deadline run in file order until one navigates. `choices` use the same action fields directly. `when: "key,!alarm"` requires the key and no alarm. `set: "!key,open"` consumes the key and sets open. `next` names the destination; omitting it stays on the screen for a trigger or returns to the menu for a choice. Optional effects: `scene`, `pose`, `sound`, `music`, `fade_ms`. The map includes conditional links before they are unlocked. Select a screen to see links repeated on several screens. Dynamic returns resolve during play.

Buttons can run `back`, `log`, `auto`, `save`, `load`, `hide`, `menu`, `mute` and `link` (an `https://` address) through `events`. A layout with its own save, load and menu buttons replaces the default bar. `ink` sets the text color of a button or text layer. `next: "@return"` resumes the conversation a screen with the `aside` cue interrupted, and `@restart` starts over.
