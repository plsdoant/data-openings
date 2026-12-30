import type { Metadata, Viewport } from "next";
import { Alegreya_Sans, Literata } from "next/font/google";
import { SiteAnalytics } from "@/components/SiteAnalytics";
import "./globals.css";
import "./simple.css";

const alegreyaSans = Alegreya_Sans({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-alegreya-sans",
  display: "swap",
});

// Only fetched where Iowan Old Style isn't installed.
const literata = Literata({
  subsets: ["latin"],
  weight: ["400"],
  variable: "--font-literata",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "Data Openings",
  description: "Data internships to sort, and the applications sent so far.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

/* Before anything is drawn, so neither the theme nor the look flashes. */
const initScript = `
  try {
    var t = localStorage.getItem('do_theme');
    var sysDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (t === 'dark' || (!t && sysDark)) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {}
  try {
    if (localStorage.getItem('do_look') === 'simple') document.documentElement.dataset.look = 'simple';
  } catch (e) {}
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${alegreyaSans.variable} ${literata.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: initScript }} />
      </head>
      <body>
        {children}
        <SiteAnalytics />
      </body>
    </html>
  );
}
