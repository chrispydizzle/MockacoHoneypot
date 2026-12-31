import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
    base: "/traffic/",
    plugins: [react()],
    server: {
        host: "127.0.0.1",
        proxy: { "/api": "http://127.0.0.1:15004" }
    },
    build: {
        outDir: "../Mockaco.Analytics/wwwroot/traffic",
        emptyOutDir: true,
        license: { fileName: "licenses.txt" }
    }
});
