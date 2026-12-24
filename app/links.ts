// A click on a web address opens the browser of the computer. The window of the
// desktop app shows only the app, and it would ignore links to a new window.
const native = () => window.__TAURI__?.core;
export function openLink(url: string) {
  if (native())
    native()!
      .invoke("open_link", { url })
      .catch(() => {});
  else window.open(url, "_blank", "noopener");
}
document.addEventListener("click", (e) => {
  const link = (e.target as Element).closest?.("a[href]") as HTMLAnchorElement;
  if (!native() || !link || !/^https?:/.test(link.href)) return;
  if (new URL(link.href).origin === location.origin) return;
  e.preventDefault();
  openLink(link.href);
});
