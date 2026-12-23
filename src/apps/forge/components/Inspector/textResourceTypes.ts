const textLanguages: Record<string, string> = {
  nss: "nwscript", ncs: "plaintext", txi: "txi", lyt: "lyt", vis: "plaintext",
  txt: "plaintext", md: "markdown", markdown: "markdown", rst: "plaintext",
  ink: "plaintext", csv: "plaintext", tsv: "plaintext", json: "json", jsonc: "json",
  yaml: "yaml", yml: "yaml", toml: "ini", ini: "ini", cfg: "ini", conf: "ini",
  log: "plaintext", xml: "xml", html: "html", htm: "html", css: "css",
  js: "javascript", mjs: "javascript", cjs: "javascript", ts: "typescript",
  py: "python", sh: "shell", bash: "shell", sql: "sql", bat: "bat", ps1: "powershell",
  lua: "lua", c: "cpp", h: "cpp", cpp: "cpp", hpp: "cpp", glsl: "plaintext",
  vert: "plaintext", frag: "plaintext", ascii: "plaintext", set: "plaintext",
  mtr: "plaintext", mat: "plaintext", hlsl: "plaintext", wgsl: "plaintext",
  svg: "xml", xaml: "xml", properties: "ini", jsonl: "plaintext", ndjson: "plaintext",
  tex: "plaintext", diff: "plaintext", patch: "plaintext", mak: "plaintext",
  java: "plaintext", kt: "plaintext", go: "plaintext", rs: "plaintext",
  rb: "plaintext", pl: "plaintext", php: "plaintext", cs: "plaintext", r: "plaintext",
  cxx: "cpp",
};

export function textResourceLanguage(extension: string, name = "") {
  const ext = extension.toLowerCase();
  return (Object.hasOwn(textLanguages, ext) ? textLanguages[ext] : undefined) ?? (/^(readme|license|copying|changelog|authors|makefile|dockerfile|\.gitignore|\.gitattributes|\.editorconfig|\.env|\.npmrc)$/i.test(name) ? "plaintext" : undefined);
}

export function isTextResource(extension: string, name = "") {
  return !!textResourceLanguage(extension, name);
}
