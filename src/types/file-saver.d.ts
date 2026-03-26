declare module 'file-saver' {
  // Minimal typing shim: in runtime we only need `saveAs`.
  export function saveAs(blob: Blob | Buffer | any, filename?: string): void
}

