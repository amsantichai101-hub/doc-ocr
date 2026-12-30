"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="bottom-right"
      richColors
      closeButton
      toastOptions={{
        className: "font-sans text-sm border border-border shadow-md",
      }}
      {...props}
    />
  );
}

export { Toaster };
