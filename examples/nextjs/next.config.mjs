/** @type {import("next").NextConfig} */
const nextConfig = {
  // This app has its own lockfile inside the library repository; trace from here, not from the repository root.
  outputFileTracingRoot: import.meta.dirname,
};

export default nextConfig;
