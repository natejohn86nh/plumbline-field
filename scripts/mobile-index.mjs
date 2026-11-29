import { copyFileSync, existsSync } from "node:fs";

const from = "dist/mobile/mobile.html";
const to = "dist/mobile/index.html";
if (!existsSync(from)) {
  console.error("Missing dist/mobile/mobile.html. The Capacitor webDir needs index.html.");
  process.exit(1);
}
copyFileSync(from, to);
console.log("Wrote dist/mobile/index.html");
