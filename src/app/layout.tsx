import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "अखिल वैश्य सोनार संघ पुणे | देणगी पोर्टल",
  description: "अखिल वैश्य सोनार संघ पुणे देणगी संकलन व्यवस्थापन पोर्टल",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="mr">
      <body>{children}</body>
    </html>
  );
}
