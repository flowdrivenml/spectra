"use client";
import { useState } from "react";
import { ofi, type Quote } from "@/lib/flow";

const quotes: (Quote & { note: string })[] = [
  { bid: 100, bidSize: 5, ask: 101, askSize: 4, note: "Initial quote" },
  { bid: 100, bidSize: 8, ask: 101, askSize: 4, note: "Bid size grows" },
  { bid: 100, bidSize: 8, ask: 101, askSize: 2, note: "Ask size shrinks" },
  { bid: 101, bidSize: 3, ask: 102, askSize: 6, note: "Both prices move up" },
  { bid: 101, bidSize: 1, ask: 102, askSize: 9, note: "Bid thins, ask grows" },
  { bid: 100, bidSize: 7, ask: 102, askSize: 9, note: "Best bid drops" },
];

export function OfiStepper() {
  const [step, setStep] = useState(1);
  const values = quotes.map((q, i) => (i ? ofi(quotes[i - 1], q) : 0));
  const total = values.slice(0, step + 1).reduce((a, b) => a + b, 0);
  return (
    <figure className="demo not-prose" aria-label="OFI worked example">
      <figcaption>
        <strong>Step through best-quote changes</strong>
        <span className="illustrative">Illustrative quotes</span>
      </figcaption>
      <div className="body">
        <div className="controls">
          <button
            type="button"
            disabled={step === 0}
            onClick={() => setStep(step - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            disabled={step === quotes.length - 1}
            onClick={() => setStep(step + 1)}
          >
            Next
          </button>
          <span aria-live="polite">
            {quotes[step].note}. Running OFI: <strong>{total}</strong>
          </span>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>n</th>
                <th>Bid</th>
                <th>Bid size</th>
                <th>Ask</th>
                <th>Ask size</th>
                <th>eₙ</th>
              </tr>
            </thead>
            <tbody>
              {quotes.slice(0, step + 1).map((q, i) => (
                <tr key={i} data-current={i === step}>
                  <td>{i}</td>
                  <td>{q.bid}</td>
                  <td>{q.bidSize}</td>
                  <td>{q.ask}</td>
                  <td>{q.askSize}</td>
                  <td>{i ? values[i] : "undefined"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </figure>
  );
}
