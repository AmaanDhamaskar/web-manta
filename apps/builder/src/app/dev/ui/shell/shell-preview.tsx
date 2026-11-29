"use client";

import { ListChecks, Monitor, Redo2, Smartphone, Undo2 } from "lucide-react";

import { Button } from "@/ui/Button";
import { Field } from "@/ui/Field";
import { IconButton } from "@/ui/IconButton";
import { Panel } from "@/ui/Panel";
import { Segmented } from "@/ui/Segmented";
import { Switch } from "@/ui/Switch";
import { TextArea } from "@/ui/TextArea";
import { WorkspaceShell } from "@/ui/WorkspaceShell";

/** A small page inside a frame in the sample site, with one control of its own. */
const sampleFrame = [
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Book a table</title></head>',
  '<body style="margin:16px;font-family:system-ui,sans-serif;text-align:center">',
  '<button type="button">Book a table</button></body></html>',
].join("");

/**
 * The workspace shell with sample content in each region, for the
 * developer page and the browser tests. Nothing here is product logic: the
 * words are placeholders and the controls change nothing.
 */
export function ShellPreview() {
  return (
    <WorkspaceShell
      showDetails
      topBar={
        <>
          <p className="min-w-0 flex-1 truncate pl-1 text-body font-semibold text-fg-strong">
            Sunrise Café
          </p>
          <div className="hidden md:flex">
            <Segmented
              label="Preview size"
              options={[
                { value: "desktop", label: "Desktop", icon: Monitor },
                { value: "mobile", label: "Mobile", icon: Smartphone },
              ]}
            />
          </div>
          <IconButton label="Undo" icon={Undo2} />
          <div className="hidden sm:flex">
            <IconButton label="Redo" icon={Redo2} disabledReason="Nothing to redo yet." />
          </div>
          <Button variant="primary" icon={ListChecks}>
            Check my site
          </Button>
        </>
      }
      chat={
        <div className="flex min-h-full flex-col">
          <Panel title="Chat" headingLevel={2}>
            <p className="max-w-[85%] self-end rounded-lg bg-fill px-3 py-2 text-fg-strong">
              A site for my café by the harbour. We open at 7 and do breakfast all day.
            </p>
            <p>
              I built your Home, Menu and Find us pages, with your opening hours on the Home page.
            </p>
          </Panel>
          <div className="mt-auto flex flex-col gap-2 p-3">
            <TextArea label="Describe a change" placeholder="Change the whole site…" />
            <div className="flex justify-end">
              <Button variant="primary" disabledReason="This is a sample layout; nothing is sent.">
                Send
              </Button>
            </div>
          </div>
        </div>
      }
      canvas={
        <div className="flex min-h-full items-start justify-center p-4 sm:p-8">
          {/* A floating toolbar with a high z-index, as an editor's canvas will
              have. Centred near the bottom: at 640px each layer overlaps it, at
              1000px only the press-catcher covers it. The browser tests check it
              never paints over a layer, the press-catcher or the top bar. */}
          <div
            data-testid="site-floating-toolbar"
            className="absolute bottom-4 left-1/2 z-50 w-60 -translate-x-1/2 rounded-lg bg-raised p-1 shadow-float"
          >
            <Button className="w-full">Move this section</Button>
          </div>
          {/* position: fixed with a high z-index, 16px from the window's left
              edge: without the site's paint containment it would lie over the
              docked chat at 1280px and wider. The browser tests check it stays
              in the site. */}
          <div
            data-testid="site-fixed"
            className="fixed top-1/2 left-4 z-50 w-40 rounded-lg bg-raised p-1 shadow-float"
          >
            <Button className="w-full">Pinned in the site</Button>
          </div>
          <div className="w-full max-w-3xl overflow-hidden rounded-window bg-surface shadow-window">
            {/* Centred, so its button sits where neither layer covers it at 1000px (the browser tests press it) */}
            <div className="m-3 flex flex-col items-center gap-2 rounded-md p-6 text-center outline-2 outline-accent sm:p-10">
              <p className="text-small font-medium text-accent-text">Welcome banner, selected</p>
              <p className="text-large font-semibold text-fg-strong">Fresh coffee by the harbour</p>
              <p className="text-body text-fg">
                Breakfast all day, every day from 7. Your site’s own words, pictures and colours
                appear here.
              </p>
              <div className="pt-2">
                <Button>See the menu</Button>
              </div>
            </div>
            {/* Something that takes focus in the site area, as the site preview frame will in M4 */}
            <iframe
              title="A sample of an embedded part of the site"
              srcDoc={sampleFrame}
              className="mx-3 mb-3 block h-40 w-[calc(100%-1.5rem)] rounded-md bg-well"
            />
          </div>
        </div>
      }
      details={
        <div className="flex flex-col">
          <Panel title="Welcome banner" headingLevel={2}>
            <p>The first thing people see on your Home page.</p>
          </Panel>
          <Panel title="Words" collapsible>
            <Field label="Heading" defaultValue="Fresh coffee by the harbour" />
          </Panel>
          <Panel title="Layout" collapsible>
            <Segmented
              label="Picture position"
              options={[
                { value: "left", label: "Left" },
                { value: "right", label: "Right" },
              ]}
            />
          </Panel>
          <Panel title="More options" collapsible defaultOpen={false}>
            <Switch label="Show a button under the words" />
          </Panel>
          {/* position: fixed with a high z-index, centred on the window's
              middle: without the column's paint containment it would lie over
              the site at 1280px and wider. The browser tests check it stays
              in the details column. */}
          <div
            data-testid="details-fixed"
            className="fixed top-1/2 left-1/2 z-50 w-40 -translate-x-1/2 rounded-lg bg-raised p-1 shadow-float"
          >
            <Button className="w-full">Pinned in the details</Button>
          </div>
        </div>
      }
    />
  );
}
