#!/usr/bin/env python3
"""Build the game's data files from the story sheet.

Reads   data/stories.csv    (a CSV export of the Google Sheet)
        data/districts.json (which sheet rows belong to which district, and its map codes)
        data/facts.json     (the short fact card shown at the end)
Writes  docs/data/puzzles.json  (every playable district with its ordered clues)
        docs/data/schedule.json (which district is the puzzle on which date)

Past days in the schedule are never changed, so old puzzles and players' streaks stay valid.
Run it again after you edit the sheet or add districts:  python3 scripts/build_data.py
Options: --include-possible-hoax  also use rows whose hoax flag is "Possible"
         --start YYYY-MM-DD       first puzzle date (only used when no schedule exists yet)
"""
import argparse, csv, datetime as dt, hashlib, json, os, random, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)
MAX_CLUES, MIN_CLUES = 6, 4
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))


def stable_key(*parts):
    return hashlib.sha1('|'.join(map(str, parts)).encode()).hexdigest()


def pick_clues(stories, did):
    """Up to six clues, vaguest (1) first, giveaway (5) last, spread across difficulties."""
    stories = sorted(stories, key=lambda s: (s['d'], stable_key(did, s['src'])))
    if len(stories) <= MAX_CLUES:
        return stories
    n = len(stories)
    idx = sorted({round(i * (n - 1) / (MAX_CLUES - 1)) for i in range(MAX_CLUES)})
    i = 0
    while len(idx) < MAX_CLUES:  # fill gaps if rounding collided
        if i not in idx:
            idx.append(i)
        i += 1
    return [stories[i] for i in sorted(idx)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--include-possible-hoax', action='store_true')
    ap.add_argument('--start', default='2026-12-11')
    args = ap.parse_args()

    districts = json.load(open(P('data', 'districts.json'), encoding='utf-8'))
    facts = {f['id']: f for f in json.load(open(P('data', 'facts.json'), encoding='utf-8'))}
    by_sheet_name = {}
    for d in districts:
        for n in d['sheet_names']:
            by_sheet_name[n.strip().lower()] = d['id']

    rows = list(csv.DictReader(open(P('data', 'stories.csv'), encoding='utf-8-sig')))
    stories, skipped, unknown = {}, 0, set()
    for r in rows:
        name = r['district'].strip().lower()
        if name not in by_sheet_name:
            unknown.add(r['district'])
            continue
        flag = r['hoax flag'].strip().lower()
        if flag not in ('', 'no') and not (args.include_possible_hoax and flag == 'possible'):
            skipped += 1
            continue
        try:
            diff = int(float(r['difficulty']))
        except ValueError:
            diff = 3
        stories.setdefault(by_sheet_name[name], []).append({
            'en': r['clue EN'].strip(), 'hi': r['clue HI'].strip(), 'd': max(1, min(5, diff)),
            'src': r['source'].strip(), 'y': r['year'].strip()})
    if unknown:
        sys.exit('These sheet districts are not in data/districts.json: ' + ', '.join(sorted(unknown)))

    puzzles, too_few = [], []
    for d in districts:
        s = stories.get(d['id'], [])
        if len(s) < MIN_CLUES:
            too_few.append(f"{d['name']} ({len(s)})")
            continue
        f = facts.get(d['id'], {})
        puzzles.append({
            'id': d['id'], 'name': d['name'], 'state': d['state'], 'codes': d['map_codes'],
            'clues': pick_clues(s, d['id']),
            'fact': {k: f.get(k) for k in ('hq', 'population', 'area_km2', 'fact', 'fact_hi', 'source')} if f else None,
        })
    os.makedirs(P('docs', 'data'), exist_ok=True)
    json.dump(puzzles, open(P('docs', 'data', 'puzzles.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))

    # Schedule: keep every day up to today (IST), regenerate the future.
    sched_path = P('docs', 'data', 'schedule.json')
    today = dt.datetime.now(IST).date()
    if os.path.exists(sched_path):
        sched = json.load(open(sched_path))
        start = dt.date.fromisoformat(sched['start'])
        keep = max(0, min(len(sched['days']), (today - start).days + 1))
        days = sched['days'][:keep]
    else:
        start = dt.date.fromisoformat(args.start)
        days = []
    ids = [p['id'] for p in puzzles]
    cycle = 0
    target = max(len(days) + 730, (today - start).days + 730)
    while len(days) < target:
        # Districts not used recently go first, in a fixed shuffled order.
        recent = set(days[-len(ids) // 2:]) if days else set()
        order = sorted(ids, key=lambda i: stable_key('cycle', len(days), cycle, i))
        order = [i for i in order if i not in recent] + [i for i in order if i in recent]
        days.extend(order)
        cycle += 1
    days = days[:target]
    json.dump({'start': start.isoformat(), 'days': days}, open(sched_path, 'w'), separators=(',', ':'))

    print(f'{len(puzzles)} playable districts, {sum(len(p["clues"]) for p in puzzles)} clues used, '
          f'{skipped} rows skipped for the hoax flag.')
    if too_few:
        print(f'Not playable yet (fewer than {MIN_CLUES} usable stories): ' + ', '.join(too_few))
    print(f'Schedule starts {start}, {len(days)} days planned; today is #{(today - start).days + 1}.')


if __name__ == '__main__':
    main()
