import { expect, it } from "vitest";
import { inMinutes } from "./reading";

it("says how long something takes in hours when there are some, and of a long book only about how long", () => {
  expect([0, 4, 60, 95, 119].map(inMinutes)).toEqual(["0 min", "4 min", "1 h", "1 h 35 min", "1 h 59 min"]);
  expect([121, 341, 475, 598, 719].map(inMinutes)).toEqual(["2 h", "5 h 40 min", "7 h 55 min", "10 h", "12 h"]);
});
