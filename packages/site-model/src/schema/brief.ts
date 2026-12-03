// What the owner told us about their business. Kept with the site so later AI
// runs stay grounded in the owner's own words.

import * as z from "zod";

import { choice, field } from "./labels";
import { limits } from "./limits";

const briefText = (label: string, help: string) =>
  field(z.string().min(1).max(limits.briefField), { label, help }).exactOptional();

export const briefSchema = z.strictObject({
  description: field(z.string().min(1).max(limits.briefDescription), {
    label: "About your business",
    help: "Describe your business in your own words: what you do, where, and for whom.",
    multiline: true,
  }),
  businessType: briefText("Kind of business", "Such as “bakery”, “hair salon” or “plumber”."),
  location: briefText("Where you are", "Your town or area, such as “Headingley, Leeds”."),
  goals: field(z.array(z.string().min(1).max(limits.briefGoal)).max(limits.briefGoals), {
    label: "What the site should do",
    help: "What you want visitors to do, such as call you, book or order.",
  }),
  audience: briefText("Who it is for", "The people you most want to reach."),
  tone: briefText("How it should sound", "Such as “friendly and relaxed” or “calm and expert”."),
  pack: choice(
    { restaurant: "Restaurant or café", salon: "Salon", "home-services": "Home services" },
    { label: "Starting point", help: "A set of ideas for your kind of business." },
  ).exactOptional(),
});

export type Brief = z.infer<typeof briefSchema>;
