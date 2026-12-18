// ECGainz backups (.ecgbackup): a full copy of one device, for moving to another of your own devices.
// A backup is a zip holding:
//   backup.json            learner history, settings and (later) overrides, plus a list of the packs in use
//   packs/<pack id>.ecgpack each pack, if the user chose to include them
//   media/<n>.<ext>         pictures you put in place of a pack's own (listed in backup.json "media")
// See CONTEXT.md ("Backup"). A backup is not for sharing: it holds your history, and any private packs you include.
// Runs in the browser (window.ECGBackup) and in Node (require).
(function (root) {
  const KIND = "ecgainz-backup", VERSION = 1;
  const enc = s => new TextEncoder().encode(s), dec = b => new TextDecoder().decode(b);

  // state: the learner state object. packs: { id: pack } as read() returns them. withPacks: include pack files.
  // media: your replacement pictures, [{ key, bytes, mime }] (optional).
  function make(state, packs, withPacks, fflate, P, appVersion, media) {
    const list = Object.values(packs).map(p => ({ id: p.id, version: p.version, title: p.title, cases: p.cases.length, included: !!withPacks }));
    const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }, mlist = (media || []).map((m, i) => ({ key: m.key, mime: m.mime, file: `media/${i}.${ext[m.mime] || "jpg"}` }));
    const files = { "backup.json": enc(JSON.stringify({ kind: KIND, version: VERSION, app: appVersion || null, made: new Date().toISOString(), packs: list, media: mlist, state })) };
    (media || []).forEach((m, i) => { files[mlist[i].file] = [m.bytes, { level: 0 }]; });
    if (withPacks) for (const p of Object.values(packs)) files[`packs/${p.id}.ecgpack`] = [P.write(p, fflate), { level: 0 }];
    return fflate.zipSync(files, { level: 6 });
  }

  // Returns { ok: true, state, packs (list from backup.json), included: [pack, ...], media: [picture, ...], errors: [per-pack problems] } or { ok: false, errors }.
  function read(bytes, fflate, P, coreFindings) {
    let files;
    try { files = fflate.unzipSync(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)); }
    catch (e) { return { ok: false, errors: ["This isn't an ECGainz backup file (it couldn't be opened)."] }; }
    if (!files["backup.json"]) return { ok: false, errors: ["This isn't an ECGainz backup file (there's no backup.json inside)."] };
    let b; try { b = JSON.parse(dec(files["backup.json"])); } catch (e) { return { ok: false, errors: ["backup.json inside this file isn't valid JSON."] }; }
    if (!b || b.kind !== KIND) return { ok: false, errors: ["This isn't an ECGainz backup file."] };
    if (b.version !== VERSION) return { ok: false, errors: [`This backup is format version ${b.version}; this app reads version ${VERSION}.`] };
    const s = b.state;
    if (!s || typeof s !== "object" || typeof s.cards !== "object" || !Array.isArray(s.sessions)) return { ok: false, errors: ["The history in this backup is missing or damaged."] };
    const included = [], errors = [];
    for (const name of Object.keys(files).filter(n => /^packs\/[^/]+\.ecgpack$/.test(n))) {
      const r = P.read(files[name], fflate, coreFindings);
      if (r.ok) included.push(r.pack); else errors.push(`${name.slice(6)}: ${r.errors[0]}`);
    }
    const media = [];
    for (const m of Array.isArray(b.media) ? b.media : []) {
      if (m && typeof m.key === "string" && files[m.file]) media.push({ key: m.key, mime: m.mime, bytes: files[m.file] });
      else errors.push(`a replaced picture (${m && m.key}) is missing from the backup.`);
    }
    return { ok: true, state: s, packs: Array.isArray(b.packs) ? b.packs : [], made: b.made, included, media, errors };
  }

  const api = { KIND, VERSION, make, read };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.ECGBackup = api;
})(this);
