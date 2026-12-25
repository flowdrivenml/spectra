export type Counts = {
  halfLives: number;
  thresholds: number;
  horizons: number;
  liquidity: number;
};

/**
 * Distinct computations per stage for a sweep whose stages depend on:
 * EWMA(half-life), signal(EWMA, threshold), filter(liquidity threshold),
 * labels(horizon), and a final combination of all four parameters.
 */
export function stages(c: Counts) {
  const total = c.halfLives * c.thresholds * c.horizons * c.liquidity;
  const rows = [
    {
      name: "Decode input columns",
      owner: "Spectra",
      depends: "dataset",
      distinct: 1,
    },
    {
      name: "EWMA series",
      owner: "Spectra",
      depends: "half-life",
      distinct: c.halfLives,
    },
    {
      name: "Threshold signal",
      owner: "Spectra",
      depends: "half-life × threshold",
      distinct: c.halfLives * c.thresholds,
    },
    {
      name: "Liquidity mask",
      owner: "Spectra",
      depends: "liquidity threshold",
      distinct: c.liquidity,
    },
    {
      name: "Forward labels",
      owner: "Research side",
      depends: "horizon",
      distinct: c.horizons,
    },
    {
      name: "Combined evaluation",
      owner: "Research side",
      depends: "all four",
      distinct: total,
    },
  ];
  return { total, rows };
}
