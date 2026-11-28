/** @type {import('next').NextConfig} */
const nextConfig = {
  // Lets several dev servers / builds run side by side (e.g. NEXT_DIST_DIR=.next-ux next dev -p 3102)
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Type errors fail the build (AD-12). `npm run typecheck` runs the same check without building.
  typescript: {
    ignoreBuildErrors: false,
  },
  // No ESLint setup in this repo yet; type checking + unit tests are the gate.
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: {
    unoptimized: true,
  },
  experimental: {
    // instrumentation.ts preloads the dictionary when the server boots (off the first request's critical path).
    instrumentationHook: true,
    // The dictionary is read with fs at runtime; make sure serverless/standalone output ships it with every API route.
    outputFileTracingIncludes: {
      '/api/**': ['./data/dictionary/*.txt', './data/dictionary/*.json', './data/dictionary/defs/*.json.gz'],
    },
    // The tracer otherwise pulls in the whole folder, including the 2 MB of build-time source lists.
    outputFileTracingExcludes: {
      '/api/**': ['./data/dictionary/sources/**', './data/dictionary/*.md', './data/dictionary/.gitattributes'],
      '/**': ['./data/dictionary/sources/**'],
    },
  },
}

export default nextConfig
