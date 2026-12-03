import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { Field } from "./Field";

describe("Field", () => {
  it("ties its visible label and help to the input", async () => {
    const user = userEvent.setup();
    render(<Field label="Page name" help="Shown in your site’s menu." />);
    const input = screen.getByRole("textbox", { name: "Page name" });
    expect(input).toHaveAccessibleDescription("Shown in your site’s menu.");
    expect(input).not.toHaveAttribute("aria-invalid");

    await user.click(screen.getByText("Page name"));
    expect(input).toHaveFocus();
    await user.keyboard("About us");
    expect(input).toHaveValue("About us");
  });

  it("marks the input invalid, ties the error to it and puts it in a live region", () => {
    render(
      <Field
        label="Page name"
        help="Shown in your site’s menu."
        error="Give the page a name, so people can find it in the menu."
      />,
    );
    const input = screen.getByRole("textbox", { name: "Page name" });
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription(
      "Shown in your site’s menu. Give the page a name, so people can find it in the menu.",
    );
    const error = screen.getByText("Give the page a name, so people can find it in the menu.");
    expect(error.closest("[aria-live='polite']")).not.toBeNull();
  });

  it("shows the error when it appears and drops it when it is fixed", async () => {
    const user = userEvent.setup();
    function Controlled() {
      const [value, setValue] = useState("Home");
      return (
        <Field
          label="Page name"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          {...(value === "" ? { error: "Give the page a name." } : {})}
        />
      );
    }
    render(<Controlled />);
    const input = screen.getByRole("textbox", { name: "Page name" });
    const region = document.querySelector("[aria-live='polite']");
    expect(region).not.toBeNull();
    expect(region).toBeEmptyDOMElement();

    await user.clear(input);
    expect(region).toHaveTextContent("Give the page a name.");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Give the page a name.");

    await user.type(input, "Menu");
    expect(region).toBeEmptyDOMElement();
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("can be turned off", () => {
    render(<Field label="Web address" defaultValue="sunrise-cafe" disabled />);
    expect(screen.getByRole("textbox", { name: "Web address" })).toBeDisabled();
  });
});
