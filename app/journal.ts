// What the tutor has answered for work that is not finished yet. A lesson takes many
// replies. If one of them fails, or the app is closed, the next attempt gets the others
// from here and goes on where it stopped.
import type { TutorReply, TutorRequest } from "./types.ts";

interface Entry {
  key: string;
  kind?: string;
  reply: TutorReply;
}
interface Record<T> {
  time: number;
  // What the work began with. It stays, although the learner goes on meanwhile.
  start?: { about: string; now: T };
  entries: Entry[];
  // How often what came out could not be used.
  bad: number;
}
const WEEK = 7 * 86400000;

let db: Promise<IDBDatabase> | undefined;
function store(
  mode: IDBTransactionMode,
  act: (box: IDBObjectStore) => IDBRequest | void,
): Promise<any> {
  db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("lemmahop-unfinished", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("work");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return db.then(
    (database) =>
      new Promise((resolve, reject) => {
        const tx = database.transaction("work", mode),
          request = act(tx.objectStore("work"));
        tx.oncomplete = () => resolve(request?.result);
        tx.onabort = () => reject(tx.error);
      }),
  );
}
async function digest(text: string) {
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(hash)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
// Pictures are drawn anew each time and may differ in a pixel, so it only counts
// whether there is one. What it shows follows from the words.
const keyOf = ({ system = "", prompt, image, research }: TutorRequest) =>
  digest(JSON.stringify([system, prompt, !!image, !!research]));

export class Journal<T = unknown> {
  // Everything that runs under a signal belongs to the same piece of work.
  static #running = new WeakMap<AbortSignal, Journal<any>>();
  static of = (signal?: AbortSignal) =>
    signal ? Journal.#running.get(signal) : undefined;

  #id: string;
  #record: Record<T>;
  // An answer is given once in an attempt. Whoever asks the same again wants another one.
  #open: Entry[];
  private constructor(id: string, record: Record<T>) {
    this.#id = id;
    this.#record = record;
    this.#open = [...record.entries];
  }
  static async begin<T>(id: string, signal: AbortSignal): Promise<Journal<T>> {
    const old: Record<T> | undefined = await store("readonly", (box) =>
        box.get(id),
      ).catch(() => undefined),
      journal = new Journal<T>(
        id,
        old && old.time > Date.now() - WEEK
          ? old
          : { time: Date.now(), entries: [], bad: 0 },
      );
    Journal.#running.set(signal, journal);
    return journal;
  }
  get size() {
    return this.#record.entries.length;
  }
  // "about" says what it depends on. If that is different now, it begins anew.
  start(about: string, now: T): T {
    if (this.#record.start?.about !== about)
      this.#record.start = { about, now };
    return this.#record.start.now;
  }
  async find(request: TutorRequest) {
    const key = await keyOf(request),
      at = this.#open.findIndex((e) => e.key === key);
    return at < 0 ? undefined : this.#open.splice(at, 1)[0].reply;
  }
  async keep(request: TutorRequest, reply: TutorReply) {
    this.#record.entries.push({
      key: await keyOf(request),
      kind: request.kind,
      reply,
    });
    await this.#save();
  }
  // What came out could not be used, so the same answers would lead there again. The
  // last one goes, or everything since the last thing that was written. The second time
  // it starts from the beginning.
  async back(last: boolean) {
    const { entries } = this.#record;
    entries.splice(
      this.#record.bad++
        ? 0
        : last
          ? -1
          : Math.max(
              0,
              entries.findLastIndex((e) => e.kind === "write"),
            ),
    );
    await this.#save();
  }
  async #save() {
    this.#record.time = Date.now();
    await store("readwrite", (box) => {
      const all = box.openCursor();
      all.onsuccess = () => {
        const at = all.result;
        if (!at) return;
        if (at.value.time < Date.now() - WEEK) at.delete();
        at.continue();
      };
      box.put(this.#record, this.#id);
    }).catch(() => {});
  }
  async done() {
    this.#record.entries = [];
    await store("readwrite", (box) => box.delete(this.#id)).catch(() => {});
  }
}
