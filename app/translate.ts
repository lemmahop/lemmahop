// The page itself in the language of the app. Runs before any other part adds to it.
import "./words/de.ts";
import { Words } from "./words.ts";

document.documentElement.lang = Words.language;
Words.page(document.body);
