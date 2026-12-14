/** @type {import('tailwindcss').Config} */
const config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        navy: {
          950: "#081726",
          900: "#0F2942",
          800: "#173A5E",
          700: "#1E4D7B",
        },
        gold: {
          500: "#C59B27",
          600: "#A8821B",
        },
      },
    },
  },
  plugins: [],
};

export default config;
