// The worked example of every multi-venue feature page, recomputed.
import { expect, test } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { demos } from "../lib/features/demos/multi-venue";
import * as m from "../lib/features/multi-venue-measures";
import {
  bps,
  disagreement,
  median,
  weightedMean,
} from "../lib/features/multistream";
import type { Params } from "../lib/features/types";

const response = m.response;
const root = "content/multi-venue/features/";

/** [expression, expected number (null: compare the string), text on the page] */
type Check = [number | string, number | null, string];
const cases: [string, Check[]][] = [
  [
    "price-discovery/cross-venue-price-basis",
    [[m.sum([100.2, -100]), 0.2, "0.2 currency units"]],
  ],
  ["price-discovery/relative-price-basis", [[bps(100.2, 100), 20, "20 bps"]]],
  [
    "price-discovery/basis-adjusted-price-divergence",
    [[35 - median([18, 22, 20])!, 15, "15 bps"]],
  ],
  [
    "price-discovery/consolidated-mid-price",
    [
      [
        (Math.max(99.9, 100, 99.8) + Math.min(100.2, 100.1, 100.3)) / 2,
        100.05,
        "100.05",
      ],
    ],
  ],
  [
    "price-discovery/consensus-mid-price",
    [[weightedMean([100, 100.2, 100.4], [1, 1, 1])!, 100.2, "100.2"]],
  ],
  [
    "price-discovery/volume-weighted-consensus-price",
    [[weightedMean([100, 100.2, 100.4], [600, 300, 100])!, 100.1, "100.1"]],
  ],
  [
    "price-discovery/liquidity-weighted-consensus-price",
    [[weightedMean([100, 100.2, 100.4], [5, 15, 30])!, 100.3, "100.3"]],
  ],
  [
    "price-discovery/robust-reference-price",
    [
      [median([100, 100.1, 100.2, 103])!, 100.15, "median 100.15"],
      [median([0.15, 0.05, 0.05, 2.85])!, 0.1, "MAD 0.1"],
      [m.avg([100, 100.1, 100.2]), 100.1, "reference is 100.1"],
    ],
  ],
  [
    "price-discovery/cross-venue-price-dispersion",
    [[m.sd([99.9, 100, 100.1]) * 100, 8.16497, "8.165 bps"]],
  ],
  [
    "price-discovery/maximum-price-divergence",
    [[((100.3 - 99.9) / median([99.9, 100, 100.3])!) * 1e4, 40, "40 bps"]],
  ],
  [
    "price-discovery/venue-price-deviation",
    [[bps(100.3, m.avg([99.9, 100.1])), 30, "30 bps"]],
  ],
  [
    "price-discovery/price-convergence-velocity",
    [[Math.abs(10 - 30) / 0.5, 40, "40 bps/s"]],
  ],
  [
    "price-discovery/price-divergence-velocity",
    [[Math.abs(25 - 5) / 0.2, 100, "100 bps/s"]],
  ],
  [
    "price-discovery/cross-venue-return-dispersion",
    [[m.sd([4, 6, -1]), 2.94392, "2.944 bps"]],
  ],
  [
    "price-discovery/lead-lag-score",
    [[(0.2 - 0.02) / (0.2 + 0.02), 0.818182, "0.818"]],
  ],
  ["price-discovery/price-leadership-frequency", [[3 / 4, 0.75, "0.75"]]],
  ["price-discovery/price-discovery-contribution", [[8 / (2 + 8), 0.8, "0.8"]]],
  [
    "price-discovery/information-share",
    [
      [m.informationShare(-0.1, 0.3, 1, 1, 0.5)[0], 0.942308, "0.942"],
      [m.informationShare(-0.1, 0.3, 1, 1, 0.5)[1], 0.519231, "0.519"],
      [m.componentShare(-0.1, 0.3)[0], 0.75, "0.75"],
    ],
  ],
  [
    "price-discovery/component-share",
    [
      [m.componentShare(-0.1, 0.3)[0], 0.75, "0.75"],
      [m.componentShare(-0.1, 0.3)[1], 0.25, "0.25"],
    ],
  ],
  ["price-discovery/leadership-persistence", [[3 / 5, 0.6, "0.6"]]],
  [
    "price-discovery/leadership-transition-frequency",
    [[2 / (5 * 10), 0.04, "0.04"]],
  ],
  [
    "order-flow/consolidated-order-flow-imbalance",
    [
      [m.ofi([100, 10, 101, 8], [100, 15, 101, 6]), 7, "e=+7"],
      [7 + -4, 3, "consolidated value is 3"],
    ],
  ],
  [
    "order-flow/consolidated-cumulative-volume-delta",
    [
      [2 + -1, 1, "1, -2, 2"],
      [2 - 1 + (-1 - 2), -2, "-2"],
      [2 - 1 + 3 + (-1 - 2 + 1), 2, "2"],
    ],
  ],
  [
    "order-flow/consolidated-aggressive-buy-volume",
    [[m.sum([2.5, 1.5, 0]), 4, "4 BTC"]],
  ],
  [
    "order-flow/consolidated-aggressive-sell-volume",
    [[m.sum([1, 3, 0.5]), 4.5, "4.5 BTC"]],
  ],
  [
    "order-flow/consolidated-signed-traded-notional",
    [[m.sum([5000000, -4000000, 1000000]), 2000000, "+2,000,000"]],
  ],
  [
    "order-flow/relative-order-flow-imbalance",
    [
      [
        m.imbalance(30, 10) - m.imbalance(100, 100),
        0.5,
        "relative imbalance is 0.5",
      ],
    ],
  ],
  [
    "order-flow/external-order-flow-imbalance",
    [[m.imbalance(70, 90), -0.125, "-0.125"]],
  ],
  [
    "order-flow/leave-one-out-cumulative-volume-delta",
    [[m.sum([10, -4, 3]) - -4, 13, "gives 13"]],
  ],
  [
    "order-flow/cross-venue-flow-agreement",
    [[1 - disagreement([5000000, -4000000, 1000000])!, 0.2, "agreement 0.2"]],
  ],
  [
    "order-flow/cross-venue-flow-disagreement",
    [
      [disagreement([5000000, -4000000, 1000000])!, 0.8, "0.8"],
      [m.sum([5000000, -4000000, 1000000]), 2000000, "+2,000,000"],
      [m.sum([5000000, 4000000, 1000000]), 10000000, "10,000,000"],
      [disagreement([2.5, -1.2, 0.2])!, 0.615385, "0.615"],
      [disagreement([0.5, -0.8, 0.1])!, 0.857143, "0.857"],
      [disagreement([1, -1, 1])!, 0.666667, "0.667"],
      [disagreement([100, -1, -1])!, 0.039216, "0.039"],
    ],
  ],
  [
    "order-flow/directional-participation-ratio",
    [[m.breadth([5, -4, 1], 1), 0.666667, "0.667"]],
  ],
  ["order-flow/order-flow-concentration", [[m.hhi([5, 4, 1]), 0.42, "0.42"]]],
  [
    "order-flow/order-flow-entropy",
    [[m.entropy([5, 4, 1]), 0.858673, "0.859"]],
  ],
  [
    "order-flow/venue-buying-pressure-contribution",
    [[m.shares([6, 3, 1])[0], 0.6, "0.6"]],
  ],
  [
    "order-flow/venue-selling-pressure-contribution",
    [[m.shares([1, 7, 2])[1], 0.7, "0.7"]],
  ],
  [
    "order-flow/order-flow-divergence",
    [[m.imbalance(1, 5) - m.imbalance(10, 4), -1.095238, "-1.095"]],
  ],
  [
    "order-flow/order-flow-propagation",
    [
      [
        response([
          { sign: 1, move: 3 },
          { sign: -1, move: -1 },
          { sign: 1, move: -2 },
        ]),
        0.666667,
        "0.667",
      ],
    ],
  ],
  ["order-flow/order-flow-synchronization", [[2 / 3, 0.666667, "0.667"]]],
  [
    "order-flow/order-flow-reversal-agreement",
    [
      [
        [
          [1, -1],
          [1, -1],
          [-1, -1],
        ].filter(([a, b]) => b === -1 && a === 1).length / 3,
        0.666667,
        "0.667",
      ],
    ],
  ],
  [
    "order-flow/dominant-venue-flow-share",
    [[Math.max(...m.shares([5, 4, 1])), 0.5, "0.5"]],
  ],
  [
    "liquidity/consolidated-displayed-depth",
    [[m.sum([5, 3, 2, 4, 4, 1]), 19, "19 BTC"]],
  ],
  ["liquidity/consolidated-bid-depth", [[m.sum([5, 3, 2]), 10, "10 BTC"]]],
  ["liquidity/consolidated-ask-depth", [[m.sum([4, 4, 1]), 9, "9 BTC"]]],
  [
    "liquidity/consolidated-depth-imbalance",
    [[m.imbalance(10, 9), 0.0526316, "0.0526"]],
  ],
  [
    "liquidity/consolidated-best-bid",
    [[Math.max(99.9, 100, 99.8), 100, "100.0"]],
  ],
  [
    "liquidity/consolidated-best-ask",
    [[Math.min(100.2, 100.1, 100.3), 100.1, "100.1"]],
  ],
  [
    "liquidity/consolidated-spread",
    [[(1e4 * (100.1 - 100)) / 100.05, 9.995002, "9.995 bps"]],
  ],
  [
    "liquidity/cross-venue-spread-dispersion",
    [[m.sd([2, 4, 9]), 2.94392, "2.944 bps"]],
  ],
  ["liquidity/liquidity-concentration", [[m.hhi([5, 3, 2]), 0.38, "0.38"]]],
  [
    "liquidity/liquidity-fragmentation",
    [
      [1 - m.hhi([5, 3, 2]), 0.62, "0.62"],
      [1 / m.hhi([5, 3, 2]), 2.63158, "2.632"],
    ],
  ],
  ["liquidity/liquidity-entropy", [[m.entropy([5, 3, 2]), 0.93723, "0.937"]]],
  ["liquidity/venue-liquidity-share", [[m.shares([5, 3, 2])[0], 0.5, "0.5"]]],
  [
    "liquidity/relative-liquidity-imbalance",
    [[m.imbalance(5, 1) - m.imbalance(5, 8), 0.897436, "0.897"]],
  ],
  [
    "liquidity/liquidity-redistribution",
    [[1 - m.overlap([5, 3, 2], [3, 3, 4]), 0.2, "0.2"]],
  ],
  [
    "liquidity/liquidity-migration",
    [[Math.min(20 + 0 + 0, 0 + 0 + 20), 20, "migration 20"]],
  ],
  [
    "liquidity/liquidity-withdrawal-synchronization",
    [[m.breadth([0.4, 0.35, 0.05], 0.3), 0.666667, "0.667"]],
  ],
  [
    "liquidity/cross-venue-liquidity-replenishment",
    [
      [(4 + 3) / 10, 0.7, "0.7"],
      [4 / 10, 0.4, "0.4"],
    ],
  ],
  [
    "liquidity/liquidity-recovery-dispersion",
    [
      [median([200, 400, 1200])!, 400, "400 ms"],
      [median([200, 0, 800])!, 200, "200 ms"],
    ],
  ],
  [
    "liquidity/depth-correlation",
    [[m.corr([1, 2, 3, 4], [2, 1, 4, 3]), 0.6, "0.6"]],
  ],
  [
    "liquidity/cross-venue-liquidity-resilience",
    [[(85 - 40) / (100 - 40), 0.75, "0.75"]],
  ],
  [
    "liquidity/consolidated-depth-weighted-execution-cost",
    [
      [
        m.walk(
          [
            [100.1, 1],
            [100.2, 2],
            [100.15, 1],
          ],
          3,
        )!,
        100.15,
        "100.15",
      ],
      [1e4 * (100.15 / 100.05 - 1), 9.995002, "9.995 bps"],
    ],
  ],
  [
    "spatial/consolidated-spatial-liquidity-profile",
    [
      [
        m.addBins([
          [3, 5, 2],
          [1, 0, 4],
        ])[2],
        6,
        "(4, 5, 6)",
      ],
      [
        m.addBins([
          [3, 5, 2],
          [1, 0, 4],
        ])[0],
        4,
        "(4, 5, 6)",
      ],
    ],
  ],
  [
    "spatial/consolidated-executed-volume-profile",
    [
      [
        m.addBins([
          [2, 6, 1],
          [1, 2, 3],
        ])[1],
        8,
        "(3, 8, 4)",
      ],
    ],
  ],
  [
    "spatial/consolidated-aggressive-buy-profile",
    [
      [
        m.addBins([
          [1, 4, 0],
          [0, 1, 3],
        ])[1],
        5,
        "(1, 5, 3)",
      ],
    ],
  ],
  [
    "spatial/consolidated-aggressive-sell-profile",
    [
      [
        m.addBins([
          [1, 2, 1],
          [1, 1, 0],
        ])[1],
        3,
        "(2, 3, 1)",
      ],
    ],
  ],
  [
    "spatial/consolidated-signed-volume-profile",
    [
      [1 - 2, -1, "(-1, 2, 2)"],
      [5 - 3, 2, "(-1, 2, 2)"],
    ],
  ],
  [
    "spatial/cross-venue-spatial-order-flow-imbalance",
    [
      [m.imbalance(1, 2), -0.3333333333333333, "-0.333"],
      [m.imbalance(5, 3), 0.25, "0.25"],
      [m.imbalance(3, 1), 0.5, "0.5"],
    ],
  ],
  [
    "spatial/spatial-liquidity-agreement",
    [[m.overlap([3, 5, 2], [2, 0, 8]), 0.4, "agree 0.4"]],
  ],
  [
    "spatial/spatial-liquidity-disagreement",
    [[1 - m.overlap([3, 5, 2], [2, 0, 8]), 0.6, "disagree 0.6"]],
  ],
  [
    "spatial/spatial-liquidity-concentration",
    [[m.hhi([4, 5, 6]), 0.3422222222222222, "0.342"]],
  ],
  [
    "spatial/cross-venue-liquidity-wall-detection",
    [
      [median([4, 5, 30, 6, 5])!, 5, "median 5"],
      [m.breadth([10, 20], 1), 1, "10 and 20"],
    ],
  ],
  [
    "spatial/persistent-multi-venue-liquidity-walls",
    [[m.avg([1, 1, 0, 1, 1]), 0.8, "0.8"]],
  ],
  [
    "spatial/cross-venue-liquidity-depletion",
    [
      [20 - 8, 12, "depletion 12"],
      [12 - 5, 7, "unexplained 7"],
    ],
  ],
  ["spatial/cross-venue-liquidity-replenishment", [[9 / 12, 0.75, "0.75"]]],
  [
    "spatial/spatial-liquidity-migration",
    [[m.wasserstein([1, 1, 0], [0, 1, 1]), 1, "1 bin"]],
  ],
  [
    "spatial/cross-venue-absorption-zones",
    [
      [
        m.addBins([
          [0, 8, 1],
          [0, 5, 0],
        ])[1],
        13,
        "(0, 13, 1)",
      ],
    ],
  ],
  [
    "spatial/multi-venue-support-zones",
    [
      [
        m.addBins([
          [6, 1, 0],
          [5, 0, 0],
        ])[0],
        11,
        "11",
      ],
    ],
  ],
  [
    "spatial/multi-venue-resistance-zones",
    [
      [
        m.addBins([
          [0, 1, 7],
          [0, 0, 6],
        ])[2],
        13,
        "13",
      ],
    ],
  ],
  [
    "spatial/market-order-concentration-zones",
    [[m.shares([2, 14, 4])[1], 0.7, "0.7"]],
  ],
  [
    "spatial/spatial-fragmentation",
    [
      [1 - m.hhi([5, 5]), 0.5, "0.5"],
      [1 - m.hhi([9, 1]), 0.18, "0.18"],
      [(10 * 0.5 + 10 * 0.18) / 20, 0.34, "0.34"],
    ],
  ],
  [
    "spatial/relative-spatial-market-pressure",
    [
      [m.shares([2, 6, 2])[0] - m.shares([10, 5, 5])[0], -0.3, "-0.3"],
      [m.shares([2, 6, 2])[1] - m.shares([10, 5, 5])[1], 0.35, "0.35"],
      [m.shares([2, 6, 2])[2] - m.shares([10, 5, 5])[2], -0.05, "-0.05"],
    ],
  ],
  [
    "support-resistance/consolidated-absorption-strength",
    [[10 * m.gate(0, 2) + 6 * m.gate(2, 2), 12.207277, "12.207"]],
  ],
  [
    "support-resistance/absorption-venue-participation",
    [
      [m.breadth([12, 5, 0.2], 1), 0.6666666666666666, "0.667"],
      [1 / m.hhi([12, 5, 0.2]), 1.750118, "1.750"],
    ],
  ],
  [
    "support-resistance/absorption-cross-venue-agreement",
    [[1 - (1.0 - 0.7), 0.7, "0.7"]],
  ],
  [
    "support-resistance/support-confirmation-breadth",
    [[m.breadth([12, 5, 0], 3), 0.6666666666666666, "0.667"]],
  ],
  [
    "support-resistance/resistance-confirmation-breadth",
    [[m.breadth([0, 4, 9], 3), 0.6666666666666666, "0.667"]],
  ],
  [
    "support-resistance/absorption-persistence",
    [[m.breadth([12, 15, 8, 11], 10), 0.75, "0.75"]],
  ],
  [
    "support-resistance/absorption-exhaustion",
    [[1 - 18 / (1 + 2 / 1) / 20, 0.7, "0.7"]],
  ],
  [
    "support-resistance/absorption-zone-migration",
    [
      [weightedMean([99.8, 99.9], [6, 4])!, 99.84, "99.84"],
      [
        weightedMean([99.7, 99.8], [5, 5])! -
          weightedMean([99.8, 99.9], [6, 4])!,
        -0.09,
        "-0.09",
      ],
    ],
  ],
  [
    "support-resistance/distributed-aggressive-volume-concentration",
    [[(0.6 * (1 / m.hhi([5, 3, 2]) - 1)) / 2, 0.489474, "0.489"]],
  ],
  [
    "support-resistance/support-resistance-fragmentation",
    [[1 - (6 + 3) / 10, 0.1, "0.1"]],
  ],
  [
    "support-resistance/cross-venue-breakout-confirmation",
    [
      [
        [100.08, 100.06, 99.98].filter((x) => x - 100 > 100 * 0.0005).length /
          3,
        0.6666666666666666,
        "0.667",
      ],
    ],
  ],
  [
    "support-resistance/failed-breakout-agreement",
    [[2 / 3, 0.6666666666666666, "0.667"]],
  ],
  ["market-impact/local-market-impact", [[3 / 1.5, 2, "2 bps per million"]]],
  [
    "market-impact/external-market-impact",
    [[5 / 2, 2.5, "2.5 bps per million"]],
  ],
  [
    "market-impact/cross-venue-impact-response",
    [
      [
        response([
          { sign: 1, move: 2 },
          { sign: -1, move: -4 },
          { sign: 1, move: 0 },
        ]),
        2,
        "2 bps",
      ],
    ],
  ],
  [
    "market-impact/impact-propagation-delay",
    [
      [
        [
          [20, 0],
          [40, 0.5],
          [60, 1.2],
        ].find(([, move]) => move >= 1)![0],
        60,
        "60 ms",
      ],
    ],
  ],
  [
    "market-impact/impact-propagation-magnitude",
    [[Math.max(0.5, 1.2, 3, 2), 3, "3 bps"]],
  ],
  ["market-impact/impact-persistence", [[1.5 / 3, 0.5, "0.5"]]],
  [
    "market-impact/impact-decay",
    [[(300 - 100) / Math.log2(4 / 1), 100, "100 ms"]],
  ],
  [
    "market-impact/cross-venue-absorption-efficiency",
    [[3 / Math.max(0.1, 1.5), 2, "2 million per bps"]],
  ],
  [
    "market-impact/price-recovery-synchronization",
    [
      [
        [300, 350, 900].filter(
          (t) => Math.abs(t - median([300, 350, 900])!) <= 100,
        ).length / 3,
        0.6666666666666666,
        "0.667",
      ],
    ],
  ],
  [
    "market-impact/relative-impact-asymmetry",
    [[(3 - 1) / (3 + 1), 0.5, "0.5"]],
  ],
  [
    "market-impact/impact-response-dispersion",
    [[m.sd([1, 2, 6]), 2.160247, "2.16 bps"]],
  ],
  ["market-impact/cross-market-response-matrices", [[1 - 2, -1, "-1 bps"]]],
  [
    "dependence/rolling-covariance",
    [[m.cov([1, 2, 3, 4], [2, 1, 4, 3]), 1, "covariance 1"]],
  ],
  [
    "dependence/rolling-correlation",
    [[m.corr([1, 2, 3, 4], [2, 1, 4, 3]), 0.6, "0.6"]],
  ],
  [
    "dependence/cross-correlation",
    [[m.lagCorr([1, -1, 2, 0, -2, 1, 0], [0, 1, -1, 2, 0, -2, 1], 1), 1, "1"]],
  ],
  [
    "dependence/lead-lag-correlation",
    [
      [
        Math.abs(
          m.lagCorr([1, -1, 2, 0, -2, 1, 0], [0, 1, -1, 2, 0, -2, 1], 1),
        ) -
          Math.abs(
            m.lagCorr([1, -1, 2, 0, -2, 1, 0], [0, 1, -1, 2, 0, -2, 1], -1),
          ),
        0.8,
        "0.8",
      ],
    ],
  ],
  [
    "dependence/asynchronous-covariance",
    [
      [
        m.refreshCov(
          [
            [0, 0],
            [1, 1],
            [3, 2],
            [5, 2],
          ],
          [
            [0, 0],
            [2, 1],
            [3, 3],
            [6, 4],
          ],
        ),
        3,
        "covariance 3",
      ],
    ],
  ],
  [
    "dependence/hayashi-yoshida-covariance",
    [
      [
        m.hayashiYoshida(
          [
            [0, 0],
            [1, 1],
            [3, 2],
            [5, 2],
          ],
          [
            [0, 0],
            [2, 1],
            [3, 3],
            [6, 4],
          ],
        ),
        4,
        "estimate is 4",
      ],
    ],
  ],
  [
    "dependence/partial-correlation",
    [[m.partialCorr(0.8, 0.8, 0.8), 0.4444444444444444, "0.444"]],
  ],
  [
    "dependence/mutual-information",
    [
      [
        m.mutualInfo(
          [0, 0, 0, 0, 0, 1, 1, 1, 1, 1],
          [0, 0, 0, 0, 1, 0, 1, 1, 1, 1],
        ),
        0.278072,
        "0.278 bits",
      ],
    ],
  ],
  [
    "dependence/conditional-mutual-information",
    [
      [m.mutualInfo([0, 0, 1, 1], [0, 1, 1, 0]), 0, "0 but"],
      [m.conditionalMI([0, 0, 1, 1], [0, 1, 1, 0], [0, 1, 0, 1]), 1, "1 bit"],
    ],
  ],
  [
    "dependence/transfer-entropy",
    [[m.transferEntropy([0, 1, 1, 0, 0], [0, 0, 1, 1, 0]), 1, "1 bit"]],
  ],
  [
    "dependence/cointegration-residuals",
    [[4.6062 - 0.0002 - 4.605, 0.001, "10 bps"]],
  ],
  [
    "dependence/dynamic-correlation-matrices",
    [
      [
        (0.5 * (0.5 * 1 + 0.5 * -1) + 0.5 * 4) /
          (0.5 * (0.5 * 1 + 0.5 * 1) + 0.5 * 4),
        0.8,
        "0.8",
      ],
    ],
  ],
  ["dependence/directional-dependency-matrices", [[0.36 - 0.04, 0.32, "0.32"]]],
  [
    "dependence/cross-venue-return-synchronization",
    [
      [
        m.avg([Math.abs(3) / 3, Math.abs(1) / 3, Math.abs(-3) / 3]),
        0.7777777777777778,
        "0.778",
      ],
    ],
  ],
  [
    "network/venue-centrality",
    [
      [
        m.outStrength([
          [0, 0.5, 0.3],
          [0, 0, 0.2],
          [0.1, 0, 0],
        ])[0],
        0.8,
        "0.8",
      ],
    ],
  ],
  [
    "network/network-concentration",
    [
      [
        m.hhi(
          m.outStrength([
            [0, 0.5, 0.3],
            [0, 0, 0.2],
            [0.1, 0, 0],
          ]),
        ),
        0.5702479338842975,
        "0.570",
      ],
    ],
  ],
  [
    "network/leadership-centrality",
    [
      [
        m.netLeadership([
          [0, 0.5, 0.3],
          [0, 0, 0.2],
          [0.1, 0, 0],
        ])[0],
        0.6363636363636362,
        "0.636",
      ],
    ],
  ],
  [
    "network/influence-distribution",
    [
      [
        m.entropy(
          m.outStrength([
            [0, 0.5, 0.3],
            [0, 0, 0.2],
            [0.1, 0, 0],
          ]),
        ),
        0.69137,
        "0.691",
      ],
    ],
  ],
  [
    "network/network-density",
    [
      [
        m.density(
          [
            [0, 0.5, 0.3],
            [0, 0, 0.2],
            [0.1, 0, 0],
          ],
          0.15,
        ),
        0.5,
        "0.5",
      ],
    ],
  ],
  [
    "network/community-structure",
    [
      [
        m.modularity(
          [
            [0, 1, 0, 0],
            [1, 0, 0.2, 0],
            [0, 0.2, 0, 1],
            [0, 0, 1, 0],
          ],
          [0, 0, 1, 1],
        ),
        0.409091,
        "0.409",
      ],
    ],
  ],
  [
    "network/relationship-persistence",
    [[m.jaccard(["AB", "AC", "BC"], ["AB", "BC", "CA"]), 0.5, "0.5"]],
  ],
  [
    "network/leadership-transitions",
    [
      [
        ["A", "A", "B", "B", "A"].filter(
          (v, i, all) => i > 0 && v !== all[i - 1],
        ).length,
        2,
        "switch twice",
      ],
    ],
  ],
  [
    "network/market-fragmentation-regimes",
    [
      [
        m.regimes([0.8, 0.65, 0.25, 0.35]).join(", "),
        null,
        "integrated, integrated, fragmented, fragmented",
      ],
    ],
  ],
];

test("every indicator page has a checked worked example", () => {
  const pages = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".mdx"))
    .filter((f) => !/(^|\/)(index|catalogue)\.mdx$/.test(f))
    .map((f) => f.replace(/\.mdx$/, ""));
  expect(pages.sort()).toEqual(cases.map(([id]) => id).sort());
});

for (const [id, checks] of cases)
  test(`${id} worked example`, () => {
    const page = readFileSync(root + id + ".mdx", "utf8");
    const example = page
      .split("## Worked example")[1]
      .split("## Interpretation")[0];
    for (const [got, want, shown] of checks) {
      if (want === null) expect(got).toBe(shown);
      else expect(got as number).toBeCloseTo(want, 4);
      expect(example).toContain(shown);
    }
  });

for (const d of demos)
  test(`${d.id} reproduces its example`, () => {
    if (d.kind !== "sequence") throw Error("unexpected demonstration kind");
    const params: Params = {
      ...Object.fromEntries(d.params.map((p) => [p.key, p.default])),
      ...d.example.params,
    };
    expect(d.compute(d.example.input, params).value).toBeCloseTo(
      d.example.value!,
      9,
    );
    for (const bad of [[], [1], [0, 0]])
      expect(() => d.compute(bad, params)).not.toThrow();
  });
