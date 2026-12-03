import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Hammer } from "lucide-react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./Button";

describe("Button", () => {
  it("is a button named by its words and runs its action on click, Enter and Space", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button variant="primary" onClick={onClick}>
        Build my site
      </Button>,
    );

    const button = screen.getByRole("button", { name: "Build my site" });
    expect(button).toHaveAttribute("data-variant", "primary");
    await user.click(button);
    button.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it("is quiet unless told otherwise, and shows its icon without adding it to the name", () => {
    render(<Button icon={Hammer}>Check my site</Button>);
    const button = screen.getByRole("button", { name: "Check my site" });
    expect(button).toHaveAttribute("data-variant", "quiet");
    const icon = button.querySelector("svg");
    expect(icon).not.toBeNull();
    expect(icon).toHaveAttribute("aria-hidden", "true");
  });

  it("turned off without a reason uses the disabled attribute", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Rename page
      </Button>,
    );
    const button = screen.getByRole("button", { name: "Rename page" });
    expect(button).toBeDisabled();
    await user.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  describe("turned off with a reason", () => {
    const reason = "Build your site first, then you can download it.";

    it("stays focusable, is marked aria-disabled and does nothing when activated", async () => {
      const user = userEvent.setup();
      const onClick = vi.fn();
      render(
        <Button variant="primary" disabledReason={reason} onClick={onClick}>
          Download your site
        </Button>,
      );
      const button = screen.getByRole("button", { name: "Download your site" });
      expect(button).not.toHaveAttribute("disabled");
      expect(button).toHaveAttribute("aria-disabled", "true");

      await user.tab();
      expect(button).toHaveFocus();
      await user.keyboard("{Enter}");
      await user.keyboard(" ");
      await user.click(button);
      expect(onClick).not.toHaveBeenCalled();
    });

    it("gives the reason as its description and shows it on focus", async () => {
      const user = userEvent.setup();
      render(<Button disabledReason={reason}>Download your site</Button>);
      const button = screen.getByRole("button", { name: "Download your site" });
      expect(button).toHaveAccessibleDescription(reason);

      await user.tab();
      // The description is hidden; the second copy is the tooltip.
      const shown = await screen.findAllByText(reason);
      expect(shown.filter((element) => !element.closest("[hidden]"))).toHaveLength(1);
    });

    it("keeps a description the caller gave", () => {
      render(
        <>
          <p id="extra">Your pages are saved.</p>
          <Button disabledReason={reason} aria-describedby="extra">
            Download your site
          </Button>
        </>,
      );
      expect(
        screen.getByRole("button", { name: "Download your site" }),
      ).toHaveAccessibleDescription(`Your pages are saved. ${reason}`);
    });
  });

  describe("loading", () => {
    function Builder({ onBuild }: { onBuild: () => void }) {
      const [loading, setLoading] = useState(false);
      return (
        <>
          <Button
            variant="primary"
            loading={loading}
            loadingLabel="Building your site"
            onClick={() => {
              onBuild();
              setLoading(true);
            }}
          >
            Build my site
          </Button>
          <Button onClick={() => setLoading(false)}>Stop</Button>
        </>
      );
    }

    it("changes its words in place and cannot be activated a second time", async () => {
      const user = userEvent.setup();
      const onBuild = vi.fn();
      render(<Builder onBuild={onBuild} />);

      await user.click(screen.getByRole("button", { name: "Build my site" }));
      const busy = screen.getByRole("button", { name: "Building your site" });
      expect(busy).toHaveAttribute("aria-busy", "true");
      expect(busy).toHaveAttribute("aria-disabled", "true");
      expect(busy).toHaveAttribute("data-loading");
      // Both labels stay mounted, so the words can crossfade; only one is read.
      expect(busy).toHaveTextContent("Build my site");

      await user.click(busy);
      busy.focus();
      expect(busy).toHaveFocus();
      await user.keyboard("{Enter}");
      expect(onBuild).toHaveBeenCalledTimes(1);

      await user.click(screen.getByRole("button", { name: "Stop" }));
      const idle = screen.getByRole("button", { name: "Build my site" });
      expect(idle).not.toHaveAttribute("aria-busy");
      await user.click(idle);
      expect(onBuild).toHaveBeenCalledTimes(2);
    });

    it("says it is working on it when given no words", () => {
      render(<Button loading>Check my site</Button>);
      expect(screen.getByRole("button", { name: "Working on it" })).toBeInTheDocument();
    });
  });
});
