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
  "A design proposal for a modular Rust engine for market microstructure computation, feature engineering and visualization.";
export const metadata = sharing("Spectra", description);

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
            <p className="lead">
              A proposed modular Rust engine that turns trade and order book
              data into reproducible features, and later into something you can
              look at.
            </p>
            <p className="page-status">
              <StatusBadge value="proposed" />
              <strong>Design proposal · Open for discussion</strong>
              <span>The Rust engine is not implemented yet.</span>
            </p>
            <div className="actions">
              <Link href="/proposal/executive-summary/">Read the proposal</Link>
              <Link href="/proposal/architecture/">
                Explore the architecture
              </Link>
              <Link href="/features/">Features</Link>
              <Link href="/execution/">Execution engine</Link>
              <Link href="/decisions/">Open questions</Link>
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

        <div className="columns">
          <section>
            <h3>Problems it addresses</h3>
            <ul>
              <li>Repeated passes over large trade and depth histories</li>
              <li>Recomputation across parameter variations</li>
              <li>Sampling fixed to clock time</li>
              <li>Accidental use of future information</li>
              <li>Batch and incremental code that disagree</li>
            </ul>
          </section>
          <section>
            <h3>Intended responsibilities</h3>
            <ul>
              <li>Data preparation and market state</li>
              <li>Sampling and feature computation</li>
              <li>Reuse, scheduling and memory limits</li>
              <li>A future visualization engine</li>
              <li>Not acquisition, statistics, models or trading</li>
            </ul>
          </section>
          <section>
            <h3>Around it</h3>
            <ul>
              <li>
                <a href="https://github.com/flowdrivenml/finthesis">
                  FinThesis
                </a>{" "}
                stays the research environment and would consume Spectra
              </li>
              <li>
                <a href="https://github.com/FaiyazEnayet/toxicflow">
                  Toxicflow
                </a>{" "}
                is an independent project and a reference
              </li>
              <li>Your own data and tools work without either</li>
            </ul>
          </section>
        </div>

        <h2>Where it stands</h2>
        <p>
          The <a href={repository}>repository</a> contains an earlier Python
          implementation, kept as legacy, and this proposal. Architecture,
          definitions and priorities are open. If you work on market
          microstructure, Rust performance or scientific computing, the{" "}
          <Link href="/decisions/">decision register</Link> and the{" "}
          <Link href="/collaboration/">collaboration page</Link> are the places
          to start.
        </p>
      </main>
    </HomeLayout>
  );
}
