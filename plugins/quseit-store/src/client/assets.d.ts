/**
 * Package images under `src/client/assets/`: the client build preset emits
 * each one with a content-revisioned URL, so the import resolves to that URL.
 * The workspace client packages take these declarations from
 * `scripts/types/client-assets`; this package compiles standalone.
 */
declare module '*.png' {
  const url: string
  export default url
}
