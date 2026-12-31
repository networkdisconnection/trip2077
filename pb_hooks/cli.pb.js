/// <reference path="../types/pocketbase-0.43.3.d.ts" />
// Console commands, run inside the container (they work on pb_data directly, no log-in):
//   docker compose exec pocketbase /pb/pocketbase trip-import /pb/seed/trip.json
//   docker compose exec pocketbase /pb/pocketbase trip-export
//   docker compose exec pocketbase /pb/pocketbase trip-backup
//   docker compose exec pocketbase /pb/pocketbase trip-routes [report|rebuild]

const root = $app.rootCmd;
if (!root) throw new Error('pb_hooks/cli.pb.js: no root command');

root.addCommand(new Command({
  use: 'trip-import',
  short: 'Import a trip.json into the trip record (the old data goes to trip_revisions)',
  run: (_cmd, args) => {
    const lib = /** @type {typeof import('./lib/trip.js')} */ (require(`${__hooks}/lib/trip.js`));
    const file = args[0];
    if (!file) throw new Error('usage: trip-import <path to trip.json>');
    const json = JSON.stringify(JSON.parse(toString($os.readFile(file))));
    const data = lib.parse(json); // the same checks as a save from the editor
    $app.runInTransaction((tx) => {
      /** @type {core.Record | null} */
      let rec;
      try { rec = tx.findRecordById('trip', lib.TRIP_ID); } catch { rec = null; }
      if (rec) {
        lib.keep(tx, rec, '匯入前');
      } else {
        rec = new Record(tx.findCollectionByNameOrId('trip'));
        rec.set('id', lib.TRIP_ID);
      }
      rec.set('data', json);
      tx.save(rec);
      lib.trim(tx);
    });
    const back = JSON.parse($app.findRecordById('trip', lib.TRIP_ID).getString('data'));
    const d = lib.diff(data, back, '', []);
    if (d.length) throw new Error(`stored data differs from ${file}:\n  ${d.join('\n  ')}`);
    console.log(`trip-import: ${file} -> trip/${lib.TRIP_ID}; read back and compared field by field: identical.`);
  },
}));

// The API gives visitors the public copy only, so npm run export reads the full trip from this
// file instead (pb_data is not in git and nginx never serves it).
root.addCommand(new Command({
  use: 'trip-export [path]',
  short: 'Write the full trip (as stored, with its version) for npm run export; default /pb/pb_data/trip-export.json',
  run: (_cmd, args) => {
    const lib = /** @type {typeof import('./lib/trip.js')} */ (require(`${__hooks}/lib/trip.js`));
    const file = args[0] || '/pb/pb_data/trip-export.json';
    const rec = $app.findRecordById('trip', lib.TRIP_ID);
    const text = `{"updated":${JSON.stringify(rec.getString('updated'))},"data":${rec.getString('data')}}\n`;
    $os.writeFile(file, text, /** @type {os.FileMode} */ (/** @type {unknown} */ (0o600))); // owner only: the full trip
    console.log(`trip-export: trip/${lib.TRIP_ID} (version ${rec.getString('updated')}) -> ${file}; now run npm run export`);
  },
}));

root.addCommand(new Command({
  use: 'trip-backup',
  short: 'Create a backup now (pb_data/backups; the daily ones are scheduled in the settings)',
  run: (cmd) => {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
    const name = `manual_${stamp}.zip`;
    $app.withContext(cmd.context()).createBackup(name);
    console.log(`trip-backup: created pb_data/backups/${name}`);
  },
}));

root.addCommand(new Command({
  use: 'trip-routes [report|rebuild]',
  short: 'Routes of the legs: report (each leg, handbook times 50% off; car legs only when computed longer) or rebuild (compute all again)',
  run: (_cmd, args) => {
    const lib = /** @type {typeof import('./lib/routes.js')} */ (require(`${__hooks}/lib/routes.js`));
    const what = args[0] || 'report';
    if (what === 'rebuild') {
      const n = lib.rebuild();
      console.log(`trip-routes: ${n} routes marked; the server computes them again in its next runs (every 5 minutes, at most 1 request per second), then run trip-routes report`);
      return;
    }
    if (what !== 'report') throw new Error('usage: trip-routes [report|rebuild]');
    /** @param {string} s @param {number} n */
    const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
    const rows = lib.report();
    const off = [];
    for (const r of rows) {
      let got = r.status;
      if (r.km !== null) {
        got = r.ride !== null
          ? `${r.n} 站${r.x ? `・轉 ${r.x}` : ''} ${r.ride} 分＋走路 ${r.walk} 分（${r.km} km）`
          : `${r.km} km 約 ${r.min} 分${r.approx ? '（近似）' : ''}`;
        if (r.straight) got += '・有一段走路是直線';
      }
      const hb = r.dur ? `手冊 ${r.dur}` : '手冊沒寫';
      // in parentheses: PocketBase's console.log drops a % at the very end of a line
      const diff = r.diff === null ? '' : `（差 ${r.diff > 0 ? '+' : ''}${r.diff}%）`;
      const line = `D${String(r.day).padStart(2, '0')} ${r.t || '--:--'} ${r.m}${r.st ? ` ${r.st}` : ''} ${cut(r.h, 22)} | ${cut(r.from, 26)} → ${cut(r.to, 26)} | ${got} | ${hb}${diff}`;
      console.log(line);
      // a car time leaves out traffic and the wait for the car: a longer handbook time is normal
      if (r.diff !== null && (r.car ? r.diff >= 50 : Math.abs(r.diff) >= 50)) off.push(line);
    }
    console.log(`\n手冊時間和計算差 50% 以上（開車類只列計算比手冊長的）：${off.length} 段${off.length ? `\n${off.join('\n')}` : ''}`);
  },
}));
