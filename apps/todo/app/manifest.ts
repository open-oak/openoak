import type { MetadataRoute } from "next";
import { createManifest } from "../../../shared/pwa/metadata";

export default function manifest(): MetadataRoute.Manifest {
  return {
    ...createManifest("todo"),
    share_target: {
      action: "/",
      method: "GET",
      enctype: "application/x-www-form-urlencoded",
      params: { title: "title", text: "text", url: "url" },
    },
    shortcuts: [
      { name: "New task", url: "/?add=" },
      { name: "My Day", url: "/" },
    ],
  };
}
