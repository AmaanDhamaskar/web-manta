// Behaviour checks for the kit parts this project changed to pass its React
// Hooks lint rules (see README.md, "Changes made here"). Each part used to hold
// a value in a ref written during render; it now holds it in state adjusted
// during render, or writes the ref after commit. These tests pin the behaviour
// the kit documents for each, so the change is shown not to alter it.
import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Bubble, Button, Collapse, Field, Fly, Popover, Roll, Swap } from "./kit";

// jsdom has no matchMedia; the kit reads it for reduced motion.
let reducedMotion = false;
const listeners = new Set<() => void>();
function setReducedMotion(next: boolean) {
  reducedMotion = next;
  act(() => listeners.forEach((listener) => listener()));
}

beforeEach(() => {
  reducedMotion = false;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() {
      return query.includes("reduce") && reducedMotion;
    },
    media: query,
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }));
});

afterEach(() => {
  listeners.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const rect = (x: number, y: number) => ({ x, y, width: 40, height: 20 });

describe("Field (chip held in state)", () => {
  it("keeps a cleared chip's text while it fades, then lets it go", () => {
    let opacity = "1";
    const real = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
      const style = real(element);
      return new Proxy(style, {
        get: (target, key) => (key === "opacity" ? opacity : (Reflect.get(target, key) as unknown)),
      });
    });
    const { container, rerender } = render(<Field value="Opening hours" chip />);
    const chars = () => container.querySelector(".ss-field__chars");
    const value = () => container.querySelector(".ss-field__value");
    expect(chars()).toHaveTextContent("Opening hours");

    rerender(<Field value="" />);
    expect(chars()).toHaveTextContent("Opening hours");
    expect(value()).toHaveAttribute("data-leaving");

    opacity = "0";
    const leaving = value();
    if (!leaving) throw new Error("the value element is missing");
    act(() => {
      fireEvent.transitionEnd(leaving, { propertyName: "opacity" });
    });
    expect(chars()).toHaveTextContent("");
    expect(value()).not.toHaveAttribute("data-leaving");
  });

  it("shows typed text as it is typed, with nothing held", () => {
    const { container, rerender } = render(<Field value="Bre" />);
    rerender(<Field value="Bread" />);
    expect(container.querySelector(".ss-field__chars")).toHaveTextContent("Bread");
    expect(container.querySelector(".ss-field__value")).not.toHaveAttribute("data-leaving");
  });
});

describe("Popover (open contents held in state)", () => {
  it("keeps what it showed open while it fades, then takes the live contents", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(
      <Popover show style={{ left: 10 }}>
        Menu
      </Popover>,
    );
    const popover = () => container.querySelector(".ss-popover");
    rerender(
      <Popover show={false} style={{ left: 99 }}>
        Visit us
      </Popover>,
    );
    expect(popover()).toHaveTextContent("Menu");
    expect(popover()).toHaveStyle({ left: "10px" });
    expect(popover()).not.toHaveAttribute("data-instant");

    act(() => {
      vi.advanceTimersByTime(320);
    });
    expect(popover()).toHaveTextContent("Visit us");
    expect(popover()).toHaveAttribute("data-instant");

    rerender(<Popover show>Find us</Popover>);
    expect(popover()).toHaveTextContent("Find us");
    expect(popover()).toHaveAttribute("data-show");
    expect(popover()).not.toHaveAttribute("data-instant");
  });

  it("holds the latest open contents on every close, not only the first", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<Popover show>Menu</Popover>);
    const popover = () => container.querySelector(".ss-popover");
    rerender(<Popover show>Opening hours</Popover>);
    rerender(<Popover show={false}>Visit us</Popover>);
    expect(popover()).toHaveTextContent("Opening hours");
    act(() => {
      vi.advanceTimersByTime(320);
    });
    expect(popover()).toHaveTextContent("Visit us");

    // Opened again, its contents changed while open, then closed a second time.
    rerender(<Popover show>Find us</Popover>);
    rerender(<Popover show>Gift cards</Popover>);
    rerender(<Popover show={false}>Catering</Popover>);
    expect(popover()).toHaveTextContent("Gift cards");
    expect(popover()).not.toHaveAttribute("data-instant");
    act(() => {
      vi.advanceTimersByTime(320);
    });
    expect(popover()).toHaveTextContent("Catering");
    expect(popover()).toHaveAttribute("data-instant");
  });
});

describe("Collapse (open contents held in state)", () => {
  it("keeps what it showed open through the close, then lets go", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<Collapse open>Welcome banner</Collapse>);
    rerender(<Collapse open={false}>Opening hours</Collapse>);
    const inner = () => container.querySelector(".ss-collapse__inner");
    expect(inner()).toHaveTextContent("Welcome banner");

    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(inner()).toHaveTextContent("Opening hours");
  });

  it("holds the latest open contents on every close, not only the first", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<Collapse open>Welcome banner</Collapse>);
    const inner = () => container.querySelector(".ss-collapse__inner");
    rerender(<Collapse open>Opening hours</Collapse>);
    rerender(<Collapse open={false}>Find us</Collapse>);
    expect(inner()).toHaveTextContent("Opening hours");
    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(inner()).toHaveTextContent("Find us");

    // Opened again, its contents changed while open, then closed a second time.
    rerender(<Collapse open>Gift cards</Collapse>);
    rerender(<Collapse open>Catering</Collapse>);
    rerender(<Collapse open={false}>Menu</Collapse>);
    expect(inner()).toHaveTextContent("Catering");
    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(inner()).toHaveTextContent("Menu");
  });
});

describe("Fly (take-off rects held in state)", () => {
  it("fixes both ends at take-off and follows the live rects again once landed", () => {
    const { container, rerender } = render(
      <Fly from={rect(10, 20)} to={rect(200, 100)} go={false}>
        <span />
      </Fly>,
    );
    const flyer = () => container.querySelector<HTMLElement>(".ss-fly");
    expect(flyer()).toHaveStyle({ left: "10px", top: "20px" });

    rerender(
      <Fly from={rect(10, 20)} to={rect(200, 100)} go>
        <span />
      </Fly>,
    );
    expect(flyer()?.style.transform).toBe("translateX(190px)");

    rerender(
      <Fly from={rect(50, 60)} to={rect(300, 100)} go>
        <span />
      </Fly>,
    );
    expect(flyer()).toHaveStyle({ left: "10px", top: "20px" });
    expect(flyer()?.style.transform).toBe("translateX(190px)");

    rerender(
      <Fly from={rect(50, 60)} to={rect(300, 100)} go={false}>
        <span />
      </Fly>,
    );
    expect(flyer()).toHaveStyle({ left: "50px", top: "60px" });
  });
});

describe("Button (icon slot decided while rendering)", () => {
  it("opens an arriving icon's slot a frame later and closes it when the icon leaves", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<Button>Check my site</Button>);
    const slot = () => container.querySelector(".ss-button__lead");
    expect(slot()).toBeNull();

    rerender(<Button icon={<i data-icon="tick" />}>Check my site</Button>);
    expect(slot()).not.toHaveAttribute("data-open");
    act(() => {
      vi.advanceTimersByTime(32);
    });
    expect(slot()).toHaveAttribute("data-open");

    rerender(<Button>Check my site</Button>);
    expect(slot()).not.toHaveAttribute("data-open");
    expect(slot()?.querySelector("[data-icon]")).not.toBeNull();
  });

  it("starts open when it mounts with an icon", () => {
    const { container } = render(<Button icon={<i />}>Download</Button>);
    expect(container.querySelector(".ss-button__lead")).toHaveAttribute("data-open");
  });
});

describe("Bubble (grew from typing held in state)", () => {
  it("marks a bubble that grew out of the typing dots, and only that one", () => {
    const { container, rerender } = render(
      <Bubble from="them" typing>
        On my way
      </Bubble>,
    );
    const bubble = () => container.querySelector(".ss-bubble");
    expect(bubble()).not.toHaveAttribute("data-grew");
    rerender(<Bubble from="them">On my way</Bubble>);
    expect(bubble()).toHaveAttribute("data-grew");
    rerender(<Bubble from="them">On my way</Bubble>);
    expect(bubble()).toHaveAttribute("data-grew");

    const { container: other } = render(<Bubble from="me">Hello</Bubble>);
    expect(other.querySelector(".ss-bubble")).not.toHaveAttribute("data-grew");
  });

  it("counts as an arrival outside a Thread, read once at mount", () => {
    const { container } = render(<Bubble from="me">Hello</Bubble>);
    // Outside a Thread the context reads ready, so the bubble counts as an arrival.
    expect(container.querySelector(".ss-bubble")).toHaveAttribute("data-arrived");
  });
});

describe("Roll (given side and resets decided while rendering)", () => {
  it("uses a given side as it is", () => {
    const { container, rerender } = render(<Roll align="end">12</Roll>);
    expect(container.querySelector(".ss-roll")).toHaveAttribute("data-align", "end");
    rerender(<Roll align="start">12</Roll>);
    expect(container.querySelector(".ss-roll")).toHaveAttribute("data-align", "start");
  });

  it("shows new text at once under reduced motion", () => {
    const { container, rerender } = render(<Roll>$1,240</Roll>);
    setReducedMotion(true);
    rerender(<Roll>$1,320</Roll>);
    const roll = container.querySelector(".ss-roll");
    expect(roll).toHaveTextContent("$1,320");
    expect(roll?.querySelector("[data-out]")).toBeNull();
  });

  it("holds the old text for its delay, and follows at once with none", () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<Roll delay={400}>3 items</Roll>);
    rerender(<Roll delay={400}>4 items</Roll>);
    expect(container.querySelector("[data-live]")).toHaveTextContent("3 items");
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(container.querySelector(".ss-roll")).toHaveTextContent("4 items");
  });
});

describe("Swap (fading copy dropped under reduced motion)", () => {
  it("keeps the old content as a fading copy, but not under reduced motion", () => {
    const { container, rerender } = render(<Swap id="a">Menu</Swap>);
    rerender(<Swap id="b">Visit us</Swap>);
    expect(container.querySelector(".ss-swap__out")).toHaveTextContent("Menu");

    setReducedMotion(true);
    expect(container.querySelector(".ss-swap__out")).toBeNull();
    rerender(<Swap id="c">Find us</Swap>);
    expect(container.querySelector(".ss-swap__out")).toBeNull();
    expect(container.querySelector(".ss-swap__in")).toHaveTextContent("Find us");
  });

  it("drops a fading copy for good when reduced motion arrives mid-swap", () => {
    const { container, rerender } = render(<Swap id="a">Menu</Swap>);
    rerender(<Swap id="b">Visit us</Swap>);
    expect(container.querySelector(".ss-swap__out")).toHaveTextContent("Menu");

    setReducedMotion(true);
    setReducedMotion(false);
    // The old words do not come back when motion is allowed again.
    expect(container.querySelector(".ss-swap__out")).toBeNull();
    expect(container.querySelector(".ss-swap__in")).toHaveTextContent("Visit us");
  });
});
