"use client";

import { Bar, Button, Row, Stage, Text, Window } from "@/stageshow/kit";

import "./stageshow-check.css";

// The pages of a site in the sidebar: real names where the eye lands, bars for the rest,
// running off the bled bottom edge so the column never ends in a void.
const pages: ReadonlyArray<{ name?: string; bar?: number; selected?: boolean }> = [
  { name: "Home", selected: true },
  { name: "Menu" },
  { bar: 48 },
  { bar: 60 },
  { bar: 40 },
  { bar: 56 },
  { bar: 44 },
  { bar: 52 },
];

// The sections of the selected page. Only the selected one and its neighbours carry words.
const sections: ReadonlyArray<{ name?: string; bar: number; selected?: boolean }> = [
  { name: "Welcome banner", bar: 132, selected: true },
  { name: "Opening hours", bar: 104 },
  { name: "Find us", bar: 118 },
  { bar: 96 },
  { bar: 112 },
];

/**
 * One still Stage with one Window, styled by the builder's shared tokens
 * (src/ui/tokens.css, mapped onto the kit by src/ui/stageshow-look.css).
 * It checks that the Stageshow kit renders in this app; it is not part of the
 * product.
 */
export function StageshowCheck() {
  return (
    <Stage
      width={720}
      height={340}
      compact={{ below: 600, width: 358, height: 300 }}
      className="dev-stageshow-scene"
    >
      {(_state, _rect, layout) => (
        <Window
          className="dev-stageshow-window"
          data-testid="stageshow-window"
          title="Home"
          sidebarWidth={layout === "compact" ? 112 : 168}
          sidebar={
            <div className="dev-stageshow-pages">
              {pages.map((page, index) => (
                <Row
                  key={index}
                  pad={8}
                  selected={page.selected === true}
                  title={
                    page.name === undefined ? (
                      <Bar w={page.bar ?? 48} tone={3} />
                    ) : (
                      <Text className="dev-stageshow-page">{page.name}</Text>
                    )
                  }
                />
              ))}
            </div>
          }
          toolbar={
            <Button variant="primary" size="small">
              Check my site
            </Button>
          }
        >
          <div className="dev-stageshow-sections">
            {sections.map((section, index) => (
              <Row
                key={index}
                selected={section.selected === true}
                lead={<Bar w={32} h={22} r={4} tone={section.selected ? 4 : 2} />}
                title={
                  section.name === undefined ? (
                    <Bar w={72} tone={3} />
                  ) : (
                    <Text className="dev-stageshow-section">{section.name}</Text>
                  )
                }
                subtitle={<Bar w={section.bar} tone={2} />}
              />
            ))}
          </div>
        </Window>
      )}
    </Stage>
  );
}
