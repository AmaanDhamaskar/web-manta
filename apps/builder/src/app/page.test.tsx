import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

// Imported through the app's "@/" alias, so this test also proves Vitest resolves it.
import HomePage from "@/app/page";

describe("HomePage", () => {
  it("says what the builder is for, and that it is not ready yet, in the owner's words", () => {
    const { container } = render(<HomePage />);

    expect(screen.getByRole("heading", { level: 1, name: "Website Builder" })).toBeInTheDocument();
    expect(container).toHaveTextContent(
      "Website BuilderThis is where you’ll describe your website, watch it take shape and make it yours. It isn’t ready yet.",
    );
    // M0's list of the workspace's packages is gone.
    expect(screen.queryByRole("list")).toBeNull();
    expect(container.textContent).not.toContain("@builder/");
  });
});
