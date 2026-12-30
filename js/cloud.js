// The notes the app has backed up to the signed-in person's Drive, to read (cloud.html).
//
// The app keeps one JSON file for every note and notebook in its hidden area, with their versions in the files'
// properties (u: when it last changed, d: deleted), and the pictures and videos in a folder one can see. This page
// reads them by the app's own rules: of two files of the same name the later one counts, deleted ones don't.
(function () {
  const { $, h, momentText, startPage, tell, openMedia } = window.cloudView;
  const drive = window.openDrive({ clientId: window.AKN_CONFIG.googleClientId, storageKey: "akn_cloud" });
  const media = openMedia(drive);

  const NOTE = "akn_note_", BOOK = "akn_notebook_", PROFILE = "akn_profile.json";
  // The notebook every phone starts with. The cloud only has it once its name was changed.
  const FIRST_BOOK = { id: "default", name: "我的記事本", starred: false, createdAt: 0 };
  const PER_PAGE = 100;

  let turn = 0; // Counts up whenever everything read is forgotten: what arrives for an earlier turn is dropped.
  let books, gone, defaultBook, notes, unreadable, noteFiles, last, reading, readingBooks;
  let limit = PER_PAGE;
  let drawn; // What the right side shows: the note itself, so it is only drawn again when that changes.

  function clear() {
    turn++;
    for (const q of [reading, readingBooks]) if (q) q.stop();
    media.forget();
    books = new Map();
    gone = new Set();
    defaultBook = null;
    notes = new Map();
    unreadable = 0;
    noteFiles = null;
    reading = readingBooks = null;
    limit = PER_PAGE;
    drawn = undefined;
    $("query").value = "";
    $("book").replaceChildren();
    $("book").dataset.now = "";
    $("rows").replaceChildren();
    $("entry").replaceChildren();
    $("panes").classList.remove("empty");
  }

  // ── Reading ────────────────────────────────────────────────

  async function load() {
    clear();
    const mine = turn;
    tell({});
    let files;
    try {
      files = window.newestFiles(await drive.hidden("akn_"));
    } catch (e) {
      if (mine === turn && e.why !== "expired") tell({ problem: e.message, retry: load });
      return;
    }
    if (mine !== turn) return;
    const named = (prefix) => [...files.values()].filter((f) => f.name.startsWith(prefix) && f.name.endsWith(".json"));
    const at = (f) => Number(f.props.u) || 0;
    noteFiles = named(NOTE).filter((f) => f.props.d !== "1").sort((a, b) => at(b) - at(a));
    last = noteFiles.length ? at(noteFiles[0]) : 0;
    if (!noteFiles.length) return nothing();
    readingBooks = drive.readAll([...named(BOOK), ...(files.has(PROFILE) ? [files.get(PROFILE)] : [])], takeBook, soon);
    const open = fileOf(opened());
    reading = drive.readAll(open ? [open, ...noteFiles.filter((f) => f !== open)] : noteFiles, takeNote, soon);
    draw();
  }

  function nothing() {
    $("panes").classList.add("empty");
    $("found").replaceChildren(
      "這個帳號的雲端硬碟裡沒有筆記的備份。在手機 App 的設定打開「筆記與雲端同步」，就會開始備份。備份在別的 Google 帳號時，請登出後換那個帳號登入。");
  }

  const isText = (v) => typeof v === "string";
  const isId = (v) => isText(v) && /^[A-Za-z0-9_-]{1,64}$/.test(v);

  function takeBook(file, m) {
    if (!m || m.v !== 1) return;
    if (file.name === PROFILE) { if (isText(m.default_notebook)) defaultBook = m.default_notebook; return; }
    if (!isText(m.id) || !isText(m.name)) return;
    if (m.deleted) gone.add(m.id);
    else books.set(m.id, { id: m.id, name: m.name, starred: m.starred === true, createdAt: Number(m.created_at) || 0 });
  }

  function takeNote(file, m) {
    if (!m || m.v !== 1 || !isText(m.id) || !isText(m.title) || !isText(m.body) || !isText(m.notebook)) { unreadable++; return; }
    if (m.deleted) return;
    let ops = [];
    try { ops = JSON.parse(m.body); } catch (e) { /* opens empty, as in the app */ }
    const plain = window.deltaText(ops);
    const has = (kind) => Array.isArray(ops) && ops.some((op) => op && op.insert && typeof op.insert === "object" && kind in op.insert);
    const lines = plain.split("\n").map((l) => l.trim()).filter(Boolean);
    const kinds = [["note_image", "圖片"], ["note_animation", "GIF"], ["note_video", "影片"]].filter(([kind]) => has(kind)).map(([, name]) => name);
    notes.set(m.id, {
      id: m.id, title: m.title, ops, notebook: m.notebook, starred: m.starred === true,
      tags: Array.isArray(m.tags) ? m.tags.filter(isText) : [],
      createdAt: m.created_at, updatedAt: Number(m.updated_at) || 0,
      remindAt: typeof m.remind_at === "number" ? m.remind_at : null,
      trashed: typeof m.trashed_at === "number",
      heading: m.title || lines[0] || (kinds.length ? `（${kinds[0]}）` : "（沒有文字）"),
      preview: lines.slice(m.title ? 0 : 1).join(" ").slice(0, 120),
      marks: [...(typeof m.remind_at === "number" ? ["提醒"] : []), ...kinds],
      search: `${m.title}\n${plain}`.toLowerCase(),
    });
  }

  function resume() {
    if (!noteFiles) return load();
    for (const q of [readingBooks, reading]) if (q) q.go();
    media.resume();
    draw();
  }

  // ── The list ───────────────────────────────────────────────

  // The notebooks as the app shows them: the first one is there unless the cloud says it was deleted.
  function shelf() {
    const all = new Map(books);
    if (!all.has(FIRST_BOOK.id) && !gone.has(FIRST_BOOK.id)) all.set(FIRST_BOOK.id, FIRST_BOOK);
    return all;
  }
  // Notes of a notebook that was deleted are in the default one.
  function bookOf(note, all) {
    const oldest = [...all.values()].sort((a, b) => a.createdAt - b.createdAt)[0];
    return all.get(note.notebook) || all.get(defaultBook) || all.get(FIRST_BOOK.id) || oldest || FIRST_BOOK;
  }

  function drawBooks(all) {
    const select = $("book"), chosen = select.value || "all";
    const names = [...all.values()].sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
    const options = [["all", "全部筆記"], ["star", "有星號的"], ...names.map((b) => ["book:" + b.id, (b.starred ? "★ " : "") + b.name]), ["trash", "垃圾桶"]];
    const now = JSON.stringify(options);
    if (select.dataset.now === now) return;
    select.dataset.now = now;
    select.replaceChildren(...options.map(([value, name]) => h("option", { value }, name)));
    select.value = options.some(([value]) => value === chosen) ? chosen : "all";
  }

  function drawRows(all) {
    const which = $("book").value, words = $("query").value.trim().toLowerCase();
    const found = [...notes.values()].filter((n) => (which === "trash") === n.trashed
      && (which !== "star" || n.starred)
      && (!which.startsWith("book:") || bookOf(n, all).id === which.slice(5))
      && (!words || n.search.includes(words))).sort((a, b) => b.updatedAt - a.updatedAt);
    const open = opened();
    // Drawn again while files arrive: the keyboard stays where it is.
    const at = $("rows").contains(document.activeElement) && document.activeElement.getAttribute("href");
    $("count").textContent = found.length || !reading.busy ? `${found.length} 則筆記` : "";
    $("rows").replaceChildren(...found.slice(0, limit).map((n) => h("li", null,
      h("a", { class: "item", href: "#note/" + n.id, "aria-current": n.id === open ? "true" : null },
        h("span", { class: "item-head" }, n.heading, n.starred && h("span", { class: "star", "aria-label": "星號" }, " ★")),
        n.preview && h("span", { class: "item-text" }, n.preview),
        h("span", { class: "item-foot" }, `${momentText(n.updatedAt)}　${bookOf(n, all).name}`, n.marks.map((m) => h("span", { class: "mark" }, m)))))));
    if (at) for (const a of $("rows").querySelectorAll("a")) if (a.getAttribute("href") === at) a.focus({ preventScroll: true });
    $("more").hidden = found.length <= limit;
  }

  // ── One note ───────────────────────────────────────────────

  const fileOf = (id) => id && noteFiles.find((f) => f.name === `${NOTE}${id}.json`);
  const opened = () => (/^#note\/([A-Za-z0-9_-]{1,64})$/.exec(location.hash) || [])[1] || null;

  const TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", gif: "image/gif" };
  // What an embedded thing says about itself: JSON in a string.
  function describe(data, ...ids) {
    let m;
    try { m = JSON.parse(data); } catch (e) { return null; }
    return m && ids.every((k) => isId(m[k])) && m.w > 0 && m.h > 0 ? m : null;
  }
  const EMBEDS = {
    note_image(data) {
      const m = describe(data, "id"), o = m && m.original;
      if (!m || (o && !(isId(o.id) && TYPES[o.ext]))) return null;
      return media.picture({ name: `${m.id}.jpg`, width: m.w, height: m.h, better: o && { name: `${o.id}.${o.ext}`, type: TYPES[o.ext] } });
    },
    note_animation(data) {
      const m = describe(data, "id", "cover");
      return m && TYPES[m.ext] ? media.gif({ name: `${m.id}.${m.ext}`, type: TYPES[m.ext], cover: `${m.cover}.jpg`, width: m.w, height: m.h, bytes: Number(m.bytes) || 0 }) : null;
    },
    note_video(data) {
      const m = describe(data, "id", "cover");
      return m && media.video({ name: `${m.id}.mp4`, cover: `${m.cover}.jpg`, width: m.w, height: m.h, ms: Number(m.ms) || 0 });
    },
    note_divider: () => h("hr"),
  };

  const place = h("span"); // The open note's notebook: its name may arrive after the note.

  function drawNote(all) {
    const id = opened(), note = id && notes.get(id);
    $("panes").classList.toggle("open", !!id);
    if (note) place.textContent = bookOf(note, all).name;
    const now = note || (!id ? "選一則筆記來看。"
      : !fileOf(id) ? "找不到這則筆記，可能已經刪除了。"
        : reading.busy ? "正在讀取這則筆記…" : "這則筆記沒有讀到，或是這一頁看不懂。");
    if (now === drawn) return;
    drawn = now;
    media.release();
    $("entry").replaceChildren(h("div", null,
      id && h("a", { class: "back", href: "#" }, "← 回清單"),
      note ? [
        note.title && h("h1", null, note.title),
        h("p", { class: "muted" }, place, `　建立 ${momentText(note.createdAt)}　修改 ${momentText(note.updatedAt)}`),
        note.trashed && h("p", { class: "danger" }, "這則筆記在垃圾桶裡"),
        note.tags.length > 0 && h("p", { class: "tags" }, note.tags.map((t) => h("span", null, "#" + t))),
        note.remindAt !== null && !note.trashed && h("p", { class: "muted" }, `提醒 ${momentText(note.remindAt)}`),
        window.renderDelta(note.ops, EMBEDS),
      ] : h("p", { class: "muted" }, now)));
  }

  // ── Keeping up ─────────────────────────────────────────────

  function draw() {
    if (!reading) return;
    const all = shelf();
    drawBooks(all);
    drawRows(all);
    drawNote(all);
    tell({ what: "筆記", unit: "則", total: noteFiles.length, last, q: reading, unreadable });
  }
  // Many files arrive every second; the page is drawn a few times a second.
  let drawing = null;
  function soon() {
    drawing ||= setTimeout(() => { drawing = null; draw(); }, 200);
  }

  let scrolled = 0; // Where the list was, on a narrow screen that shows one of the two at a time.
  addEventListener("hashchange", () => {
    if (!$("panes").classList.contains("open")) scrolled = scrollY;
    const file = reading && fileOf(opened());
    if (file) reading.first(new Set([file.id])); // Somebody is waiting for this one.
    draw();
    scrollTo(0, opened() ? 0 : scrolled);
  });
  $("book").onchange = $("query").oninput = () => { limit = PER_PAGE; draw(); };
  $("more").onclick = () => { limit += PER_PAGE; draw(); };

  clear();
  startPage(drive, { load, resume, clear });
})();
