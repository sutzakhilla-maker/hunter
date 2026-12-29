import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  // OCR and PDF reading load their own files from disk, so they must not be bundled,
  // and those files must be shipped with the upload function.
  serverExternalPackages: ["tesseract.js", "pdf-parse"],
  outputFileTracingIncludes: {
    "/api/files": [
      "./node_modules/{tesseract.js,tesseract.js-core,wasm-feature-detect,bmp-js,is-url,node-fetch,whatwg-url,tr46,webidl-conversions,zlibjs,regenerator-runtime,idb-keyval,pdf-parse,debug,ms,node-ensure}/**/*"
    ]
  }
};
export default nextConfig;
