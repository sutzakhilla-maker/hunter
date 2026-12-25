import type { Metadata } from "next";
import { Chakra_Petch, Share_Tech_Mono } from "next/font/google";
import "./globals.css";
const uiFont = Chakra_Petch({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-ui" });
const codeFont = Share_Tech_Mono({ subsets: ["latin"], weight: "400", variable: "--font-code" });
export const metadata: Metadata = {
  title: "HUNTER — Security Agent",
  description: "Private AI security research workspace"
};
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" className={`${uiFont.variable} ${codeFont.variable}`}><body>{children}</body></html>;
}
