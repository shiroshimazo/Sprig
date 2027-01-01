Before saying a task is done, check your own work against this list. Check each applicable item only when it passes. Fix or report failures and anything you could not verify.

## Scope

- [ ] Does it do what I asked, and nothing extra?
- [ ] Did I only touch the files needed?
- [ ] Did I get approval for each new dependency?

## Readability and clarity

- [ ] Are names clear and descriptive?
- [ ] Is each function short and focused on one job?
- [ ] Could a new reader follow it without help?

## Maintainability

- [ ] Did I avoid duplicating shared logic?
- [ ] Are constants and config in one place, with no magic values?
- [ ] Does it match the project's structure and style?
- [ ] Did I use existing components where they fit?

## No unnecessary code

- [ ] Did I avoid unused imports, variables, functions and files?
- [ ] Is the change free of leftover debug output and commented-out code?

## Correctness

- [ ] Are errors and edge cases handled (empty, missing, invalid)?
- [ ] Did I verify the requested behavior?
- [ ] For each UI component I built, changed, redesigned or fixed, did I verify the change against all applicable rules in the five guides listed in [[00-README#Required for every UI component task]]?

## Security

- [ ] Is all external input validated on the server?
- [ ] Are queries parameterized?
- [ ] Is authentication AND authorization checked on protected actions?
- [ ] Are secrets and sensitive data protected from disclosure in code, responses and logs?
- [ ] Do error messages avoid leaking internal details?

## Report

- [ ] Is the report short and direct, with no long explanations?
- [ ] Are risks and assumptions included, but only if there are any?
- [ ] Did I suggest a one-line commit message (without running git)?
- [ ] Did I verify that Git ignores every new SQL migration and report any tracked migrations as described in `02-process.md`?
- [ ] Are database files, dumps, backups and real data excluded from version control?
