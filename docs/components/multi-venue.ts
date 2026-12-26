// Components for the multi-venue sampling pages and their laboratory.
import type { MDXComponents } from "mdx/types";
import { VenueBarDemo } from "./multi-venue/bar-demo";
import { ExternalClockDemo } from "./multi-venue/external-clock";
import { MultiVenueLab } from "./multi-venue/lab";
import { VenueBarExample, VenueBarParams } from "./multi-venue/rule";

export const multiVenue: MDXComponents = {
  VenueBarDemo,
  VenueBarExample,
  VenueBarParams,
  ExternalClockDemo,
  MultiVenueLab,
};
