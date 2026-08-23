import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Local Job CRM",
  description: "Local single-user Job CRM with deterministic scoring and resume PDF generation.",
  icons: {
    icon: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
