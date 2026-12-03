"use client";

import {
  ArrowUp,
  Copy,
  Ellipsis,
  Hammer,
  Info,
  Link2,
  ListChecks,
  Monitor,
  Pencil,
  Plus,
  Redo2,
  Smartphone,
  Trash2,
  Undo2,
} from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/ui/Badge";
import { Button } from "@/ui/Button";
import { cx, focusRing } from "@/ui/classes";
import { Dialog } from "@/ui/Dialog";
import { Field } from "@/ui/Field";
import { IconButton } from "@/ui/IconButton";
import { Menu } from "@/ui/Menu";
import { Panel } from "@/ui/Panel";
import { Popover } from "@/ui/Popover";
import { Progress } from "@/ui/Progress";
import { Segmented } from "@/ui/Segmented";
import { Select, type SelectOption } from "@/ui/Select";
import { Switch } from "@/ui/Switch";
import { Tabs } from "@/ui/Tabs";
import { TextArea } from "@/ui/TextArea";
import { ToastProvider } from "@/ui/ToastProvider";
import { Tooltip } from "@/ui/Tooltip";

import { GalleryExample } from "./gallery-example";
import { GallerySection } from "./gallery-section";
import { ToastExamples } from "./toast-examples";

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

/** What the overlay examples have reported: the last thing done in one. */
function describeOverlayResult(last: string | undefined): string {
  return last === undefined ? "Nothing done yet." : `Last done: ${last}.`;
}

/** A stand-in for one of the workspace's columns, so a panel is shown on the surface it sits on. */
const columnFrame = "flex w-full flex-col rounded-lg bg-chrome py-1 shadow-card";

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
  const [overlayResult, setOverlayResult] = useState<string | undefined>(undefined);
  const [menuName, setMenuName] = useState("About us");
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkAddress, setLinkAddress] = useState("Find us");
  const [steps, setSteps] = useState(["Add your opening hours", "Check my site"]);

  useEffect(() => {
    if (!building) return undefined;
    const timer = window.setTimeout(() => setBuilding(false), sampleBuildTime);
    return () => window.clearTimeout(timer);
  }, [building]);

  const pressed = (name: string) => () => setButtonPresses(press(name));
  const pressedIcon = (name: string) => () => setIconButtonPresses(press(name));

  return (
    <ToastProvider>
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
            <IconButton
              label="More options"
              icon={Ellipsis}
              onClick={pressedIcon("More options")}
            />
          </GalleryExample>
          <GalleryExample caption="Off, says why">
            <IconButton
              label="Redo"
              icon={Redo2}
              disabledReason="Nothing to redo yet."
              onClick={pressedIcon("Redo")}
            />
          </GalleryExample>
          <p
            aria-live="polite"
            data-testid="icon-buttons-log"
            className="w-full text-small text-fg"
          >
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
                  content:
                    "Colours and fonts, taken from your brand colours unless you change them.",
                },
              ]}
            />
          </GalleryExample>
          <GalleryExample caption="In a short box that scrolls, as in the details column" wide>
            <div
              className="h-32 overflow-y-auto rounded-lg bg-chrome p-1"
              data-testid="tabs-scroll-box"
            >
              <Tabs
                label="Picture settings"
                tabs={[
                  {
                    value: "picture",
                    label: "Picture",
                    content:
                      "The picture shown beside the words. Choose one of yours, or let the AI pick one that fits your business. Larger pictures are made smaller for phones.",
                  },
                  {
                    value: "description",
                    label: "Description",
                    content:
                      "A sentence about what the picture shows, read aloud to people who can’t see it.",
                  },
                ]}
              />
            </div>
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
            <Button onClick={() => setStep((now) => (now + 1) % buildSteps.length)}>
              Next step
            </Button>
          </GalleryExample>
        </GallerySection>

        <GallerySection
          title="Titled groups"
          description="A titled part of a column: the chat, the details of what is selected, a group of settings. A group can fold away under its title."
        >
          <GalleryExample caption="With a title" wide>
            <div className={columnFrame}>
              <Panel title="Chat">
                <p>What you asked for and what changed appear here, newest at the bottom.</p>
              </Panel>
            </div>
          </GalleryExample>
          <GalleryExample caption="Folds away, open" wide>
            <div className={columnFrame}>
              <Panel title="Layout" collapsible>
                <Segmented
                  label="Picture position"
                  options={[
                    { value: "left", label: "Left" },
                    { value: "right", label: "Right" },
                  ]}
                />
              </Panel>
            </div>
          </GalleryExample>
          <GalleryExample caption="Folded" wide>
            <div className={columnFrame}>
              <Panel title="More settings" collapsible defaultOpen={false}>
                <Switch label="Show a button under the words" />
              </Panel>
            </div>
          </GalleryExample>
          <GalleryExample caption="With a tool beside its title, here holding a to-do list" wide>
            <div className={columnFrame}>
              <Panel
                title="Before you download your site"
                actions={
                  <IconButton
                    label="Add a step"
                    icon={Plus}
                    onClick={() => setSteps((now) => [...now, `Step ${now.length + 1}`])}
                  />
                }
              >
                <ul className="flex list-disc flex-col gap-1 pl-4" data-testid="steps-list">
                  {steps.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </Panel>
            </div>
          </GalleryExample>
        </GallerySection>

        <GallerySection
          title="Dialogs"
          description="A window over the page that needs an answer first. Focus stays inside until it closes, then goes back to the button that opened it."
        >
          <GalleryExample caption="Asks for a little more">
            <Dialog
              title="Change page name"
              description="The new name shows in your site’s menu."
              trigger={<Button icon={Pencil}>Change page name</Button>}
              primaryAction={{
                label: "Save name",
                onAction: () => setOverlayResult(`Saved the page name “${menuName}”`),
              }}
            >
              <Field
                label="Name in the menu"
                value={menuName}
                onChange={(event) => setMenuName(event.target.value)}
              />
            </Dialog>
          </GalleryExample>
          <GalleryExample caption="Asks before deleting">
            <Dialog
              variant="confirm"
              title="Delete the About us page?"
              description="The page and everything on it is removed from your site. You can bring it back with Undo."
              trigger={
                <Button variant="danger" icon={Trash2}>
                  Delete the About us page
                </Button>
              }
              cancelLabel="Keep the page"
              primaryAction={{
                label: "Delete page",
                onAction: () => setOverlayResult("Deleted the About us page"),
              }}
            />
          </GalleryExample>
        </GallerySection>

        <GallerySection
          title="Menus"
          description="A short list of things to do, from a button. The arrow keys move through it; Escape closes it."
        >
          <GalleryExample caption="From an icon button, with groups, an item that is off and a danger item">
            <Menu
              trigger={<IconButton label="Page options" icon={Ellipsis} />}
              entries={[
                {
                  type: "group",
                  label: "This page",
                  items: [
                    {
                      label: "Make a copy",
                      icon: Copy,
                      onSelect: () => setOverlayResult("Make a copy"),
                    },
                    {
                      label: "Move up",
                      icon: ArrowUp,
                      disabledReason: "It’s already the first page.",
                      onSelect: () => setOverlayResult("Move up"),
                    },
                  ],
                },
                { type: "separator" },
                {
                  label: "Delete page",
                  icon: Trash2,
                  tone: "danger",
                  onSelect: () => setOverlayResult("Delete page"),
                },
              ]}
            />
          </GalleryExample>
          <GalleryExample caption="From a button with words">
            <Menu
              trigger={<Button icon={Plus}>Add a section</Button>}
              entries={["Welcome banner", "Opening hours", "Map", "Contact form"].map((label) => ({
                label,
                onSelect: () => setOverlayResult(`Add a section: ${label}`),
              }))}
            />
          </GalleryExample>
        </GallerySection>

        <GallerySection
          title="Popovers"
          description="A small surface beside a button, for a little content and a control or two. Escape or a press outside closes it."
        >
          <GalleryExample caption="With a control">
            <Popover
              trigger={<Button icon={Link2}>Change link</Button>}
              title="Link"
              description="Where people go when they press the button."
              open={linkOpen}
              onOpenChange={setLinkOpen}
            >
              <Field
                label="Goes to"
                value={linkAddress}
                onChange={(event) => setLinkAddress(event.target.value)}
              />
              <div className="flex justify-end">
                <Button
                  variant="primary"
                  onClick={() => {
                    setOverlayResult(`Saved the link to “${linkAddress}”`);
                    setLinkOpen(false);
                  }}
                >
                  Save link
                </Button>
              </div>
            </Popover>
          </GalleryExample>
          <GalleryExample caption="Explains something">
            <Popover
              trigger={<IconButton label="What is a picture description?" icon={Info} />}
              title="Picture descriptions"
            >
              <p>
                A sentence about what a picture shows. It is read aloud to people who can’t see the
                picture, and shown if the picture doesn’t load.
              </p>
            </Popover>
          </GalleryExample>
        </GallerySection>

        <GallerySection
          title="Short messages"
          description="A short note at the bottom of the window about something that just happened, with at most one thing to do. It goes away on its own; pointing at it or focusing it keeps it."
        >
          <ToastExamples onReport={setOverlayResult} />
        </GallerySection>

        <p aria-live="polite" data-testid="overlays-log" className="px-1 text-small text-fg">
          {describeOverlayResult(overlayResult)}
        </p>

        <GallerySection
          title="Workspace layout"
          description="The workspace: a top bar, the chat on the left, the site in the middle and the details on the right. Each column folds away; on narrow windows they open over the site, one at a time."
        >
          <GalleryExample caption="With sample content, at the width of this card" full>
            <iframe
              src="/dev/ui/shell"
              title="The workspace layout, with sample content"
              className="h-105 w-full rounded-lg bg-canvas shadow-card"
            />
          </GalleryExample>
          <a
            href="/dev/ui/shell"
            className={cx(
              "rounded-sm text-body font-medium text-accent-text underline underline-offset-2",
              focusRing,
            )}
          >
            Open the workspace layout on its own page
          </a>
        </GallerySection>
      </div>
    </ToastProvider>
  );
}
