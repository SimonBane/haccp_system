import { describe, expect, it } from "vitest";
import { createAnswerOrder } from "./answer-order";

describe("createAnswerOrder", () => {
  it("refuses an answer that comes after a newer one", () => {
    const order = createAnswerOrder();
    const older = order.ask();
    const newer = order.ask();

    expect(newer()).toBe(true);
    expect(older()).toBe(false);
  });

  it("takes answers that come in order", () => {
    const order = createAnswerOrder();
    const older = order.ask();
    const newer = order.ask();

    expect(older()).toBe(true);
    expect(newer()).toBe(true);
  });

  it("takes an older answer when the newer request failed", () => {
    const order = createAnswerOrder();
    const older = order.ask();
    order.ask();

    expect(older()).toBe(true);
  });
});
