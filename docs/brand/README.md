# Sumback

Sumback is the name of the app: the wallet a person opens, at <https://stellar-agent-wallet.fly.dev/>. The project under it is still stellar-agent-auth: the contracts, the SDK and the services. The repository, the packages, the npm tool `stellar-agent-wallet` and the site's address keep their names.

Written out, the name is "Sumback". In the logo it is set in capitals, in two colours: SUM in ink and BACK in the emblem's green.

| File | Use |
| --- | --- |
| [`sumback-logo.svg`](sumback-logo.svg) | The emblem and the name on one line, for light backgrounds |
| [`sumback-logo-dark.svg`](sumback-logo-dark.svg) | The same for dark backgrounds |
| [`sumback-logo-stacked.svg`](sumback-logo-stacked.svg) | The emblem over the name, where there is more height than width |
| [`sumback-mark.svg`](sumback-mark.svg) | The emblem alone |
| [`sumback-icon.svg`](sumback-icon.svg) | The emblem in a rounded square, for an app icon |

The site draws the same shapes itself, in its header (`apps/demo/index.html`) and as its tab icon (`apps/demo/public/favicon.svg`), so that they follow its light and dark colours.

| Colour | Value |
| --- | --- |
| Green | `#0B5D4B`; `#4BC79C` on dark |
| Ink | `#17181A`; `#ECEDE9` on dark |

| Typeface | Used for |
| --- | --- |
| Unbounded | The name in the logo, and nowhere else |
| Space Grotesk | Headings, the balance |
| Inter | Everything that is read |
| JetBrains Mono | What is copied: addresses, hashes, commands |

All four are under the SIL Open Font License. The site ships the last three itself, from the `@fontsource-variable` packages, because its content policy allows fonts from its own origin only.

The emblem is the designer's shape, from a logo first made for another name. The name is set in Unbounded Bold capitals and converted to outlines, so the files need no font installed.
