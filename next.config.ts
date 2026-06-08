import type { NextConfig } from 'next';

// Mini-MAIC keeps the Next config empty on purpose — there is nothing exotic to
// configure. The real OpenMAIC `next.config.ts` declares `transpilePackages` for
// its vendored workspace packages (mathml2omml / pptxgenjs); we have none.
const nextConfig: NextConfig = {};

export default nextConfig;
