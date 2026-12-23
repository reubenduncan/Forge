// Electron opens the Forge HTML directly from disk, including when webpack's
// development build has been written to dist. Resolve lazy editor chunks and
// workers relative to that document while preserving the web server's path.
declare let __webpack_public_path__: string;

if (window.location.protocol === "file:") {
  __webpack_public_path__ = new URL(".", window.location.href).href;
}

export {};
