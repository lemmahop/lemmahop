// The shapes of everything that is saved, synced or answered by a tutor.
// Saved data may come from an earlier version, so whatever was added later is optional.
import type { Sample } from "./kit/exam.ts";

// --- steps of a lesson -----------------------------------------------------------
// lesson.ts explains the kinds and checks them. A step never reaches the page unchecked.
export interface TextStep {
  type: "text";
  // No kind, so that a step of any type can be asked for one.
  kind?: undefined;
  text: string;
  title?: string;
  remind?: Refresher;
}
export interface Bar<V = number> {
  label: string;
  value: V;
  unit?: string;
  digits?: number;
}
export interface Cases {
  a: string;
  b: string;
  both: number;
  onlyA: number;
  onlyB: number;
  neither: number;
}
interface FigureBase {
  type: "figure";
  title?: string;
  caption?: string;
}
// A part of a page in one of the learner's PDFs. The box is x, y, width and height as
// shares of the page.
export interface Spot {
  page: string;
  at: number;
  box: [number, number, number, number];
  // Width by height.
  ratio: number;
  where: string;
}
// Something in a picture that has a name: its outline and a point that lies on it, as
// shares of the picture. "label" is where the picture itself says the name.
export interface Mark {
  name: string;
  outline: [number, number][];
  at: [number, number];
  label?: [number, number, number, number];
}
// One stop of a guided look at a picture, and the names of what it is about.
export interface Stop {
  text: string;
  show: string[];
}
interface Guided {
  tour?: Stop[];
  marks?: Mark[];
}
export type OriginalFigure = FigureBase & {
  kind: "original";
  from: Spot;
  // What can be seen, for everybody who does not see it.
  shows: string;
};
// What a lesson hands to a practice tool of its course. Only the tool knows what the
// data means, see tools.ts.
interface ToolUse {
  kind: "tool";
  tool: string;
  setup?: any;
  // What can be seen, for the tutor and for a device without the tool.
  shows?: string;
}
export type FigureStep = FigureBase &
  (
    | (ToolUse & { state?: any })
    | ({ kind: "original"; from: Spot; shows: string } & Guided)
    // From the library of the course, see library.ts.
    | ({ kind: "picture"; picture: string; shows: string } & Guided)
    | { kind: "flow"; items: string[] }
    | { kind: "bars"; bars: Bar[]; unit?: string; max?: number }
    | { kind: "table"; head: string[]; rows: string[][] }
    | ({ kind: "cases" } & Cases)
    | { kind: "code"; code: string; lang?: string }
    | { kind: "scene"; scene: Scene }
  );
export interface Slider {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  stops?: number[];
  unit?: string;
}
interface TryBase {
  type: "try";
  title?: string;
  task?: string;
  notice?: string;
  caption?: string;
}
export type PlotStep = TryBase & {
  kind: "plot";
  x: [low: number, high: number];
  y: [low: number, high: number];
  xLabel?: string;
  yLabel?: string;
  points?: [number, number][];
  sliders: Slider[];
  curves: { y: string; label?: string; fill?: boolean }[];
  readouts?: Bar<string>[];
};
export type TryBarsStep = TryBase & {
  kind: "bars";
  sliders: Slider[];
  bars: Bar<string>[];
  max?: number;
  unit?: string;
};
export type TryCasesStep = TryBase & { kind: "cases" } & Cases;
export type NeighborsStep = TryBase & {
  kind: "neighbors";
  star?: [number, number];
  k?: number;
};
export type TryToolStep = TryBase & ToolUse & { state?: any };
export type TryStep =
  PlotStep | TryBarsStep | TryCasesStep | NeighborsStep | TryToolStep;
export interface ExampleStep {
  type: "example";
  kind?: undefined;
  title?: string;
  lang?: string;
  steps: ExampleLine[];
}
// A line has a text, or a piece of a program and maybe what it does.
export interface ExampleLine {
  text?: string;
  code?: string;
  ask?: string;
}
export interface DoStep {
  type: "do";
  kind: "pip" | "word" | "leave" | "mind";
  text: string;
  done: string;
}
interface CheckBase {
  type: "check";
  prompt: string;
  why?: string;
  hint?: string;
  // Asked before anything was explained. A wrong answer costs nothing.
  guess?: boolean;
  figure?: FigureStep;
  // What is outlined in its picture, without a name.
  point?: string[];
  // Where the things are that this question is about.
  marks?: Mark[];
  // The program that the question is about. In a gap it holds the place to write.
  code?: string;
  lang?: string;
  // The lessons about Lemmahop itself. A wrong answer is asked for, and the
  // answer is a goal of the learner.
  play?: boolean;
  goal?: boolean;
}
export type ChoiceCheck = CheckBase & {
  kind: "choice";
  options: { text: string; why?: string }[];
  correct: number;
  // Keeps the order of the options, because the text talks about it.
  fixed?: boolean;
};
export type NumberCheck = CheckBase & {
  kind: "number";
  answer: number;
  tolerance?: number;
  unit?: string;
  traps?: { value: number; why: string }[];
};
export type OrderCheck = CheckBase & { kind: "order"; items: string[] };
export type SortCheck = CheckBase & {
  kind: "sort";
  bins: string[];
  items: { text: string; bin: number; why?: string }[];
};
export type GapCheck = CheckBase & {
  kind: "gap";
  accept: string[];
  // Wrong words to pick from beside the right one, for a device without a keyboard.
  decoys?: string[];
};
export interface CodeTest {
  call: string;
  want: string;
  why?: string;
  hidden?: boolean;
  // Shown to the learner beside the first one.
  show?: boolean;
}
export type CodeCheck = CheckBase & {
  kind: "code";
  lang?: string;
  starter: string;
  solution: string;
  tests: CodeTest[];
  uses?: string[];
};
export type ExplainCheck = CheckBase & {
  kind: "explain";
  answer: string;
  points: string[];
  // The same question for somebody who can neither speak nor type now.
  claims?: Claim[];
};
export interface Claim {
  text: string;
  true: boolean;
  why?: string;
}
// Something to do in a practice tool until its goal is reached.
export type ToolCheck = CheckBase & ToolUse & { goal: any; solved: any };
// A practice tool in any of its three roles.
export type ToolStep =
  Extract<FigureStep, { kind: "tool" }> | TryToolStep | ToolCheck;
// "Tap on …", in the picture itself. "others" are things that people mix up with it.
export type SpotCheck = CheckBase & {
  kind: "spot";
  target: string;
  others?: string[];
};
// Marked places in a picture that need their names. "extra" fits nowhere.
export type LabelCheck = CheckBase & {
  kind: "label";
  parts: string[];
  extra?: string[];
};
export type Check =
  | ToolCheck
  | SpotCheck
  | LabelCheck
  | ChoiceCheck
  | NumberCheck
  | OrderCheck
  | SortCheck
  | GapCheck
  | CodeCheck
  | ExplainCheck;
// Tutors leave out the type of a card, because it is always a question.
type Untyped<C> = C extends Check
  ? Omit<C, "type"> & { type?: "check" }
  : never;
export type Card = Untyped<Check>;
export type Step =
  TextStep | FigureStep | TryStep | ExampleStep | DoStep | Check;

export interface Refresher {
  term: string;
  meaning: string;
}
// ["line" or "poly", colour, x, y, x, y, …], ["box" or "oval", colour, x, y, width, height, turn]
// or [stamp, colour, x, y, size, turn]. scenes.ts checks them.
export type Layer = [picture: string, colour: string, ...numbers: number[]];
export interface Scene {
  cue: string;
  layers: Layer[];
}

// --- lessons and courses -----------------------------------------------------------
// The passages a lesson is built on: the page of the course and the part in it.
export type Passage = [page: string, part: number];
export interface LessonData {
  id: string;
  name: string;
  can?: string;
  steps?: Step[];
  // Questions for later that are not part of the lesson.
  cards?: Card[];
  concept?: string;
  aliases?: string[];
  requires?: string[];
  refresher?: Refresher;
  scene?: Scene;
  from?: Passage[];
  pageId?: string;
  reference?: string;
  // A skipped lesson has a short entry instead of a whole lesson.
  brief?: boolean;
  audit?: { found: number; repaired: number; removed: number };
  // Pages that were looked up for it.
  sources?: WebPage[];
  // Lessons of the first versions, still written for them.
  body?: string[];
  question?: string;
  choices?: string[];
  correct?: number;
  errors?: string[];
  why?: string;
  hint?: string;
  recall?: string;
  answer?: string;
  diagram?: string[];
  chart?: { title: string; unit?: string; labels: string[]; values: number[] };
  experiment?: { kind: string; title: string };
  video?: Video;
  asset?: string;
}
export interface Video {
  id?: string;
  title?: string;
  start?: number;
  end?: number;
}
export interface PlannedLesson {
  id: string;
  name: string;
  can?: string;
  why?: string;
  needs?: string[];
  from?: Passage[];
}
export interface Area {
  source: string;
  name: string;
  lessons: LessonData[];
  parent?: string;
  intro?: string;
  biome?: string;
  credit?: string;
  goal?: string;
  planId?: string;
  pageId?: string;
  strict?: boolean;
}
export interface PlannedPath {
  id: string;
  name: string;
  intro?: string;
  biome?: string;
  parent?: string;
  strict?: boolean;
  lessons: PlannedLesson[];
}
export type PlanChange =
  | {
      do: "add";
      lesson?: string;
      id: string;
      name: string;
      can: string;
      needs: string[];
      why: string;
    }
  | { do: "drop"; lesson: string; why: string }
  | { do: "change"; lesson: string; name: string; can: string; why: string }
  | {
      do: "merge";
      lesson: string;
      with: string;
      name: string;
      can: string;
      why: string;
    };
export interface Proposal {
  time: number;
  seen: string;
  changes: PlanChange[];
  // Lessons that are written but not begun, which should be written again.
  again?: string[];
  // Lessons they may know already. A hard question for each one decides.
  prove?: string[];
}
// An interactive element that a tutor wrote for this course.
export interface CourseTool {
  // Its own in every course, because reviews mix the courses.
  id: string;
  name: string;
  about: string;
  code: string;
  // What setup, state and goal look like, for whoever writes a lesson.
  guide: string;
  // Tasks that it has to pass after every change.
  samples: Sample[];
  time: number;
}
// A photo, a drawing or a symbol that lessons and practice tools of a course can use.
export interface CoursePicture {
  // Its own in every course.
  id: string;
  name: string;
  // What can be seen, for the tutor and for everybody who cannot see it.
  shows: string;
  // A diagram was drawn for the course, the others can come from elsewhere.
  kind: "symbol" | "drawing" | "photo" | "diagram";
  // Width by height.
  ratio: number;
  // A drawing is part of the course. Of a photo it only has the address.
  svg?: string;
  // Takes the colour of the lines around it.
  plain?: boolean;
  file?: string;
  // Where it is from. Nothing of this if Pip drew it.
  page?: string;
  by?: string;
  licence?: string;
  terms?: string;
  time: number;
}
export type WriteMode = "ahead" | "all" | "paused";
export interface Plan {
  // Only the device that made the plan writes its lessons.
  device?: string;
  write?: WriteMode;
  about?: string;
  addons?: string[];
  // False if Pip should not build practice tools for this course.
  tools?: boolean;
  // False if it should not look for pictures on the internet.
  pictures?: boolean;
  paths: PlannedPath[];
  // When the tutor last looked at the plan, by path or reason.
  checked?: Record<string, number>;
  proposal?: Proposal;
}
// What the tutor suggests before it belongs to a course.
export interface Outline {
  name: string;
  about: string;
  gaps: string;
  addons?: string[];
  paths: PlannedPath[];
}

// One question and what Pip answered.
export interface Exchange {
  question: string;
  quote?: string;
  // The question of the lesson that was open.
  about?: string;
  answer?: string;
  sources?: WebPage[];
}
export interface Page {
  id: string;
  name: string;
  text?: string;
  role?: string;
  time?: number;
  size?: number;
  board?: string;
  original?: string;
  video?: string;
  // Pictures of the slides by their number, from earlier versions.
  slides?: Record<number, string>;
  url?: string;
}
export type EvidenceType =
  "quiz" | "recall" | "retry" | "placement" | "legacy" | "teach" | "studio";
export interface Evidence {
  time: number;
  result: boolean;
  type: EvidenceType;
  choice?: number;
  confusion?: string;
  // The learner said that it is clear now.
  settled?: boolean;
  // The question, the grade, right at the first try out of n, and the pace.
  q?: number | string;
  g?: Grade;
  k?: number;
  n?: number;
  p?: number;
  // They bet on this answer.
  u?: 1;
}
// A case at the end of a path. Clues count from 0.
export interface Case {
  time: number;
  title: string;
  story: string;
  question: string;
  // What somebody can look at, and what they see there.
  clues: { look: string; shows: string }[];
  // The clues that rule an answer out. Nothing speaks against the right one. The
  // lesson is the one that helps to see that.
  answers: { text: string; against: number[]; why: string; lesson?: string }[];
  ending: string;
  // The state of the game: opened clues, crossed out answers and wrong accusations.
  seen: number[];
  out: number[];
  missed: number[];
  // Clues that came with a wrong accusation and cost no look.
  free?: number;
  // When it was solved, and whether the clues left nothing else.
  solved?: number;
  proven?: boolean;
  gaveUp?: boolean;
  // Titles of the cases before, and how many of them were solved.
  old?: string[];
  count?: number;
}
// The lines of one idea on the cheat sheet.
export interface SheetEntry {
  time: number;
  idea: string;
  formula?: string;
  code?: string;
  lang?: string;
  // What goes wrong easily, or what went wrong for this learner.
  watch?: string;
  // What the learner wrote instead of the idea.
  own?: string;
  off?: boolean;
}
// Something a learner did not know when they wrote code. Their failed tries showed it.
export interface Gap {
  // The last change, and when it showed for the last time.
  time: number;
  seen: number;
  // How often, and in which lesson the last time.
  times: number;
  lesson: string;
  // What there is to learn, what the code showed, and how it really is.
  idea: string;
  wrong: string;
  right: string;
  // The lesson that taught it already.
  taught?: string;
  // A lesson of its own that would help. It goes when the learner says no.
  offer?: { name: string; can: string; why: string };
  // The lesson that came of it.
  made?: string;
  // The learner said that it is clear.
  clear?: boolean;
}
// Again, hard, good, easy.
export type Grade = 1 | 2 | 3 | 4;
export interface MemoryRecord {
  // Stability in days and difficulty from 1 to 10.
  s: number;
  d: number;
  last: number;
  due: number;
  reps: number;
  lapses: number;
  top: number;
  target?: number;
}
export interface Skip {
  time: number;
  sure: boolean;
}
export type Turn = { lemma: string } | { learner: string } | { pip: string };
export interface Talk {
  time: number;
  turns: Turn[];
  hit: string[];
  asked?: Record<string, number>;
  over?: boolean;
}
export interface Milestone {
  id: string;
  name: string;
  done: boolean;
  note?: string;
  lesson?: string;
}
export interface ProjectIdea {
  title: string;
  task: string;
  kind: "code" | "text";
  steps: string[];
  starter?: string;
}
export interface ProjectData extends Omit<ProjectIdea, "steps"> {
  id: string;
  time: number;
  steps: Milestone[];
  ideas: ProjectIdea[];
  text?: string;
  look?: { time: number; seen: string; next: string };
  finished?: number;
}
export interface Issued {
  time: number;
  ideas: string[];
  seal?: number;
  // The name on it and the numbers it shows, once somebody chose them.
  name?: string;
  show?: string[];
}
export interface Cell {
  cell_type: "code" | "markdown";
  source: string;
}
export interface Notebook {
  name: string;
  cells: Cell[];
}
export interface Target {
  goal?: string;
  background?: string;
  // How Pip should teach, from what the learner said about the course.
  manner?: string;
  minutes?: number;
  deadline?: string;
  // Whether material came with the goal.
  basis?: string;
}
// A file that stays on the device that imported it. The course keeps its name.
export interface OriginalFile {
  id: string;
  name: string;
}
export interface Assignment {
  id: string;
  // Files with the same key are parts of one exercise.
  key: string;
  name: string;
  // A day, or a time in ISO form.
  due?: string | null;
  // Where the deadline was found.
  evidence?: string;
  status: string;
  notes?: string;
  files: OriginalFile[];
}
export interface Course {
  id: string;
  name: string;
  about?: string;
  credit?: string;
  pages: Page[];
  done: string[];
  started?: string[];
  areas?: Area[];
  plan?: Plan;
  tools?: CourseTool[];
  library?: CoursePicture[];
  target?: Target;
  evidence?: Record<string, Evidence[]>;
  gaps?: Record<string, Gap>;
  memory?: Record<string, MemoryRecord>;
  // How likely recalls should succeed. 0.9 unless the learner chose another one.
  retention?: number;
  skipped?: Record<string, Skip>;
  activity?: Record<string, { xp: number; items: string[] }>;
  preferences?: Record<string, { style?: string; time: number }>;
  rewrites?: Record<string, LessonData>;
  // The latest question that Pip wrote for a recall, and the texts of those before.
  fresh?: Record<string, { time: number; check: Check; old?: string[] }>;
  // The cheat sheet, by lesson.
  sheet?: Record<string, SheetEntry>;
  // A case for each finished path.
  cases?: Record<string, Case>;
  scenery?: Record<string, Scene>;
  // Landscapes by path, from earlier versions.
  biomes?: Record<string, string>;
  importSummary?: { skipped: string[] };
  talks?: Record<string, Talk>;
  taught?: Record<string, { time: number; [more: string]: any }>;
  project?: Partial<ProjectData>;
  certificate?: Issued;
  // Results of mock exams: questions, points and how long it took.
  exams?: { time: number; n: number; k: number; spent: number }[];
  // Lessons that were shared as pages in Any, by concept.
  conceptPages?: Record<string, string>;
  notebooks?: Record<string, Notebook[]>;
  assignments?: Assignment[];
  // The whiteboard saved with the course.
  boardCopy?: { objects: { __class__: string }[]; [more: string]: any };
  datasets?: OriginalFile[];
  // The review cards of the first versions, still written for them.
  owls?: {
    cards?: Record<string, { interval: number; due: number }>;
    [more: string]: any;
  };
}
// A course that comes with the app.
export interface BundledCourse {
  id: string;
  name: string;
  about: string;
  credit?: string;
  areas: Area[];
  names: string[];
}

// --- what is saved -------------------------------------------------------------------
export interface Review {
  question: string;
  level: number;
  due: number;
  topic: string;
}
export interface State {
  note: string;
  courses?: Course[];
  // The first course had three steps. Earlier versions still read these.
  step: number;
  k: number;
  score: number;
  missed: boolean;
  // Oral practice on the whiteboard.
  reviews: Review[];
  // The days of a week and the minutes of a day that somebody wants to learn.
  pace?: Pace;
}
export interface Pace {
  days: number;
  minutes: number;
  time: number;
}
// How many saves of each device a state contains.
export type Saves = Record<string, number>;

// --- the tutor -------------------------------------------------------------------------
// "chatgpt" asks OpenAI directly, "codex" through the program of that name.
export type Provider = "claude" | "chatgpt" | "codex" | "router" | "api";
export interface TutorConfig {
  provider: Provider | "";
  url?: string;
  model?: string;
  key?: string;
  useSaved?: boolean;
  // Which of several ChatGPT accounts. The first one has no name.
  account?: string;
}
export type RequestKind = "chat" | "write" | "background";
export interface Usage {
  [count: string]: any;
}
// Where something comes from: a page that a web search returned, or a passage of
// the learner's own material, which has no address.
export interface WebPage {
  url: string;
  title: string;
  own?: Passage;
}
export interface TutorReply {
  answer: string;
  pages?: WebPage[];
  data?: unknown;
  usage?: Usage | null;
}
export interface TutorPrompt {
  system?: string;
  prompt: string;
  schema?: object;
}
export interface TutorRequest extends TutorPrompt {
  image?: string;
  kind?: RequestKind;
  title?: string;
  signal?: AbortSignal;
  // Somebody is waiting for it, or it should at least come before other work.
  urgent?: boolean;
  soon?: boolean;
  // The tutor may search the web, if it can. It then says what it looks for, and
  // whatever it wrote before that was only an announcement.
  research?: boolean;
  // Whoever asks shows the learner a way out, should it fail.
  quiet?: boolean;
  onLooking?: (query: string) => void;
  onText?: (delta: string) => void;
  onJson?: (delta: string) => void;
  // Only this connection, to see whether it works.
  only?: TutorConfig;
  // How often a reply with problems goes back, once if nothing is said.
  repairs?: number;
  // The reply starts anew, because of these problems or with another connection.
  onRepair?: (problems: string[]) => void;
}
// What a model answers is checked by the caller before it is used. Until then
// nobody knows what it is.
export type Reply = any;

// The paintings know two lights, whatever the colours of the page are.
export type Light = "day" | "dusk";
// Says in a few words what is being done, and how much of it is done.
export type Report = (note: string, share?: number) => void;
export interface Work {
  signal?: AbortSignal;
  report?: Report;
}
// A lesson in the order of its course, written or planned. Needs are positions.
export interface Row {
  n: number;
  id: string;
  name: string;
  can: string;
  path: string;
  done: boolean;
  written: boolean;
  needs: number[];
}
// A question that finds out where a course should start.
export interface PlacementQuestion {
  lesson: number;
  uses: number[];
  step: Check;
}
export interface PlacementState {
  list: Row[];
  asked: { q: PlacementQuestion; right: boolean; why?: string }[];
  // The lessons somebody says they know. Otherwise it is about the whole course.
  only?: string[];
}
