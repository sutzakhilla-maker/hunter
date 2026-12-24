import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "HUNTER — Security Agent",
  description: "Private AI security research workspace"
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}