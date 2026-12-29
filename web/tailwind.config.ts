import type { Config } from "tailwindcss";

// Colours, type sizes and fonts are plain custom properties in globals.css.
const config: Config = {
  darkMode: "class",
  content: ["./src/components/**/*.{ts,tsx}", "./src/app/**/*.{ts,tsx}"],
  plugins: [],
};

export default config;
