// The visual language of the experimental visualizations. Colour is never the
// only channel: sides also differ by shape or position, unobserved cells are
// hatched, estimates are dashed and the selection is outlined.

export type Mode = "dark" | "light";
type RGB = [number, number, number];

export const marks = {
  /** Resting bids and aggressive buying. */
  buy: "#3b87cc",
  /** Resting asks and aggressive selling. */
  sell: "#c4621c",
  /** Absorption and other estimated relations between flow and response. */
  absorption: "#b04a86",
} as const;

const surfaces: Record<Mode, { paper: RGB; ink: RGB; quiet: RGB }> = {
  dark: { paper: [23, 13, 17], ink: [246, 236, 224], quiet: [141, 100, 111] },
  light: { paper: [243, 234, 222], ink: [42, 4, 9], quiet: [157, 125, 121] },
};

/** Bordeaux to antique gold to ivory on dark; the reverse direction on light. */
const sequential: Record<Mode, RGB[]> = {
  dark: [
    [23, 13, 17],
    [92, 24, 49],
    [160, 58, 58],
    [204, 134, 70],
    [233, 201, 138],
    [253, 244, 224],
  ],
  light: [
    [243, 234, 222],
    [232, 198, 160],
    [204, 134, 100],
    [160, 58, 70],
    [110, 20, 50],
    [42, 4, 9],
  ],
};
/** Negative is orange (selling, offers); positive is blue (buying, bids). */
const diverging: Record<Mode, RGB[]> = {
  dark: [
    [245, 170, 100],
    [196, 98, 28],
    [66, 60, 66],
    [59, 135, 204],
    [120, 190, 240],
  ],
  light: [
    [112, 50, 8],
    [196, 98, 28],
    [222, 214, 208],
    [59, 135, 204],
    [20, 66, 110],
  ],
};

export const scales = {
  sequential: "Bordeaux to ivory (sequential)",
  monochrome: "Ink density (single hue)",
} as const;
export type Scale = keyof typeof scales;

export const amplitudes = {
  linear: "Linear",
  sqrt: "Square root",
  log: "Logarithmic",
  rank: "Rank among visible cells",
} as const;
export type Amplitude = keyof typeof amplitudes;

const mix = (stops: RGB[], v: number): RGB => {
  const x = Math.max(0, Math.min(1, v)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  return [0, 1, 2].map((k) =>
    Math.round(stops[i][k] + (stops[i + 1][k] - stops[i][k]) * f),
  ) as RGB;
};
export const css = (c: RGB, alpha = 1) =>
  `rgb(${c[0]} ${c[1]} ${c[2]} / ${alpha})`;
export const surface = (mode: Mode) => surfaces[mode];
export function colour(
  mode: Mode,
  v: number,
  kind: "sequential" | "diverging",
  scale: Scale = "sequential",
): RGB {
  if (kind === "diverging") return mix(diverging[mode], (v + 1) / 2);
  return mix(
    scale === "monochrome"
      ? [surfaces[mode].paper, surfaces[mode].ink]
      : sequential[mode],
    v,
  );
}

/** Map magnitudes to [0, 1]; the sign is kept for diverging quantities. */
export function scaler(values: number[], how: Amplitude) {
  const size = values.map(Math.abs);
  const top = size.reduce((a, b) => Math.max(a, b), 0);
  const ranked = how === "rank" ? [...size].sort((a, b) => a - b) : [];
  return {
    top,
    map(v: number) {
      const a = Math.abs(v);
      if (!top || !a) return 0;
      let u: number;
      if (how === "linear") u = a / top;
      else if (how === "sqrt") u = Math.sqrt(a / top);
      else if (how === "log") u = Math.log1p(a) / Math.log1p(top);
      else {
        let lo = 0;
        let hi = ranked.length;
        while (lo < hi) {
          const m = (lo + hi) >> 1;
          if (ranked[m] <= a) lo = m + 1;
          else hi = m;
        }
        u = lo / ranked.length;
      }
      return Math.sign(v) * Math.min(1, u);
    },
  };
}
