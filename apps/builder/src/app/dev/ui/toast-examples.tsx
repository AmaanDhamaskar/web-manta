"use client";

import { Copy, Trash2 } from "lucide-react";

import { Button } from "@/ui/Button";
import { useToast } from "@/ui/use-toast";

import { GalleryExample } from "./gallery-example";

export interface ToastExamplesProps {
  /** Reports what happened, for the gallery's log line. */
  onReport: (what: string) => void;
}

/** The messages section's examples: they need the ToastProvider above them, so they call useToast here. */
export function ToastExamples({ onReport }: ToastExamplesProps) {
  const toast = useToast();
  return (
    <>
      <GalleryExample caption="Says what happened">
        <Button
          icon={Copy}
          onClick={() => {
            onReport("Duplicate page");
            toast.show({ message: "Page duplicated. The copy is called “About us 2”." });
          }}
        >
          Duplicate page
        </Button>
      </GalleryExample>
      <GalleryExample caption="With one thing to do about it">
        <Button
          icon={Trash2}
          onClick={() => {
            onReport("Remove opening hours");
            toast.show({
              message: "Opening hours removed.",
              action: {
                label: "Undo",
                onAction: () => onReport("Undo: the opening hours are back"),
              },
            });
          }}
        >
          Remove opening hours
        </Button>
      </GalleryExample>
    </>
  );
}
