// Small records of a lesson. They are on this device first, so everything works without a
// connection, and Any brings them to the other devices and theirs to this one.
import type { Row } from "./trail.ts";

// What was given as an answer: the number of an option, a text, an order, or the bin of
// every item.
export type { Answer } from "./objection.ts";
export type Send = (
  op: "records" | "record" | "typing",
  data: Record<string, unknown>,
) => Promise<any>;
// Calls "told" with null after every change, or with what another device is typing. Ends
// with the connection.
export type Hear = (
  about: string,
  told: (news: { from: string; text: any } | null) => void,
) => Promise<unknown>;
interface Kept {
  // The connection that these records belong to.
  scope: string;
  rows: Record<string, string>;
  // Any does not have these yet.
  open: string[];
  // The space in Any that has the others.
  home?: string;
}
interface Link {
  scope: string;
  space: string;
  send: Send;
  hear: Hear;
  leave: () => void;
}
export interface Lesson {
  rows(): Row[];
  put(rows: Row[]): void;
  typing(text: unknown): void;
  close(): void;
}
interface Open extends Lesson {
  key: string;
  about: string;
  over: boolean;
  read(): Promise<void>;
}
const KEY = "lemmahop-lesson:",
  WAIT = 5000;
let scope = "",
  link: Link | null = null,
  now: Open | null = null;
// This device, for as long as the app is installed.
export const device = (() => {
  const key = "lemmahop-device",
    make = () => crypto.randomUUID().slice(0, 8);
  try {
    let id = localStorage.getItem(key);
    if (!id) localStorage.setItem(key, (id = make()));
    return id;
  } catch {
    return make();
  }
})();
// Any only takes simple names. The same lesson has the same one on every device.
export function name(text: string) {
  let [a, b, c, d] = [0xdeadbeef, 0x41c6ce57, 0x9e3779b9, 0x85ebca6b];
  for (let i = 0; i < text.length; i++) {
    const n = text.charCodeAt(i);
    a = Math.imul(a ^ n, 2654435761);
    b = Math.imul(b ^ n, 1597334677);
    c = Math.imul(c ^ n, 2246822519);
    d = Math.imul(d ^ n, 3266489917);
  }
  const mix = (x: number, y: number) => {
    x =
      Math.imul(x ^ (x >>> 16), 2246822507) ^
      Math.imul(y ^ (y >>> 13), 3266489909);
    return ((x ^ (x >>> 16)) >>> 0).toString(16).padStart(8, "0");
  };
  return "l" + mix(a, b) + mix(b, c) + mix(c, d) + mix(d, a);
}
const keyOf = (course: string, lesson: string) =>
  KEY + scope + ":" + course + ":" + lesson;
function load(key: string): Kept {
  try {
    const kept: Kept = JSON.parse(localStorage.getItem(key)!);
    if (kept?.rows)
      return kept.scope === scope
        ? kept
        : // It came along from another place, so Any does not know it here.
          { ...kept, scope, open: Object.keys(kept.rows) };
  } catch {}
  return { scope, rows: {}, open: [] };
}
function store(key: string, kept: Kept) {
  try {
    localStorage.setItem(key, JSON.stringify(kept));
  } catch {
    // Too little storage. The course itself matters more, and it goes on without this.
  }
}
const about = (key: string) =>
  name(link!.space + "\n" + key.slice((KEY + scope + ":").length));

// What Any has for a lesson. The records may be in another space than before, because two
// devices have made one each, or somebody has deleted it. Then what is missing there is sent
// again, but nothing that is newer there is replaced.
function take(key: string, there: { home: string; records: Row[] }) {
  const kept = load(key),
    start = about(key).length + 1,
    rows = there.records.map(({ id, data }) => ({ id: id.slice(start), data })),
    moved = kept.home !== there.home;
  if (moved) {
    const known = new Set(rows.map((r) => r.id)),
      missing = Object.keys(kept.rows).filter((id) => !known.has(id));
    kept.open = [...new Set([...kept.open, ...missing])];
    kept.home = there.home;
  }
  let changed = false;
  for (const { id, data } of rows) {
    // What was changed here and not sent yet counts. It is on its way.
    if (kept.open.includes(id) || kept.rows[id] === data) continue;
    kept.rows[id] = data;
    changed = true;
  }
  if (moved || changed) store(key, kept);
  if (moved && kept.open.length) void flush();
  return changed;
}

// Everything that Any does not have yet, one lesson after the other.
let busy = false,
  again = false,
  timer: ReturnType<typeof setTimeout> | undefined;
async function flush() {
  clearTimeout(timer);
  if (!link) return;
  if (busy) return void (again = true);
  busy = true;
  const mine = link;
  let failed = false;
  try {
    const keys = Object.keys(localStorage).filter((k) =>
      k.startsWith(KEY + scope + ":"),
    );
    for (const key of keys) {
      const { rows, open } = load(key);
      for (let i = 0; i < open.length; i += 100) {
        const part = open.slice(i, i + 100).filter((id) => id in rows),
          to = about(key);
        if (!part.length) continue;
        const { home } = await mine.send("record", {
          about: to,
          records: part.map((id) => ({ id: to + "." + id, data: rows[id] })),
        });
        if (link !== mine) return;
        // It may have changed again in the meantime.
        const then = load(key);
        store(key, {
          ...then,
          open: then.open.filter(
            (id) => !part.includes(id) || then.rows[id] !== rows[id],
          ),
        });
        if (then.home !== home) {
          const there = await mine.send("records", { about: to });
          if (link !== mine) return;
          take(key, there);
        }
      }
    }
  } catch {
    failed = true;
  } finally {
    busy = false;
  }
  if (link !== mine) return void flush();
  if (again) {
    again = false;
    return void flush();
  }
  if (failed) timer = setTimeout(flush, WAIT);
}

function connect(where: string, to: Omit<Link, "scope"> | null) {
  link?.leave();
  now?.close();
  scope = where;
  link = to && { ...to, scope: where };
  clearTimeout(timer);
  void flush();
}
// One lesson at a time is open. "changed" is called when another device wrote something.
function open(
  course: string,
  lesson: string,
  on: { changed: () => void; typing: (text: any) => void },
): Lesson {
  now?.close();
  const key = keyOf(course, lesson),
    mine = link,
    here = mine ? about(key) : "";
  let retry: ReturnType<typeof setTimeout> | undefined,
    sending = false,
    next: unknown;
  const self: Open = {
    key,
    about: here,
    over: false,
    rows: () =>
      Object.entries(load(key).rows).map(([id, data]) => ({ id, data })),
    put(rows) {
      const kept = load(key),
        fresh = rows.filter((r) => kept.rows[r.id] !== r.data);
      if (!fresh.length) return;
      for (const r of fresh) kept.rows[r.id] = r.data;
      kept.open = [...new Set([...kept.open, ...fresh.map((r) => r.id)])];
      store(key, kept);
      void flush();
    },
    // Only the last one counts, so nothing piles up while one is on its way.
    typing(text) {
      if (!mine || self.over) return;
      next = text;
      if (sending) return;
      sending = true;
      void (async () => {
        while (next !== undefined) {
          const data = next;
          next = undefined;
          await mine
            .send("typing", { about: here, device, data })
            .catch(() => {});
          await new Promise((ok) => setTimeout(ok, 60));
        }
        sending = false;
      })();
    },
    async read() {
      const there = await mine!.send("records", { about: here });
      if (!self.over && take(key, there)) on.changed();
    },
    close() {
      self.over = true;
      clearTimeout(retry);
      if (now === self) {
        now = null;
        mine?.leave();
      }
    },
  };
  now = self;
  if (mine) {
    const listen = async () => {
      if (self.over) return;
      await mine
        .hear(here, (news) => {
          if (self.over) return;
          if (!news) void self.read().catch(() => {});
          else if (news.from !== device) on.typing(news.text);
        })
        .catch(() => {});
      if (!self.over) retry = setTimeout(listen, 3000);
    };
    // An older Any cannot report anything, but it may still have something.
    void self.read().catch(() => {});
    void listen();
    self.wake = () => {
      clearTimeout(retry);
      void self.read().catch(() => {});
      void listen();
    };
  }
  return self;
}
interface Open {
  wake?: () => void;
}
// iOS cuts connections in the background without telling anybody.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  now?.wake?.();
  void flush();
});
window.addEventListener("online", () => void flush());

export const Records = { connect, open, device };
