# trip2077: the manual in English

An itinerary site for travelling alone, on your own machine (a Raspberry Pi is enough). Each day's timeline, a map, the places, a to-do list and emergency numbers on one page; log in and edit the trip in the browser; anyone who is not logged in gets a copy without the hotels and flights, so the address can be shared. The interface is in Traditional Chinese and Thai.

**The trip in this repository is invented**: 2030, Bangkok and Pattaya, five days, with hotels and flights that do not exist. The sights, stations and map data are real. It only knows Thailand for now (position checks, Bangkok's rail lines, place search).

- Plain HTML, CSS and JavaScript: no framework, no build step.
- The trip lives in [PocketBase](https://pocketbase.io/) as one JSON record; nginx serves the page and forwards `/api/`.
- MapLibre GL JS with [OpenFreeMap](https://openfreemap.org/); walks and drives from [FOSSGIS's OSRM](https://routing.openstreetmap.de/); BTS, MRT and airport train routes are computed on your machine from OpenStreetMap data.
- Both containers run without root, read-only and without capabilities; the page's CSP allows no inline code or style.

## Start

Docker with Compose 2.24 or later, on Linux (arm64 or amd64).

```sh
git clone https://github.com/networkdisconnection/trip2077.git && cd trip2077
mkdir -p pb_data        # must belong to uid 1000; otherwise change user: in compose.yaml or chown it
docker compose up -d --build
docker compose exec pocketbase /pb/pocketbase trip-import /pb/seed/trip.json
```

Open `http://<the machine's LAN address>:2077` from the same network: that is what a visitor sees. Then make the accounts (never put a password in a file or a commit):

1. **superuser** (Dashboard only): `docker compose logs pocketbase | grep pbinstall`, replace `http://0.0.0.0:8090` in the printed address with `http://<LAN address>:2077`, open it, choose an email and a password. The address expires; `docker compose restart pocketbase` prints a new one.
2. **editor** (logs in on the site): Dashboard `/_/` → Collections → editors → New record.
3. On the site, press LOGIN at the bottom and use the editor's account.

**Once it holds your own trip, keep your repository private**: `seed/trip.json` says where you sleep and when nobody is home.

What to change for your own site: `seed/trip.json` (the trip; or edit in the browser and export), `pb_hooks/lib/private.js` (words only the server may know: hotel phones, short names, Thai spellings), `site/js/config.js` (Turnstile site key, public phone numbers), `compose.yaml` (port, `TURNSTILE_HOSTNAMES`), the home network in `nginx/trip2077.conf`, `pb_hooks/lib/turnstile.js` and `pb_migrations/1793923200_trip_editor.js` (`superuserIPs`; default `192.168.0.0/16`, change it before the first start), the titles in `site/index.html` and `site/manifest.webmanifest`, and your contact in `site/.well-known/security.txt` and `site/security-policy.html`.

## Editing

EDIT MODE (after logging in) changes days, timeline, places, flights, hotels and the to-do list. The page checks before it sends and PocketBase checks again with the same rules. A save from an old copy is refused instead of overwriting; the last 50 versions can be restored. Photos are re-encoded in the browser without their position, and the server refuses a photo that still has one. Passport numbers, booking references, card numbers and passwords cannot be saved.

## Public copy

Visitors get what the server has already masked, not something the page merely hides: hotels (name, address, phone, position, dates) and flights (number, airline, times) are removed or replaced by █ before the answer leaves PocketBase (`pb_hooks/lib/public.js`), and a route that starts or ends within 300 m of a hotel is not given at all. New data is private unless opened on purpose. When and where you go out during the day is still visible: if nobody should know, do not publish the address.

## Languages, offline, routes, GPS

- `?lang=th` and `?lang=zh` switch and remember the language. `npm run i18n` lists what has no Thai yet.
- Over HTTPS the page works offline after the first visit (`site/sw.js`). After any change in `site/`: `npm run build:sw`.
- OSRM is asked at most once per second and the answers are stored; `ROUTES_URL` and `SEARCH_URL` in `.env` point to servers of your own instead of FOSSGIS and Nominatim. Rail data: `npm run build:rail -- --fetch`.
- A GPS receiver on the Docker network `gps-link`, named `gps`, can answer `GET /pos` on port 8098 (Bearer `POS_TOKEN`) with `{ lat, lon, acc, tst, track }`; `tools/ci/stub.mjs` is an example. Without one the map simply shows no position.

## Export and backups

`trip-export` and then `npm run export` write the stored trip to `seed/trip.json` (the full one); `trip-import` does the opposite and keeps the old version. PocketBase makes a backup every night at 02:00 Taiwan time in `pb_data/backups/` (7 are kept); `trip-backup` makes one now. Copy them to another machine.

## Checks

Every push runs `tools/ci/run.sh`, and it runs the same way on your machine: `checks` (code, types, pages, trip data, translations, generated files, packages, secrets) and `stack` (starts the whole site on networks of its own, imports and exports the trip, asks the API as a visitor and as an editor, looks for hotels and flights in every answer, then opens the pages in Chromium, logs in, changes an address and saves). A stub stands in for the services outside.

## Security

- From outside the home network only the requests the site itself sends get through (`$trip_api_site` in `nginx/trip2077.conf`); everything else under `/api/` reads as not found, and the Dashboard exists only at home.
- A log-in from outside needs Cloudflare Turnstile: site key in `site/js/config.js`, secret as `TURNSTILE_SECRET` in `.env`, hostname in `compose.yaml`. Until it is set up nobody can log in from outside; at home it works as usual.
- Publish it through a Cloudflare Tunnel rather than an open port. nginx believes `CF-Connecting-IP` only from the tunnel's address (`10.207.77.1`, the subnet fixed in `compose.yaml`).

## Upgrading, going back

Versions are pinned and never change by themselves: tag and digest of nginx in `compose.yaml`; `PB_VERSION` with both checksums in `pocketbase/Dockerfile` and the image name in `compose.yaml`. Alpine's security fixes come with a new build as well: change the day at the end of that image name, then `docker compose build --no-cache pocketbase` and `up -d`. Run `trip-backup` first, and `tools/ci/run.sh stack` in another folder. To be able to go back, save the old image with `docker save` before; when PocketBase changed its database, the backup has to go back with it.
