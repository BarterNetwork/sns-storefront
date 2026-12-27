"use client";
import { useEffect, useState } from "react";
import DesignMockup from "@/components/DesignMockup";

// Ready-made design collections, shown on the home page
export default function FeaturedDesigns() {
  const [designs, setDesigns] = useState<any[]>([]);

  useEffect(() => {
    fetch("/api/collections")
      .then((r) => r.json())
      .then((j) => setDesigns((j.data || []).filter((c: any) => c.products?.length)))
      .catch(() => {});
  }, []);

  if (!designs.length) return null;

  return (
    <section style={{ padding: "1rem 2rem 0" }}>
      <h2 style={{ fontSize: "1rem", margin: "0 0 0.75rem", color: "#e8c97e" }}>Shop Designs</h2>
      <div style={{ display: "flex", gap: "1rem", overflowX: "auto", paddingBottom: "0.5rem" }}>
        {designs.map((c) => {
          const first = c.products[0];
          const garment = first.print_location === "Back" ? first.card?.backImage || first.card?.frontImage : first.card?.frontImage;
          return (
            <a key={c.id} href={`/collections/${c.slug}`} style={{ flex: "0 0 200px", textDecoration: "none", color: "#f0ede8" }}>
              <div style={{ background: "#fff", borderRadius: 8, overflow: "hidden", aspectRatio: "1" }}>
                {c.photo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.photo_url} alt={c.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                ) : (
                  <DesignMockup garmentImage={garment ?? null} designUrl={c.design_url} placement={first.placement} alt={c.name} />
                )}
              </div>
              <p style={{ margin: "0.4rem 0 0", fontSize: "0.85rem" }}>{c.name}</p>
            </a>
          );
        })}
      </div>
    </section>
  );
}
