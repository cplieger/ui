/**
 * The types chartdata's contract generates, at the version
 * `contract/chartdata.json` pins, `applyEvent` for its events, and
 * `readCount`, `readRead` and `describeRead` for a read beside a figure.
 * @module
 */
import type {
  BinsFrame,
  BoxesFrame,
  CalendarFrame,
  CategoriesFrame,
  EventsFrame,
  FlowFrame,
  GridFrame,
  PointsFrame,
  SeriesFrame,
  StatesFrame,
  TreeFrame,
  ValueFrame,
} from "./contract/types.gen.js";

export type * from "./contract/types.gen.js";

/** Any of the twelve frames, told apart by `type`. */
export type Frame =
  | BinsFrame
  | BoxesFrame
  | CalendarFrame
  | CategoriesFrame
  | EventsFrame
  | FlowFrame
  | GridFrame
  | PointsFrame
  | SeriesFrame
  | StatesFrame
  | TreeFrame
  | ValueFrame;

export { applyEvent } from "./apply.js";
export { describeRead } from "./describe.js";
export { readCount, readRead } from "./read.js";
