// Is this file signed with the key the app knows? Installed apps refuse everything else.
//   node .github/verify.mjs <file with a .sig next to it>
import crypto from "node:crypto";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

// Both are text files of the program minisign, once more in base64. The second line
// holds two letters, the number of the key and then the key or the signature.
const parts = (text) => {
  const bytes = Buffer.from(
    Buffer.from(text, "base64").toString().split("\n")[1],
    "base64",
  );
  return {
    number: bytes.subarray(2, 10).toString("hex"),
    rest: bytes.subarray(10),
  };
};
export function verify(data, signature, publicKey) {
  const known = parts(publicKey),
    used = parts(signature);
  return (
    known.number === used.number &&
    crypto.verify(
      null,
      crypto.createHash("blake2b512").update(data).digest(),
      {
        key: {
          kty: "OKP",
          crv: "Ed25519",
          x: known.rest.toString("base64url"),
        },
        format: "jwk",
      },
      used.rest,
    )
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const [file] = process.argv.slice(2),
    config = JSON.parse(
      fs.readFileSync(
        new URL("../src-tauri/tauri.bundle.json", import.meta.url),
      ),
    );
  if (
    !verify(
      fs.readFileSync(file),
      fs.readFileSync(file + ".sig", "utf8"),
      config.plugins.updater.pubkey,
    )
  ) {
    console.error("This is not the key in src-tauri/tauri.bundle.json.");
    process.exit(1);
  }
}
