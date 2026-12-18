# A pack travels as one file

Image packs carry many scans, so a pack could be a folder of files or one large JSON file with images embedded. We decided a pack version is a single file (a zip archive holding the case data and images, e.g. `PTB-XL starter pack v1.ecgpack`), like Anki's `.apkg`. One file is easy to email, store, back up and import, and keeps the case data and its images from drifting apart.

## Consequences

- The app needs to read and write zip archives in the browser.
- Packs made before this format (JSON files plus a folder of scans) are converted once, offline, into pack files.
