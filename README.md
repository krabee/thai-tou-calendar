# Thai TOU off-peak calendar (MEA and PEA)

Thailand's residential Time-of-Use (TOU) tariff charges a higher rate **on-peak**,
09:00–22:00 Monday to Friday, and a lower rate at every other time. Saturdays, Sundays
and a yearly list of public holidays are **off-peak all day**. Each year MEA and PEA
publish that holiday list as an image. This folder turns it into one JSON file per
utility per year, plus a Home Assistant package that reads it.

No existing machine-readable source was found (searched 2026-11-28). The general Thai
holiday library `python-holidays`, which Home Assistant's `workday` and `holiday`
integrations use, follows public-holiday rules, not TOU rules. For 2026 it lists
2 January as a special holiday, which is a normal on-peak day for TOU, and it adds
substitute days that TOU does not count.

## Layout

| Path | What |
|---|---|
| `mea/<year>.json` | MEA calendar for that year |
| `pea/<year>.json` | PEA calendar for that year |
| `validate.js` | Checks every calendar file (`node validate.js`; exit 1 on error) |
| `ha/thai_tou.yaml` | Home Assistant package: fetch, cache, on-peak sensor |

One file per year keeps what Home Assistant has to hold to about 3 KB, however many
years accumulate, and lets a past year keep its own rule if the rule ever changes.
Past years are never edited.

## File format (`schema: 1`)

```json
{
  "schema": 1, "utility": "MEA", "tariff": "TOU", "year": 2026, "timezone": "Asia/Bangkok",
  "on_peak": { "days": ["mon","tue","wed","thu","fri"], "start": "09:00", "end": "22:00" },
  "holidays": [ { "date": "2026-01-01", "on_weekday": true, "name": "วันขึ้นปีใหม่" } ],
  "rule_source": "...", "calendar_source": "...", "transcribed": "2026-11-28"
}
```

- A time is on-peak when its day is in `on_peak.days`, its date is not in `holidays`, and
  `start <= HH:MM < end`. Everything else is off-peak.
- `on_weekday` is `false` for a holiday that falls on a Saturday or Sunday. Such a date
  changes nothing, but it is kept when the source lists it. MEA's 2026 calendar lists
  two of them; PEA's lists none.
- **Not off-peak**: substitute holidays (วันหยุดชดเชย), Royal Ploughing Day (replaced by
  Labour Day from 2006), and extra holidays the Cabinet declares as special cases (ERC,
  22 March 2023). These come from the PEA 2026 calendar's footnotes.

## Sources and confidence

- **Holiday dates**: transcribed from MEA's and PEA's own 2026 calendars, both dated
  24 December 2025. `validate.js` checks that each date's weekday agrees with the
  calendar. For 2026 the two utilities list the same 17 weekday holidays.
- **On-peak hours**: 09:00–22:00 Mon–Fri, from the ERC announcement as quoted by EPPO.
  The PEA calendar cites the ERC announcement of 7 April 2023 but does not print the
  hours. This has not been checked against MEA's or PEA's own tariff table. The hours
  are stored per year, so a change only needs a new file.

## Adding a new year

1. Get the utility's calendar image for the year (MEA and PEA usually publish it in late
   December).
2. Write `<utility>/<year>.json`. List every weekday holiday the calendar shows, and copy
   the names from its legend.
3. Run `node validate.js`. Fix every error. If MEA and PEA differ, the script warns;
   check both images again.
4. Publish the file. Home Assistant picks it up within 6 hours.

## Home Assistant

What the package does:

1. **Fetch**: `rest` downloads
   `https://raw.githubusercontent.com/krabee/thai-tou-calendar/main/<mea|pea>/<current year>.json`
   every 6 hours.
2. **Cache**: a trigger-based template sensor, `sensor.tou_calendar`, keeps the last
   good download, including across restarts. A failed download therefore changes nothing.
3. **Decide**: `binary_sensor.tou_on_peak` is computed locally each minute from the
   cached file. Its attribute `calendar_loaded` is `false` when no file exists yet for the
   current year. In that case every weekday 09:00–22:00 counts as on-peak, and holidays
   are missed until the file is published.
4. **Use**: `sensor.tou_period` (`on_peak` / `off_peak`) drives a Utility Meter helper
   with those two tariffs, which splits grid import kWh by period. The package file shows
   the automation that does this.

Install: copy `ha/thai_tou.yaml` into `<config>/packages/`, set `mea` or `pea` in the URL line, set Home
Assistant's time zone to `Asia/Bangkok`, and restart.

**Tested so far:** the templates were rendered with plain Jinja2 and mocked Home Assistant
state across nine cases: 08:59, 09:00, 21:59 and 22:00 on a weekday; a Saturday; a
weekday holiday; 2 January 2026; a substitute day; and a missing next-year file. All nine
gave the expected result.

**In a real Home Assistant:** one installation with the MEA calendar has run since
2026-11-28. Its recorder shows `sensor.tou_period` switching at 09:00:00 and 22:00:00 on
weekdays, and staying `off_peak` all day on the weekday holiday 2026-12-10 while the days
before and after switched as usual (read 2026-12-17). The change to a new year's file on
1 January has not happened yet there, so it is still untested in a real installation.

## Other systems (Python, JavaScript)

The calendar files are plain JSON at a public URL, so anything that can fetch HTTP can
use them; the Home Assistant package is only one consumer. The two examples below do the
same thing, with no dependencies: fetch a year's file, then decide on-peak for a moment
in Bangkok time.

- Fetch a file once and keep it; do not fetch on every decision. The Home Assistant
  package fetches every 6 hours.
- A year that is not published yet gives HTTP 404, and the functions return `None` /
  `null`. `is_on_peak` / `isOnPeak` then raise rather than guess: decide yourself what to
  do until the file appears (the Home Assistant package counts every weekday 09:00–22:00
  as on-peak).
- Pick the file by the **Bangkok** year. At 00:30 on 1 January in Bangkok it is still
  31 December in UTC.
- Thailand has no daylight saving time, so both examples use a fixed UTC+7 offset and
  need no time-zone database.

Python 3.9 or later:

```python
import json
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

BASE = "https://raw.githubusercontent.com/krabee/thai-tou-calendar/main"
BKK = timezone(timedelta(hours=7))  # Thailand has no daylight saving time
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]  # datetime.weekday() order


def load_calendar(utility, year):
    """Fetch mea/<year>.json or pea/<year>.json. None if that year is not published yet."""
    try:
        with urllib.request.urlopen(f"{BASE}/{utility}/{year}.json", timeout=10) as r:
            cal = json.load(r)
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise
    if cal.get("schema") != 1:
        raise ValueError(f"unsupported schema {cal.get('schema')}")
    return cal


def is_on_peak(cal, when=None):
    """True if `when` (a timezone-aware datetime; default now) is on-peak."""
    t = (when or datetime.now(BKK)).astimezone(BKK)
    if cal is None or cal["year"] != t.year:
        raise ValueError(f"no {t.year} calendar loaded")
    op = cal["on_peak"]
    hhmm = t.strftime("%H:%M")
    holidays = {h["date"] for h in cal["holidays"]}
    return (DAYS[t.weekday()] in op["days"]
            and t.date().isoformat() not in holidays
            and op["start"] <= hhmm < op["end"])


# Usage
now = datetime.now(BKK)
cal = load_calendar("mea", now.year)  # or "pea"
print(is_on_peak(cal, now))
```

JavaScript (Node 18 or later, or a browser), as an ES module:

```js
const BASE = 'https://raw.githubusercontent.com/krabee/thai-tou-calendar/main';
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']; // getUTCDay() order

// Fetch mea/<year>.json or pea/<year>.json. null if that year is not published yet.
export async function loadCalendar(utility, year) {
  const res = await fetch(`${BASE}/${utility}/${year}.json`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const cal = await res.json();
  if (cal.schema !== 1) throw new Error(`unsupported schema ${cal.schema}`);
  return cal;
}

// Bangkok wall-clock parts. Thailand has no daylight saving time, so it is always UTC+7.
export function bangkok(when = new Date()) {
  const iso = new Date(when.getTime() + 7 * 3600e3).toISOString();
  return {
    year: Number(iso.slice(0, 4)),
    date: iso.slice(0, 10),
    hhmm: iso.slice(11, 16),
    day: DAYS[new Date(iso.slice(0, 10)).getUTCDay()],
  };
}

// True if `when` (a Date; default now) is on-peak.
export function isOnPeak(cal, when = new Date()) {
  const t = bangkok(when);
  if (!cal || cal.year !== t.year) throw new Error(`no ${t.year} calendar loaded`);
  const op = cal.on_peak;
  return op.days.includes(t.day)
    && !cal.holidays.some((h) => h.date === t.date)
    && op.start <= t.hhmm && t.hhmm < op.end;
}

// Usage
const cal = await loadCalendar('mea', bangkok().year); // or 'pea'
console.log(isOnPeak(cal));
```

**Tested:** both examples were run on 2026-12-17 against the checked-in files on 14 cases:
08:59, 09:00, 21:59 and 22:00 on a weekday; a Saturday; a weekday holiday; 2 January 2026;
a substitute day; 08:59 and 09:00 on the day after a holiday; a UTC time whose Bangkok
date is a holiday; the 2027 New Year and the first 2027 Monday; and a Bangkok time
already in 2027 with only the 2026 file loaded (raises). All gave the expected result. The
fetch was tested live: `mea/2026` and `pea/2027` loaded, and `mea/2027` returned `None` /
`null` because it is not published yet.
