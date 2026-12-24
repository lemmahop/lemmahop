// Compress large local drafts before WebView storage. Legacy plain JSON stays readable.
import { zlibSync, unzlibSync, strToU8, strFromU8 } from "fflate";
export const draftCodec = {
  encode(value: unknown): string {
    const text = JSON.stringify(value);
    if (text.length < 180000) return text;
    return "z1:" + btoa(strFromU8(zlibSync(strToU8(text), { level: 1 }), true));
  },
  decode(text: string | null): any {
    if (!text) return null;
    return JSON.parse(
      text.startsWith("z1:")
        ? strFromU8(unzlibSync(strToU8(atob(text.slice(3)), true)))
        : text,
    );
  },
};
