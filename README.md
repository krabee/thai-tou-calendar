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
gave the expected result. **Not yet tested inside a real Home Assistant.**
