# AI Workflow

Start with the project's `context.md` for its stack, commands, business rules and links to project documentation. If it is missing, use the available project docs and ask about decisions that affect the work. Project conventions take precedence unless they weaken security.

## Core rules

- [[01-introduction]] covers goals, naming and priorities.
- [[02-process]] covers planning, approvals and reporting.
- [[03-code-standards]] covers code structure and maintainability.
- [[04-security]] covers data protection and access control.
- Use [[05-review-checklist]] before finishing.

## Required for every UI component task

Every time you build, change, redesign or fix a UI component, even for a small fix, review all five guides before starting and follow every rule that applies to the requested change. This applies even when the prompt says nothing about design or UX.

- [[06-design-rules]]
- [[07-validation-rules]]
- [[08-visual-style-rules]]
- [[09-design-token-guide]]
- [[10-data-presentation]]

## Read when relevant for other tasks

Combine all applicable topics. For example, a stock adjustment form needs both validation and interface guidance.

| Task | Read |
| --- | --- |
| Interface layout, interactions or copy | [[06-design-rules]] |
| Input handling, including API requests | [[07-validation-rules]] |
| Visual styling or themes | [[08-visual-style-rules]] and [[09-design-token-guide]] |
| Tables, charts or dashboard metrics | [[10-data-presentation]] |

See [[README]] for setup and [[AGENTS]] for the project instructions.
