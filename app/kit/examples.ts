// Two finished tools, exactly as a tutor has to hand them in. The instructions show them,
// and the tests run them, so what the instructions show always works.
export const BEAM = String.raw`~~~js
// Weights on a beam that turns around its middle.
// How hard one side pulls: weight times distance, added up.
const pull = (setup, at, side) =>
  setup.weights.reduce((sum, w, i) => sum + (at[i] === null ? 0 : Math.max(0, side * at[i] * w.kg)), 0);
const turn = (setup, at) => pull(setup, at, 1) - pull(setup, at, -1);

tool({
  start: (setup) => ({ at: setup.weights.map((w) => w.at ?? null) }),

  show(root, { setup, state, change, locked }) {
    const reach = setup.reach || 5,
      X = (at) => 240 + at * (190 / reach),
      picture = kit.svg("svg", { viewBox: "0 0 480 250" }),
      left = kit.readout("weight × distance, left"),
      right = kit.readout("weight × distance, right");
    root.append(picture, kit.el("div", { class: "row" }, left, right));

    function draw() {
      const angle = Math.max(-14, Math.min(14, turn(setup, state.at) * 2));
      left.show(kit.number(pull(setup, state.at, -1)));
      right.show(kit.number(pull(setup, state.at, 1)));
      picture.replaceChildren(
        kit.svg("path", { d: "M240 120l-26 60h52z", fill: "var(--soft)", stroke: "var(--ink)", "stroke-width": 2 }),
        kit.svg(
          "g",
          { transform: "rotate(" + angle + " 240 116)" },
          kit.svg("rect", { x: 40, y: 110, width: 400, height: 10, rx: 5, fill: "var(--ink)" }),
          Array.from({ length: 2 * reach + 1 }, (_, i) =>
            i !== reach && kit.svg("text", { x: X(i - reach), y: 138, "text-anchor": "middle" }, Math.abs(i - reach)),
          ),
          setup.weights.map((w, i) => state.at[i] !== null && weight(w, i, X(state.at[i]), 108)),
        ),
        // What is not on the beam waits below it.
        ...setup.weights.map((w, i) => (state.at[i] === null ? weight(w, i, 60 + i * 72, 240) : "")),
      );
    }
    function weight(w, i, x, y) {
      const size = 26 + 5 * Math.sqrt(w.kg),
        g = kit.svg(
          "g",
          { role: "button", "aria-label": w.kg + " kg, " + (state.at[i] === null ? "not on the beam" : "at " + state.at[i]) },
          kit.svg("rect", { x: x - size / 2, y: y - size, width: size, height: size, rx: 6, fill: w.fixed ? "var(--dim)" : "var(--accent)" }),
          kit.svg("text", { x, y: y - size / 2 + 5, "text-anchor": "middle", style: "fill:var(--paper)" }, w.kg),
        );
      return kit.drag(g, {
        svg: picture,
        disabled: locked || w.fixed,
        at: () => [x, y],
        step: 190 / reach,
        move(x) {
          const at = Math.round((x - 240) / (190 / reach));
          state.at[i] = Math.abs(at) > reach ? null : at;
          change(state);
          draw();
        },
      });
    }
    draw();
  },

  judge(state, goal, setup) {
    const sum = turn(setup, state.at),
      rows = [
        {
          ok: Math.abs(sum) < 1e-9,
          text: Math.abs(sum) < 1e-9 ? "The beam is level." : "The beam tips to the " + (sum > 0 ? "right" : "left") + ".",
        },
      ];
    if (goal.all) {
      const left = state.at.filter((x) => x === null).length;
      rows.push({ ok: !left, text: left ? "Not on the beam yet: " + left + "." : "All weights are on the beam." });
    }
    return rows;
  },

  describe: (state, setup) =>
    setup.weights.map((w, i) => w.kg + " kg " + (state.at[i] === null ? "is not on the beam" : "at " + state.at[i])).join(", ") +
    ". Weight times distance is " + pull(setup, state.at, -1) + " on the left and " + pull(setup, state.at, 1) + " on the right.",
});
~~~
~~~guide
A beam with weights. Positions are metres from the middle, negative on the left.
setup: { "reach": 5, "weights": [{ "kg": 3, "at": -2, "fixed": true }, { "kg": 2 }] }
  reach: whole metres to each side, 2 to 8. weights: 1 to 5. Without "at" a weight waits below the beam. "fixed" ones cannot be moved.
state: { "at": [-2, 3] } the position of each weight in the order of setup, a whole number or null for not on the beam.
goal: { "all": true } The beam has to be level. With "all" every weight has to be on it as well.
~~~
~~~samples
[
  { "setup": { "reach": 5, "weights": [{ "kg": 3, "at": -2, "fixed": true }, { "kg": 2 }] }, "goal": { "all": true }, "solved": { "at": [-2, 3] }, "wrong": [{ "at": [-2, 2] }, { "at": [-2, null] }] },
  { "setup": { "reach": 4, "weights": [{ "kg": 1, "at": 4, "fixed": true }, { "kg": 4 }, { "kg": 2 }] }, "goal": { "all": true }, "solved": { "at": [4, -2, 2] }, "wrong": [{ "at": [4, -1, null] }] }
]
~~~`;

export const WEB = String.raw`~~~js
// A food web. An arrow leads from what is eaten to who eats it.
const fed = (setup, wires) => {
  // Whoever is reached from a plant gets energy.
  const has = new Set(setup.living.filter((x) => x.plant).map((x) => x.id));
  for (let more = true; more; ) {
    more = false;
    for (const { from, to } of wires) {
      const [a, b] = [from.split(".")[0], to.split(".")[0]];
      if (has.has(a) && !has.has(b)) more = !!has.add(b);
    }
  }
  return has;
};

tool({
  start: (setup) => ({
    parts: setup.living.map((x) => ({ id: x.id, kind: "living", x: x.x, y: x.y, plant: !!x.plant, fixed: true })),
    wires: [],
  }),

  show(root, { setup, state, change, locked }) {
    root.append(
      kit.board({
        size: [16, 9],
        wires: "arrows",
        locked,
        state,
        change,
        kinds: {
          living: {
            name: "Living thing",
            size: [4, 2],
            ports: [[0, 1], [4, 1]],
            draw: (part) => [
              kit.svg("rect", { x: 1, y: 1, width: 78, height: 38, rx: part.plant ? 19 : 8, fill: "var(--paper)" }),
              kit.svg("text", { x: 40, y: 25, "text-anchor": "middle" }, part.id),
            ],
          },
        },
        live: (state) => ({
          parts: Object.fromEntries([...fed(setup, state.wires)].map((id) => [id, { tone: "good" }])),
        }),
      }),
    );
  },

  judge(state, goal) {
    const drawn = state.wires.map((w) => w.from.split(".")[0] + ">" + w.to.split(".")[0]),
      wanted = goal.arrows.map(([a, b]) => a + ">" + b),
      found = wanted.filter((x) => drawn.includes(x)).length,
      extra = drawn.filter((x) => !wanted.includes(x));
    return [
      { ok: found === wanted.length, text: found + " of " + wanted.length + " arrows are there." },
      {
        ok: !extra.length,
        text: extra.length ? "One arrow does not belong there: " + extra[0].replace(">", " to ") + "." : "No arrow is wrong.",
      },
    ];
  },

  describe: (state) =>
    state.wires.length
      ? "Arrows: " + state.wires.map((w) => w.from.split(".")[0] + " to " + w.to.split(".")[0]).join(", ") + "."
      : "No arrows yet.",
});
~~~
~~~guide
A food web. The learner draws arrows from what is eaten to who eats it. Whoever gets energy from a plant turns green.
setup: { "living": [{ "id": "Grass", "plant": true, "x": 0, "y": 3 }, { "id": "Hare", "x": 6, "y": 3 }] }
  living: 2 to 7 of them. "id" is the name on the board, one short word. x is 0 to 12, y is 0 to 7. Each one is 4 wide and 2 high. Leave 2 free between them.
state: { "parts": [...], "wires": [{ "from": "Grass.1", "to": "Hare.0" }] } parts as start() makes them from setup. ".0" is the left side, ".1" the right one.
goal: { "arrows": [["Grass", "Hare"]] } exactly these arrows, from food to eater.
~~~
~~~samples
[
  {"setup": {"living": [{"id": "Grass", "plant": true, "x": 0, "y": 3}, {"id": "Hare", "x": 6, "y": 3}, {"id": "Fox", "x": 12, "y": 3}]}, "goal": {"arrows": [["Grass", "Hare"], ["Hare", "Fox"]]}, "solved": {"parts": [{"id": "Grass", "kind": "living", "x": 0, "y": 3, "plant": true, "fixed": true}, {"id": "Hare", "kind": "living", "x": 6, "y": 3, "plant": false, "fixed": true}, {"id": "Fox", "kind": "living", "x": 12, "y": 3, "plant": false, "fixed": true}], "wires": [{"from": "Grass.1", "to": "Hare.0"}, {"from": "Hare.1", "to": "Fox.0"}]}, "wrong": [{"parts": [{"id": "Grass", "kind": "living", "x": 0, "y": 3, "plant": true, "fixed": true}, {"id": "Hare", "kind": "living", "x": 6, "y": 3, "plant": false, "fixed": true}, {"id": "Fox", "kind": "living", "x": 12, "y": 3, "plant": false, "fixed": true}], "wires": [{"from": "Hare.0", "to": "Grass.1"}]}]},
  {"setup": {"living": [{"id": "Algae", "plant": true, "x": 0, "y": 3}, {"id": "Snail", "x": 6, "y": 0}, {"id": "Fish", "x": 6, "y": 6}, {"id": "Heron", "x": 12, "y": 3}]}, "goal": {"arrows": [["Algae", "Snail"], ["Algae", "Fish"], ["Snail", "Fish"], ["Fish", "Heron"]]}, "solved": {"parts": [{"id": "Algae", "kind": "living", "x": 0, "y": 3, "plant": true, "fixed": true}, {"id": "Snail", "kind": "living", "x": 6, "y": 0, "plant": false, "fixed": true}, {"id": "Fish", "kind": "living", "x": 6, "y": 6, "plant": false, "fixed": true}, {"id": "Heron", "kind": "living", "x": 12, "y": 3, "plant": false, "fixed": true}], "wires": [{"from": "Algae.1", "to": "Snail.0"}, {"from": "Algae.1", "to": "Fish.0"}, {"from": "Snail.1", "to": "Fish.1"}, {"from": "Fish.1", "to": "Heron.0"}]}, "wrong": [{"parts": [{"id": "Algae", "kind": "living", "x": 0, "y": 3, "plant": true, "fixed": true}, {"id": "Snail", "kind": "living", "x": 6, "y": 0, "plant": false, "fixed": true}, {"id": "Fish", "kind": "living", "x": 6, "y": 6, "plant": false, "fixed": true}, {"id": "Heron", "kind": "living", "x": 12, "y": 3, "plant": false, "fixed": true}], "wires": [{"from": "Algae.1", "to": "Snail.0"}, {"from": "Fish.1", "to": "Heron.0"}]}]}
]
~~~`;
