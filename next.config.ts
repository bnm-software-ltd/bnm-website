import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Every page is built to static HTML in ./out, so there is no server.
  output: 'export',
  // A static export has no image server. Images are optimised at build time.
  images: { unoptimized: true },
  agentRules: false,
}

export default nextConfig
