"use client";

import {
  Ellipsis,
  Hammer,
  ListChecks,
  Monitor,
  Redo2,
  Smartphone,
  Trash2,
  Undo2,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { Field } from "@/ui/Field";
import { IconButton } from "@/ui/IconButton";
import { Progress } from "@/ui/Progress";
import { Segmented } from "@/ui/Segmented";
import { Select, type SelectOption } from "@/ui/Select";
import { Switch } from "@/ui/Switch";
import { Tabs } from "@/ui/Tabs";
import { TextArea } from "@/ui/TextArea";
import { Tooltip } from "@/ui/Tooltip";

import { GalleryExample } from "./gallery-example";
import { GallerySection } from "./gallery-section";

const pages: ReadonlyArray<SelectOption> = [
  { value: "home", label: "Home" },
  { value: "about", label: "About us" },
  { value: "menu", label: "Menu" },
  { value: "find-us", label: "Find us" },
];

const buildSteps = [
  "Reading your brief",
  "Planning your pages",
  "Writing your About page",
  "Choosing pictures",
  "Your site is ready",
] as const;

/** What the buttons in one section have reported: the last one pressed and how many presses. */
interface Presses {
  last: string | undefined;
  count: number;
}

const noPresses: Presses = { last: undefined, count: 0 };

const press =
  (name: string) =>
  (now: Presses): Presses => ({ last: name, count: now.count + 1 });

function describePresses({ last, count }: Presses): string {
  if (last === undefined) return "Nothing pressed yet.";
  return `Last pressed: ${last} (${count} ${count === 1 ? "press" : "presses"} so far).`;
}

/** How long the sample "Build my site" button stays busy, in milliseconds. */
const sampleBuildTime = 2000;

/**
 * Every part in src/ui, in each of its states. The examples are live: each
 * one that can be operated reports what happened, so the browser tests can
 * check every part by keyboard.
 */
export function UiGallery() {
  const [buttonPresses, setButtonPresses] = useState<Presses>(noPresses);
  const [iconButtonPresses, setIconButtonPresses] = useState<Presses>(noPresses);
  const [building, setBuilding] = useState(false);
  const [pageName, setPageName] = useState("");
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!building) return undefined;
    const timer = window.setTimeout(() => setBuilding(false), sampleBuildTime);
    return () => window.clearTimeout(timer);
  }, [building]);

  const pressed = (name: string) => () => setButtonPresses(press(name));
  const pressedIcon = (name: string) => () => setIconButtonPresses(press(name));

  return (
    <div className="flex flex-col gap-6">
      <GallerySection
        title="Buttons"
        description="Primary for the one main action in a view, quiet for the rest, danger for removing something."
      >
        <GalleryExample caption="With an icon">
          <Button
            variant="primary"
            icon={Hammer}
            loading={building}
            loadingLabel="Building your site"
            onClick={() => {
              setButtonPresses(press("Build my site"));
              setBuilding(true);
            }}
          >
            Build my site
          </Button>
          <Button icon={ListChecks} onClick={pressed("Check my site")}>
            Check my site
          </Button>
          <Button variant="danger" icon={Trash2} onClick={pressed("Delete page")}>
            Delete page
          </Button>
        </GalleryExample>
        <GalleryExample caption="Words only">
          <Button variant="primary" onClick={pressed("Use this layout")}>
            Use this layout
          </Button>
          <Button onClick={pressed("Keep the old one")}>Keep the old one</Button>
          <Button variant="danger" onClick={pressed("Remove section")}>
            Remove section
          </Button>
        </GalleryExample>
        <GalleryExample caption="Working">
          <Button variant="primary" icon={Hammer} loading loadingLabel="Building your site">
            Build my site
          </Button>
          <Button loading loadingLabel="Checking your site">
            Check my site
          </Button>
        </GalleryExample>
        <GalleryExample caption="Off">
          <Button disabled>Rename page</Button>
        </GalleryExample>
        <GalleryExample caption="Off, says why">
          <Button
            variant="primary"
            disabledReason="Build your site first, then you can download it."
            onClick={pressed("Download your site")}
          >
            Download your site
          </Button>
        </GalleryExample>
        <p aria-live="polite" data-testid="buttons-log" className="w-full text-small text-fg">
          {describePresses(buttonPresses)}
        </p>
      </GallerySection>

      <GallerySection
        title="Buttons with only an icon"
        description="For tools whose icon is familiar. The words show on hover and on focus, and are read out."
      >
        <GalleryExample caption="Default">
          <IconButton label="Undo" icon={Undo2} onClick={pressedIcon("Undo")} />
          <IconButton label="More options" icon={Ellipsis} onClick={pressedIcon("More options")} />
        </GalleryExample>
        <GalleryExample caption="Off, says why">
          <IconButton
            label="Redo"
            icon={Redo2}
            disabledReason="Nothing to redo yet."
            onClick={pressedIcon("Redo")}
          />
        </GalleryExample>
        <p aria-live="polite" data-testid="icon-buttons-log" className="w-full text-small text-fg">
          {describePresses(iconButtonPresses)}
        </p>
      </GallerySection>

      <GallerySection
        title="Hints"
        description="A short hint beside a control, on hover and on focus. Never the only place something is said."
      >
        <GalleryExample caption="On its own">
          <Tooltip content="Looks for missing picture descriptions, broken links and hard-to-read text.">
            <Button icon={ListChecks} onClick={pressed("Check my site")}>
              Check my site
            </Button>
          </Tooltip>
        </GalleryExample>
      </GallerySection>

      <GallerySection
        title="Text boxes"
        description="A label above, help below, and a message that says what to fix."
      >
        <GalleryExample caption="With help" wide>
          <Field label="Page name" defaultValue="About us" help="Shown in your site’s menu." />
        </GalleryExample>
        <GalleryExample caption="Empty" wide>
          <Field label="Opening hours" placeholder="For example, Monday to Friday, 8 to 4" />
        </GalleryExample>
        <GalleryExample caption="Needs fixing" wide>
          <Field
            label="New page name"
            value={pageName}
            onChange={(event) => setPageName(event.target.value)}
            placeholder="For example, Find us"
            {...(pageName.trim() === ""
              ? { error: "Give the page a name, so people can find it in the menu." }
              : {})}
          />
        </GalleryExample>
        <GalleryExample caption="Off" wide>
          <Field label="Web address" defaultValue="sunrise-cafe" disabled />
        </GalleryExample>
        <GalleryExample caption="Several lines" wide>
          <TextArea
            label="Describe your business"
            placeholder="A family café by the harbour, open since 1998…"
            help="A few sentences is plenty. The AI uses this to write your pages."
          />
        </GalleryExample>
        <GalleryExample caption="Several lines, needs fixing" wide>
          <TextArea
            label="What should change?"
            error="Tell the AI what to change, for example “Make the welcome shorter”."
          />
        </GalleryExample>
      </GallerySection>

      <GallerySection
        title="Lists to choose from"
        description="One choice from a list. Opens with Enter, Space or the arrow keys."
      >
        <GalleryExample caption="Nothing chosen" wide>
          <Select label="Page" options={pages} placeholder="Choose a page" />
        </GalleryExample>
        <GalleryExample caption="Chosen" wide>
          <Select label="Link goes to" options={pages} defaultValue="menu" />
        </GalleryExample>
        <GalleryExample caption="Off" wide>
          <Select label="Page to copy" options={pages} defaultValue="home" disabled />
        </GalleryExample>
      </GallerySection>

      <GallerySection
        title="On and off"
        description="A setting that takes effect at once. The words say what it turns on."
      >
        <GalleryExample caption="Off">
          <Switch label="Show opening hours" />
        </GalleryExample>
        <GalleryExample caption="On">
          <Switch label="Show a map" defaultChecked />
        </GalleryExample>
        <GalleryExample caption="Off and can’t be changed">
          <Switch label="Show prices" disabled />
        </GalleryExample>
      </GallerySection>

      <GallerySection
        title="One of a few"
        description="Two to four choices side by side. The arrow keys move the choice."
      >
        <GalleryExample caption="With icons">
          <Segmented
            label="Preview size"
            options={[
              { value: "desktop", label: "Desktop", icon: Monitor },
              { value: "mobile", label: "Mobile", icon: Smartphone },
            ]}
          />
        </GalleryExample>
        <GalleryExample caption="Words only">
          <Segmented
            label="Font style"
            defaultValue="modern"
            options={[
              { value: "classic", label: "Classic" },
              { value: "modern", label: "Modern" },
              { value: "friendly", label: "Friendly" },
            ]}
          />
        </GalleryExample>
        <GalleryExample caption="Off">
          <Segmented
            label="Page width"
            disabled
            options={[
              { value: "narrow", label: "Narrow" },
              { value: "wide", label: "Wide" },
            ]}
          />
        </GalleryExample>
      </GallerySection>

      <GallerySection
        title="Tabs"
        description="Views of one thing, one at a time. The arrow keys move between tabs."
      >
        <GalleryExample caption="Default" wide>
          <Tabs
            label="Section settings"
            tabs={[
              {
                value: "content",
                label: "Content",
                content: "The words and pictures in this section.",
              },
              {
                value: "layout",
                label: "Layout",
                content: "How the section is arranged: pictures beside the words, or above them.",
              },
              {
                value: "style",
                label: "Style",
                content: "Colours and fonts, taken from your brand colours unless you change them.",
              },
            ]}
          />
        </GalleryExample>
      </GallerySection>

      <GallerySection
        title="Labels"
        description="A word or two for a state. Green, amber and red only ever mean status."
      >
        <GalleryExample caption="Each kind">
          <Badge>Draft</Badge>
          <Badge tone="success">Ready</Badge>
          <Badge tone="warning">Needs a look</Badge>
          <Badge tone="danger">Couldn’t build</Badge>
        </GalleryExample>
      </GallerySection>

      <GallerySection
        title="Progress"
        description="Words that say what the work is doing, changing as it goes. Never a spinner on its own."
      >
        <GalleryExample caption="Words only" wide>
          <Progress label={buildSteps[step] ?? buildSteps[0]} />
        </GalleryExample>
        <GalleryExample caption="With how far along" wide>
          <Progress
            label={buildSteps[step] ?? buildSteps[0]}
            value={(step / (buildSteps.length - 1)) * 100}
          />
        </GalleryExample>
        <GalleryExample caption="Try it">
          <Button onClick={() => setStep((now) => (now + 1) % buildSteps.length)}>Next step</Button>
        </GalleryExample>
      </GallerySection>

      {/*
        M0-T07 adds its sections here, in the same form (a GallerySection with
        a GalleryExample per state): Panel, Dialog, Menu, Popover and Toast,
        then the workspace shell.
      */}
    </div>
  );
}
