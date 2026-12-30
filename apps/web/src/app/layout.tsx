import type { Metadata } from "next";
import { WorkspaceProvider } from "@/providers/workspace-context";
import { AppShell } from "@/components/shell/app-shell";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: "Doc-OCR Platform",
  description:
    "Customizable Document OCR Platform (Local CPU Single-Queue + Foundry Provider Architecture)",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th">
      <body>
        <WorkspaceProvider>
          <AppShell>{children}</AppShell>
          <Toaster />
        </WorkspaceProvider>
      </body>
    </html>
  );
}
