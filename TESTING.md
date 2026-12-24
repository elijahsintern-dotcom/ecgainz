# Testing ECGainz

The app has no build step. These checks run on a computer or on GitHub only.

## What runs

- **Data checks** (`tests/data.test.js`, plain Node, about 1 second): the core findings list is sound; every finding and alias matches back to itself, no alias is shared, typos can't flip left/right or I/II, the ways doctors really type findings are accepted, findings typed as absent ("no ST elevation") never count, swapping a paired word never keeps the credit, and vague terms say what's missing; no pack file or case data sits in the repo; pack files write and read back (signal and image cases); non-pack files and broken packs are refused with a reason (unknown findings, full and half credit overlapping, bad next-step answers, unsafe right answers, approved keys with no approver, missing media); a pack can add findings but not redefine core ones; importing tells add, update (new, changed, retired cases, critical findings changed), same version and older version apart.
- **Backups** (same file): history, packs, replaced pictures and personal notes round-trip, a backup without packs lists the packs it needs, and other files are refused.
- **Results** (same file): Review's topic, pack and improvement numbers against hand-worked cases, no trend from too few tries, attempts paired with their history, and a CSV whose pack text can't run as a formula or turn into a date.
- **Choosing what to practise** (same file): the schedule moves on only for cases that are due, however often one is repeated; due, then new, then longest-unseen cases are picked; what counts as failed; and which topics a case belongs to.
- **Browser tests** (`tests/app.spec.js`, Playwright) in Chrome, Firefox, Safari's engine (WebKit), an iPhone-sized WebKit and an Android-sized Chrome: no sign-in and an empty app asking for a pack; importing, refusing junk, repeats and older versions, updating a pack, forks as separate packs, packs surviving a reload, switching packs off and removing one while history stays; random workouts across two packs that pick unsafe options, with Review by pack; the one-normal-or-borderline rule; switched-off packs staying out of workouts; draft key status shown; full-screen ECG on phones; a workout left half-way showing in Review; a backup restoring history, settings and packs on an emptied browser, asking before replacing existing history, and naming the pack files still needed when packs weren't included; editing a key (refusing a broken one, scoring with it, going back to the pack's key, surviving a reload); a pack update that changes an edited key flagging it for review, with keep-mine and take-the-pack's; exporting with edits as a new version (this device moves to it) or as a separate fork; making a pack from a made-up picture and PDF (drawing boxes for the ECG and answer page, refusing a case with no key, a next-step question), saving the pack file and reading it back, and editing or deleting a case moving the pack to its next version; editing a whole case (title, stem, rewording and adding next-step questions with unsafe options) in workouts and exports; replacing a scan case's ECG and answer page and its answer text, then going back to the pack's; personal notes kept on reload, shown in Review and left out of exports; clearing progress, packs or everything; text typed but not yet added counting when findings are committed; a workout surviving case edits, imports and pack switches; a pack of only normal ECGs giving a workout; warnings before unsaved case changes are dropped; restoring a newer backup of a pack still being made; the results export (new attempts, older ones worked out from an unchanged pack, and ones whose pack is gone); Review stats for all packs or one; choosing a topic, weak areas or failed cases (small, empty and switched-off sets included); early attempts keeping their date; and stopping a workout and carrying it on.

All tests use made-up packs from `tests/fixture.js` (signals drawn from a formula) and made-up scans from `tests/scans.js`, so no real pack is needed. They run on GitHub on every push (the Actions tab).

## Run them yourself

```
npm install
npx playwright install
npm run test:all
```
