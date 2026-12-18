# ECGainz

ECG interpretation practice: read an ECG blind, enter your findings, choose the next step, and get scored against a tiered answer key. Cases come back on spaced repetition.

Open the app: https://elijahsintern-dotcom.github.io/ecgainz/

## Packs

The app comes with no cases. Cases come from **packs**: `.ecgpack` files you import on the Packs tab. A pack holds a set of cases from one source, with its answer keys, licence and attribution. Imported packs and your progress stay in that browser on that device; nothing is uploaded.

Pack files never go in this repo or on the Pages site (see `docs/adr/0001`). Keep them in a folder outside the git clone.

- Format: a zip holding `pack.json` plus `signals/*.json` or `images/*`. `pack.js` reads, writes and checks it.
- Building the PTB-XL starter pack from the v0.5 case data: `node tools/build-ptbxl-pack.js <old data.js> <output.ecgpack>`.

## Your own answer keys

On the **Keys** tab you can change any case's key (tiers, accepted answers, next-step answer, notes). Edits sit on top of the pack: a pack update never overwrites them, and if the pack changes a key you edited, the case is flagged for you to review. **Export…** on the Packs tab saves a pack with your edits, either as its next version or as a new pack based on it.

## Making your own pack

On the Packs tab, **Make a pack** starts a pack of your own. Open scans, photos or a PDF, drag a box round each ECG (and, if you like, round the answer page), type the key findings and an optional next-step question, and save the case. Your pack lives in that browser until you press **Save pack file**, which writes a `.ecgpack` you can keep or share. Changing a case after saving moves the pack on to its next version, so anyone with the old file gets it as an update. PDFs are opened with pdf.js, in the browser; nothing is uploaded.

## Backups

On the Packs tab, **Download backup** saves your history, settings and (optionally) your packs to one `.ecgbackup` file. **Restore from a backup** puts them back on another device or after clearing the browser. Keep backups private; `backup.js` reads and writes them.

## Words and decisions

- `CONTEXT.md`: the glossary (pack, case, override, reconcile, ...).
- `docs/adr/`: the decisions behind the design.

## Credits

Findings list adapted from Mason et al., AHA/ACCF/HRS ECG diagnostic statement list (J Am Coll Cardiol 2007;49:1128-35) with ECGainz extensions. Zip handling: fflate (MIT). PDF reading: pdf.js (Apache 2.0, vendor/). Typeface: Roboto, SIL Open Font License (ROBOTO-LICENSE.txt). Each pack carries its own sources and licence.
