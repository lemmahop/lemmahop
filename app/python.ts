// The app transfers the runtime to a sandboxed, opaque-origin iframe.
// Only its dedicated worker evaluates Python. No app capabilities are forwarded.
// A CSV file that the code can read.
export interface Dataset {
  name: string;
  bytes: ArrayBuffer;
}
// What one run printed, and its last plot.
export interface Output {
  text: string;
  png: string | null;
}
export const pythonKernel = (science = false, datasets: Dataset[] = []) => {
  function runWorker() {
    let py: any, scientific: boolean;
    let log = "";
    const print = (line: string) => {
      log = (log + line + "\n").slice(-16000);
    };
    self.onmessage = async ({ data }) => {
      try {
        if (data.runtime) {
          const files = data.runtime;
          scientific = Object.keys(files).some((name) => name.endsWith(".whl"));
          self.fetch = async (url) => {
            const name = new URL(url as string).pathname.slice(1);
            if (!Object.hasOwn(files, name)) throw Error("Offline runtime");
            return new Response(files[name], {
              headers: {
                "Content-Type": name.endsWith(".wasm")
                  ? "application/wasm"
                  : "application/octet-stream",
              },
            });
          };
          py = await loadPyodide({
            indexURL: "https://python.invalid/",
            stdout: print,
            stderr: print,
            jsglobals: {},
          });
          if (scientific)
            py.runPython('import os; os.environ["MPLBACKEND"]="Agg"');
          for (const { name, bytes } of data.datasets || []) {
            if (!/^[^/\\\0]+\.csv$/i.test(name))
              throw Error("Invalid dataset name.");
            py.FS.writeFile(name, new Uint8Array(bytes));
          }
          self.postMessage({ ready: true });
          return;
        }
        log = "";
        if (scientific)
          await py.loadPackagesFromImports(data.code, {
            messageCallback: () => {},
          });
        const result = await py.runPythonAsync(data.code);
        if (result !== undefined) {
          try {
            print(String(result));
          } finally {
            result?.destroy?.();
          }
        }
        const png = scientific
          ? py.runPython(`
def _lemmahop_plot():
    import sys
    if "matplotlib.pyplot" not in sys.modules:
        return ""
    import matplotlib.pyplot as plt, io, base64
    if not plt.get_fignums():
        return ""
    stream = io.BytesIO()
    plt.gcf().savefig(stream, format="png", dpi=96, bbox_inches="tight")
    plt.close("all")
    return base64.b64encode(stream.getvalue()).decode("ascii")
_lemmahop_plot()
`)
          : "";
        self.postMessage({ text: log, png });
      } catch (e) {
        self.postMessage({ error: (log + String(e)).slice(-16000) });
      }
    };
  }
  function broker() {
    window.onmessage = ({ data, ports, source }) => {
      if (source !== parent || !ports.length) return;
      window.onmessage = null;
      const port = ports[0];
      try {
        const worker = new Worker(
          URL.createObjectURL(
            new Blob([data.script], { type: "text/javascript" }),
          ),
        );
        worker.onmessage = (e) => port.postMessage(e.data);
        worker.onerror = (e) =>
          port.postMessage({ error: e.message || "Python could not start." });
        port.onmessage = (e) => worker.postMessage(e.data);
        worker.postMessage({ runtime: data.files, datasets: data.datasets });
      } catch (e) {
        port.postMessage({ error: String(e) });
      }
    };
  }
  const frame = document.createElement("iframe");
  frame.sandbox = "allow-scripts";
  frame.hidden = true;
  const { port1, port2 } = new MessageChannel();
  const controller = new AbortController();
  let pending: {
    resolve: (output: Output) => void;
    reject: (error: Error) => void;
  } | null;
  function receive(data: any) {
    if (!pending) return;
    const { resolve, reject } = pending;
    pending = null;
    if (typeof data?.error === "string")
      reject(Error(data.error.slice(-16000)));
    else
      resolve({
        text: typeof data?.text === "string" ? data.text.slice(0, 16000) : "",
        png:
          typeof data?.png === "string" &&
          data.png.length < 4000000 &&
          /^iVBOR[\w+/=]+$/.test(data.png)
            ? data.png
            : null,
      });
  }
  port1.onmessage = (e) => receive(e.data);
  const wait = () =>
    new Promise<Output>((resolve, reject) => (pending = { resolve, reject }));
  const ready = wait();
  // Python may be closed before anybody waits for it.
  ready.catch(() => {});
  frame.onload = async () => {
    try {
      const names = [
        "pyodide.js",
        "pyodide.asm.js",
        "pyodide.asm.wasm",
        "python_stdlib.zip",
        "pyodide-lock.json",
      ];
      if (science) {
        const manifest = await fetch("build/python/science.json", {
          signal: controller.signal,
        });
        if (!manifest.ok)
          throw Error("Install packages with pnpm python:science and rebuild.");
        const files = await manifest.json();
        if (
          !Array.isArray(files) ||
          !files.length ||
          files.some((f) => !/^[-a-zA-Z0-9._+]+\.(whl|zip)$/.test(f))
        )
          throw Error("Install packages with pnpm python:science and rebuild.");
        names.push(...files);
      }
      const [js, asm, ...rest] = await Promise.all(
        names.map(async (name) => {
          const res = await fetch("build/python/" + name, {
            signal: controller.signal,
          });
          if (!res.ok)
            throw Error("Missing Python runtime. Run pnpm build:ui.");
          return res.arrayBuffer();
        }),
      );
      const script = new Blob([
        js,
        "\n;",
        asm,
        "\n;(",
        runWorker.toString(),
        ")();",
      ]);
      const files = Object.fromEntries(
        rest.map((value, i) => [names[i + 2], value]),
      );
      frame.contentWindow!.postMessage({ script, files, datasets }, "*", [
        port2,
        ...rest,
      ]);
    } catch (e) {
      receive({ error: String(e) });
    }
  };
  frame.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:; connect-src 'none'"><script>(${broker.toString()})();</script>`;
  document.body.append(frame);
  return {
    async execute(code: string) {
      await ready;
      const response = wait();
      port1.postMessage({ code });
      return response;
    },
    stop() {
      controller.abort();
      frame.remove();
      port1.close();
      receive({ error: "Python stopped." });
    },
  };
};
