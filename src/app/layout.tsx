import type { Metadata } from "next";
import { Nav } from "@/components/Nav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Product Experiment Analyzer",
  description: "Evaluate products sold through direct customer contact.",
};

// Layout stays a server component. The role-aware nav is a child client
// component so the rest of the app doesn't pull a client boundary.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="topnav">
          <div className="brand">Product Experiment Analyzer</div>
          <Nav />
        </header>
        <main className="main">{children}</main>
      </body>
    </html>
  );
}
