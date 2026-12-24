# ECGainz

ECG interpretation practice: read an ECG blind, enter your findings, choose the next step, and get scored against a tiered answer key. Cases come back on spaced repetition.

Open the app: https://elijahsintern-dotcom.github.io/ecgainz/

## Packs

The app comes with no cases. Cases come from **packs**: `.ecgpack` files you import on the Packs tab. A pack holds a set of cases from one source, with its answer keys, licence and attribution. Imported packs and your progress stay in that browser on that device; nothing is uploaded.

Pack files never go in this repo or on the Pages site (see `docs/adr/0001`). Keep them in a folder outside the git clone.

- Format: a zip holding `pack.json` plus `signals/*.json` or `images/*`. `pack.js` reads, writes and checks it.
- Building the PTB-XL starter pack from the v0.5 case data: `node tools/build-ptbxl-pack.js <old data.js> <output.ecgpack>`.

## Editing cases

On the **Cases** tab you can change any part of a case: title, stem, kind, findings (tiers and accepted answers), next-step questions (add, remove, reword), teaching notes, the source's answer text, and, for scan cases, the ECG picture and answer page (cropped from a picture or PDF). Edits sit on top of the pack: a pack update never overwrites them, and if the pack changes a case you edited, it is flagged for you to review. **Export…** on the Packs tab saves a pack with your edits, either as its next version or as a new pack based on it.

## Making your own pack

On the Packs tab, **Make a pack** starts a pack of your own. Open scans, photos or a PDF, drag a box round each ECG (and, if you like, round the answer page), type the key findings and an optional next-step question, and save the case. Your pack lives in that browser until you press **Save pack file**, which writes a `.ecgpack` you can keep or share. Changing a case after saving moves the pack on to its next version, so anyone with the old file gets it as an update. PDFs are opened with pdf.js, in the browser; nothing is uploaded.

## Calipers

**Calipers**, under each ECG, measures an interval (with its rate) or a height. ECGs drawn from signals are already to scale. For a scan, `grid.js` looks for one large square and the app asks you to confirm or correct it before measuring. The scale is kept with your settings for that picture, goes into backups, and is not put in packs you export.

## Personal notes

After answering a case you can write your own notes on it. They come back each time you see that case and in Review, go into your backups, and never go into a pack you export.

## Choosing what to practise

Below today's workout you can start one on your weak areas (the topics Review names), on failed cases (a critical miss last time), or on one topic. A topic includes every case scored on it, not only cases mainly about it. Practising a case before it's due never changes its date, whatever the result, in any workout. A workout you stop, or lose to a reload, can be carried on the same day. The rules are in `practice.js`.

## Review and results

Review compares your latest tries (up to 10) with the same number before them, for all cases, for cases you were seeing for the first time, by topic (weakest first) and by pack. It gives no score under 5 tries and no comparison under 10, and says "improving" or "slipping" only when the change is clearly bigger than the scatter in your scores.

**Export results** on the Review tab saves a CSV with one row per case attempt: date, score, missed findings, next-step choice and more. It holds case titles and next-step wording from your packs, never your personal notes. Attempts made before this feature are filled in only when the case is unchanged; otherwise the cells say "Not recorded". The numbers and the file come from `results.js`.

## Clearing data

At the bottom of the Packs tab you can clear your progress only, your packs only (history and edits stay for when you import them again), or everything. Each asks first and offers a backup.

## Backups

On the Packs tab, **Download backup** saves your history, settings and (optionally) your packs to one `.ecgbackup` file. **Restore from a backup** puts them back on another device or after clearing the browser. Keep backups private; `backup.js` reads and writes them.

## Offline use

After one visit online the app opens and runs without internet, and it can be installed (How it works, **Use it offline**). `sw.js` keeps one complete copy of the app's own files; `offline.js` brings in new versions and fills that card. Packs and progress are not part of the copy and are never touched by it.

- **After changing, adding or removing any app file, run `npm run offline`** and commit `sw.js`. It rewrites the list of files and their hashes. A test fails until you do. If `sw.js` conflicts in a merge, take either side and run it again.
- **If the list is wrong on the live site**, nobody gets a broken mix: devices refuse the new version and stay on their old one until the list is right.
- **New versions**: opening the app online brings the new version in by itself. If you have already started using the page, it offers **Update now** instead, but not during a workout, while editing cases, or while another ECGainz tab is open.
- **To switch offline use off**, set `OFF` to `true` in `sw.js` and publish. Each device drops its copy the next time it opens the app online. **Never delete `sw.js`, and don't undo offline use with a plain revert**: devices that already have it would stay on their old version.
- On localhost it is off, so your edits always show.
- On iPhone, iPad and Safari on a Mac, the installed app keeps its own packs and progress, apart from Safari. Move them with a backup.

## Words and decisions

- `CONTEXT.md`: the glossary (pack, case, override, reconcile, ...).
- `docs/adr/`: the decisions behind the design.

## Credits

Findings list adapted from Mason et al., AHA/ACCF/HRS ECG diagnostic statement list (J Am Coll Cardiol 2007;49:1128-35) with ECGainz extensions. Zip handling: fflate (MIT). PDF reading: pdf.js (Apache 2.0, vendor/). Typeface: Roboto, SIL Open Font License (ROBOTO-LICENSE.txt). Each pack carries its own sources and licence.
