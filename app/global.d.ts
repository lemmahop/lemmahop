// What the page finds outside its own files.
interface TauriChannel<T> {
  onmessage: (message: T) => void;
}
interface Window {
  // Only in the desktop app.
  __TAURI__?: {
    core: {
      // core/src/lib.rs and src-tauri/src/lib.rs know what each command returns.
      invoke<T = any>(command: string, args?: Record<string, any>): Promise<T>;
      Channel: new <T = any>() => TauriChannel<T>;
    };
  };
}
// ui/vendor/html2canvas.min.js
declare function html2canvas(
  element: HTMLElement,
  options?: Record<string, any>,
): Promise<HTMLCanvasElement>;
// The Python runtime, only inside the worker in python.ts.
declare function loadPyodide(options: Record<string, any>): Promise<any>;
declare function importScripts(...urls: string[]): void;

declare module "*.css";

// filter(Boolean) removes everything empty, which TypeScript does not know by itself.
interface Array<T> {
  filter(
    test: BooleanConstructor,
  ): Exclude<T, false | null | undefined | 0 | "">[];
}
