import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { repository } from "./site.mjs";

/** Temporary typographic identity, used until a logo is selected. */
export function Brand() {
  return (
    <span className="brand">
      <span className="brand-bars" aria-hidden>
        <i />
        <i />
        <i />
        <i />
      </span>
      Spectra
    </span>
  );
}
export const options: BaseLayoutProps = {
  nav: { title: <Brand /> },
  githubUrl: repository,
};
