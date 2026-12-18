# The app ships no packs: every pack arrives by import from a file

Some packs are copyrighted (e.g. a personal pack made from scans of an ECG textbook) and others, even public-domain or cardiologist-approved ones, carry institutional branding that should not be fully public. The app itself is meant to be universal and its code lives in a public repo. We decided that the app ships with **no** pack content and never fetches packs from anywhere: every pack, whatever its licence, reaches the app only by the user importing a file, and is stored in that browser on that device. The public repo and any hosted copy of the app contain code only. Pack files are kept in a folder outside the git working copy (e.g. a `packs/` folder next to the clone), not merely gitignored, so they cannot be committed by accident.

## Considered options

- **Import from file only (chosen):** zero hosting of content, no URL can leak a pack, matches how the earlier personal study build already worked, and suits the Anki-like goal of users freely importing and exporting packs.
- **Bundle public packs in the repo:** zero setup for learners, but anything bundled is public, including institutional names on approved packs.
- **Private hosted location behind a login:** convenient across devices, but puts copyrighted scans on a server and needs real auth (the old client-side PIN is not access control).

## Consequences

- A new user sees an empty app until they import a pack.
- Moving packs between devices means copying files by hand.
- When the pilot starts it will need its pack(s) delivered to learners somehow; that is a separate decision for the pilot branch.
- Future direction (not yet decided in detail): when the same user wants the app on phone and laptop, only progress, Overrides and settings sync through a server. Packs are still imported on each device, so pack content never sits on a server.
