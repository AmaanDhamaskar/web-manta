"use client";

import { siteCatalogue } from "@builder/blocks/components";
import { blockSamples, sampleBrands, type BlockSample } from "@builder/blocks/samples";
import { useCallback, useEffect, useRef, useState } from "react";

import { Segmented } from "@/ui/Segmented";
import { Select } from "@/ui/Select";

import { galleryHref } from "./gallery-query";
import { SampleFrame } from "./sample-frame";
import { sampleHref } from "./sample-query";

/** The widths every sample is drawn at: a phone and a desktop screen. */
export const galleryWidths = [390, 1440] as const;

type Mode = "builder" | "export";

const modeOptions = [
  { value: "builder", label: "Builder markup" },
  { value: "export", label: "Export markup" },
] as const satisfies ReadonlyArray<{ value: Mode; label: string }>;

/**
 * A sample frame shown at most as wide as its column: a 1440-pixel frame is
 * scaled down to fit, and keeps its own width inside, so its media queries
 * answer to 1440.
 */
function ScaledFrame({
  width,
  sample,
  type,
  brandId,
  mode,
}: {
  width: number;
  sample: BlockSample;
  type: string;
  brandId: string;
  mode: Mode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(width);
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setAvailable(box.clientWidth || width));
    observer.observe(box);
    setAvailable(box.clientWidth || width);
    return () => observer.disconnect();
  }, [width]);
  const scale = Math.min(1, available / width);
  const onHeight = useCallback((next: number) => setHeight(next), []);
  return (
    <figure className="flex min-w-0 flex-col gap-1.5">
      <figcaption className="text-small text-fg">
        {width} wide{scale < 1 ? `, shown at ${Math.round(scale * 100)}%` : ""}
      </figcaption>
      <div
        ref={boxRef}
        className="w-full overflow-hidden rounded-md border border-line"
        style={{ height: Math.max(1, Math.ceil(height * scale)) }}
      >
        <div style={{ width, transform: `scale(${scale})`, transformOrigin: "0 0" }}>
          <SampleFrame
            type={type}
            layout={sample.layout}
            props={sample.props}
            brandId={brandId}
            mode={mode}
            width={width}
            title={`${type}, ${sample.layout}: ${sample.name}, ${width} wide`}
            onHeight={onHeight}
          />
        </div>
      </div>
    </figure>
  );
}

/**
 * The block gallery: one registered block at a time, `initialBlock` first, with
 * each layout and each sample (its starting content, its fixtures and its longest
 * words), drawn at a phone's and a desktop's width, in the brand and the markup
 * chosen above. Changing either redraws the samples in place; choosing another
 * block draws that block's samples instead and puts it in the address.
 */
export function BlockGallery({ initialBlock }: { initialBlock: string }) {
  const [brandId, setBrandId] = useState<string>(sampleBrands[0]?.id ?? "standard");
  const [mode, setMode] = useState<Mode>("builder");
  const [shown, setShown] = useState<string>(initialBlock);
  const blocks = siteCatalogue.blocks.filter((block) => block.definition.type === shown);

  return (
    <div
      className="flex flex-col gap-8"
      data-block-gallery=""
      data-brand={brandId}
      data-mode={mode}
      data-block={shown}
    >
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4 rounded-window bg-surface p-4 shadow-card">
        <Select
          label="Brand"
          className="w-64"
          options={sampleBrands.map((entry) => ({ value: entry.id, label: entry.label }))}
          value={brandId}
          onValueChange={(next) => {
            if (next !== null) setBrandId(next);
          }}
        />
        <Select
          label="Block"
          className="w-64"
          options={siteCatalogue.blocks.map((block) => ({
            value: block.definition.type,
            label: block.definition.type,
          }))}
          value={shown}
          onValueChange={(next) => {
            if (next === null) return;
            setShown(next);
            window.history.replaceState(null, "", galleryHref(next));
          }}
        />
        <div className="flex flex-col gap-1.5">
          <span className="text-body font-medium text-fg-strong">Markup</span>
          <Segmented label="Markup" options={modeOptions} value={mode} onValueChange={setMode} />
        </div>
        <p className="basis-full text-body text-fg" data-mode-note="">
          {mode === "builder"
            ? "Builder markup, drawn by a client component: editing attributes on, and a picture that cannot load shows its placeholder."
            : "Export markup, as a downloaded site has it: no editing attributes, no placeholders."}
        </p>
      </div>

      {blocks.map((block) => {
        const { definition } = block;
        const samples = blockSamples(block);
        return (
          <section
            key={definition.type}
            aria-labelledby={`block-${definition.type}`}
            className="flex flex-col gap-6"
          >
            <h2 id={`block-${definition.type}`} className="text-large font-semibold text-fg-strong">
              {definition.type}: {definition.label}
            </h2>
            {definition.layouts.map((layout) => (
              <section
                key={layout.id}
                aria-labelledby={`block-${definition.type}-${layout.id}`}
                className="flex flex-col gap-5"
                data-layout={layout.id}
              >
                <h3
                  id={`block-${definition.type}-${layout.id}`}
                  className="text-body font-semibold text-fg-strong"
                >
                  Layout {layout.id}: {layout.label}
                </h3>
                {samples
                  .filter((sample) => sample.layout === layout.id)
                  .map((sample) => (
                    <article
                      key={sample.id}
                      className="flex flex-col gap-3 rounded-window bg-surface p-4 shadow-card"
                      data-sample={sample.id}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h4 className="text-body font-medium text-fg-strong">{sample.name}</h4>
                        <a
                          className="text-small text-fg underline"
                          href={sampleHref({
                            block: definition.type,
                            layout: layout.id,
                            sample: sample.id,
                            brand: brandId,
                            mode,
                          })}
                        >
                          Open on its own
                          <span className="sr-only">
                            : {definition.type}, {layout.id}, {sample.name}
                          </span>
                        </a>
                      </div>
                      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[392px_minmax(0,1fr)]">
                        {galleryWidths.map((width) => (
                          <ScaledFrame
                            key={width}
                            width={width}
                            sample={sample}
                            type={definition.type}
                            brandId={brandId}
                            mode={mode}
                          />
                        ))}
                      </div>
                    </article>
                  ))}
              </section>
            ))}
          </section>
        );
      })}
    </div>
  );
}
