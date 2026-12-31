// What the learner did is kept per identity, network and space, and apart from what
// is only on this device. It moves between them when somebody starts or stops syncing.
import { draftCodec } from "./codec.ts";
import { courseMap } from "./course-map.ts";
import { $ } from "./dom.ts";
import { tutorHistory } from "./history.ts";
import { showMath } from "./math.ts";
import { Choice, type Way } from "./choice.ts";
import {
  combine,
  left,
  put,
  tell as inWords,
  type Conflict,
} from "./conflicts.ts";
import { mergeProgress } from "./merge.ts";
import { onPersist, setState, state } from "./state.ts";
import { ios } from "./platform.ts";
import { SyncStatus, type Status } from "./sync-status.ts";
import { Travel } from "./travel.ts";
import { tr } from "./words.ts";
import type { Course, Saves, State } from "./types.ts";
import type { Connection } from "./workspace.ts";

// How progress.ts reaches Any. workspace.ts hands it in.
type Call = (op: string, data?: Record<string, unknown>) => Promise<any>;
// Calls "told" whenever something has changed there, and ends with the connection.
type Listen = (told: () => void) => Promise<unknown>;
// What is kept on this device for one connection.
interface Draft {
  data: State;
  version: string | null;
  dirty: boolean;
  device: string;
  saves: Saves;
  // What an earlier version of the app saved last, as far as this device has read it.
  legacy?: string;
  // Only while there are unsent changes.
  base?: { version: string | null; data: State };
  // What is on this device still has to move into the space.
  moving?: Moving;
  // What two devices changed in different ways and nobody has decided yet.
  open?: Conflict[];
  // Syncing stopped here, and the learner went on with a copy of this.
  left?: boolean;
}
// Everybody in the space can read the notes, so they only come along if asked for.
export interface Moving {
  notes: boolean;
  // Everything is in the data of the space and only has to be saved.
  taken?: boolean;
}
// A state that Any has confirmed, the n-th one.
interface Past {
  n: number;
  saves: Saves;
  text: string;
}
interface Session {
  key: string;
  managed: boolean;
  mode: string;
  afterSync?: (() => unknown) | null;
  base: State | null;
  past: Past[];
  call: Call | null | undefined;
  name?: string;
  space?: string;
  record: Draft;
  busy?: boolean;
  timer?: ReturnType<typeof setTimeout>;
  listen?: Listen | null;
  // The last attempt to listen counts, and when there is the next one.
  turn?: number;
  retry?: ReturnType<typeof setTimeout>;
  // Something has changed there while this device was busy.
  news?: boolean;
  // The questions that somebody wants to answer later.
  later?: string;
  // Looks how far the last save has come, and how often it did.
  watch?: ReturnType<typeof setTimeout>;
  looks?: number;
  // The pictures that are shown.
  images?: string | null;
  upload?: boolean;
}
// A picture from the queue of travel.ts on its way into the field notes.
interface Delivery {
  scope: string;
  png?: string;
  link?: string;
}
let current: Session;
// The names of these keys are old. Progress is stored under them.
const HERE = "iris-v1";
const resolve = document.querySelector<HTMLElement>("#resolve")!;
const fresh = () => ({ step: 0, k: 1, score: 0, missed: false, note: "" });
const encode = ({
  step,
  score,
  k,
  missed,
  note,
  reviews,
  courses,
  pace,
}: State) =>
  JSON.stringify([
    step,
    score,
    k,
    !!missed,
    note,
    reviews || [],
    courses || null,
    pace || null,
  ]);
// Every device has a save of its own in Any, which counts the saves of the others that
// it contains. So each one sees whether another has something new.
const stamp = ({ note, ...progress }: State, saves: Saves) => ({
  note,
  progress: { ...progress, saves },
});
function join(...counts: (Saves | undefined)[]): Saves {
  const all: Saves = {};
  for (const [id, n] of counts.flatMap((c) => Object.entries(c || {})))
    if (Number.isSafeInteger(n)) all[id] = Math.max(all[id] || 0, n);
  return all;
}
const contains = (saves: Saves, part: Saves) =>
  Object.entries(part).every(([id, n]) => saves[id] >= n);
function decode({ progress, note }: { progress: any; note: string }): State {
  const { step, score, k, missed } = progress;
  if (
    ![0, 1, 2].includes(step) ||
    ![0, 1, 2].includes(score) ||
    score > step ||
    ![1, 3, 5].includes(k) ||
    typeof note !== "string"
  )
    throw Error("Unreadable Any progress");
  return {
    step,
    score,
    k,
    missed: !!missed,
    note,
    courses: progress.courses?.map(({ saves, ...c }: any) => c),
    reviews: Array.isArray(progress.reviews) ? progress.reviews : [],
    ...(["days", "minutes", "time"].every((x) => progress.pace?.[x] > 0)
      ? { pace: progress.pace }
      : {}),
  };
}
function display(data: State) {
  setState({ ...data });
  $<HTMLTextAreaElement>("#notes textarea").value = state.note;
  $<HTMLTextAreaElement>("#notes textarea").maxLength = Math.max(
    15000,
    state.note.length,
  );
  previews();
  courseMap.refresh();
}
// Unsent changes are kept together with the state they started from. After a
// restart they can still be merged with what another device has saved.
function remember(session: Session) {
  const { key, record, base } = session,
    save = (value: Draft) =>
      localStorage.setItem(key, draftCodec.encode(value));
  const full =
    record.dirty && base
      ? { ...record, base: { version: record.version, data: base } }
      : record;
  try {
    return save(full);
  } catch {
    // Too little storage. The changes matter more than older states.
    localStorage.removeItem(key + ":past");
  }
  try {
    save(full);
  } catch {
    save(record);
  }
}
// Any has confirmed this state. A few earlier ones are kept too, further
// apart the older they are, to find what an overwritten save has changed.
function confirm(session: Session, data: State, saves: Saves) {
  const { past } = session;
  session.base = structuredClone(data);
  if (past.length && contains(past.at(-1)!.saves, saves)) past.pop();
  const last = (past.at(-1)?.n || 0) + 1;
  past.push({ n: last, saves, text: draftCodec.encode(data) });
  session.past = past.filter(({ n }) => {
    // The last few are what two devices mostly have in common.
    let span = 1;
    while (n % (span * 4) === 0) span *= 4;
    return last - n < Math.max(3, span);
  });
}
// After the changes themselves, and never so much that others run out.
function rememberPast({ key, past }: Session) {
  for (let i = 0; i <= past.length; i++) {
    const text = JSON.stringify(past.slice(i));
    if (text.length > 1500000) continue;
    try {
      return localStorage.setItem(key + ":past", text);
    } catch {
      // Too little storage. The oldest states matter least.
    }
  }
}
// The latest state that both this device and the other version started from.
// Without one nothing counts as deleted, and different values are a question.
// Notes are a page of their own, where Any combines the changes itself.
function common(session: Session, saves: Saves) {
  const entry = session.past.findLast((p) => contains(saves, p.saves));
  return {
    ...(entry && draftCodec.decode(entry.text)),
    note: session.base?.note,
  };
}
function tell(session: Session, stage: Status["stage"], reason?: string) {
  if (session !== current) return;
  // It is there, and still not everything is settled.
  if (
    session.record.open?.length &&
    ["synced", "saved", "sending"].includes(stage)
  )
    stage = "choice";
  SyncStatus.set({
    stage,
    reason,
    name: session.name,
    since: Number(localStorage.getItem(session.key + ":synced")) || undefined,
  });
  Travel.sync(SyncStatus.text(), session.mode, stage === "failed");
}
// Any on this device has everything. Whether it has reached the network or another
// device is a question of its own, and Any answers it.
async function follow(session: Session) {
  clearTimeout(session.watch);
  const state = await session.call!("status").catch(() => null);
  if (session !== current || session.busy || session.record.dirty) return;
  if (state === "synced") {
    localStorage.setItem(session.key + ":synced", String(Date.now()));
    session.looks = 0;
    return tell(session, "synced");
  }
  if (state === "offline") return tell(session, "offline");
  if (state === "plan_required") return tell(session, "plan");
  if (state === "error")
    return tell(
      session,
      "failed",
      "The network needs a newer version of Any. Update Lemmahop.",
    );
  if (!state) return tell(session, "saved");
  tell(session, "sending");
  session.looks = (session.looks || 0) + 1;
  // After a minute the ordinary look every 20 seconds is enough.
  if (session.looks < 20 && !document.hidden)
    session.watch = setTimeout(() => follow(session), 3000);
}
// Brings together what is here and what another device has saved, or a changed note.
function take(
  session: Session,
  other: State,
  saves: Saves,
  version: string | null,
) {
  const { record } = session,
    { data: merged, open } =
      encode(record.data) !== encode(other)
        ? combine(common(session, saves), record.data, other)
        : { data: other, open: [] };
  // A newer answer to the same question replaces the older one.
  const fresh = new Set(open.map((x) => x.path.join("\n")));
  record.open = left(merged, [
    ...(record.open || []).filter((x) => !fresh.has(x.path.join("\n"))),
    ...open,
  ]);
  record.version = version;
  confirm(session, other, saves);
  record.saves = join(record.saves, saves);
  record.data = merged;
  record.dirty = encode(merged) !== encode(other);
  // First, because the next change starts from what is shown.
  display(merged);
  remember(session);
  rememberPast(session);
  ask(session);
}
async function sync(session: Session) {
  if (session !== current || !session.call || session.busy) return;
  session.busy = true;
  const record = session.record;
  let done = false;
  try {
    // One after the other, until there is nothing that this device does not have.
    for (let more = true; more;) {
      const remote = await session.call("resume", {
        device: record.device,
        saves: record.saves,
        legacy: record.legacy,
      });
      if (session !== current) return;
      more = !!remote.progress;
      const version = remote.version ?? null,
        // Earlier versions put the counts into the first course as well.
        saves = join(
          remote.progress?.saves,
          ...(remote.progress?.courses || []).map((c: any) => c.saves),
        ),
        old = remote.legacy && remote.legacy !== record.legacy,
        // Whoever counts nothing may have something new.
        news =
          more &&
          !(old && Object.keys(saves).length && contains(record.saves, saves));
      if (old) record.legacy = remote.legacy;
      if (news || version !== record.version)
        take(
          session,
          news
            ? decode(remote)
            : { ...(session.base || record.data), note: remote.note },
          news ? saves : session.past.at(-1)?.saves || {},
          version,
        );
      else if (old) remember(session);
      // Nobody else has all of this, for example because it was saved by an earlier version.
      if (
        !more &&
        !remote.kept &&
        (record.legacy || Object.keys(record.saves).length)
      )
        record.dirty = true;
    }
    if (record.moving && !record.moving.taken) await bring(session);
    while (record.dirty && session === current) {
      const content = encode(record.data);
      const snapshot = structuredClone(record.data);
      const saves = {
        ...record.saves,
        [record.device]: (record.saves[record.device] || 0) + 1,
      };
      const saved = await session.call("checkpoint", {
        ...stamp(snapshot, saves),
        version: record.version,
        device: record.device,
      });
      if (!saved) throw Error("Missing save confirmation");
      if (session !== current) return;
      confirm(session, snapshot, saves);
      record.saves = saves;
      record.version = saved.version ?? null;
      record.dirty = content !== encode(record.data);
      remember(session);
      rememberPast(session);
    }
    if (record.moving && session === current) await brought(session);
    if (session === current && session.afterSync) {
      session.afterSync();
      session.afterSync = null;
    }
    // Without news the last answer still holds until the next one is there.
    if (!["synced", "offline", "saved", "plan"].includes(SyncStatus.stage()))
      tell(session, "sending");
    done = true;
  } catch (e) {
    // A new account has no place for courses before Any has seen its other devices.
    if (String(e).endsWith("Waiting for the first sync")) {
      const reach = await session.call("status").catch(() => null);
      tell(
        session,
        reach === "offline"
          ? "offline"
          : reach === "plan_required"
            ? "plan"
            : "sending",
      );
      if (session === current) {
        clearTimeout(session.timer);
        session.timer = setTimeout(() => sync(session), 3000);
      }
      return;
    }
    const unreachable = String(e).includes("Cannot reach Any on port");
    const reason =
      unreachable && session.managed
        ? "Built-in Any didn’t respond. Lemmahop will retry automatically."
        : String(e);
    tell(session, "failed", reason);
  } finally {
    session.busy = false;
  }
  if (session === current && session.news) {
    session.news = false;
    return sync(session);
  }
  if (done && session === current) follow(session);
}
// Only what cannot come together by itself. It waits for an answer, and nothing else does.
function ask(session: Session) {
  if (session !== current) return;
  const list = questions();
  resolve.hidden = !list.length || session.later === about(list);
  if (list.length)
    resolve.querySelector("span")!.textContent = Choice.sum(list);
}
function questions() {
  const session = current,
    { record } = session;
  return left(record.data, record.open).map((x) => ({
    ...inWords(record.data, x),
    mine: x.mine,
    settle: (way: Way) => settle(session, x, way),
  }));
}
function settle(session: Session, x: Conflict, way: Way) {
  if (session !== current) return;
  const { record } = session;
  record.open = record.open?.filter((o) => o !== x);
  if (way !== "keep") {
    display(
      put(
        { ...state },
        x.path,
        way === "both" ? bothNotes(String(x.other), state.note) : x.other,
      ),
    );
    change();
  } else remember(session);
  ask(session);
  sync(session);
}
resolve.onclick = (e) => {
  if ((e.target as HTMLElement).matches("button")) choose();
};
const about = (list: { course: string; what: string }[]) =>
  list.map((x) => x.course + x.what).join("\n");
// Whoever decides later is asked again after a restart. Until then the cloud says it.
function choose() {
  const session = current,
    list = questions();
  if (!list.length) return;
  Choice.open(list, () => {
    session.later = about(list);
    ask(session);
  });
}
// What another device has saved is here at once. Without this it only comes with the
// next look, so an Any that cannot do it still syncs.
async function listen(session: Session) {
  if (session !== current || !session.listen) return;
  clearTimeout(session.retry);
  const turn = (session.turn = (session.turn || 0) + 1),
    mine = () => session === current && session.turn === turn;
  let heard = false;
  await session
    .listen(() => {
      heard = true;
      if (!mine() || document.hidden) return;
      if (session.busy) session.news = true;
      else sync(session);
    })
    .catch(() => {});
  if (mine())
    session.retry = setTimeout(() => listen(session), heard ? 3000 : 20000);
}
// --- moving between this device and a space -----------------------------------------
// Whoever starts to sync wants to keep what they have, and whoever stops does, too.
// Nothing is removed before the other place has it.
type Mover = (from: string, to: string) => unknown;
const movers = new Set<Mover>();
const here = (): State | null => draftCodec.decode(localStorage.getItem(HERE));
const together = (own: State, there: State): State => ({
  ...there,
  ...mergeProgress({}, own, there, (_, right) => right),
});
// Something the learner would miss. An untouched first course is nobody's loss.
export const begun = (c: Course) =>
  !!(
    c.done.length ||
    c.started?.length ||
    c.areas?.length ||
    c.plan ||
    c.assignments?.length ||
    c.datasets?.length
  );
const bothNotes = (own: string, there: string) =>
  !own.trim() || there.includes(own)
    ? there
    : [there, own].filter((x) => x.trim()).join("\n\n");
async function move(from: string, to: string) {
  for (const key of Object.keys(localStorage))
    if (
      /^lemmahop-(place|code|lesson):/.test(key) &&
      key.includes(`:${from}:`)
    ) {
      const value = localStorage.getItem(key)!;
      localStorage.removeItem(key);
      localStorage.setItem(
        key.replace(`:${from}:`, () => `:${to}:`),
        value,
      );
    }
  await Promise.allSettled(
    [Travel.move, ...movers].map(async (fn) => fn(from, to)),
  );
}
async function bring(session: Session) {
  const { record } = session,
    own = here();
  if (!own) return;
  if (record.moving!.notes) {
    // Pictures in the notes are files on this device. In the space they need a new link.
    for (const [link, space, id] of own.note.matchAll(PICTURES)) {
      if (space === session.space) continue;
      const png = await localFile(id).catch(() => null);
      if (!png) continue;
      const file = await session.call!("attach", { png: png.split(",")[1] });
      if (session !== current) return;
      own.note = own.note.replaceAll(link, () => file);
      localStorage.setItem(HERE, draftCodec.encode(own));
    }
  }
  const note = record.moving!.notes
    ? bothNotes(own.note, record.data.note)
    : record.data.note;
  own.courses = own.courses?.filter(begun);
  if (!own.courses?.length) delete own.courses;
  const all = { ...together(own, record.data), note };
  record.dirty ||= encode(all) !== encode(record.data);
  record.data = all;
  record.moving!.taken = true;
  display(record.data);
  remember(session);
}
// Any has confirmed the save, so the space has everything.
async function brought(session: Session) {
  const { key, record } = session;
  await move(HERE, key);
  // Syncing may have stopped in the meantime, and then this device keeps it.
  if (session !== current || !record.moving) return;
  const own = here(),
    { notes } = record.moving;
  delete record.moving;
  remember(session);
  if (own && !notes && !record.data.note.includes(own.note))
    localStorage.setItem(
      HERE,
      draftCodec.encode({ ...fresh(), note: own.note }),
    );
  else localStorage.removeItem(HERE);
  courseMap.refresh();
}
// Syncing stops, and everything goes on from here on this device alone.
async function takeBack() {
  const session = current,
    { key, record, call } = session;
  if (!call) return;
  // The links in the notes stay as they are. Their pictures are now read from here.
  await Promise.allSettled(
    [...record.data.note.matchAll(PICTURES)].map(async ([, space, id]) => {
      if (space !== session.space) return;
      const png = await call("image", { file: id });
      if (png?.startsWith("data:image/png;base64,")) await localFile(id, png);
    }),
  );
  if (session !== current) return;
  const own = here(),
    data = own
      ? {
          ...together(own, record.data),
          note: bothNotes(own.note, record.data.note),
        }
      : record.data,
    save = () => localStorage.setItem(HERE, draftCodec.encode(data));
  try {
    save();
  } catch {
    // Too little storage. Older states matter least.
    localStorage.removeItem(key + ":past");
    try {
      save();
    } catch {
      throw Error(
        "There is too little space to keep your courses on this device, so syncing stays on.",
      );
    }
  }
  delete record.moving;
  record.left = true;
  try {
    remember(session);
  } catch {
    // The copy counts. This one only helps to merge if syncing starts again.
  }
  connect(null);
  await move(key, HERE);
}
const place = (target: Connection) =>
  "iris-v2:" + JSON.stringify([target.network, target.account, target.space]);
// Whether there are notes on this device that a space does not have yet.
function ownNotes(target: Connection) {
  const note = here()?.note.trim(),
    cached: Draft | null = draftCodec.decode(
      localStorage.getItem(place(target)),
    );
  return !!note && !cached?.data.note.includes(note);
}
function connect(
  target: Connection | null,
  call?: Call,
  afterSync?: () => unknown,
  moving?: Moving | null,
  hear?: Listen,
) {
  if (current) {
    clearTimeout(current.timer);
    clearTimeout(current.retry);
    clearTimeout(current.watch);
  }
  const id = target ? place(target) : HERE;
  const cached = draftCodec.decode(localStorage.getItem(id));
  const record =
    target && cached
      ? cached
      : {
          data: target ? fresh() : cached || fresh(),
          version: null,
          dirty: false,
        };
  // Only valid if no older version of the app has synced in between.
  const start =
    record.base?.version === record.version ? record.base?.data : null;
  delete record.base;
  if (moving) record.moving = { ...moving };
  record.device ||= crypto.randomUUID().slice(0, 8);
  tutorHistory.workspace(id);
  current = {
    key: id,
    managed: !!target?.managed,
    mode: target ? (target.managed ? "Built-in Any" : "Any Desktop") : "",
    afterSync,
    base: null,
    past: (target && JSON.parse(localStorage.getItem(id + ":past")!)) || [],
    call: target ? call : null,
    listen: target ? hear : null,
    name: target?.name,
    space: target?.space,
    record,
  };
  const confirmed = record.dirty ? start : record.data;
  record.saves ||= {};
  if (confirmed) confirm(current, confirmed, record.saves);
  // The learner went on from a copy of this space. So what changed since then is like
  // changes that were made without a connection.
  const own = moving && record.left && here();
  delete record.left;
  if (own) {
    record.data = {
      ...own,
      note: moving!.notes ? own.note : record.data.note,
    };
    record.dirty = true;
  }
  // It may take until after a restart.
  if (moving) remember(current);
  ask(current);
  $("#sharing").textContent = tr(
    target
      ? "Notes and images are visible to space members. Progress stays private."
      : "Saved on this device only.",
  );
  $("#imageError").textContent = "";
  display(record.data);
  tell(current, target ? "checking" : "here");
  sync(current);
  listen(current);
  if (document.readyState !== "loading") Travel.connect();
}
function change() {
  const session = current;
  previews();
  if (!session?.call) {
    localStorage.setItem(HERE, draftCodec.encode(state));
    return;
  }
  session.record.data = { ...state };
  session.record.dirty = true;
  remember(session);
  tell(session, "saving");
  clearTimeout(session.timer);
  session.timer = setTimeout(() => sync(session), 500);
}
const refresh = () => {
  if (current && !document.hidden) sync(current);
};
window.addEventListener("online", () => {
  refresh();
  if (current) previews();
});
window.addEventListener("focus", refresh);
document.addEventListener("visibilitychange", () => {
  refresh();
  // iOS cuts connections in the background without telling anybody.
  if (ios && current && !document.hidden) listen(current);
});
setInterval(refresh, 20000);
// Local previews never resolve arbitrary Markdown destinations or external URLs.
function localFile(id: string, data?: unknown) {
  return new Promise<any>((ok, fail) => {
    const req = indexedDB.open("lemmahop-media", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("pictures");
    req.onerror = () => fail(req.error);
    req.onsuccess = () => {
      const db = req.result,
        tx = db.transaction("pictures", data ? "readwrite" : "readonly");
      const store = tx.objectStore("pictures"),
        op = data ? store.put(data, id) : store.get(id);
      tx.oncomplete = () => {
        db.close();
        ok(op.result);
      };
      tx.onabort = () => {
        db.close();
        fail(tx.error);
      };
    };
  });
}
// Links to pictures in notes, with the space and the file.
const PICTURES = /(?:any:\/\/f\/([\w.-]+)\/|local:\/\/)([\w-]+)(?=\))/g;
function previews() {
  const math = $("#noteMath");
  if (showMath) math.hidden = !showMath(math, state.note);

  const session = current,
    container = $("#pictures");
  const matches = [
    ...state.note.matchAll(
      /!\[[^\]]*\]\((any:\/\/f\/([\w.-]+)\/|local:\/\/)([\w-]+)\)/g,
    ),
  ];
  const links = matches
    .filter((m) => (session.space ? m[2] === session.space : true))
    .slice(0, 20);
  const signature = JSON.stringify(links.map((m) => m[0]));
  if (session.images === signature) return;
  session.images = signature;
  container.replaceChildren();
  for (const m of links) {
    const img = new Image();
    img.alt = tr("Field note image");
    container.append(img);
    const read = session.call
      ? session.call("image", { file: m[3] })
      : localFile(m[3]);
    read
      .then((src) => {
        if (src?.startsWith("data:image/png;base64,")) img.src = src;
        else img.alt = tr("Preview unavailable");
      })
      .catch(() => {
        img.alt = tr("Preview unavailable");
        session.images = null;
      });
  }
}
async function addPicture(file: Blob) {
  const session = current,
    area = $<HTMLTextAreaElement>("#notes textarea"),
    warning = $("#imageError");
  if (!file || session.upload) return;
  session.upload = true;
  const url = URL.createObjectURL(file);
  try {
    warning.textContent = tr("Preparing image…");
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(
      1,
      1800 / Math.max(img.naturalWidth, img.naturalHeight),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const png = canvas.toDataURL("image/png");
    if (!png.startsWith("data:image/png;") || png.length > 8388608)
      throw Error("Try a smaller picture.");
    if (current !== session) return;
    if (area.value.length + 220 > area.maxLength)
      throw Error("Not enough room for an image link.");
    if (session.call) {
      const sent = await Travel.image(png.split(",")[1]);
      if (session === current)
        warning.textContent = tr(
          sent
            ? ""
            : "Image queued. It will appear at the end of your field notes.",
        );
      return;
    }
    const id = Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
    await localFile(id, png);
    const link = "local://" + id;
    if (current !== session) return;
    const insertion = "\n\n![Field notes](" + link + ")\n\n";
    const pos =
      document.activeElement === area ? area.selectionStart : area.value.length;
    area.setRangeText(insertion, pos, pos, "end");
    area.dispatchEvent(new Event("input"));
    warning.textContent = "";
  } catch (e) {
    if (current === session) warning.textContent = tr(String(e));
  } finally {
    session.upload = false;
    URL.revokeObjectURL(url);
  }
}
$<HTMLInputElement>("#picture").onchange = (e) => {
  addPicture((e.target as HTMLInputElement).files![0]);
  (e.target as HTMLInputElement).value = "";
};
$<HTMLTextAreaElement>("#notes textarea").onpaste = (e) => {
  const file = [...e.clipboardData!.files].find((f) =>
    f.type.startsWith("image/"),
  );
  if (file) {
    e.preventDefault();
    addPicture(file);
  }
};
window.addEventListener("DOMContentLoaded", previews);
async function deliver(job: Delivery, save: () => unknown, immediate = false) {
  const session = current;
  if (!session.call || job.scope !== session.key)
    throw Error("Resolve the Any connection first.");
  if (!job.link) {
    job.link = await session.call("attach", { png: job.png });
    delete job.png;
    await save();
  }
  if (current !== session) throw Error("Reconnect this space.");
  const area = $<HTMLTextAreaElement>("#notes textarea"),
    tag = "![Field notes](" + job.link + ")";
  if (!area.value.includes(tag)) {
    if (area.value.length + tag.length + 2 > area.maxLength)
      throw Error("Make room in your field notes.");
    const pos =
      immediate && document.activeElement === area
        ? area.selectionStart
        : area.value.length;
    area.setRangeText("\n" + tag + "\n", pos, pos, "end");
    area.dispatchEvent(new Event("input"));
  }
  $("#imageError").textContent = "";
}
export const Progress = {
  change,
  connect,
  addPicture,
  deliver,
  scope: () => current.key,
  here,
  ownNotes,
  takeBack,
  // For data that is stored under the name of its place.
  onMove: (fn: Mover) => movers.add(fn),
  retry: () => sync(current),
  // What two devices changed in different ways.
  questions,
  choose,
};
onPersist(() => Progress.change());
