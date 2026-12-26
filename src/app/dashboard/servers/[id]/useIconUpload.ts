"use client";

import { startTransition, useActionState, useEffect, type ChangeEvent } from "react";
import { announceIcon } from "@/components/ServerIcon";
import { ICON_SIZE } from "@/lib/settings";
import { saveIconAction } from "../actions";

/** Turns any picture into the 64×64 PNG Minecraft shows, cropped to a square from the middle. */
async function toIcon(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = ICON_SIZE;
  canvas.getContext("2d")!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, ICON_SIZE, ICON_SIZE);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("no png"))), "image/png"));
}

/** For a file field that sets the server's icon: saves the picked picture and shows it everywhere on the page. */
export function useIconUpload(id: string) {
  const [state, action, pending] = useActionState(saveIconAction.bind(null, id), {});
  useEffect(() => {
    if (state.icon) announceIcon(id, state.icon);
  }, [id, state]);

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const field = e.currentTarget;
    const file = field.files?.[0];
    if (!file) return;
    const data = new FormData();
    try {
      data.set("icon", await toIcon(file));
    } catch {
      data.set("icon", ""); // not a picture: the answer says so
    }
    field.value = ""; // the same file can be picked again
    startTransition(() => action(data));
  };
  return { state, pending, pick };
}
