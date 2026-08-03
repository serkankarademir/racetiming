# Race Management System

A desktop race timing and results application: Flask + SQLite for the
backend, PyWebView for the native desktop shell, vanilla HTML/CSS/JS for the
UI. Each race is an independent **project** with its own database and files.

> **Phase 5 update:** two confirmed bugs fixed - a timezone bug in the
> custom race-start time (entering a start time earlier than the current PC
> time showed 0 elapsed instead of the real head start) and a category's
> Start Interval field being stored but never actually applied to wave-start
> math. Also: an athlete can no longer record a passage after they've
> finished (a lap-race overflow or a Final Result duplicate finish is now
> rejected with a struck-through audit entry in the Log instead); a new
> `HhMM'SS"` time notation (e.g. `1h25'43"`, gaps like `+3'14"`) used
> consistently across Results, Timing, and exports; the Results page now
> hides Laps/Time for DNF/DQ and blanks Time for a lap-deficit gap; category
> Distance configuration with an automatic Average Speed on Results exports;
> "Timing" renamed to "Race"; a finish flag icon, a live PC clock in the
> topbar, a sticky toolbar/table-header, and single-page scrolling (no more
> per-category scrollbars) on the Race page. Several requested items did not
> make it into this pass - see "What's not built yet."

> **Phase 4 update:** full visual redesign into a dark, professional
> commercial-timing-software look - a real app shell (sidebar navigation +
> topbar + status bar), a single consolidated design system
> (`static/css/app.css`, replacing three overlapping/conflicting
> stylesheets), a local inline-SVG icon set (no CDN dependency, so it works
> fully offline in the desktop app), and every native `alert()`/`confirm()`/
> `prompt()` in the app replaced with a themed dialog
> (`static/js/dialogs.js`). Details below.

> **Phase 3 update:** the UI is now fully in Turkish; the Projects page was
> removed and merged into Race Manager (New/Open/Save/Save As/Duplicate/
> Delete/Backup/Restore all live there now); added Race Type (Lap Race vs.
> Final Result Race, which hides the Lap column everywhere it doesn't
> apply) and configurable Officials with a signature block on Results
> exports; fixed a real bug where Timing and Results only showed athletes
> who already had a recorded lap (DNS/not-yet-started athletes were
> invisible); timing is now millisecond-precise internally; laps can be
> manually added/removed via a right-click menu without ever destroying
> history (removed laps stay in the Log, struck through); added a Race
> Start dialog (PC time or a custom start time); and fixed a real bug
> where exporting a second category's results kept exporting the first
> category instead. Full details below.

> **Phase 2 update:** athlete records now split first/last name and add
> license number, birth year, chip number/ID; timing supports wave starts
> (per-category start times, automatically corrected); the Timing page shows
> one row per athlete instead of one per lap; there's a new permanent Log
> page; Athlete/Results exports are Excel + PDF instead of CSV. Details in
> "What's implemented" below - the dark-theme/sidebar UI redesign and
> logo-branded printing are still open, see "What's not built yet."

> This README describes the current, honest state of the project after a
> foundation rebuild. The original codebase was mostly an empty scaffold
> (most files under `services/`, `repositories/`, `models/`, `utils/` were
> 0 bytes, and `app.py` couldn't start). This phase made it a real, working
> application. See "What's not built yet" below for what's still missing.

## Architecture

```
Browser (HTML/CSS/JS, rendered in a PyWebView window)
    |  fetch()
Flask (app.py, blueprints/*)
    |
services/*        <- business rules, validation
    |
repositories/*     <- SQL, one module per table
    |
database.py  ->  projects/<Race Name>/race.db  (one SQLite file per project)
```

- **`config.py`** - paths and constants, no framework code.
- **`database.py`** - per-project SQLite connections, request-scoped via Flask's `g`.
- **`core/active_project.py`** - process-global "which project is open right now".
- **`models/`** - plain dataclasses (`Race`, `Category`, `Athlete`, `Lap`) with `from_row`/`to_dict`.
- **`repositories/`** - raw SQL only, no business rules.
- **`services/`** - validation and business rules; the only thing blueprints call.
- **`engine/timing_engine.py`** - orchestrates manual + RFID timing capture, penalties, and DNF/DNS/DQ on top of `services/timing_service.py`.
- **`services/wave_start_service.py`** - converts each category's absolute start time into a per-athlete offset, so a shared race clock produces correct official times for every wave.
- **`services/clock_service.py`** - the race stopwatch, held server-side (in the project folder, not the browser) so it keeps running across page navigation and reloads.
- **`blueprints/`** - thin HTTP layer: parse request, call a service, return JSON.

### Project structure on disk

```
projects/
    Finike MTB Cup/
        race.db          # categories, athletes, laps for this race
        config.json       # race metadata (organizer, city, date, ...)
        backups/
        exports/          # reserved for saving a copy of generated reports (not yet auto-populated - exports currently download directly instead of also saving here)
        reports/          # reserved for future report generation
        logs/
instance/
    recent_projects.json   # app-wide (not per-project) state
```

The legacy single `instance/yaris.db` is no longer used - each race now owns
its own database file under `projects/`.

## Running it

```bash
pip install -r requirements.txt

# Desktop app (native window):
python launcher.py

# Or as a plain web server, for development:
python app.py
```

Optional: `python seed.py "Demo Race"` creates a demo project with sample
categories and athletes so there's something to look at immediately.

On first run you'll land on **Projects** (`/projects`) to create or open a
race. Every other page (Timing, Athletes, Race Manager, Results) requires an
open project and will redirect back to `/projects` if none is open.

## What's implemented

**Phase 1 (foundation):**
- **Project Manager**: create, open, close, delete, duplicate, save-as, backup, list backups, restore backup, recent projects.
- Old dead/duplicate code removed: `api_old.py`, and two duplicate project-service implementations that disagreed with each other.

**Phase 2:**
- **Athlete Manager**: bib, first/last name, license number, team, birth year, chip number, chip ID, category assignment - manual add/edit/delete, search/filter, bib and chip-ID uniqueness validation, Excel (.xlsx) import/export.
- **Category Manager**: name, laps, start time, start interval, color, notes, reorder.
- **Wave starts**: each category can have its own start time; the earliest becomes the baseline and every other category's captured times are automatically offset - the operator never calculates this by hand. Both the raw captured time and the corrected (official) time are stored per lap.
- **Race clock**: a single shared stopwatch held on the server (`services/clock_service.py`), not in the browser - it keeps running (or stays stopped) no matter which page is open or how many times the browser reloads.
- **Log page** (new): every passage stored permanently, filterable, searchable, sortable.
- A reusable front-end data table (`static/js/data-table.js`) with click-to-sort, drag-to-resize, sticky header, alternating rows.

**Phase 3 (this update):**
- **Full Turkish localization**: every template, every JS string (labels, buttons, alerts, confirmations, placeholders), every backend error message, and the PDF/Excel export documents themselves are in Turkish. Dates display as `dd.MM.yyyy`, times as 24-hour.
- **Projects page removed** - New/Open/Save/Save As/Duplicate/Delete/Backup/Restore are all in Race Manager now; opening `/` or any data page with no race open lands you there instead.
- **Race Type**: Lap Race vs. Final Result Race, set per project. Final Result Race hides the Lap column/count everywhere - Athletes, Timing, Results, and both export formats.
- **Officials**: two configurable slots (title + name, e.g. "Finiş Hakemi" / "Baş Hakem") in Race Manager, rendered as a signature block at the bottom of Results exports.
- **Fixed a real bug**: Timing and Results previously only listed athletes who already had at least one recorded lap (the query started from `laps`, not `athletes`) - a DNS rider or anyone who simply hadn't crossed a timing point yet was invisible. Rebuilt around one shared ranking function (`results_service.get_athlete_current_state()` + `rank_group()`) used by both Timing and Results, so every athlete always appears, sorted: active riders (by laps desc, time asc) → not-yet-started → DNF → DNS → DQ, with the Position column showing the status label for the last four groups.
- **Millisecond-precision timing internally**; the Timing and Results pages display `HH:MM:SS`, the Log page displays `HH:MM:SS.mmm`.
- **Manual lap editing via right-click** on the Timing board: "Add Lap" (opens a dialog for a manual time, flagged for the Log page to show in green) and "Remove Lap" (soft-delete - the lap is never destroyed; it stays in the Log struck through in red, and no longer counts toward lap totals or standings). Also fixed an edge case found during testing: voiding the exact lap that had triggered "Finished" status now correctly reverts it.
- **Race Start dialog**: choose "start from current PC time" or enter a custom start time; the race clock uses whichever is selected.
- **Fixed the reported Results-export bug**: the category dropdown was being rebuilt on every 2-second auto-refresh, silently resetting the selection back to the first category - so exporting "the second category" kept downloading the first one. Now the selection is preserved across refreshes.
- Athletes page: sequential row numbers (on-screen and in every export), light-gray highlighting for athletes who already have a lap or a DNS/DNF/DQ/Finished status, entry controls on one scrollable row, bib-number spinner arrows removed.
- Export layout: row numbers, "Toplam Sporcu: XX" / "Başlayan / DNF / DNS / DQ: XX" footers (left-aligned), race date/start time/lap count on one line, full-width columns instead of a narrow centered table, print date/time as a bare value aligned with the page number (no "Printed on" label).

**Phase 4 (this update) - visual redesign:**
- **One consolidated dark design system** (`static/css/app.css`) replacing three overlapping stylesheets (`style.css` and `race_manager.css` are now empty stubs kept only so nothing 404s - every rule that used to live there has been folded into `app.css`, including ones that had a light-on-dark contrast bug waiting to happen, like a hardcoded dark stopwatch text color that would've been invisible against a dark background).
- **App shell**: persistent sidebar navigation (with icons), a topbar showing the page name and the currently open race, and a status bar (race clock running/stopped indicator, athlete count, category count, live time) - all built once in `templates/base.html` so every page gets it for free.
- **Local inline-SVG icon set** (`static/js/icons.js`) - no icon font or CDN dependency, so it keeps working if the desktop app is ever offline. Used in the sidebar, the Race Manager toolbar, and the Timing/Athletes page action buttons.
- **Every native `alert()`/`confirm()`/`prompt()` in the app replaced** with a themed dialog (`static/js/dialogs.js`) matching the rest of the UI, across the Timing, Athletes, Race Manager, and Log pages - the right-click context menu and the Race Start / manual-lap dialogs already used custom modals from Phase 3 and now share the same visual language.
- Consistent rounded controls, spacing, and typography across every form, table, badge, and button.

**Phase 5 (this update) - bug fixes and race-day correctness:**
- **Fixed: custom race-start time.** `clock_service.py` mixed a UTC-aware "now" with a start time the operator always means as local wall-clock time - in any non-zero UTC offset, `datetime.now(timezone.utc).replace(hour=9, ...)` doesn't mean "9 AM local," so entering a start time earlier than the current PC time produced a start point *in the future* (elapsed clamped to 0) instead of the correct head start. Switched to naive local datetimes throughout; verified against the exact reported example (PC time 09:18:42, entered start 09:00:00 → now correctly shows 00:18:42).
- **Fixed: Start Interval was dead code.** The category field existed in the schema and the UI form since Phase 3, but `wave_start_service.get_offset_seconds()` never read it - two categories sharing the same Start Time never actually got a relative offset from Start Interval. Now added into the offset alongside the Start-Time-based calculation.
- **Fixed: no protection against recording a passage after finishing.** Neither a lap race (extra laps past the required count) nor a Final Result race (a second pass for the same athlete) rejected a duplicate/extra capture - both would silently record it and corrupt the result. Both cases turned out to be the same underlying gap (nothing checked `status == "finished"` before inserting), so one fix covers both: the passage is rejected with a clear message, the original result is untouched, and a struck-through audit entry is written to the Log so there's a permanent record the attempt happened.
- **New time notation, used consistently**: `HhMM'SS"` (e.g. `1h25'43"`) for race/elapsed times, with a "smart" variant for gaps that omits leading zero units (`+12"`, `+3'14"`, `+1h02'55"`) - both verified against every example in the spec. Applied to Results, fastest-lap splits, and Race page times.
- **Results page**: DNF/DQ now show only their status (Laps and Time hidden); a rider behind on laps has Time blanked too, since the lap-deficit Gap already says what's needed; summary line rewritten to Starters/Finishers/DNF/DQ/DNS (Finishers = actually-finished count, not just "has a numeric position" - caught and fixed a real off-by-definition bug here during testing where an in-progress rider was being counted as a finisher); the "auto-refreshed every 2 seconds" text removed (the auto-refresh itself still happens).
- **Distance configuration**: categories now have Lap Distance + Loop Distance (lap races, total computed automatically) or a direct Total Distance (Final Result races) - `computed_total_distance_km` on the category. Athlete and Results exports show it, and Results exports now calculate Average Speed (winner distance ÷ winner time) automatically.
- **Export labels shortened**: "Race Date"/"Race Time"/"Lap Count" → "Tarih"/"Saat"/"Tur" (Date/Time/Laps).
- **"Timing" renamed to "Race"** throughout the visible UI (the `/dashboard` URL is unchanged, for backward compatibility).
- Finish flag icon next to a finished athlete's bib number on the Race page; a live PC clock in the topbar; the Race page's control bar and table headers are now sticky while scrolling, and per-category scrollbars were removed in favor of one page-level scroll; the "Live timing table is grouped by category..." help text removed.

## What's not built yet

Phase 5's request list was large; here's exactly what didn't make it into
this pass, grouped by area:

**Race page:**
- The Start Race dialog wasn't visually redesigned (icons/spacing/keyboard shortcuts) - the underlying bug in what it calculates *was* fixed (see above), but the dialog itself is unchanged from Phase 4.
- No GAP column yet on the Race page's live table (Results already has smart gap formatting - the same `format_gap_time()` helper is ready to reuse for the Race page, it just isn't wired into `timing_service.get_timing_board()` yet).
- Zoom control (80-125%) not added.
- Manual lap entry still takes one time value - the two explicit modes ("enter real clock time, app calculates" vs "enter elapsed race time directly, store as-is") aren't implemented.
- DNS/DNF/DQ are still toolbar buttons, not moved into the right-click context menu, and there's no "Remove Status" undo action there yet.
- No "Swap Athlete Identity" context menu action.
- No lap **time editing** (the context menu can Add or Remove a lap, but not edit an existing one in place with the blue-strikethrough-old/blue-new history the spec describes).

**Time Trial mode:** none of it is built - no "Is this a Time Trial race?" prompt, no per-athlete start time field on Athletes, no net-time-from-athlete-start-time calculation, no millisecond-only-for-Time-Trial display rule. This is the single largest remaining piece of Phase 5 and deserves its own focused pass rather than a partial implementation.

**Athletes page:** still an inline always-visible form, not a compact "Add Athlete" button opening a modal; toolbar/button labels weren't shortened ("Template"/"Import"/"List (Excel)"/"List (PDF)"); toolbar height wasn't reduced.

**Log page:** Athlete Lap Details wasn't moved above Passage History, and there's no Add/Remove Lap directly from that section (only from the Race page's context menu).

Carried over from earlier phases, still open: race/organization logo
support in printed reports, a settings system, a public live-results web
server split from the desktop admin panel, automated tests, and
Windows/macOS installer packaging.

## API reference

All routes below are prefixed `/api` and require an open project (409 if
none is open), except `/api/project/*` which manages projects themselves.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/project` | List all projects, recent projects, and the active one |
| POST | `/api/project/create` | Create + open a new project (name, race_type, is_lap_race, organizer, city, race_date, description, officials) |
| POST | `/api/project/open` | Open an existing project |
| POST | `/api/project/close` | Close the active project |
| DELETE | `/api/project/<name>` | Delete a project |
| POST | `/api/project/<name>/duplicate` | Duplicate a project |
| POST | `/api/project/save-as` | Duplicate the active project under a new name and switch to it |
| PUT | `/api/project/<name>/settings` | Update race metadata (organizer, city, date, is_lap_race, officials, ...) |
| POST | `/api/project/backup` | Back up the active project's database |
| GET | `/api/project/<name>/backups` | List backups |
| POST | `/api/project/<name>/restore` | Restore a backup |
| GET/POST | `/api/categories` | List / create categories (name, laps, start_time, start_interval, color, notes, lap_distance_km, loop_distance_km, total_distance_km) |
| PUT/DELETE | `/api/categories/<id>` | Update / delete a category |
| POST | `/api/categories/reorder` | Reorder categories |
| GET/POST | `/api/athletes` | List (with `?search=`/`?category_id=`) / create athletes |
| GET | `/api/athlete/<bib_number>` | Look up one athlete by bib |
| PUT/DELETE | `/api/athletes/<id>` | Update / delete an athlete |
| POST | `/api/athletes/import-xlsx` | Bulk import from an .xlsx workbook (Turkish or English headers) |
| GET | `/api/athletes/import-template` | Download a blank .xlsx import template (Turkish headers) |
| GET | `/api/athletes/export` | Start-list export: `?category_id=&format=pdf\|xlsx` |
| GET | `/api/timing/clock` | Current race clock state (running, elapsed) |
| POST | `/api/timing/clock/start` | Start the clock - body `{"custom_start_time": "HH:MM[:SS]"}` optional |
| POST | `/api/timing/clock/stop` | Stop (freeze) the clock |
| POST | `/api/record-lap` | Manual timing capture (bib number; time defaults to the live clock) |
| POST | `/api/record-rfid` | RFID timing capture, resolved by `chip_id` |
| POST | `/api/timing/manual-lap` | Right-click "Add Lap": manually record a specific time for a bib |
| GET | `/api/timing/board` | One row per athlete (always ALL athletes), grouped by category then active/not_started/dnf/dns/dq |
| DELETE | `/api/laps/<id>` | Right-click "Remove Lap": soft-delete - kept forever for the Log, excluded from standings |
| PUT | `/api/laps/<id>/penalty` | Set a time penalty on a lap |
| PUT | `/api/athlete/<bib_number>/status` | Set DNS/DNF/DQ/registered |
| GET | `/api/logs` | All passages (including voided ones), filterable by `athlete_id`/`category_id`/`lap_number`/`search` |
| GET | `/api/logs/athlete/<id>` | One athlete's full lap-by-lap breakdown with lap/total time |
| GET | `/api/results/overall` | Overall ranking, all athletes |
| GET | `/api/results/by-category` | Per-category ranking, all athletes, with gaps (time, or "-N Lap(s)" if behind) |
| GET | `/api/results/category-counts` | Starters/Finishers/DNF/DNS/DQ counts per category |
| GET | `/api/results/by-team` | Team ranking |
| GET | `/api/results/fastest-laps` | Fastest individual lap splits |
| GET | `/api/results/export` | Results export: `?category=<name>&format=pdf\|xlsx` (omit category for overall) |

