// The whiteboard.
import * as engine from "@upmade/engine/dist/components";

// The package has all of these here, but its types only list them for another path.
const {
  defineCustomElementUpmadeEngine,
  UpmadeBrushTool,
  UpmadeTextTool,
  UpmadeLineTool,
  UpmadeSelectionTool,
  UpmadeEraserTool,
  UpmadeText,
  UpmadePath,
  darkTheme,
  lightTheme,
  IndexedDBSyncProvider,
} = engine as unknown as typeof import("@upmade/engine") & {
  defineCustomElementUpmadeEngine(): void;
};
export type Board = HTMLUpmadeEngineElement & {
  // Puts a drawing of the tutor or a text on the board.
  drawCopy(lines: [number, number][][]): Promise<void>;
  pin(text: string): Promise<void>;
};
defineCustomElementUpmadeEngine();
export const makeBoard = (
  container: HTMLElement,
  id: string,
  theme: string,
) => {
  const board = document.createElement("upmade-engine") as Board;
  board.themes = [darkTheme, lightTheme];
  board.theme = theme;
  board.editorId = id;
  board.syncConfig = { providers: [IndexedDBSyncProvider], appStateId: id };
  board.tools = Object.entries({
    selection: UpmadeSelectionTool,
    brush: UpmadeBrushTool,
    text: UpmadeTextTool,
    line: UpmadeLineTool,
    eraser: UpmadeEraserTool,
  }).map(([name, tool]) => ({ name, tool }));
  board.addEventListener("isEngineReady", async () => {
    await board.setActiveTool("brush");
    board.dataset.ready = "yes";
  });
  board.drawCopy = async (paths) => {
    const point = await board.screenToWorld(50, 60);
    const copies = paths.map(
      (line) =>
        new UpmadePath({
          points: line.map(([x, y]) => [x * 2.5, y * 1.5]),
          translateX: point.x + Math.min(...line.map((p) => p[0])) * 2.5,
          translateY: point.y + Math.min(...line.map((p) => p[1])) * 1.5,
          strokeWidth: 3,
        }),
    );
    await board.addObjects(copies);
    await board.selectObjects(copies);
  };
  board.pin = async (text) => {
    const point = await board.screenToWorld(45, 50);
    const item = await board.addObject(
      new UpmadeText({
        text,
        translateX: point.x,
        translateY: point.y,
        fontSize: 18,
        width: 250,
      }),
    );
    await board.selectObjects([item!]);
  };
  container.replaceChildren(board);
  return board;
};
