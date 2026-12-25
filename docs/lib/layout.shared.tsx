import type { BaseLayoutProps } from "fumadocs-ui/layouts/shared";
import { basePath, repository } from "./site.mjs";

/** Provisional identity: the triangle and eye of logo concept 01. */
export function Brand() {
  return (
    <span className="brand">
      <img src={basePath + "/assets/mark.svg"} alt="" />
      Spectra
    </span>
  );
}
export const options: BaseLayoutProps = {
  nav: { title: <Brand /> },
  githubUrl: repository,
};
