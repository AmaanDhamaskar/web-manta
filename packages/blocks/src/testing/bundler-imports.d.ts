// What the test bundler (Vite, under Vitest) hands a test for a query import:
// a file's text for `?raw`, its address for `?url`. Only tests use these, to read
// the font packages' own stylesheets and find their files without Node's file
// system; product code never imports a file this way (contract/css.ts says why).

declare module "*.css?raw" {
  const text: string;
  export = text;
}

declare module "*.woff2?url" {
  const address: string;
  export = address;
}
