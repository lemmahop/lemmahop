// Device drafts are isolated per identity, network and space. Never upload an old
// local demo note just because the user connects a different account.
import { draftCodec } from "./codec.ts";
import { courseMap } from "./course-map.ts";
import { $ } from "./dom.ts";
import { tutorHistory } from "./history.ts";
import { showMath } from "./math.ts";
import { mergeProgress } from "./merge.ts";
import { onPersist, setState, state } from "./state.ts";
import { Travel } from "./travel.ts";
import { tr } from "./words.ts";
import type { Saves, State } from "./types.ts";
import type { Connection } from "./workspace.ts";

// How progress.ts reaches Any. workspace.ts hands it in.
type Call = (op: string, data?: Record<string, unknown>) => Promise<any>;
// What is kept on this device for one connection.
interface Draft {
  data: State;
  version: string | null;
  dirty: boolean;
  device: string;
  saves: Saves;
  // Only while there are unsent changes.
  base?: { version: string | null; data: State };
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
  conflict?: { other: State; version: string | null; saves: Saves } | null;
  timer?: ReturnType<typeof setTimeout>;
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
const status = document.querySelector<HTMLElement>("#sync")!,
  resolve = document.querySelector<HTMLElement>("#resolve")!;
const fresh = () => ({ step: 0, k: 1, score: 0, missed: false, note: "" });
const encode = ({ step, score, k, missed, note, reviews, courses }: State) =>
  JSON.stringify([
    step,
    score,
    k,
    !!missed,
    note,
    reviews || [],
    courses || null,
  ]);
// Any keeps a single value when two devices saved apart. So every save counts
// which saves of which device it contains. The first course carries the counts
// as well, because earlier versions only pass on the fields they know.
function stamp({ note, ...progress }: State, saves: Saves) {
  const courses = progress.courses?.map((c, i) => (i ? c : { ...c, saves }));
  return { note, progress: { ...progress, courses, saves } };
}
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
    let span = 1;
    while (n % (span * 4) === 0) span *= 4;
    return last - n < span;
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
// Without one nothing counts as deleted, and different values need a choice.
// Notes are a page of their own, where Any combines the changes itself.
function common(session: Session, saves: Saves) {
  const entry = session.past.findLast((p) => contains(saves, p.saves));
  return {
    ...(entry && draftCodec.decode(entry.text)),
    note: session.base?.note,
  };
}
function message(session: Session, text: string) {
  if (session !== current) return;
  status.textContent = tr(text);
  Travel.sync(text, session.mode);
  const gear = $("#gear");
  gear.title = tr`Settings · ${text}`;
  gear.setAttribute("aria-label", tr`Settings · ${text}`);
  gear.dataset.sync =
    text.startsWith("Local copy") || session.conflict
      ? "warning"
      : !session.call
        ? "local"
        : text.startsWith("Saved") || text.startsWith("Ready")
          ? "ready"
          : "pending";
}
async function sync(session: Session) {
  if (session !== current || !session.call || session.busy || session.conflict)
    return;
  session.busy = true;
  const record = session.record;
  try {
    const remote = await session.call("resume");
    if (session !== current) return;
    const version = remote?.version ?? null;
    if (version !== record.version) {
      if (!remote) throw Error("Missing Any page. Check your workspace.");
      const other = decode(remote);
      const saves = join(
        remote.progress.saves,
        ...(remote.progress.courses || []).map((c: any) => c.saves),
      );
      const merged =
        encode(record.data) !== encode(other)
          ? mergeProgress(common(session, saves), record.data, other)
          : other;
      if (!merged) {
        session.conflict = { other, version, saves };
        resolve.hidden = false;
        message(session, "Another edit arrived. Choose which version to keep.");
        return;
      }
      record.version = version;
      confirm(session, other, saves);
      record.saves = join(record.saves, saves);
      record.data = merged;
      record.dirty = encode(merged) !== encode(other);
      // First, because the next change starts from what is shown.
      display(merged);
      remember(session);
      rememberPast(session);
    }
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
      });
      if (!saved.version) throw Error("Missing save confirmation");
      if (session !== current) return;
      confirm(session, snapshot, saves);
      record.saves = saves;
      record.version = saved.version;
      record.dirty = content !== encode(record.data);
      remember(session);
      rememberPast(session);
    }
    if (session === current && session.afterSync) {
      session.afterSync();
      session.afterSync = null;
    }
    message(
      session,
      record.version
        ? tr`Saved in Any · ${session.name}`
        : tr`Ready to save in Any · ${session.name}`,
    );
  } catch (e) {
    const unreachable = String(e).includes("Cannot reach Any on port");
    const reason =
      unreachable && session.managed
        ? "Built-in Any didn’t respond. Lemmahop will retry automatically."
        : String(e);
    message(session, tr`Local copy · ${reason}`);
  } finally {
    session.busy = false;
  }
}
function connect(
  target: Connection | null,
  call?: Call,
  afterSync?: () => unknown,
) {
  if (current) clearTimeout(current.timer);
  // The names of these keys are old. Progress is stored under them.
  const id = target
    ? "iris-v2:" +
      JSON.stringify([target.network, target.account, target.space])
    : "iris-v1";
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
    name: target?.name,
    space: target?.space,
    record,
  };
  const confirmed = record.dirty ? start : record.data;
  record.saves ||= {};
  if (confirmed) confirm(current, confirmed, record.saves);
  resolve.hidden = true;
  $("#sharing").textContent = tr(
    target
      ? "Notes and images are visible to space members. Progress stays private."
      : "Saved on this device only.",
  );
  $("#imageError").textContent = "";
  display(record.data);
  message(current, target ? "Checking Any…" : "Saved on this device");
  sync(current);
  if (document.readyState !== "loading") Travel.connect();
}
function change() {
  const session = current;
  previews();
  if (!session?.call) {
    localStorage.setItem("iris-v1", draftCodec.encode(state));
    return;
  }
  session.record.data = { ...state };
  session.record.dirty = true;
  remember(session);
  if (session.conflict) return;
  message(session, "Saving to Any…");
  clearTimeout(session.timer);
  session.timer = setTimeout(() => sync(session), 500);
}
resolve.onclick = (e) => {
  if (!(e.target as HTMLElement).matches("button") || !current.conflict) return;
  const { other, version, saves } = current.conflict;
  confirm(current, other, saves);
  current.record.saves = join(current.record.saves, saves);
  current.record.version = version;
  current.record.dirty = (e.target as HTMLElement).id !== "useRemote";
  if ((e.target as HTMLElement).id === "useRemote") {
    current.record.data = other;
    display(other);
  }
  current.conflict = null;
  resolve.hidden = true;
  remember(current);
  rememberPast(current);
  sync(current);
};
const refresh = () => {
  if (current && !document.hidden) sync(current);
};
window.addEventListener("online", () => {
  refresh();
  if (current) previews();
});
window.addEventListener("focus", refresh);
document.addEventListener("visibilitychange", refresh);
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
    .filter((m) =>
      session.space ? m[2] === session.space : m[1] === "local://",
    )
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
  if (!session.call || job.scope !== session.key || session.conflict)
    throw Error("Resolve the Any connection first.");
  if (!job.link) {
    job.link = await session.call("attach", { png: job.png });
    delete job.png;
    await save();
  }
  if (current !== session || session.conflict)
    throw Error("Reconnect this space.");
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
  retry: () => sync(current),
};
onPersist(() => Progress.change());
