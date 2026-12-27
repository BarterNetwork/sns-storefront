"use client";
import { useEffect, useState } from "react";

type Chart = { names: string[]; sizes: string[]; values: string[][] };

export default function SizeChart({ styleId }: { styleId: number | string }) {
  const [chart, setChart] = useState<Chart | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setChart(null);
    fetch(`/api/size-chart?style=${styleId}`)
      .then((r) => r.json())
      .then((d) => d.sizes?.length && setChart(d))
      .catch(() => {});
  }, [styleId]);

  if (!chart) return null;
  const cell: React.CSSProperties = { border: "1px solid #333", padding: "0.3rem 0.5rem", textAlign: "center", whiteSpace: "nowrap" };
  return (
    <div style={{ margin: "0.4rem 0.75rem" }}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        style={{ background: "none", border: 0, padding: 0, color: "#e8c97e", textDecoration: "underline", cursor: "pointer", fontFamily: "inherit", fontSize: "0.85rem" }}>
        {open ? "Hide size chart" : "Size chart"}
      </button>
      {open && (
        <div style={{ overflowX: "auto", marginTop: "0.4rem" }}>
          <table style={{ borderCollapse: "collapse", fontSize: "0.75rem", width: "100%", color: "#ddd" }}>
            <thead>
              <tr><th style={cell}>Size</th>{chart.names.map((n) => <th key={n} style={cell}>{n}</th>)}</tr>
            </thead>
            <tbody>
              {chart.sizes.map((s, i) => (
                <tr key={s}><th style={cell}>{s}</th>{chart.values[i].map((v, j) => <td key={j} style={cell}>{v}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <p style={{ fontSize: "0.7rem", color: "#999", margin: "0.3rem 0 0" }}>Garment measurements in inches, from the manufacturer.</p>
        </div>
      )}
    </div>
  );
}
