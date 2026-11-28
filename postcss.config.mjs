/** @type {import('postcss-load-config').Config} */
const config = {
  plugins: {
    tailwindcss: {},
    // Adds vendor prefixes (e.g. -webkit-backdrop-filter, -webkit-user-select) for older Safari. Build time only.
    autoprefixer: {},
  },
}

export default config
