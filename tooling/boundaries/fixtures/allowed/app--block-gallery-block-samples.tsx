// lint-as: apps/builder/src/app/dev/blocks/sample/page.tsx
// expect: none
import { siteCatalogue } from "@builder/blocks/components";
import { brandVariables } from "@builder/blocks/definitions";
import { findSample, sampleBrands } from "@builder/blocks/samples";
import "next/navigation";
import "react";
import "@/ui/Select";

export const used = [siteCatalogue, brandVariables, findSample, sampleBrands];
