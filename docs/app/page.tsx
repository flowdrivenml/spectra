import Link from "next/link";
import { HomeLayout } from "fumadocs-ui/layouts/home";
import { options } from "@/lib/layout.shared";
import { sharing } from "@/lib/metadata";
import { repository } from "@/lib/site.mjs";
import { graphs } from "@/data/graphs";
import { Graph } from "@/components/diagrams/graph";
import { StatusBadge } from "@/components/proposal/status";
import { Emblem } from "@/components/proposal/emblem";

const description =
  "A high-performance Rust engine for market microstructure computation, feature engineering and market visualization.";
export const metadata = sharing("Spectra", "Proposed: " + description);

/** The layers of the overview graph, with what each would start from. */
const layers = [
  {
    name: "Preparation",
    href: "/proposal/existing-foundations/",
    does: "Parse, normalize, validate and optionally merge recordings into ordered events.",
    problem: "Each source has its own format, ordering and gaps.",
    start: "FinThesis Rust code, to extract and adapt",
  },
  {
    name: "Market state",
    href: "/features/structural-data/",
    does: "Rebuild the order book and track where it is valid.",
    problem: "A value computed across a feed outage looks normal and is wrong.",
    start: "FinThesis book stores; Toxicflow recovery as reference",
  },
  {
    name: "Sampling",
    href: "/features/sampling/",
    does: "Decide when rows are emitted, using activity, imbalance, price or custom clocks.",
    problem: "Fixed time intervals hold very different amounts of activity.",
    start: "24 specified constructions; a fixed-threshold FinThesis prototype",
  },
  {
    name: "Features",
    href: "/features/",
    does: "Stateful operators with declared inputs, parameters, availability and validity.",
    problem: "Batch and incremental code drift apart or use future data.",
    start: "Toxicflow estimators as reference; new specifications",
  },
  {
    name: "Execution",
    href: "/execution/",
    does: "Plan shared intermediates, schedule work and bound memory.",
    problem:
      "Parameter sweeps decode and recompute the same series repeatedly.",
    start: "Design drafts; a first benchmark is proposed",
  },
  {
    name: "Visualization",
    href: "/visualization/",
    does: "Replay and inspect events, book state, boundaries and features.",
    problem: "Tables do not show why a book or a boundary is wrong.",
    start: "Concepts only",
  },
];

export default function Home() {
  return (
    <HomeLayout {...options}>
      <section className="hero">
        <div className="mist" aria-hidden />
        <div className="hero-inner">
          <div className="hero-text">
            <p className="motto">
              <i lang="la">Vide quod latet</i> · See what the tape hides
            </p>
            <h1>
              <span className="wordmark">Spectra</span>
              <span className="subtitle">
                A computation engine for market microstructure
              </span>
            </h1>
            <p className="lead">{description}</p>
            <p className="page-status">
              <StatusBadge value="proposed" />
              <span>
                A proposed architecture, open for discussion. The engine is not
                implemented yet; normalization, merging and conversion code
                exists, unreleased.
              </span>
            </p>
            <div className="actions">
              <Link href="/proposal/executive-summary/">Read the proposal</Link>
              <Link href="/proposal/architecture/">
                Explore the architecture
              </Link>
              <Link href="/features/sampling/laboratory/">
                Explore sampling
              </Link>
              <Link href="/documentation/next/">What exists today</Link>
            </div>
          </div>
          <div className="hero-art">
            <svg className="construction" viewBox="0 0 600 600" aria-hidden>
              <circle cx="300" cy="330" r="270" />
              <circle cx="300" cy="330" r="135" />
              <path d="M300 60 534 465H66Z" />
              <path d="M300 600 66 195H534Z" />
              <path d="M300 0V600M0 330H600M66 195 534 465M534 195 66 465" />
            </svg>
            <Emblem />
          </div>
        </div>
      </section>
      <main className="home">
        <h2>Architecture at a glance</h2>
        <Graph spec={graphs.overview} />

        <ol className="layers" aria-label="Proposed layers">
          {layers.map((layer) => (
            <li key={layer.name}>
              <h3>
                <Link href={layer.href}>{layer.name}</Link>
              </h3>
              <p>{layer.does}</p>
              <dl>
                <div>
                  <dt>Problem</dt>
                  <dd>{layer.problem}</dd>
                </div>
                <div>
                  <dt>Starting point</dt>
                  <dd>{layer.start}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ol>

        <h2>Boundaries</h2>
        <dl className="boundary">
          <div>
            <dt>Outside Spectra</dt>
            <dd>
              Acquisition, statistical selection, models, decisions and trading.
              Spectra computes features; it does not judge them.
            </dd>
          </div>
          <div>
            <dt>Related projects</dt>
            <dd>
              <a href="https://github.com/flowdrivenml/finthesis">FinThesis</a>{" "}
              stays the research environment and would consume Spectra.{" "}
              <a href="https://github.com/FaiyazEnayet/toxicflow">Toxicflow</a>{" "}
              is an independent project and a reference. Your own data and tools
              need neither.
            </dd>
          </div>
          <div>
            <dt>In the repository today</dt>
            <dd>
              This proposal, a Rust crate that normalizes, merges and converts
              recordings (
              <Link href="/documentation/next/">documented here</Link>,
              unreleased) and an earlier Python implementation, kept as legacy,
              in <a href={repository}>flowdrivenml/spectra</a>. To take part,
              read the{" "}
              <Link href="/collaboration/start-here/">
                collaboration proposal
              </Link>{" "}
              or the <Link href="/decisions/">open questions</Link>.
            </dd>
          </div>
        </dl>
      </main>
    </HomeLayout>
  );
}
