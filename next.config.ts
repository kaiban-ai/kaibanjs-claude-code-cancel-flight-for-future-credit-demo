import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // kaibanjs uses Node-only APIs (child_process via ExternalCodingAgent).
  // Keep it server-external so the browser bundle never sees those paths.
  // kaiban-board is loaded via dynamic import (ssr:false) from the browser,
  // but its transitive deps (octokit, @langchain/community) import Node.js
  // built-ins at the top level of the kaiban-board bundle. We stub them here.
  serverExternalPackages: ["kaibanjs"],

  turbopack: {
    root: __dirname,
    resolveAlias: {
      // Stub Node.js built-ins for the browser bundle using project-root-relative paths
      fs: { browser: "./src/stubs/empty.js" },
      http: { browser: "./src/stubs/empty.js" },
      https: { browser: "./src/stubs/empty.js" },
      net: { browser: "./src/stubs/empty.js" },
      tls: { browser: "./src/stubs/empty.js" },
      child_process: { browser: "./src/stubs/empty.js" },
      stream: { browser: "./src/stubs/empty.js" },
      os: { browser: "./src/stubs/empty.js" },
      crypto: { browser: "./src/stubs/empty.js" },
      zlib: { browser: "./src/stubs/empty.js" },
      dns: { browser: "./src/stubs/empty.js" },
      querystring: { browser: "./src/stubs/empty.js" },
      "node:buffer": { browser: "./src/stubs/empty.js" },
    },
  },
};

export default nextConfig;
