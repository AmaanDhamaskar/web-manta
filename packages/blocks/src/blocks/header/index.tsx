// The header block, ready to render: its definition, component, stylesheet and fixtures.

import { defineBlockComponent } from "../../contract/renderable";
import { HeaderBlock } from "./Component";
import { headerDefinition } from "./definition";
import { headerFixtures } from "./fixtures";
import { headerStyles } from "./styles";

export const headerBlock = defineBlockComponent(
  headerDefinition,
  HeaderBlock,
  headerStyles,
  headerFixtures,
);

export { HeaderBlock, headerFixtures, headerStyles };
