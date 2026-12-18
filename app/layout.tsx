import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KBSI STUDIO MAX — Unity Asset Bundle & Mod Studio",
  description:
    "Professional web studio for Unity Asset Bundles (.unity3d, .bundle), Serialized Assets (.assets), Textures, Audio, Fonts, Scene Hierarchy, and EMIP Mod Packages.",
};

const themeInit = `try{var t=localStorage.getItem("kbsi-theme");if(t!=="light")document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInit }} />
      </head>
      <body className="min-h-screen antialiased selection:bg-emerald-500/30 selection:text-emerald-200">
        {children}
      </body>
    </html>
  );
}
