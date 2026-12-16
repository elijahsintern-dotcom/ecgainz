# Testing ECGainz

The app itself has no build step. These checks only run on a computer or on GitHub; learners never see them.

## What runs

- **Data and matcher checks** (`tests/data.test.js`, plain Node, about 1 second): every case has a full 12-lead and rhythm strip, every key finding exists, half and full credit don't overlap, next-step answers and unsafe options are valid, every finding and alias matches back to itself, no alias is shared, typos can't flip left/right or I/II, the built-in SHA-256 for PINs is correct, and the code list is P01-P10, E01-E05 and ADMIN.
- **Browser tests** (`tests/app.spec.js`, Playwright) in Chrome, Firefox, Safari's engine (WebKit), an iPhone-sized WebKit and an Android-sized Chrome: sign-in rejection, tabs per role, editor flags and export, random workouts that deliberately pick unsafe options, Review history, progress surviving a reload, results export, the admin Results tab and CSV, the one-normal-or-borderline rule, full-screen ECG on phones, a workout left half-way showing in Review and the export, and restoring a learner's progress or an editor's flags from an exported file.

They run on GitHub automatically on every push (the Actions tab). No real PINs are used: the browser tests set the signed-in code directly.

## Run them yourself

```
npm install
npx playwright install
npm run test:all
```

## When the approved keys are locked in

The test "every key is still marked as a draft" will fail on purpose. Change it to expect "Approved" at that point.
