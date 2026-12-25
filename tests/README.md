# Tests

Two suites, both designed so a passing test cannot quietly stop matching the
app.

## JavaScript

These read `index.html` directly and pull the shipped functions out by their
comment markers, then run them. If someone edits the app, the test runs the
edited code, not a copy.

Needs Node. Run from this folder with `index.html`, `admin.html` and
`config-template.txt` reachable one level up:

```
node test-hours.js      # split operating hours, the en-route allowance, the hours card, the parol season
node test-guard.js      # wrong-direction detection on simulated trips; the admin page's "doesn't look like a bus"
node test-strip.js      # progress strip position and wording, the town lines in the popup
node test-prompts.js    # idle, end-of-trip, your-stop and direction prompts
node test-mystop.js     # the saved stop: which bus is coming, how far, how many stops, the card, where sharing stops, the search for stops and places, a stop each way
node test-thanks.js     # saying salamat: the words, who is offered it, what it never draws; the ticket, the album, its postcard; tips and the QR they are drawn with
node test-signboard.js  # the dot-matrix route board: its letters, the boards drawn into other pages, the mark
node test-pictures.js   # the coach and the empty map's scenes, the marks, the checkpoint lines, the covers, the ticket's picture, the trip's first window, the ticket's postcard
node test-tokens.js     # the design system: every size, corner, shadow and speed a token; the copied fonts and icons
node test-tour.js       # the tour: its steps and words, the practice scene, where the bubble goes, what a run may never do
node test-boot.js       # loads both pages in a real DOM (needs jsdom)
```

`test-tokens.js` is the odd one out: it runs no app code. It reads the
style of every page, wherever it is written (the `<style>` block, a style
attribute, a string a script builds markup from), and fails if `index.html`
or `admin.html` uses a text size, corner, shadow, speed or typeface that is
not one of the tokens at the top of `index.html`. A literal that is allowed
on purpose goes in its `EXCEPTIONS` list with the reason, and an entry that
stops matching anything fails too. It also checks that the other five pages
carry every token with the app's values, that the fonts inlined into the
four static pages are byte for byte the files in `assets/fonts` (if not, run
`node tools/embed-fonts.js`), and that every icon a page copies from the
tracker's sprite is unchanged. `tools/styleguide.html` draws everything it
holds the pages to.

`test-boot.js` needs `npm install jsdom` and serves the real files over a local
HTTP server. It covers a deploy with `assets/` deliberately missing, because
that is the most common way to break the site, and a `config-template.txt`
copied but never filled in. It also checks that `how-to.html` loads no images
or video at all — it draws its figures in HTML and CSS instead — and that the
design tokens it copies from `index.html` have not drifted from it. The first
check used to be the opposite, verifying that every screenshot the guide named
was present, because a 404 on a screenshot is silent and nobody would report
it. Now there is nothing to 404.

Its section 14 drives a whole trip on the real page, against a stand-in for
Supabase and for the GPS: what a write sends (no speed), what the sharing tab
shows when one fails (Stop stays, and the error is not painted over) and when
one is kept for this phone alone outside the route area, that no
fix costs a read, and every way a trip ends — Stop, a block, a full route, a
changed key, GPS giving up — with the session id that goes with each. Run
against the page as it was before the October 2026 fixes, most of them fail,
and the page throws on the row with no position; the rest pin down what was
already right.

Its section 15 boots the page as an Android phone, an iPhone, a computer and
the Android app, to hold the line that offers the app to where it belongs,
and opens `#privacy`, the address Google Play is given for the privacy policy.

## Database

Needs a local PostgreSQL. These never touch your live database.

Run each suite against its **own fresh database**. They are independent: every
suite pulls in `db/_prelude.sql`, which defines the assert helpers and runs
setup steps A and B. What they cannot share is a database, because each one
moves the seeded rows the next one expects.

Build a database, from this folder:

```
createdb bustest

psql -d bustest -f db/00-legacy-baseline.sql   # the pre-migration schema
psql -d bustest -f ../sql/01-base.sql
psql -d bustest -f ../sql/02-key-rotation-cascade.sql
psql -d bustest -f ../sql/03-kick-block.sql
psql -d bustest -f ../sql/04-session-id-privacy.sql
psql -d bustest -f ../sql/05-rotate-same-key.sql
psql -d bustest -f ../sql/06-watching-count.sql
psql -d bustest -f ../sql/07-thanks.sql
psql -d bustest -f ../sql/08-position-checks.sql
psql -d bustest -f ../sql/09-window-headway.sql
psql -d bustest -f ../sql/10-weekend-hours.sql
psql -d bustest -f ../sql/11-open-sharing.sql
psql -d bustest -f ../sql/12-share-pin.sql
psql -d bustest -f ../sql/13-bus-look.sql
psql -d bustest -f ../sql/14-off-route-private.sql
psql -d bustest -f ../sql/15-say-wrong.sql
psql -d bustest -f ../sql/16-tips.sql
psql -d bustest -f ../sql/17-watching-for-sharers.sql
psql -d bustest -f ../sql/18-tip-number.sql
psql -d bustest -f ../sql/19-tip-reports.sql
```

Then run one suite against it:

```
psql -d bustest -f db/01-core-tests.sql        # 64 checks
psql -d bustest -f db/02-rotation-tests.sql    # 17 checks, key rotation
psql -d bustest -f db/03-kick-tests.sql        # 17 checks, stopping a sharer
psql -d bustest -f db/04-privacy-tests.sql     # 18 checks, session id privacy
psql -d bustest -f db/05-rotate-tests.sql      # 10 checks, rotation guard
psql -d bustest -f db/06-watching-tests.sql    # 32 checks, the watching count
psql -d bustest -f db/07-thanks-tests.sql      # 38 checks, saying salamat
psql -d bustest -f db/08-position-tests.sql    # 36 checks, what a position write refuses
psql -d bustest -f db/09-open-sharing-tests.sql # 34 checks, sharing without the key
psql -d bustest -f db/10-share-pin-tests.sql   # 78 checks, a PIN and the limit on guessing it
psql -d bustest -f db/11-bus-look-tests.sql    # 20 checks, a bus shown to riders, and only the app's own codes
psql -d bustest -f db/12-off-route-tests.sql   # 39 checks, a bus outside the route area, seen by its own phone only
psql -d bustest -f db/13-say-wrong-tests.sql   # 38 checks, a rider saying a bus or a sighting is wrong
psql -d bustest -f db/14-tips-tests.sql        # 71 checks, a sharer's tip code: only a real QR Ph one, one bus at a time, hidden by reports, banned by organizers
psql -d bustest -f db/15-watching-for-sharers-tests.sql # 15 checks, a sharer told how many have the map open, and nobody else
psql -d bustest -f db/16-tip-number-tests.sql  # 24 checks, a GCash or Maya number for tips: one shape only, never free text, banned in both wallets
psql -d bustest -f db/17-tip-reports-tests.sql # 20 checks, anyone shown a tip reporting it: counted for organizers, three hide it, gone with the trip
```

`dropdb bustest` and build it again between suites. Apply **all** the migration
files every time, not only the one the suite is named after: the suites check
the database as it ends up, not as it was at each step.

`00-legacy-baseline.sql` reconstructs the schema as it existed before any of
this, so the migrations are tested as upgrades of real data rather than against
a clean slate. It also creates the `anon` and `authenticated` roles, which
Supabase provides and a plain local Postgres does not. That needs a superuser
connection; roles are cluster-wide, so it only really happens the first time.

The role step is load-bearing. Without it every migration file fails on its
closing `grant`, and since each file is a single transaction, the failure rolls
the whole file back. What you get is an empty database failing every later
check in a way that looks like a schema bug rather than a missing role.

## Continuous integration

`.github/workflows/tests.yml` runs everything on every pull request and every
push to `main`: the six JavaScript suites in one job, and the ten database
suites against a `postgres:16` service container in another. The database job
deliberately repeats the steps above rather than calling a script, so the
runbook on this page is re-proven on every commit instead of being taken on
trust.

For that to gate anything, **`javascript` and `database` have to be added as
required status checks** on `main` in the repository's branch protection
settings. Without that they report, but nothing stops a red branch merging.

`netlify.toml` additionally runs the six suites that need nothing installed as
the site's build command, so a failing one cancels the deploy. That is a second
line only: by then the commit is already on `main`. The merge gate is the one
that matters.

Both are checked to go red, not just green. Breaking a threshold in
`index.html` fails the JavaScript job and the Netlify build; reintroducing the
session id bug in `sql/04-session-id-privacy.sql` fails the database job with
`FAIL: but it is not the session id`. A suite that cannot fail is worse than no
suite, because it is believed.

One sharp edge to know about: psql exits non-zero on a failed expectation only
because each suite file sets `\set ON_ERROR_STOP on` near the top. A new suite
that forgets that line would pass for ever no matter what it asserted. CI also
passes `-v ON_ERROR_STOP=1` on the command line so the exit code does not
depend on remembering it, but keep the line anyway for anyone running by hand.

## Two lessons worth keeping

The baseline was originally reconstructed from a dump of function definitions
only, so it had no foreign keys. Fifty-five checks passed and still missed that
`bus_positions.route_key` referenced `routes.key` and blocked every share key
rotation. **Before writing a migration, get the table constraints, not just the
function definitions.**

This file used to say to run `02` and `03` "against a fresh database rather
than after `01`". Neither worked: on a fresh database they had no assert
helpers, and after `01` the seeded rows they check were already gone, so
`02-rotation-tests.sql` had no sequence at all in which it could pass. Three
suites were documented, none of them runnable as written. **A runbook nobody
has followed end to end is not a runbook.**
