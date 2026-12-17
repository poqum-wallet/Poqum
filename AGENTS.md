# Project instructions

- This directory is the standalone Poqum Wallet extension repository. All extension-related source code, tests, assets, documentation, and Git operations must stay inside this `extension/` directory. Do not create or modify extension files, branches, worktrees, or Git metadata in the parent directory or any other checkout.
- After completing each task, suggest a concise Conventional Commit title to the user in the final response.
- Do not create the commit unless the user asks for it.
- Do not improvise product behavior, UI copy, or design details beyond the user's request and supplied design materials. If the requirements are unclear or an implementation would require adding a new idea, ask the user before proceeding with that part.
- For each code task, add or update an automated regression test for the changed behavior when feasible, including UI layout and interaction regressions.
- Run the relevant tests after every task that changes code. Before reporting completion, run the full `npm test` suite; if a test cannot be added or run, explain why and report the validation performed instead.
