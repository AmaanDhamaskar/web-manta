# Milestone reports

The orchestrator writes one report per milestone gate here (`M0.md` … `M7.md`, then `final.md`) and posts each on the pull request.

Each report has these parts, in this order:

1. **Verified live?** One line: whether the Anthropic and OpenAI services were exercised in this milestone, or only the mock.
2. **What was built.** In plain language, by task.
3. **Evidence.** Commands run and their results; screenshots for anything with an interface; eval numbers where they apply.
4. **Departures from the plan.** What changed in the tasks or documents, and why.
5. **Decisions I made for you.** Anything a person might have wanted a say in.
6. **Not checked.** Anything that could not be verified, and what it would take.
7. **Risks and what the next milestone should watch.**

Evaluation reports from live runs go in `evals/`.
