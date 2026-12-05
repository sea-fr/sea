# `@sea/types`

TypeScript helper types and ambient `.sea` Single-File Component module declarations for **Sea Framework**.

## Installation

```bash
npm install -D @sea/types
```

## Usage

Add `@sea/types/sea` to your `tsconfig.json` `compilerOptions.types` or reference it in `src/env.d.ts`:

```ts
/// <reference types="@sea/types/sea" />
```

Includes helper contracts (`SeaComponent`, `ComponentProps`, `ComponentSlots`, `defineComponent`, `ActionFn`, `TransitionFn`, `ImageProps`, `PictureProps`, `EventModifiers`) and ambient types for `.sea` imports (`@sea/types/sea`, `@sea/types/sfc`).

## Repository

Part of [Sea Framework](https://github.com/sea-fr/sea) · MIT License.
