// Stage coordinates stay stable across viewport sizes and progress changes.
// Repaint the scenery on changes only. Fireflies use separate compositor layers.
window.paintForest = (
  canvas,
  courseId,
  points,
  states,
  assets,
  day,
  col,
  row,
  R,
  links,
  cells,
  overrides,
  decorations = [],
  scenes = [],
) => {
  const W = 1000,
    H = 650,
    tau = Math.PI * 2;
  let ctx = canvas.getContext("2d");
  canvas.width = W * R;
  canvas.height = Math.round(H * R);
  let seed = 352;
  for (const c of courseId)
    seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  const rand = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
    pick = (a) => a[Math.floor(rand() * a.length)];
  function path(d, f, s, w = 1) {
    let p = new Path2D(d);
    if (f) {
      ctx.fillStyle = f;
      ctx.fill(p);
    }
    if (s) {
      ctx.strokeStyle = s;
      ctx.lineWidth = w;
      ctx.stroke(p);
    }
  }
  function oval(x, y, a, b, c, r = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, a, b, r, 0, tau);
    ctx.fillStyle = c;
    ctx.fill();
  }
  function dot(x, y, a, c) {
    oval(x, y, a, a, c);
  }
  function grad(y, z, ...colors) {
    let g = ctx.createLinearGradient(0, y, 0, z);
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
    return g;
  }
  function halo(x, y, r, c) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, c);
    g.addColorStop(1, "transparent");
    dot(x, y, r, g);
  }
  function at(x, y, s, fn) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s, s);
    fn();
    ctx.restore();
  }
  function pine(x, y, s, light, shade) {
    at(x, y, s, () => {
      oval(3, 0, 16, 5, "#081c2840");
      path("M-2 1L0 -49L3 1Z", "#463443");
      for (let i = 0; i < 4; i++) {
        let b = -6 - i * 12,
          a = 19 - i * 3,
          t = i === 3 ? -70 : b - 29;
        path(
          "M0 " +
            t +
            " Q" +
            -a * 0.4 +
            " " +
            (b - 10) +
            " " +
            -a +
            " " +
            b +
            " Q0 " +
            (b + 6) +
            " " +
            a +
            " " +
            b +
            " Q" +
            a * 0.42 +
            " " +
            (b - 10) +
            " 0 " +
            t,
          shade,
        );
        path(
          "M0 " +
            t +
            " Q" +
            -a * 0.5 +
            " " +
            (b - 10) +
            " " +
            -a +
            " " +
            b +
            " L-4 " +
            (b - 4) +
            " L-6 " +
            b +
            " L3 " +
            (b - 5) +
            "Z",
          light,
        );
      }
    });
  }
  function crown(x, y, s, pink = false, colors) {
    at(x, y, s, () => {
      oval(4, 0, 24, 7, "#10273355");
      path("M-6 2Q-1 -8 -4 -24L-16 -40L0 -28L13 -47L5 -25L6 2Z", "#453345");
      const pal =
        colors ||
        (pink
          ? ["#853e6e", "#cc6184", "#f39a95", "#ffe4ba"]
          : day
            ? ["#347265", "#5b976c", "#98b96f", "#e9d585"]
            : ["#123541", "#1b5955", "#357667", "#66a374"]);
      for (let i = 0; i < 15; i++) {
        let u = rand() * 40 - 20,
          v = -34 - rand() * 18 + Math.abs(u) * 0.35;
        dot(u, v, 10 + rand() * 7, pal[0]);
      }
      for (let i = 0; i < 42; i++) {
        let a = rand() * tau,
          r = Math.sqrt(rand());
        let u = 24 * r * Math.cos(a),
          v = 17 * r * Math.sin(a) - 45;
        dot(u, v, 3 + rand() * 6, pal[v < -48 ? 2 : 1]);
      }
      for (let i = 0; i < 22; i++)
        oval(
          rand() * 42 - 21,
          -48 - rand() * 14,
          1 + rand() * 2,
          1,
          pal[3],
          rand(),
        );
    });
  }
  function land(i, status, drawing) {
    const lit = status === 2,
      done = lit,
      wood = "#573e43",
      trim = "#e8b477",
      roof = "#bd5241",
      lamp = lit ? "#ffde87" : "#516577";
    oval(0, 0, 88, 21, "#04182747");
    oval(-3, -4, 79, 18, day ? "#92b771" : "#48856c");
    if (lit) halo(0, -29, 112, "#ffe07d38");
    function windowAt(x, y, w, h) {
      ctx.fillStyle = wood;
      ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
      ctx.fillStyle = lamp;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = wood;
      ctx.fillRect(x + w / 2 - 1, y, 2, h);
      ctx.fillRect(x, y + h * 0.47, w, 2);
      if (lit) halo(x + w / 2, y + h / 2, w * 1.35, "#ffd96566");
    }
    if (drawing) {
      at(-90, -176, 1.8, () => Scenes.paint(ctx, drawing));
    } else if (i === 0) {
      path("M-53 -4V-58L5 -74L57 -54V-8L13 0Z", "#a96646", wood, 3);
      path("M-50 -4V-58L-17 -97L18 -56V0Z", "#f4bf72", wood, 3);
      path("M23 -86V-117H38V-80Z", "#9a5945", wood, 3);
      path("M20 -116H41", null, trim, 5);
      path(
        "M-67 -50Q-41 -65 -18 -108L35 -98Q44 -68 70 -53L18 -48L-17 -92L-52 -47Z",
        roof,
        wood,
        3,
      );
      for (let j = 0; j < 4; j++)
        path(
          "M" + (-4 + j * 9) + " " + (-96 + j * 11) + "l48 7",
          null,
          "#772e405c",
          3,
        );
      path("M-64 -51L-18 -105L23 -49", null, "#ffb960", 5);
      path("M-29 -2V-24A12 12 0 012 -24V-1Z", wood);
      windowAt(-23, -29, 16, 17);
      windowAt(29, -38, 17, 21);
      dot(-16, -57, 10, wood);
      dot(-16, -57, 7, lamp);
      path("M-37 0L1 3M-43 5L4 8", null, trim, 4);
    } else if (i === 1) {
      path(
        "M-58 -5V-68H52V-6Q-3 10 -58 -5Z",
        grad(-65, 4, "#a96452", "#ffc177"),
        wood,
        3,
      );
      path(
        "M-62 -66A59 57 0 0156 -66Z",
        grad(-130, -62, "#84d2be", "#276575"),
        wood,
        4,
      );
      for (let j of [-44, -25, 0, 25, 44])
        path("M-4 -123Q" + j + " -116 " + j + " -67", null, "#193d546e", 2.5);
      path("M-67 -66Q-4 -58 62 -66M-61 -58Q-4 -50 56 -58", null, "#ffca73", 5);
      path("M-3 -124V-144", null, trim, 3);
      dot(-3, -144, 4, "#ffde83");
      at(14, -94, 1, () => {
        ctx.rotate(-0.53);
        path("M0 -7L54 -13V13L0 7Z", "#455571", wood, 3);
        path("M45 -14V14M10 -9V9", null, "#efb257", 6);
        oval(55, 0, 5, 13, "#152c49");
        oval(55, -3, 2, 6, "#a4e7e9");
      });
      path("M-17 1V-27A15 15 0 0113 -27V1Z", wood);
      windowAt(-11, -28, 18, 23);
      windowAt(-47, -41, 14, 22);
      windowAt(28, -41, 14, 22);
      path("M-21 2H17M-27 8H23", null, trim, 5);
    } else if (i === 2) {
      path(
        "M-38 0L-24 -84H23L38 0Q0 10 -38 0Z",
        lit ? "#efd296" : "#8ba9a5",
        wood,
        3,
      );
      path("M-37 -78L0 -119L37 -78Z", lit ? roof : "#536581", wood, 3);
      windowAt(-7, -41, 14, 18);
      path("M-11 0V-12A11 11 0 0111 -12V0", wood);
      at(0, -76, 1, () => {
        ctx.rotate(0.55);
        for (let n = 0; n < 4; n++) {
          ctx.rotate(Math.PI / 2);
          path("M0 0V-72", null, wood, 5);
          path("M2 -70H18L10 -19H2Z", lit ? "#ffe5ab" : "#b0c6c0", wood, 2);
          for (let j = 25; j < 70; j += 10)
            path("M2 " + -j + "h10", null, "#9b7956", 1.8);
        }
        dot(0, 0, 8, "#da9a55");
      });
    } else if (i === 4) {
      path("M-54 0V-71H54V0Z", "#f3c080", wood, 3);
      path("M-65 -74L0 -120L65 -74Z", "#74476b", wood, 4);
      path("M-64 -72H64M-56 -4H56M-62 3H62", null, trim, 6);
      for (let x of [-47, -20, 20, 47])
        path("M" + x + " -67v60", null, "#fff0c1", 7);
      windowAt(-39, -52, 12, 25);
      windowAt(27, -52, 12, 25);
      windowAt(-11, -43, 22, 40);
      dot(0, -91, 10, trim);
      dot(0, -91, 6, lamp);
    } else if (i === 5) {
      oval(0, 0, 66, 12, "#57b0bf");
      path("M-73 1Q0 -96 73 1", null, wood, 21);
      path("M-73 0Q0 -97 73 0", null, trim, 12);
      for (let x of [-55, 55]) {
        path("M" + x + " -13v-67", null, wood, 6);
        windowAt(x - 8, -88, 16, 20);
      }
      path("M-55 -74Q0 -54 55 -74", null, wood, 3);
    } else if (i >= 6) {
      const ink = "#302e47",
        ivory = "#fff2cb",
        rose = "#fa8c87",
        honey = "#ffc354",
        teal = "#5ac6c2";
      const draw = (d, f) => path(d, f, ink, 4);
      const line = (d, c = ink, w = 4) => path(d, null, c, w);
      const eye = (x, y, r = 6) => {
        dot(x, y, r, ink);
        dot(x - r * 0.28, y - r * 0.35, r * 0.32, "white");
      };
      const coin = (x, y) => {
        dot(x, y, 15, ink);
        dot(x, y, 12, honey);
        dot(x, y, 8, "#ce722f");
        line(`M${x} ${y - 4}v8`, ivory, 3);
      };
      switch (ForestPlan.assets[i]) {
        case "piggy bank":
          line("M-60 -55C-107 -43 -93 -90 -80 -72Q-74 -62 -99 -64", rose, 6);
          draw("M-48 -35V-3H-23L-18 -26H24L27 -3H49V-42Z", rose);
          draw("M-69 -52C-70 -117 52 -117 61 -55C72 4 -71 4 -69 -52Z", rose);
          draw("M20 -82Q23 -114 51 -107L45 -78", "#ef6c76");
          line("M-34 -90h38", ink, 7);
          eye(34, -63);
          oval(57, -45, 22, 16, ink);
          oval(57, -45, 19, 13, "#ffbfaa");
          dot(51, -45, 3, ink);
          dot(64, -45, 3, ink);
          coin(-16, -116);
          coin(-33, -150);
          line("M8 -146v15M1 -139h14", ivory, 3);
          break;
        case "flying whale":
          line("M-36 -79L-13 -21M32 -83L11 -21", ivory);
          draw("M-20 -32H19L14 -4H-13Z", honey);
          line("M-21 -31H20", trim, 7);
          draw(
            "M-58 -97Q-64 -113 -87 -113Q-79 -94 -67 -92Q-86 -81 -82 -66Q-61 -67 -53 -83C-22 -41 79 -51 75 -103C70 -156 -5 -147 -19 -118Q-37 -86 -58 -97Z",
            "#599acb",
          );
          path("M-41 -78Q15 -88 71 -100C71 -62 12 -46 -41 -78Z", ivory);
          line("M41 -94Q60 -87 72 -100");
          eye(43, -108);
          draw("M7 -85Q-7 -50 -32 -66L-7 -91", "#397eaa");
          line(
            "M12 -139Q-3 -174 -18 -154M13 -140Q28 -178 45 -162M13 -142V-171",
            teal,
            6,
          );
          dot(51, -151, 4, teal);
          dot(-24, -143, 4, teal);
          break;
        case "snail house":
          draw(
            "M-83 -7Q-57 -36 21 -34Q43 -43 43 -71Q79 -91 74 -44Q69 -8 36 -4Z",
            "#a5cf78",
          );
          line("M49 -61L40 -94M66 -61L81 -89", ink, 5);
          for (const [x, y] of [
            [40, -94],
            [81, -89],
          ]) {
            dot(x, y, 12, ink);
            dot(x, y, 9, ivory);
            eye(x + 2, y, 5);
          }
          line("M52 -55q7 8 15 0", ink, 3);
          draw("M-64 -22V-83L-17 -111L23 -78V-23Z", honey);
          draw("M-78 -75L-26 -134L32 -76Z", roof);
          line(
            "M-18 -50C-9 -63 5 -33 -25 -34C-61 -34 -44 -82 -16 -74Q10 -69 12 -43",
            wood,
            6,
          );
          dot(-25, -91, 10, ivory);
          eye(-25, -91, 6);
          break;
        case "watchtower":
          draw("M-42 -3L-25 -104H26L44 -3Z", ivory);
          path(
            "M-30 -83L28 -100L32 -75L-34 -55ZM-36 -36L35 -57L39 -34L-40 -11Z",
            roof,
          );
          draw("M-49 -85H50V-72H-49Z", honey);
          draw("M-55 -119Q-3 -183 56 -119Q6 -50 -55 -119Z", ivory);
          dot(7, -119, 26, teal);
          eye(12, -119, 16);
          line("M-35 -137l-12 -17M0 -148v-21M35 -137l12 -17");
          windowAt(-6, -24, 14, 21);
          break;
        case "dice castle":
          for (const [x, y, r, n] of [
            [-33, -35, 0, 5],
            [31, -35, 0, 2],
            [4, -99, 0.25, 3],
          ]) {
            at(x, y, 1, () => {
              ctx.rotate(r);
              draw(
                "M-32 -24Q-32 -32 -24 -32H24Q32 -32 32 -24V24Q32 32 24 32H-24Q-32 32 -32 24Z",
                n === 3 ? rose : ivory,
              );
              for (const k of [-1, 1]) {
                dot(16 * k, -16 * k, 6, ink);
                if (n === 5) dot(16 * k, 16 * k, 6, ink);
              }
              if (n !== 2) dot(0, 0, 6, ink);
            });
          }
          line("M0 -125V-169");
          draw("M0 -169L38 -157L0 -145Z", honey);
          break;
        case "rabbit hat":
          for (const sign of [-1, 1]) {
            oval(sign * 23, -117, 15, 44, ink, sign * 0.29);
            oval(sign * 23, -117, 12, 40, ivory, sign * 0.29);
            oval(sign * 23, -117, 6, 31, rose, sign * 0.29);
          }
          oval(0, -80, 45, 36, ink);
          oval(0, -80, 41, 33, ivory);
          eye(-18, -87);
          eye(18, -87);
          path("M-6 -80H6L0 -73Z", rose);
          draw("M-50 -61H50L39 -3H-39Z", "#775695");
          path("M-43 -31H43L41 -15H-41Z", honey);
          oval(0, -60, 73, 11, ink);
          for (const sign of [-1, 1]) {
            oval(sign * 29, -61, 12, 10, ivory);
            draw(
              `M${sign * 61} -122l5 13 12 4 -12 5 -5 13 -4 -13 -12 -5 12 -4Z`,
              honey,
            );
          }
          break;
        case "bookworm":
          for (const [x, y, c] of [
            [-59, -30, rose],
            [-70, -59, teal],
            [-52, -88, honey],
          ]) {
            draw(`M${x} ${y}h120v28h-120q-12 -14 0 -28Z`, c);
            path(`M${x + 24} ${y + 6}h94v16h-94Z`, ivory);
            line(`M${x + 9} ${y + 5}v17`, ivory, 3);
          }
          line("M-30 -95Q-48 -141 1 -126", ink, 30);
          line("M-30 -95Q-48 -141 1 -126", "#a2cd55", 23);
          dot(17, -123, 32, ink);
          dot(17, -123, 28, "#b8db66");
          for (const x of [6, 36]) {
            dot(x, -129, 16, ink);
            dot(x, -129, 12, ivory);
            eye(x + 2, -126);
          }
          line("M14 -108q8 6 14 -1", ink, 3);
          break;
      }
    } else {
      crown(0, -4, 1.98, true);
      path("M-10 -5V-20A10 10 0 0110 -20V-5Z", wood);
      dot(0, -18, 5, lamp);
    }
    for (let j = 0; j < 28; j++) {
      let x = (rand() > 0.5 ? 1 : -1) * (46 + rand() * 35),
        y = rand() * 14 - 10;
      dot(x, y, 3 + rand() * 5, pick(["#245e55", "#499268", "#749e62"]));
      if (done || j % 6 === 0)
        dot(x, y - 5, 2.4, pick(["#fff1ad", "#fca9ac", "#fdd379"]));
    }
    if (done) at(drawing ? -53 : 0, 0, 1, () => {
      path("M-67 1V-61", null, trim, 3);
      path("M-66 -60H-38L-46 -50L-38 -40H-66Z", "#65db9a", wood, 1.4);
      path("M-61 -51l4 4 8-8", null, "#174332", 3);
    });
  }
  ctx.setTransform(R, 0, 0, canvas.height / H, 0, 0);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // Evaluate the ground in world space. Adjacent tiles share river samples
  // and reproduce each other's border trees from the same jittered grid.
  const X = col * W,
    Y = row * H,
    base = seed;
  ctx.translate(-X, -Y);
  const wave = (x, y) =>
    Math.sin(x * 0.006 + (base % 127)) +
    Math.cos(y * 0.014 + x * 0.005) +
    Math.sin(y * 0.007 - x * 0.009);
  // The same height samples drive hill shading, rock outcrops and tree density.
  // Include one sample beyond each edge so filtering agrees on both sides.
  const biomes = {
    woodland: {
      ground: day ? [121, 166, 96] : [39, 80, 81],
      relief: 0.5,
      trees: 0.39,
    },
    autumn: {
      ground: day ? [207, 156, 77] : [112, 69, 62],
      relief: 0.65,
      trees: 0.29,
    },
    alpine: {
      ground: day ? [166, 194, 206] : [67, 88, 124],
      relief: 1.55,
      trees: 0.21,
    },
    marsh: {
      ground: day ? [77, 155, 146] : [34, 83, 98],
      relief: 0.17,
      trees: 0.14,
    },
  };
  function biome(i, j) {
    const region = cells.get(i + "," + j)?.path;
    const type = region && (overrides?.[region.source] || region.biome);
    if (Object.hasOwn(biomes, type)) return type;
    const hash = Math.imul(i, 15173) ^ Math.imul(j, 7139) ^ base;
    return Object.keys(biomes)[(hash >>> 0) % 4];
  }
  const altitude = (x, y) =>
    wave(x, y) * 0.44 +
    0.33 * Math.cos(x * 0.023 + y * 0.017) +
    0.18 * Math.sin(y * 0.048 - x * 0.015);
  const heightMap = document.createElement("canvas");
  const step = R < 0.65 ? 10 : 5,
    nx = W / step,
    ny = H / step;
  heightMap.width = nx + 2;
  heightMap.height = ny + 2;
  const relief = heightMap.getContext("2d"),
    pixels = relief.createImageData(nx + 2, ny + 2);
  const around = [];
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) around.push(biomes[biome(col + i, row + j)]);
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let j = -1; j <= ny; j++)
    for (let i = -1; i <= nx; i++) {
      const x = X + (i + 0.5) * step,
        y = Y + (j + 0.5) * step;
      const u = (x - X) / W - 0.5,
        v = (y - Y) / H - 0.5;
      const a = smooth(Math.max(0, Math.abs(u) - 0.32) / 0.36),
        b = smooth(Math.max(0, Math.abs(v) - 0.31) / 0.38);
      const dx = Math.sign(u),
        dy = Math.sign(v) * 3;
      const h = altitude(x, y);
      const shade =
        (altitude(x + 8, y + 12) - altitude(x - 8, y - 12)) * 25 +
        Math.round(h * 4) * 3.5;
      const k = 4 * ((j + 1) * (nx + 2) + i + 1);
      for (let n = 0; n < 3; n++) {
        const color = (region) =>
          region.ground[n] +
          shade * region.relief +
          (region === biomes.alpine
            ? Math.max(0, h - 0.6) * 84
            : region === biomes.marsh && h < -0.3
              ? -22
              : 0);
        pixels.data[k + n] =
          (1 - b) * ((1 - a) * color(around[4]) + a * color(around[4 + dx])) +
          b *
            ((1 - a) * color(around[4 + dy]) + a * color(around[4 + dx + dy]));
      }
      pixels.data[k + 3] = 255;
    }
  relief.putImageData(pixels, 0, 0);
  ctx.drawImage(heightMap, X - step, Y - step, W + step * 2, H + step * 2);
  seed = (base ^ Math.imul(col, 90371) ^ Math.imul(row, 43499)) >>> 0;
  const river = (x, r = row) =>
    r % 2
      ? Infinity
      : r * H +
        80 +
        36 * Math.sin(x * 0.005 + (base % 67) + r * 57) +
        14 * Math.cos(x * 0.012 - r);
  if (Number.isFinite(river(X))) {
    ctx.beginPath();
    for (let x = X - 20; x <= X + W + 20; x += 10) ctx.lineTo(x, river(x));
    for (const [w, c] of [
      [61, "#102d3844"],
      [52, day ? "#d1c592" : "#53746b"],
      [42, day ? "#64b4bd" : "#266280"],
      [34, day ? "#45999e" : "#1c4968"],
    ]) {
      ctx.lineWidth = w;
      ctx.strokeStyle = c;
      ctx.stroke();
    }
    for (let i = 0; i < 120; i++) {
      let x = X + rand() * W;
      oval(x, river(x) + rand() * 28 - 14, rand() * 8, 0.95, "#bdeaf04a");
    }
  }
  for (let j = 0; j < 600 * R; j++) {
    const x = X + rand() * W,
      y = Y + rand() * H;
    if (Math.abs(y - river(x)) < 30) continue;
    oval(x, y, rand() * 4 + 1, 1.3, j % 13 ? "#aad58a55" : "#ffc67f99", -0.55);
  }
  const trees = [];
  for (let j = Math.floor((Y - 80) / 36); j <= (Y + H + 140) / 36; j++) {
    for (let i = Math.floor((X - 100) / 36); i <= (X + W + 100) / 36; i++) {
      seed = (base ^ Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
      const x = (i + rand()) * 36,
        y = (j + rand()) * 36;
      const density = wave(x, y);
      const type = biome(
        Math.floor((x + wave(x, y) * 46) / W),
        Math.floor((y + wave(y, x) * 25) / H),
      );
      const bank = river(x, Math.floor(y / H));
      if (Math.abs(y - bank) < 26) continue;
      const stone = type === "alpine" && altitude(x, y) > 0.56;
      if (rand() > biomes[type].trees + density * 0.12) continue;
      const z = 0.42 + rand() * 0.85;
      trees.push([x, y, z, seed, type, stone]);
    }
  }
  trees.sort((a, b) => a[1] - b[1]);
  for (const [x, y, z, s, type, stone] of trees) {
    seed = s;
    if (stone) {
      at(x, y, z, () => {
        oval(0, 0, 28, 8, "#13294144");
        path("M-28 0L-8 -31L1 -24L9 -46L32 0Z", day ? "#687c96" : "#314565");
        path(
          "M-28 0L-8 -31L-8 -4ZM-10 -5L9 -46L14 -9Z",
          day ? "#b5cee0" : "#809bbe",
        );
        path("M1 -28L9 -46L19 -26L8 -31Z", "#daeffe");
      });
    } else if (type === "alpine")
      pine(x, y, z, day ? "#c3e5e3" : "#7cabc2", "#263958");
    else if (type === "marsh") {
      at(x, y, z, () => {
        oval(0, 0, 21, 6, "#8acac688");
        path("M-9 0L-14 -24L-1 -5L0 -29L6 -6L16 -19L9 0Z", "#89ad60");
        dot(0, -29, 3, "#f1ae72");
      });
    } else if (type === "autumn") {
      if (rand() < 0.55)
        crown(x, y, z, false, ["#602e39", "#ab4931", "#db7438", "#ffc35c"]);
      else pine(x, y, z, "#cb8348", "#6f3835");
    } else if (rand() < 0.09) crown(x, y, z, rand() < 0.09);
    else
      pine(
        x,
        y,
        z,
        ...pick(
          day
            ? [
                ["#619664", "#245b53"],
                ["#4b8270", "#174d4a"],
                ["#92ae56", "#317357"],
              ]
            : [
                ["#26665c", "#0c3442"],
                ["#1b4e56", "#102e40"],
                ["#3a7560", "#123f46"],
                ["#315471", "#1b334d"],
              ],
        ),
      );
  }
  for (const [a, b] of links) {
    if (
      Math.min(a.x, b.x) > X + W + 15 ||
      Math.min(a.y, b.y) > Y + H + 190 ||
      Math.max(a.x, b.x) < X - 15 ||
      Math.max(a.y, b.y) < Y - 15
    )
      continue;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const line =
      Math.abs(b.x - a.x) > Math.abs(b.y - a.y)
        ? `M${a.x} ${a.y} C${mx} ${a.y - 175} ${mx} ${b.y - 175} ${b.x} ${b.y}`
        : `M${a.x} ${a.y} C${a.x} ${my} ${b.x} ${my} ${b.x} ${b.y}`;
    path(line, null, "#14323999", 19);
    ctx.setLineDash([6, 12]);
    path(line, null, "#ffdd9c", 5);
    ctx.setLineDash([]);
  }
  ctx.translate(X, Y);
  for (const [x, y] of points)
    halo(x, y - 48, 130, day ? "#accc7f" : "#387064");
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1],
      [u, v] = points[i],
      dx = u - x,
      dy = v - y;
    // Sweep around the sides of steep climbs instead of repeating an S bend.
    const bend = ((base + col + row + i) % 2 ? 1 : -1) * 0.18;
    const trail = `M${x} ${y} Q${(x + u) / 2 - dy * bend} ${(y + v) / 2 + dx * bend} ${u} ${v}`;
    const learned = states[i - 1] === 2;
    path(trail, null, "#15394380", 24);
    path(trail, null, learned ? "#c29762" : "#6a8276", 16);
    path(trail, null, learned ? "#eec585" : "#96a18a", 11);
    ctx.setLineDash([1, 14]);
    path(trail, null, learned ? "#fff5b4" : "#374859", 4);
    ctx.setLineDash([]);
  }
  points.forEach(([x, y], i) => {
    if (decorations[i])
      at(x + 60, y - 102, 0.46, () => {
        dot(50, 50, 73, "#162b40");
        dot(50, 50, 67, states[i] === 2 ? "#fff0c1" : "#d0d6df");
        badges.paint(ctx, decorations[i]);
      });
    // Each landmark owns its random stream so changing one never rearranges the others.
    seed = 217 + i;
    at(x, y - 5, points.length > 4 ? 0.85 : 1, () => {
      if (states[i] === 2) return land(assets[i], states[i], scenes[i]);
      // Filter the finished sprite once, rather than filtering every brush stroke.
      const scene = ctx;
      const tile = document.createElement("canvas");
      tile.width = tile.height = 512;
      ctx = tile.getContext("2d");
      ctx.setTransform(2, 0, 0, 2, 256, 400);
      land(assets[i], states[i], scenes[i]);
      ctx = scene;
      ctx.filter =
        "grayscale(100%) brightness(" + (states[i] ? "110%" : "86%") + ")";
      ctx.drawImage(tile, -128, -200, 256, 256);
    });
  });
};
window.drawPip = function owl(c, x, y, u, t) {
  c.save();
  c.translate(x, y);
  c.scale(u, u);
  c.lineWidth = 2;
  c.strokeStyle = "#523c3e";
  c.lineJoin = "round";
  for (let n of [-1, 1]) {
    c.save();
    c.scale(n, 1);
    c.rotate(Math.sin(t * 0.012) * 0.48);
    let p = new Path2D("M8 -3Q23 -19 40 -14Q38 -5 30 -5Q31 1 24 2Q24 9 10 8Z");
    c.fillStyle = "#be7456";
    c.fill(p);
    c.stroke(p);
    c.restore();
  }
  let p = new Path2D(
    "M-16 -19L-5 -14Q0 -16 5 -14L16 -19Q13 -10 17 -1Q20 21 0 20Q-20 21 -17 -1Z",
  );
  c.fillStyle = "#d5915c";
  c.fill(p);
  c.stroke(p);
  function circle(x1, y1, r, k) {
    c.beginPath();
    c.arc(x1, y1, r, 0, Math.PI * 2);
    c.fillStyle = k;
    c.fill();
  }
  for (let n of [-1, 1]) {
    circle(n * 7, -3, 8, "#fff2cd");
    circle(n * 6, -3, 3.8, "#2a2434");
    circle(n * 6 - 1, -4, 1.3, "#fff");
  }
  c.fillStyle = "#ffcb59";
  c.fill(new Path2D("M-3 1H3L0 6Z"));
  c.fillStyle = "#fff0c1";
  c.fillRect(-10, 8, 20, 12);
  c.stroke(new Path2D("M-10 8L0 15L10 8"));
  c.restore();
};
