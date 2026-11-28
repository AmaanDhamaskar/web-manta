// The harness evaluation runner: `npm run eval -- --provider <name>`.
// A stub until milestone M3 brings the first suites. It accepts the same
// arguments the real runner will, reports that there is nothing to run yet,
// and succeeds.

import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: { provider: { type: "string", default: "mock" } },
  strict: false,
});

const provider = typeof values.provider === "string" ? values.provider : "mock";

console.log(`Evaluation suites (provider: ${provider}): no suites yet.`);
