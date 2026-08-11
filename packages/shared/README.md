# @slate/shared

Shared TypeScript types and Zod schemas used by both `apps/web` and `apps/server`.

## Usage

This package is compiled using `tsc`. It outputs to the `dist` folder.
In other packages within the monorepo, you can import it either by adding it as a workspace dependency and referencing the compiled output.

### Building

To build the types, run:

```bash
npm run build
```

This will run `tsc` and generate the `dist` folder with the compiled `.js` and `.d.ts` files, making them available for consumer packages.
