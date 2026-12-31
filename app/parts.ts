// The parts by name, for the browser tests and for trying something in the console.
import { App } from "./app.ts";
import { assignments } from "./assignments.ts";
import { Blocks } from "./blocks.ts";
import { Case } from "./case.ts";
import { Certificate } from "./certificate.ts";
import { CloudRun } from "./cloud.ts";
import { Commons } from "./commons.ts";
import { codeEditor, codeGap, programOf, wholeProgram } from "./code.ts";
import { courseMap } from "./course-map.ts";
import { CourseMap } from "./course.ts";
import { Courses } from "./courses.ts";
import { h, math } from "./dom.ts";
import { Gaps } from "./gaps.ts";
import { tutorHistory } from "./history.ts";
import { Journal } from "./journal.ts";
import { Journey } from "./journey.ts";
import { Languages } from "./languages.ts";
import { Lesson } from "./lesson.ts";
import { Listen } from "./listen.ts";
import { Figures } from "./figures.ts";
import { Flight } from "./flight.ts";
import { Library } from "./library.ts";
import { Material } from "./material.ts";
import { showMath } from "./math.ts";
import { Memory } from "./memory.ts";
import { Objection } from "./objection.ts";
import { openPythonNotebook } from "./notebook.ts";
import { Pip } from "./pip.ts";
import { Placement } from "./placement.ts";
import { Player } from "./player.ts";
import { Plugins } from "./plugins.ts";
import { LocalPython } from "./plugins/pytorch.ts";
import { Progress } from "./progress.ts";
import { Recall } from "./recall.ts";
import { Remind } from "./remind.ts";
import { Replan } from "./replan.ts";
import { Search } from "./search.ts";
import { Sources } from "./sources.ts";
import { Sure } from "./sure.ts";
import { courseTutor, studyPage } from "./studio.ts";
import { clean, painted } from "./svg.ts";
import { Talks } from "./talks.ts";
import { Clues } from "./clues.ts";
import { CodeTask } from "./task.ts";
import { Theme } from "./theme.ts";
import { Tools } from "./tools.ts";
import { Toolsmith } from "./toolsmith.ts";
import { Travel } from "./travel.ts";
import { Tutor } from "./tutor.ts";
import { Updates } from "./updates.ts";
import { voiceIO } from "./voice.ts";
import { Ways } from "./ways.ts";
import { Words } from "./words.ts";
import { Writer } from "./writer.ts";
import { setState, state } from "./state.ts";

Object.assign(window, {
  App,
  Blocks,
  Drawings: { clean, painted },
  Case,
  Certificate,
  Clues,
  CloudRun,
  CodeTask,
  Commons,
  CourseMap,
  Courses,
  Journal,
  Journey,
  Languages,
  Lesson,
  Listen,
  Flight,
  Library,
  LocalPython,
  Figures,
  Gaps,
  Material,
  Memory,
  Objection,
  Pip,
  Placement,
  Player,
  Plugins,
  Progress,
  Recall,
  Remind,
  Replan,
  Search,
  Sources,
  Sure,
  Talks,
  Theme,
  Tools,
  Toolsmith,
  Travel,
  Tutor,
  Updates,
  Ways,
  Words,
  Writer,
  assignments,
  codeEditor,
  codeGap,
  courseMap,
  courseTutor,
  h,
  math,
  openPythonNotebook,
  programOf,
  showMath,
  studyPage,
  tutorHistory,
  voiceIO,
  wholeProgram,
});
Object.defineProperty(window, "state", { get: () => state, set: setState });
