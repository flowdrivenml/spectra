"use client";
import { useEffect, useRef, useState } from "react";
import { basePath } from "@/lib/site.mjs";

type Concept = { file: string; name: string; alt: string };
const art = (ground: string, frame: string) =>
  `Animated concept on a ${ground} background: the lettering "Spsectra", the line "See what the tape hides", and a snake coiled around a candlestick to form an S, with an eye for its head, inside ${frame}.`;
const concepts: Concept[] = [
  {
    file: "concept-01",
    name: "Triangle · maroon",
    alt: art("dark maroon", "a radiant triangle"),
  },
  {
    file: "concept-02",
    name: "Dial · maroon",
    alt: art("dark maroon", "a clock-like dial with a sweeping hand"),
  },
  {
    file: "concept-03",
    name: "Triangle · crimson",
    alt: art("crimson", "a radiant triangle"),
  },
  {
    file: "concept-04",
    name: "Dial · crimson",
    alt: art("crimson", "a clock-like dial with a sweeping hand"),
  },
];
const url = (file: string) => basePath + "/assets/logos/" + file;

function Card({
  concept,
  index,
  motion,
  open,
}: {
  concept: Concept;
  index: number;
  motion: boolean;
  open: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  const [playing, setPlaying] = useState<boolean>();
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting),
    );
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  // An explicit button press wins over the reduced-motion default.
  const animate = visible && (playing ?? motion);
  const label = "Concept 0" + (index + 1);
  return (
    <figure className="logo-card" ref={box}>
      <img
        src={url(concept.file) + (animate ? ".gif" : ".png")}
        alt={concept.alt}
        width={960}
        height={480}
        loading="lazy"
      />
      <figcaption>
        <span>
          {label} · {concept.name}
        </span>
        <button type="button" onClick={() => setPlaying(!(playing ?? motion))}>
          {(playing ?? motion) ? "Pause" : "Play"}
        </button>
        <button type="button" onClick={open} aria-label={"Enlarge " + label}>
          Enlarge
        </button>
      </figcaption>
    </figure>
  );
}

export function LogoGallery() {
  const [motion, setMotion] = useState(false);
  const [selected, setSelected] = useState<number>();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setMotion(!query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (selected !== undefined) dialog.current?.showModal();
  }, [selected]);
  return (
    <>
      <div className="logo-grid not-prose">
        {concepts.map((concept, i) => (
          <Card
            key={concept.file}
            concept={concept}
            index={i}
            motion={motion}
            open={() => setSelected(i)}
          />
        ))}
      </div>
      <dialog
        ref={dialog}
        className="logo-dialog not-prose"
        aria-label="Logo preview"
        onClose={() => setSelected(undefined)}
      >
        {selected !== undefined && (
          <>
            <div>
              <strong>
                Concept 0{selected + 1} · {concepts[selected].name}
              </strong>
              <button type="button" onClick={() => dialog.current?.close()}>
                Close
              </button>
            </div>
            <img
              src={url(concepts[selected].file) + (motion ? ".gif" : ".png")}
              alt={concepts[selected].alt}
              width={960}
              height={480}
            />
            <p>
              <a href={url(concepts[selected].file) + ".gif"}>
                Open the original animation
              </a>
            </p>
          </>
        )}
      </dialog>
    </>
  );
}
