import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.orbitalforge.plumblinefield",
  appName: "Plumbline: Origin Point",
  webDir: "dist/mobile",
  android: { allowMixedContent: false },
  server: { androidScheme: "https" },
  plugins: {
    Camera: { presentationStyle: "fullscreen" },
  },
};

export default config;
