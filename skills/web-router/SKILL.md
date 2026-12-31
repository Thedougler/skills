---
name: web-router
description: "Picks the skills for a website or web app: interface design, motion, components, site structure, accessibility, TypeScript, browser tests and deployment."
disable-model-invocation: true
---

# Web router

Read what the project is built with, then pick the closest one to three skills for the current step and open each before you
change anything: `skill://<name>` in omp, `<name>/SKILL.md` in the skills folder elsewhere. omp can be set to ignore a skill
that is installed. If `skill://<name>` fails, read `~/.agents/skills/<name>/SKILL.md`. Come back when the step changes.

## By framework

| The project has | Open |
|---|---|
| `react` or `next` in `package.json` | `vercel-react-best-practices` for components, data fetching and bundle size |
| the same, and a component's props or API to design | `vercel-composition-patterns` |
| the same, and animated route or state changes | `vercel-react-view-transitions` |
| `@heroui/react` | `heroui-react` |
| `react-native` or `expo` | `vercel-react-native-skills` |
| `three` | `threejs-scene-setup`, `threejs-gltf-loading` or `threejs-materials-lighting` |
| Astro, Svelte, a Go server, or an OpenWrt interface (LuCI) | No skill here covers it: use the project's own code and the official documentation of its version |

The React rows are for React projects alone. An Astro site counts as one only for its React components.

## By request

| The request | Open |
|---|---|
| Design, redesign, polish or critique an interface | `impeccable` |
| A visual direction for a new page, where `impeccable` isn't installed | `frontend-design` |
| Motion, transitions, hover and press states, or the feel of one component | `emil-design-eng` |
| Rebuild the look of an existing site | `firecrawl-website-design-clone` |
| Which pages, navigation, URLs and internal links | `site-architecture` |
| Accessibility, or a review against interface guidelines | `web-design-guidelines` |
| Structured data in a page | `schema` |
| Search ranking or indexing | `seo-audit` |
| Words that sell on a page | `copywriting` |

## Code and tests

| The work | Open |
|---|---|
| Any `.ts` or `.tsx` file | `typescript-best-practices` |
| Generic, conditional or mapped types | `typescript-advanced-types` |
| Commands, or the standard package for a job | `typescript-practices` |
| A new package or workspace | `typescript-bootstrap` |
| Dependency and runtime updates | `typescript-update` |
| Browser tests, automated accessibility tests included | `playwright-best-practices` |
| Unit tests with Vitest | `vitest` |
| Faults on a live site: links, forms, console errors | `firecrawl-qa` |

## Hosting

Use the project's own delivery path. Open one of these only for a project that already uses the platform:

- **Vercel:** `deploy-to-vercel` for a deployment, `vercel-cli` for logs, builds and settings, `vercel-optimize` for cost and speed
- **Cloudflare:** `cloudflare`
