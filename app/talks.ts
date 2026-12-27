// What was said with Pip, one talk for each lesson. It stays on this device, because
// people ask Pip what they would not write into a shared course.
import { Progress } from "./progress.ts";
import type { Exchange } from "./types.ts";

export interface Talk {
  key: string;
  scope: string;
  course: string;
  lesson: string;
  time: number;
  turns: Exchange[];
}
// The longest talk that is kept. The oldest questions go first.
const MOST = 60;

let db: Promise<IDBDatabase> | undefined;
function store<T = unknown>(
  mode: IDBTransactionMode,
  act: (box: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("lemmahop-talks", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("talks");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  return db.then(
    (database) =>
      new Promise((resolve, reject) => {
        const tx = database.transaction("talks", mode),
          request = act(tx.objectStore("talks"));
        tx.oncomplete = () => resolve(request.result);
        tx.onabort = () => reject(tx.error);
      }),
  );
}
const keyOf = (scope: string, course: string, lesson: string) =>
  [scope, course, lesson].join("/");
// Without storage a talk simply ends with the app.
const read = (key: string): Promise<Exchange[]> =>
  store<Talk>("readonly", (box) => box.get(key))
    .then((x) => x?.turns || [])
    .catch(() => []);
const write = (talk: Omit<Talk, "key" | "time">) => {
  const key = keyOf(talk.scope, talk.course, talk.lesson);
  return store("readwrite", (box) =>
    box.put(
      { ...talk, key, time: Date.now(), turns: talk.turns.slice(-MOST) },
      key,
    ),
  ).catch(() => {});
};
const drop = (key: string) =>
  store("readwrite", (box) => box.delete(key)).catch(() => {});
const all = (scope = Progress.scope()): Promise<Talk[]> =>
  store<Talk[]>("readonly", (box) => box.getAll())
    .then((rows) => rows.filter((x) => x.scope === scope))
    .catch(() => []);
async function forget(course: string) {
  for (const talk of await all())
    if (talk.course === course) await drop(talk.key);
}
Progress.onMove(async (from, to) => {
  for (const talk of await all(from)) {
    const there = await read(keyOf(to, talk.course, talk.lesson));
    await write({ ...talk, scope: to, turns: [...there, ...talk.turns] });
    await drop(talk.key);
  }
});
export const Talks = { keyOf, read, write, drop, all, forget };
