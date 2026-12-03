// The hero block, ready to render: its definition, component, stylesheet and fixtures.

import { defineBlockComponent } from "../../contract/renderable";
import { HeroBlock } from "./Component";
import { heroDefinition } from "./definition";
import { heroFixtures } from "./fixtures";
import { heroStyles } from "./styles";

export const heroBlock = defineBlockComponent(heroDefinition, HeroBlock, heroStyles, heroFixtures);

export { HeroBlock, heroFixtures, heroStyles };
