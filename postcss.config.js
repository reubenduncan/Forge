// NOTE: postcss-loader is only wired into the Forge bundle (webpack/Forge.js).
// Other bundles do not run postcss-loader, so Tailwind stays scoped to Forge.
module.exports = {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
};
