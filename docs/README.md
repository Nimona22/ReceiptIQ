# Documentation

[Back to ReceiptIQ](../README.md)

## Start here

| Guide                                | Contents                                                                     |
| ------------------------------------ | ---------------------------------------------------------------------------- |
| [Setup](SETUP.md)                    | Browser demo, environment variables, Supabase migrations, and authentication |
| [Contributing](../CONTRIBUTING.md)   | Development workflow, product rules, and checks                              |
| [Repository contents](REPOSITORY.md) | Public source files, local artifacts, and publishing hygiene                 |
| [Security reporting](../SECURITY.md) | How to report a sensitive finding                                            |

## Product and engineering

| Document                               | Contents                                                           |
| -------------------------------------- | ------------------------------------------------------------------ |
| [Product requirements](PRODUCT.md)     | Users, scope, outcomes, and payment status vocabulary              |
| [Architecture](ARCHITECTURE.md)        | Components, trust boundaries, and deployment shape                 |
| [Data model](DATA_MODEL.md)            | Entities, relationships, and tenant constraints                    |
| [API contract](API_CONTRACT.md)        | Routes, validation, status semantics, and sandbox behavior         |
| [Security baseline](SECURITY.md)       | Privacy controls, database privileges, and integration limitations |
| [Architecture decisions](DECISIONS.md) | Engineering decisions and their rationale                          |
| [Design system](DESIGN_SYSTEM.md)      | Visual foundations, components, and accessibility                  |
| [Continuous integration](CI.md)        | Required checks, coverage, and disposable database validation      |

## Demo and planning

- [Browser demo mode](DEMO_MODE.md): behavior, storage, and limitations.
- [Demo script](DEMO_SCRIPT.md): a presentation walkthrough using fictional data.
- [Implementation plan](IMPLEMENTATION_PLAN.md): milestones and outstanding work.
- [Open questions](OPEN_QUESTIONS.md): decisions and integration requirements still to resolve.

Read [AGENTS.md](../AGENTS.md) before implementing changes. SQL migration files and
application code should be reviewed alongside these documents.
