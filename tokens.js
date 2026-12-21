// Count the serialized text actually submitted, including source escaping and labels.
import { countTokens } from "gpt-tokenizer/encoding/o200k_base";
const count = (text) => countTokens(text, { disallowedSpecial: new Set() });
self.onmessage = ({ data: { id, prompt } }) => {
  let payload;
  try {
    payload = JSON.parse(prompt.slice(prompt.lastIndexOf("\n") + 1));
  } catch {}
  const source =
    payload?.material ??
    payload?.section ??
    payload?.samples ??
    payload?.evidence;
  self.postMessage({
    id,
    input: count(prompt),
    source: source ? count(JSON.stringify(source)) : 0,
  });
};
