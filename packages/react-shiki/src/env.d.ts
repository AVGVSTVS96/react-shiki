declare module '*.css?inline' {
  const css: string;
  export default css;
}

interface ImportMeta {
  readonly env?: { readonly DEV: boolean };
}
