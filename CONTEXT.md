# ECGainz

ECGainz is an ECG interpretation practice app. Learners read ECGs blind, name the findings, choose a next step, and get scored against an answer key. Cases come back on spaced repetition.

## Language

### Content

**Pack**:
A named, versioned bundle of **Cases** from one source, carrying that source's licence and attribution.
_Avoid_: deck, set, library, dataset

**Import**:
Loading a **Pack** from a file into the app on one device. Every Pack, whatever its licence, reaches the app only by Import; the app ships with no Packs.

**Export**:
Saving a **Pack** to a file to share it: a new **Pack version** with the user's **Overrides** merged in, authored by that user. Never includes progress.

**Backup**:
A full copy of everything on one device (all **Packs**, **Overrides**, **Personal notes** and **Learner history**), for moving between the user's own devices. Not for sharing.

**Authoring**:
Making a **Pack** inside the app: create it, add **Image** cases from scans or PDFs, write **Answer keys**, then **Export**.

**Pack version**:
One published state of a **Pack**. A Pack version never changes once published; a new Import of the same Pack (same identity) with a later version is an update. An update that changes a **Case's** key keeps its schedule, but makes it due if the critical **Findings** changed.

**Pack file**:
The single file a **Pack version** travels as, holding its **Cases** and their **Media**.

**Case ID**:
A **Case's** permanent identity within its **Pack**. It stays the same across **Pack versions**, so an update can tell an existing Case that changed from a new Case.

**Fork**:
A new **Pack** made from another (e.g. someone's export of a Pack with their **Overrides**). It has its own identity and records which Pack it is based on. Importing a Fork never updates the original.

**Retired case**:
A **Case** dropped by a newer **Pack version**. It no longer appears in **Workouts**, but its **Learner history** is kept.

**Override**:
A user's own edit to any part of a **Case** (title, stem, kind, **Media**, answer page, **Answer key**, next-step questions, teaching notes, source answer text), kept separately on top of the **Pack version**.
_Avoid_: personal key, local edit

**Reconcile**:
What the user does when an update changes a **Case** they have an **Override** on: compare and choose what to keep. The app flags these; it never resolves them silently.

**Case**:
One ECG to interpret: its **Media**, a clinical stem, and an **Answer key**. A Case belongs to exactly one **Pack**.
_Avoid_: card, rep, question, item

**Media**:
How a **Case's** ECG is shown. Either a **Signal** (waveform data drawn by the app, e.g. PTB-XL) or an **Image** (a scan or photo, e.g. a book page). Both are first-class.

**Scale**:
How big one large square (5 mm) is in an **Image** case's picture, with its paper speed and gain. The app may suggest it, but only the user confirms it. It belongs to that exact picture and is kept like a setting: in a **Backup**, never in an **Export**.
_Avoid_: calibration

**Answer key**:
The accepted interpretation of a **Case**: its **Findings** with a **Tier** each, an optional next-step question, and a teaching point.
_Avoid_: key, solution, answer (when meaning the whole key)

**Key status**:
Whether an **Answer key** is a **Draft** or **Approved**, with who drafted it, who approved it and when. Recorded per **Case**, not per **Pack**.

**Finding**:
One named ECG observation a learner can type (e.g. "atrial fibrillation", "RBBB").

**Core findings list**:
The single shared vocabulary of **Findings** (Mason 2007 AHA statements plus ECGainz additions) used by every **Pack**.

**Pack finding**:
A **Finding** a **Pack** adds on top of the **Core findings list**. It may add new findings but never redefine core ones.

**Tier**:
How much a **Finding** matters in a **Case**: critical, important or minor. Missing a critical finding fails the **Case**.

### Use

**Pilot**:
A planned trial with learners P01-P10, which has not started (as of 2026-12-18). It will be a fixed variant of the app with Import turned off so results are comparable. Out of scope until it starts.

**Workout**:
A session of a few **Cases** chosen from whichever imported **Packs** the user has switched on.
_Avoid_: rep, quiz

**Chosen workout**:
A **Workout** the user points at one topic, at weak areas or at failed cases, instead of letting the app pick. The **Case mix** does not apply. "Weak" means what Review means by it (5 or more tries, under 80%); "failed" means the latest attempt was a critical miss.
_Avoid_: drill, custom session

**Early attempt**:
An attempt on a **Case** before it is due. It counts in **Learner history** but never changes the schedule, whatever the result.

**Personal note**:
A user's private note on one **Case**, written after answering and shown each time the Case comes back. Part of a **Backup**; never part of an **Export**.
_Avoid_: comment, annotation

**Learner history**:
One record of every attempt across all **Packs**, which drives spaced repetition and Review (broken down by **Pack** and by topic).

**Results file**:
A spreadsheet file (CSV) with one row per attempt, saved from Review for the user to analyse or hand in. Never includes **Personal notes**.
_Avoid_: export (that means a **Pack**), report

**Scoring rules**:
Fixed and the same for every **Pack** (e.g. a missed critical **Finding** fails the **Case**), so results mean the same thing everywhere.

**Case mix**:
The user's own preference for how often normal or borderline **Cases** appear in a **Workout**.

## Relationships

- A **Pack** contains one or more **Cases**; a **Case** belongs to exactly one **Pack**
- A **Case** has one **Media** and one **Answer key**
- An **Answer key** lists **Findings**, each with a **Tier**, drawn from the **Core findings list** or that **Pack's** own **Pack findings**
- A **Pack** has many **Pack versions**; a **Case ID** is stable across them
- An **Override** belongs to one **Case ID** and survives updates; a conflicting update needs **Reconcile**

## Example dialogue

> **Dev:** "Version 3 of the textbook **Pack** changes ECG 7 and adds ECG 51-60. You've an **Override** on ECG 7."
> **Domain expert:** "So the app adds 51-60, and asks me to **Reconcile** ECG 7 because the **Case ID** matches but its key changed."

## Flagged ambiguities

- "Public pack" vs "private pack" was dropped: even a public-domain or cardiologist-approved institutional pack is not hosted publicly (it may carry institutional branding). All Packs arrive by **Import**.
- "Card" = **Case**. One ECG is one Case with one schedule; say Case.
- No sign-in or roles in the universal app: each user owns their own device, as in Anki. Roles (learner/editor/admin) belong to the **Pilot**.
