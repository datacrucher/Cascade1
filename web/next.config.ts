import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  // shared/ ships TypeScript source: let Next compile it.
  transpilePackages: ["@cascade/shared"],
  devIndicators: false,
  // Routes from before the UI restructure keep working (runbook links, bookmarks).
  async redirects() {
    return [
      { source: "/builder", destination: "/commitments/new", permanent: false },
      { source: "/contributor", destination: "/bounties", permanent: false },
      { source: "/demo", destination: "/sandbox", permanent: false },
    ];
  },
  webpack: (config) => {
    // Optional deps pulled in by WalletConnect / MetaMask SDK that we never use in the browser.
    config.externals.push("pino-pretty", "lokijs", "encoding");
    config.resolve.fallback = { ...config.resolve.fallback, "@react-native-async-storage/async-storage": false };
    // @coinbase/cdp-sdk (pulled in by the Base Account connector in wagmi/RainbowKit barrels) imports
    // its OPTIONAL x402 payment peers. We never call that code, so resolve them to empty modules.
    config.resolve.alias = {
      ...config.resolve.alias,
      "@x402/core": false,
      "@x402/evm": false,
      "@x402/svm": false,
      "@x402/extensions": false,
    };
    return config;
  },
};

export default nextConfig;
