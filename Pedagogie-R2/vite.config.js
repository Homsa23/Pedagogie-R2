import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";

// Le navigateur n'autorise la caméra (scan QR) qu'en HTTPS ou sur localhost :
// le serveur de dev est donc servi en HTTPS (certificat auto-signé) et l'API
// passe par le proxy /api pour rester sur la même origine (pas de contenu mixte).
// Mettre DEV_HTTPS=false pour revenir en HTTP.
const useHttps = process.env.DEV_HTTPS !== "false";
const apiTarget = process.env.API_PROXY_TARGET || "http://localhost:8000";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    ...(useHttps ? [basicSsl({ name: "pui-r2-dev" })] : []),
  ],
  server: {
    host: "0.0.0.0",
    port: 3000,
    strictPort: true,
    proxy: {
      "/api": apiTarget,
      "/mock": apiTarget,
    },
  },
  preview: {
    port: 3000,
    strictPort: true,
  },
});
