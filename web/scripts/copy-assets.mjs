// Vercel builds with web/ as the root, so only web/public is served.
// The UI assets live in ../public; copy them in before dev and build.
import { cpSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const from = fileURLToPath(new URL("../../public/hunter-ui-assets", import.meta.url));
const to = fileURLToPath(new URL("../public/hunter-ui-assets", import.meta.url));
if (!existsSync(from)) {
  console.error("Missing " + from + ". In Vercel, enable 'Include source files outside of the Root Directory'.");
  process.exit(1);
}
cpSync(from, to, { recursive: true });
// Next.js serves app/icon.jpg as the browser tab icon.
cpSync(from + "/images/06-hunter-agent.jpg", fileURLToPath(new URL("../app/icon.jpg", import.meta.url)));
console.log("Copied Hunter UI assets into web/public.");
