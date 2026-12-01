// Run with: node tests/last-visit-note.js
// Covers the tappable Last visit area on contact cards: the full-note dialog
// shows the complete latest note, Add Visit reuses the existing quick-visit
// workflow, Close simply dismisses the overlay, and contacts without visits
// keep a static, non-interactive Last visit line.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8").replace(/\r\n?/g, "\n");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const en = JSON.parse(fs.readFileSync(path.join(root, "locales", "en.json"), "utf8"));
const es = JSON.parse(fs.readFileSync(path.join(root, "locales", "es.json"), "utf8"));

// --- Card markup: one large tap target only when a visit exists ---
assert(
  app.includes(
    'class="card-last-visit" data-contact-action="last-visit"',
  ),
  "the Last visit area is a dedicated button on the contact card",
);
assert(
  app.includes("const lastVisitSectionHtml = lastNote\n"),
  "the tappable area exists only when the contact has a visit note",
);
assert(
  app.includes("${lastVisitInfoHtml}${lastNoteHtml}</button>"),
  "the tap target includes both the visit summary and the note preview",
);
assert(
  app.includes("` : `<br>${lastVisitInfoHtml}`;".slice(2, -1)) ||
    app.includes(": `<br>${lastVisitInfoHtml}`;"),
  "contacts without visits keep the static non-interactive line",
);
assert(
  app.includes('button.dataset.contactAction === "last-visit"') &&
    app.includes("window.showLastVisitNote(id);"),
  "tapping the Last visit area opens the full-note view",
);
// The pencil and quick Add Visit card controls stay wired as before.
assert(
  app.includes('button.dataset.contactAction === "edit"') &&
    app.includes("window.editContact(id);") &&
    app.includes('button.dataset.contactAction === "quick-visit"'),
  "pencil editing and the card Add Visit button remain untouched",
);
console.log("PASS contact card renders a dedicated tappable Last visit area");

// --- Dialog markup ---
assert(html.includes('<dialog id="last-visit-dialog"'), "full-note dialog exists");
for (const [id, key] of [
  ["last-visit-add-visit", "contacts.addVisit"],
  ["last-visit-close", "common.close"],
]) {
  assert(
    new RegExp(`<button type="button" id="${id}" data-i18n="${key}"`).test(html),
    `${id} button exists with ${key} label`,
  );
}
assert(html.includes('id="last-visit-note-text"'), "dialog has a note text area");
console.log("PASS full-note dialog provides obvious Add Visit and Close controls");

// --- Locale keys ---
for (const [catalog, name] of [[en, "en"], [es, "es"]]) {
  for (const key of ["contacts.viewLastVisit", "visits.fullNoteTitle", "visits.noNoteText"]) {
    assert(typeof catalog[key] === "string" && catalog[key].length > 0, `${name} has ${key}`);
  }
  assert(catalog["contacts.viewLastVisit"].includes("{name}"), `${name} label names the contact`);
}
console.log("PASS English and Spanish catalogs cover the new Last visit strings");

// --- Behavior of showLastVisitNote and the dialog controls ---
const start = app.indexOf('const lastVisitDialog = document.getElementById("last-visit-dialog");');
const end = app.indexOf("// Inline Visit Log Editor Functions", start);
assert(start >= 0 && end > start, "last-visit dialog logic is present");
const snippet = app.slice(start, end);

const makeText = () => {
  const element = { textContent: "", classes: new Set() };
  element.classList = {
    toggle: (name, force) => {
      if (force) element.classes.add(name);
      else element.classes.delete(name);
    },
  };
  return element;
};
const makeButton = () => {
  const element = { handlers: [] };
  element.addEventListener = (type, handler) => {
    if (type === "click") element.handlers.push(handler);
  };
  element.click = () => element.handlers.forEach((handler) => handler());
  return element;
};
const dialog = {
  dataset: {},
  open: false,
  showModal() { this.open = true; },
  close() { this.open = false; },
};
const elements = {
  "last-visit-dialog": dialog,
  "last-visit-contact-name": makeText(),
  "last-visit-meta": makeText(),
  "last-visit-note-text": makeText(),
  "last-visit-add-visit": makeButton(),
  "last-visit-close": makeButton(),
};
const longNote = "A very detailed visit note. ".repeat(40).trim();
assert(longNote.length > 140, "test note is longer than the card preview limit");
const context = {
  document: { getElementById: (id) => elements[id] },
  window: {},
  appText: (key, fallback) => fallback,
  contacts: [
    {
      id: "c1",
      firstName: "Ana",
      lastName: "García",
      notesHistory: [
        { id: "n1", text: "Older note", rawDate: "2026-01-05T10:00:00.000Z" },
        { id: "n2", text: longNote, rawDate: "2026-11-20T10:00:00.000Z" },
      ],
    },
    { id: "c2", firstName: "Ben", lastName: "Stone" },
    {
      id: "c3",
      firstName: "Caro",
      lastName: "Lopez",
      notesHistory: [{ id: "n3", text: "   ", rawDate: "2026-10-01T10:00:00.000Z" }],
    },
  ],
};
vm.runInNewContext(snippet, context);

// 1. The correct contact's complete note is shown, untruncated.
context.window.showLastVisitNote("c1");
assert.strictEqual(dialog.open, true, "dialog opens");
assert.strictEqual(elements["last-visit-contact-name"].textContent, "Ana García");
assert.strictEqual(
  elements["last-visit-note-text"].textContent,
  longNote,
  "the entire latest note is displayed without truncation",
);
assert(
  elements["last-visit-meta"].textContent.includes("2 visit notes"),
  "visit summary accompanies the note",
);
assert.strictEqual(dialog.dataset.contactId, "c1");

// 2. Add Visit closes the overlay and enters the existing quick-visit workflow.
const quickVisits = [];
context.window.addQuickVisit = (id) => quickVisits.push(id);
elements["last-visit-add-visit"].click();
assert.strictEqual(dialog.open, false, "dialog closes before Add Visit");
assert.deepStrictEqual(quickVisits, ["c1"], "Add Visit targets the same contact");

// 3. Close simply dismisses the dialog (the Contacts list behind it never moved).
context.window.showLastVisitNote("c1");
assert.strictEqual(dialog.open, true);
elements["last-visit-close"].click();
assert.strictEqual(dialog.open, false, "Close dismisses the dialog");
assert.deepStrictEqual(quickVisits, ["c1"], "Close does not start a visit");

// 4. Contacts without visits never open a broken view.
context.window.showLastVisitNote("c2");
assert.strictEqual(dialog.open, false, "no dialog for contacts without visits");
context.window.showLastVisitNote("missing");
assert.strictEqual(dialog.open, false, "unknown contacts are ignored");

// 5. A visit without note text shows a clear message instead of an empty box.
context.window.showLastVisitNote("c3");
assert.strictEqual(dialog.open, true);
assert.strictEqual(
  elements["last-visit-note-text"].textContent,
  "No note was recorded for this visit.",
);
assert(
  elements["last-visit-note-text"].classes.has("last-visit-note-empty"),
  "empty-note styling is applied",
);
dialog.close();
console.log("PASS full-note view shows the complete note and reuses Add Visit for the same contact");

console.log("All last-visit note checks passed.");
