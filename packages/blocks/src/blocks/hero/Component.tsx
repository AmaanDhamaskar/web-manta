import type { Image, Link } from "@builder/site-model";

import type { BlockComponentProps } from "../../contract/renderable";
import { hasVisibleCharacter } from "../../contract/text-to-fill";
import { linkHref, pictureSource } from "../../render/addresses";
import { editable } from "../../render/editing";
import { SiteImage } from "../../primitives/SiteImage";
import { SiteLink } from "../../primitives/SiteLink";
import type { heroDefinition } from "./definition";
import { heroScrim } from "./scrim";

type HeroProps = BlockComponentProps<typeof heroDefinition.layouts>;

/**
 * The hero. Its heading is at the level the renderer gives (an `<h1>` when the
 * hero leads the page), and names the section. The words come first in the
 * markup, then the picture: on phones the picture follows the words.
 *
 * - `split`: words beside the picture from 48rem; one column when no picture is shown.
 * - `centred`: words in the middle, the picture (optional) below them.
 * - `image-behind`: the picture fills the section behind the words, under a scrim
 *   of the brand's darker colour whose opacity keeps the words readable over any
 *   picture (./scrim.ts). With no picture to show, the section is a solid band of
 *   that colour; in the builder, the picture still to add is a placeholder below
 *   the buttons, never under the words, and so is the note for a file that
 *   fails to load.
 *
 * In an export, a button whose link leads nowhere (its page was removed) is left
 * out; the builder shows it as words, so the owner can fix it. When the hero
 * leads the page its picture loads at once: it is the largest thing the visitor
 * sees first.
 */
export function HeroBlock({ layout, props, sectionId, context, headingLevel }: HeroProps) {
  const builder = context.mode === "builder";
  const lead = headingLevel === 1;
  const Heading = lead ? "h1" : "h2";
  const headingId = `${sectionId}-heading`;
  const leads = (link: Link) => builder || linkHref(link.to, context) !== undefined;
  const picture: Image | undefined = props.picture;
  const hasFile = picture !== undefined && pictureSource(picture, context) !== undefined;
  // What is drawn for the picture: its file, or (builder only) its placeholder.
  const pictureShown = picture !== undefined && (builder || hasFile);

  const actions = [
    { link: props.action, field: "action", second: false },
    ...(props.secondAction
      ? [{ link: props.secondAction, field: "secondAction", second: true }]
      : []),
  ].filter(({ link }) => leads(link));

  const words = (
    <div className="sb-hero__words">
      <Heading id={headingId} className="sb-hero__heading" {...editable(context, ["heading"])}>
        {props.heading}
      </Heading>
      {props.text === undefined || !hasVisibleCharacter(props.text) ? null : (
        <p className="sb-hero__text" {...editable(context, ["text"])}>
          {props.text}
        </p>
      )}
      {actions.length > 0 ? (
        <div className="sb-hero__actions">
          {actions.map(({ link, field, second }) => (
            <SiteLink
              key={field}
              link={link}
              context={context}
              field={[field]}
              className={`sb-button sb-hero__action${second ? " sb-hero__action--second" : ""}`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );

  const classes = ["sb-hero", `sb-hero--${layout}`];

  if (layout === "image-behind") {
    const scrim = heroScrim(context.site.brand);
    classes.push(`sb-hero--scrim-${scrim.color}`);
    if (!hasFile) classes.push("sb-hero--no-picture");
    return (
      <section className={classes.join(" ")} aria-labelledby={headingId}>
        {hasFile ? (
          <>
            <SiteImage
              picture={props.picture}
              context={context}
              field={["picture"]}
              className="sb-hero__backdrop"
              eager={lead}
            />
            <span
              className="sb-hero__scrim"
              style={{ opacity: scrim.opacity }}
              aria-hidden="true"
            />
          </>
        ) : null}
        <div className="sb-hero__inner">
          {words}
          {builder ? (
            <SiteImage
              picture={props.picture}
              context={context}
              field={["picture"]}
              className="sb-hero__picture sb-hero__picture--to-add"
              placeholderRatio={4}
              failedFileNote={hasFile}
            />
          ) : null}
        </div>
      </section>
    );
  }

  if (!pictureShown) classes.push("sb-hero--no-picture");
  return (
    <section className={classes.join(" ")} aria-labelledby={headingId}>
      <div className="sb-hero__inner">
        {words}
        {pictureShown && picture ? (
          <SiteImage
            picture={picture}
            context={context}
            field={["picture"]}
            className="sb-hero__picture"
            placeholderRatio={layout === "centred" ? 2 : 4 / 3}
            eager={lead}
          />
        ) : null}
      </div>
    </section>
  );
}
