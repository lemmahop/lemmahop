// Finds photos, drawings and symbols on Wikimedia Commons, where everything may be used
// if its author is named. Only this file knows the service. It gets a few words to
// search for, nothing about the learner or the course.
import { tr } from "./words.ts";

export const COMMONS = {
  name: "Wikimedia Commons",
  policy: "https://foundation.wikimedia.org/wiki/Policy:Privacy_policy",
};
export type Kind = "symbol" | "drawing" | "photo" | "diagram";
// A file as it was found.
export interface Hit {
  title: string;
  about: string;
  drawn: boolean;
  bytes: number;
  width: number;
  height: number;
  // The file itself, and a small picture of it.
  file: string;
  small: string;
  page: string;
  by: string;
  licence: string;
  terms: string;
}
const API = "https://commons.wikimedia.org/w/api.php",
  WAITS = [1200, 2500, 5000, 8000];

// Only the service itself. A course from somebody else must not call other places.
export const trusted = (url: unknown) => {
  try {
    const { protocol, hostname } = new URL(String(url));
    return protocol === "https:" && /(^|\.)wikimedia\.org$/.test(hostname);
  } catch {
    return false;
  }
};
// Commons counts where a picture was found. That is only for its own numbers.
const bare = (url: string) => url.split("?")[0];
const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((done, fail) => {
    const timer = setTimeout(done, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      fail(signal.reason);
    });
  });
const away = () =>
  Object.assign(Error(tr`${COMMONS.name} cannot be reached. Are you online?`), {
    code: "offline",
  });
async function call(url: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const limits = [AbortSignal.timeout(20000), ...(signal ? [signal] : [])];
  try {
    return await fetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.any(limits),
    });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw away();
  }
}
// One question after the other, as the service asks for.
let line: Promise<unknown> = Promise.resolve();
function queued(url: string, signal?: AbortSignal) {
  const next = line.then(() => call(url, signal));
  line = next.catch(() => {});
  return next;
}
async function ask(
  query: Record<string, string | number>,
  signal?: AbortSignal,
) {
  const url =
    API +
    "?" +
    new URLSearchParams({
      action: "query",
      format: "json",
      formatversion: "2",
      // Without it a page from elsewhere gets no answer.
      origin: "*",
      ...Object.fromEntries(
        Object.entries(query).map(([k, v]) => [k, String(v)]),
      ),
    });
  // The search often has too much to do, and is free again a moment later.
  for (let i = 0; ; i++) {
    const res = await queued(url, signal),
      reply = res.ok ? await res.json().catch(() => null) : null;
    if (reply && !reply.error) return reply;
    if (i >= WAITS.length) throw away();
    await pause(WAITS[i], signal);
  }
}

// --- what a file is ------------------------------------------------------------------
const plain = (html: unknown) =>
  (
    new DOMParser().parseFromString(String(html ?? ""), "text/html").body
      .textContent || ""
  )
    .replace(/\s+/g, " ")
    .trim();
// The licences that ask for nothing but the names, or for nothing at all.
const FREE = /^(cc0|cc[ -]by(-sa)?[ -]\d|public domain|pd\b|no restrictions)/i;
function author(html: unknown) {
  const text = plain(html).replace(/^[—–-]\s*/, ""),
    half = text.slice(0, text.length / 2);
  const once = half && half + half === text ? half : text;
  return /^unknown/i.test(once)
    ? ""
    : once.split(/ This | \(talk\)/)[0].slice(0, 80);
}
function hit(page: any): Hit | null {
  const file = page?.imageinfo?.[0],
    meta = file?.extmetadata || {},
    licence = plain(meta.LicenseShortName?.value);
  if (
    !file ||
    !/^image\/(svg\+xml|png|jpeg|webp|gif)$/.test(file.mime) ||
    !FREE.test(licence) ||
    ![file.url, file.descriptionurl].every(trusted) ||
    !(file.width >= 16 && file.height >= 16)
  )
    return null;
  const drawn = file.mime === "image/svg+xml";
  if (!drawn && file.width < 200) return null;
  return {
    title: String(page.title)
      .replace(/^File:/, "")
      .replace(/\.\w+$/, ""),
    about: plain(meta.ImageDescription?.value).slice(0, 200),
    drawn,
    bytes: file.size,
    width: file.width,
    height: file.height,
    file: bare(file.url),
    small: bare(trusted(file.thumburl) ? file.thumburl : file.url),
    page: file.descriptionurl,
    by: author(meta.Artist?.value),
    licence: licence.slice(0, 40),
    terms: /^https?:\/\/creativecommons\.org\//.test(meta.LicenseUrl?.value)
      ? meta.LicenseUrl.value.replace(/^http:/, "https:")
      : "",
  };
}
const about = (width: number) => ({
  prop: "imageinfo",
  iiprop: "url|size|mime|extmetadata",
  iiurlwidth: width,
  iiextmetadatafilter: "LicenseShortName|LicenseUrl|Artist|ImageDescription",
});
const pages = (reply: any): any[] =>
  [...(reply?.query?.pages || [])].sort((a, b) => a.index - b.index);

// --- searching ------------------------------------------------------------------------
const FILTER: Record<Kind, string> = {
  symbol: " filemime:image/svg+xml",
  drawing: " filetype:drawing",
  photo: " filetype:bitmap",
  // Nobody searches for these, see library.ts.
  diagram: "",
};
async function search(
  words: string,
  kind: Kind,
  most = 6,
  signal?: AbortSignal,
): Promise<Hit[]> {
  // Nothing that the search would read as a command.
  const said = String(words)
    .replace(/[^\p{L}\p{N}\s-]+/gu, " ")
    .replace(/(^|\s)-+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  if (!said) return [];
  const found: Hit[] = [];
  // Without the filter if there is too little, and with fewer words after that.
  const tries = [said + FILTER[kind], said],
    few = said.split(" ");
  if (few.length > 2) tries.push(few.slice(0, 2).join(" ") + FILTER[kind]);
  // The name alone finds more than the name of a thing with one of its parts.
  if (few.length > 1 && few[0].length > 3) tries.push(few[0] + FILTER[kind]);
  for (const q of tries) {
    const reply = await ask(
      {
        generator: "search",
        gsrnamespace: 6,
        gsrlimit: 14,
        gsrsearch: q,
        ...about(250),
      },
      signal,
    );
    for (const page of pages(reply)) {
      const one = hit(page);
      if (one && !found.some((f) => f.page === one.page)) found.push(one);
    }
    if (found.length >= 3) break;
  }
  return found.slice(0, most);
}
// The address of a picture that is large enough for a lesson.
async function large(one: Hit, width = 960, signal?: AbortSignal) {
  const reply = await ask(
      {
        titles: "File:" + decodeURIComponent(one.page.split("/File:")[1] || ""),
        ...about(width),
      },
      signal,
    ),
    url = pages(reply)[0]?.imageinfo?.[0]?.thumburl;
  return trusted(url) ? bare(url!) : one.file;
}
// Pictures come from a server of their own, which likes several at once.
async function read(url: string, signal?: AbortSignal) {
  if (!trusted(url)) throw away();
  const res = await call(url, signal);
  if (!res.ok) throw away();
  return res;
}
export const Commons = { search, large, read };
