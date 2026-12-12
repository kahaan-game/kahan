# Kahaan?

A daily guessing game: which Indian district is behind these weird but true local news stories?

Each day the game picks one district. You get one vague clue, guess on the map, and every wrong guess unlocks another, easier clue. After each guess you see how far off you were and which way to go. After six guesses (or a correct one) you see the real stories with their sources, a short fact card about the district, and an emoji grid to share.

- Static site in `docs/`, no backend, no accounts, no cookies. Besides its own files it loads only the GoatCounter script, which counts page views without identifying anyone.
- Streaks and stats are kept in the browser's local storage.
- Practice mode replays earlier days without touching your streak.
- Clues can be read in English or Hindi.

## Play it

Once GitHub Pages is on, the game lives at the repository's GitHub Pages address (or your custom domain).

To turn on Pages: repository **Settings → Pages → Build and deployment → Deploy from a branch**, branch `main`, folder `/docs`.

To try it on your own computer:

```
cd docs
python3 -m http.server 8000
```

Then open http://localhost:8000.

## How the files fit together

| File | What it is |
| --- | --- |
| `data/stories.csv` | The story sheet, exported as CSV. One row per story. |
| `data/districts.json` | The districts in the game: id, display name, state, the names used for it in the sheet, and its map codes. |
| `data/facts.json` | The fact card for each district (headquarters, Census 2011 population, area, one fact in English and Hindi, source). |
| `data/map_districts.csv` | Every district on the map with its map code. Use it to find `map_codes`. |
| `scripts/build_data.py` | Turns the three data files above into what the site reads. |
| `docs/data/puzzles.json` | Built: each playable district with its clues in order. |
| `docs/data/schedule.json` | Built: which district is the puzzle on which day. |
| `docs/data/map.json` | Built: the district map as SVG paths. |
| `scripts/build_map.sh` | Rebuilds the map. Only needed if you change the map itself. |

The sheet's columns are: `district, state, clue EN, clue HI, difficulty, source, year, hoax flag, notes`.

- `difficulty` runs from 1 (vague) to 5 (dead giveaway). Clues are shown from 1 up to 5.
- Rows whose `hoax flag` is anything other than `No` (or blank) are left out. Run the build with `--include-possible-hoax` to use the `Possible` ones too.
- `notes` never reaches the site.

## Adding districts

1. **Add the stories to the sheet.** Write each row the usual way. A district needs at least 4 usable stories to be playable, and 6 is best. If a district has more than 6, the build picks 6 spread across the difficulty levels.
2. **Add the district to `data/districts.json`.** For example:

   ```json
   {
     "id": "bikaner",
     "name": "Bikaner",
     "state": "Rajasthan",
     "sheet_names": ["Bikaner"],
     "map_codes": [101]
   }
   ```

   - `id` is lowercase with hyphens, and must never change once the district has been a daily puzzle.
   - `sheet_names` lists every spelling the sheet uses in its `district` column.
   - `map_codes` are the codes from `data/map_districts.csv`. The map has 2011 borders, so a district created after 2011 uses its parent's code. A city that spans several map districts (like Delhi or Mumbai) lists all of them.
3. **Add a fact card to `data/facts.json`** (optional but nice): `id`, `hq`, `population`, `area_km2`, `fact`, `fact_hi`, `source`. Keep the fact pleasant and neutral.
4. **Export the sheet** as CSV (File → Download → Comma-separated values) and save it over `data/stories.csv`.
5. **Build:**

   ```
   python3 scripts/build_data.py
   ```

   It prints how many districts are playable and lists any that don't have enough stories yet.
6. **Commit and push.** Pages updates within a minute or two.

The schedule never changes days that have already happened, so old puzzles and everyone's streaks stay the same. Future days are reshuffled to fit the new districts in. Editing a story's text only changes it from now on.

## How the game works

- The puzzle day follows India time (midnight IST) for every player, and puzzle #1 was 11 December 2026.
- Any district on the map can be guessed. Distance is measured between district centres; the arrow points from your guess toward the answer.
- Grid colours: 🟩 found, 🟨 under 250 km, 🟧 under 600 km, 🟥 farther.
- The answers are in `docs/data/puzzles.json`, so a determined player can peek. That's the trade-off for having no backend.

## Credits and licences

- District boundaries: [DataMeet Maps](https://github.com/datameet/maps), Census 2011 districts, shared under [Creative Commons Attribution 2.5 India](https://creativecommons.org/licenses/by/2.5/in/). `docs/data/map.json` is a simplified version of that data and carries the same licence.
- Clues are retellings of published news stories; every clue links to its original report.
