import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "FirstStep — Your career starts with a better resume", description: "Understand how your resume performs against real job descriptions. Find missing skills and apply with confidence." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
