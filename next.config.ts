import type { NextConfig } from "next";

const apiTestId = process.env.API_TEST_ID;
if (apiTestId && !/^[0-9a-f]{32}$/.test(apiTestId)) {
  throw new Error("API_TEST_ID must be a 32-character lowercase hexadecimal identifier.");
}

const nextConfig: NextConfig = {
  /* config options here */
  ...(apiTestId && {
    distDir: `.next/api-tests/${apiTestId}`,
    typescript: { tsconfigPath: "tests/tsconfig.api.json" },
  }),
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
