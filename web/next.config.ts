import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  // OCR starts its own worker thread from files on disk, so it must not be bundled,
  // and the files it loads at runtime must be shipped with the upload function.
  serverExternalPackages: ["tesseract.js"],
  outputFileTracingIncludes: {
    "/api/files": [
      "./node_modules/{tesseract.js,tesseract.js-core,wasm-feature-detect,bmp-js,is-url,node-fetch,whatwg-url,tr46,webidl-conversions,zlibjs,regenerator-runtime,idb-keyval}/**/*"
    ]
  }
};
export default nextConfig;
