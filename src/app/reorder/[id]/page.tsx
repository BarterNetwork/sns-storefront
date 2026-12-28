"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

// Opens a saved design in the designer. Used by "Reorder" and by group order links.
export default function ReorderPage() {
  const { id } = useParams<{ id: string }>();
  const [error, setError] = useState("");

  useEffect(() => {
    const group = new URLSearchParams(window.location.search).has("group");
    fetch(`/api/designs?id=${id}`)
      .then((r) => r.json())
      .then((d) => {
        if (d.error) return setError(d.error);
        window.location.replace(`/design/${d.styleId}?reorder=${id}${group ? "&group=1" : ""}`);
      })
      .catch(() => setError("Could not open that design."));
  }, [id]);

  return <p style={{ padding: "3rem 1rem", textAlign: "center" }}>{error || "Opening your design…"}</p>;
}
