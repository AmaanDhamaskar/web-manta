import type { Link } from "@builder/site-model";

import type { BlockComponentProps } from "../../contract/renderable";
import { linkHref, pictureSource } from "../../render/addresses";
import { editable } from "../../render/editing";
import { SiteImage } from "../../primitives/SiteImage";
import { SiteLink } from "../../primitives/SiteLink";
import type { headerDefinition } from "./definition";
import { menuFitsFrom } from "./menu-fit";

type HeaderProps = BlockComponentProps<typeof headerDefinition.layouts>;

/**
 * The header. The menu is one list: on a screen wide enough for it (see
 * ./menu-fit.ts) it sits in the bar; otherwise it folds into a `<details>`
 * disclosure, which opens and closes with no script, by mouse, touch and
 * keyboard, and which screen readers announce as expanded or collapsed. Its
 * summary names the menu (`aria-labelledby`), in the owner's own word for it.
 */
export function HeaderBlock({ layout, props, sectionId, context }: HeaderProps) {
  const home = context.site.pages.find((page) => page.slug === "");
  const homeHref = home ? linkHref({ kind: "page", pageId: home.id }, context) : undefined;
  const builder = context.mode === "builder";
  // The logo stands in for the name when its file can be shown, or always in the
  // builder (as a placeholder the owner sees). In an export a logo with no file
  // leaves the name in words.
  const logoFile = props.logo === undefined ? undefined : pictureSource(props.logo, context);
  const showLogo = props.logo !== undefined && (builder || logoFile !== undefined);
  const menuId = `${sectionId}-menu`;
  // In an export, a link that leads nowhere (its page was removed) is left out
  // rather than shown as words that look clickable; the builder shows it, so the
  // owner can fix it.
  const leads = (link: Link) => builder || linkHref(link.to, context) !== undefined;
  const menu = props.menu.flatMap((link, index) => (leads(link) ? [{ link, index }] : []));
  const action = props.action && leads(props.action) ? props.action : undefined;
  // The width from which the menu sits in the bar; narrower, it folds behind its
  // button. Estimated from the words and the site's brand, so the server and the
  // browser agree. The logo is 2.75rem high, at most 12rem wide (the placeholder
  // 9rem).
  const fitsFrom = menuFitsFrom(
    {
      layout,
      name: props.name,
      ...(showLogo
        ? { logoWidth: logoFile ? Math.min(12, (2.75 * logoFile.width) / logoFile.height) : 9 }
        : {}),
      links: menu.map(({ link }) => link.label),
      ...(action ? { action: action.label } : {}),
    },
    context.site.brand,
  );
  const classes = ["sb-header", `sb-header--${layout}`];
  if (fitsFrom) classes.push(`sb-header--inline-${fitsFrom}`);

  const brand = (
    <>
      {showLogo && props.logo ? (
        <SiteImage
          picture={props.logo}
          context={context}
          field={["logo"]}
          className="sb-header__logo"
          decorative
          placeholderRatio={3}
          eager
        />
      ) : null}
      <span
        className={showLogo ? "sb-visually-hidden" : "sb-header__name"}
        {...editable(context, ["name"])}
      >
        {props.name}
      </span>
    </>
  );

  return (
    <header className={classes.join(" ")}>
      <div className="sb-header__inner">
        {homeHref === undefined ? (
          <span className="sb-header__home">{brand}</span>
        ) : (
          <a className="sb-header__home" href={homeHref}>
            {brand}
          </a>
        )}
        {menu.length > 0 ? (
          <nav className="sb-header__nav" aria-labelledby={`${menuId}-button`}>
            <details className="sb-header__disclosure">
              <summary
                className="sb-header__toggle"
                id={`${menuId}-button`}
                {...editable(context, ["menuButton"])}
              >
                {props.menuButton}
              </summary>
              <ul className="sb-header__menu" id={menuId}>
                {menu.map(({ link, index }) => (
                  <li className="sb-header__item" key={index}>
                    <SiteLink
                      link={link}
                      context={context}
                      field={["menu", index]}
                      className="sb-header__link"
                    />
                  </li>
                ))}
              </ul>
            </details>
          </nav>
        ) : null}
        {action ? (
          <SiteLink
            link={action}
            context={context}
            field={["action"]}
            className="sb-button sb-header__action"
          />
        ) : null}
      </div>
    </header>
  );
}
