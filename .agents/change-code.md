# Add a feature or change a function

1. Take or open the issue, then make a branch from `main` named `<issue number>-<short name>`.
2. Read `.agents/decisions.md`. Open the vendor's own page for each specific before you code it: `.agents/vendor.md` has the
   address for each fact.
3. Write the test first and see it fail.
4. Change the code in `src`. A change of the connector contract is made in https://github.com/BlueRival/gimble first.
5. Update README.md when what the package does or how it is set up changes.
6. Run the commands in AGENTS.md. Coverage stays at 90 percent or more of every kind. Commit the updated
   `.github/metrics.json` when `npm run metrics` was run.
7. Open a pull request. Scope: `revision` until version 0.1.0.
