"use client";

import React, { useMemo, useState } from "react";
import {
  Cloud,
  CloudRain,
  Compass,
  ExternalLink,
  Maximize2,
  Minimize2,
  Radio,
  Thermometer,
  Waves,
  Wind,
  type LucideIcon,
} from "lucide-react";

export type WindyOverlayId =
  | "wind"
  | "rain"
  | "radar"
  | "temp"
  | "clouds"
  | "waves";

interface WindyLayerOption {
  id: WindyOverlayId;
  label: string;
  product: "ecmwf" | "radar" | "ecmwfWaves";
  icon: LucideIcon;
}

export const WINDY_LAYERS: readonly WindyLayerOption[] = [
  { id: "wind", label: "Gió", product: "ecmwf", icon: Wind },
  { id: "rain", label: "Mưa & Sấm", product: "ecmwf", icon: CloudRain },
  { id: "radar", label: "Radar", product: "radar", icon: Radio },
  { id: "temp", label: "Nhiệt độ", product: "ecmwf", icon: Thermometer },
  { id: "clouds", label: "Mây", product: "ecmwf", icon: Cloud },
  { id: "waves", label: "Sóng biển", product: "ecmwfWaves", icon: Waves },
] as const;

const ZOOM_PRESETS = [
  { value: 5, label: "Khu vực" },
  { value: 8, label: "Tỉnh / TP" },
  { value: 11, label: "Chi tiết" },
] as const;

export interface WindyMapCardProps {
  cityName: string;
  lat: number;
  lon: number;
}

export function buildWindyEmbedUrl(params: {
  lat: number;
  lon: number;
  overlay: WindyOverlayId;
  zoom: number;
}): string {
  const safeLat = Math.max(-85, Math.min(85, Number(params.lat) || 0));
  const safeLon = Math.max(-180, Math.min(180, Number(params.lon) || 0));
  const safeZoom = Math.max(3, Math.min(12, Math.round(params.zoom)));
  const layerMeta =
    WINDY_LAYERS.find((l) => l.id === params.overlay) ?? WINDY_LAYERS[0];

  const latStr = safeLat.toFixed(3);
  const lonStr = safeLon.toFixed(3);

  const query = new URLSearchParams({
    type: "map",
    location: "coordinates",
    metricRain: "mm",
    metricTemp: "°C",
    metricWind: "km/h",
    zoom: String(safeZoom),
    overlay: layerMeta.id,
    product: layerMeta.product,
    level: "surface",
    lat: latStr,
    lon: lonStr,
    detailLat: latStr,
    detailLon: lonStr,
    marker: "true",
    message: "true",
    pressure: "true",
    calendar: "now",
  });

  return `https://embed.windy.com/embed.html?${query.toString()}`;
}

export function buildWindyExternalUrl(params: {
  lat: number;
  lon: number;
  overlay: WindyOverlayId;
  zoom: number;
}): string {
  const safeLat = Math.max(-85, Math.min(85, Number(params.lat) || 0));
  const safeLon = Math.max(-180, Math.min(180, Number(params.lon) || 0));
  const safeZoom = Math.max(3, Math.min(12, Math.round(params.zoom)));
  return `https://www.windy.com/?${params.overlay},${safeLat.toFixed(3)},${safeLon.toFixed(3)},${safeZoom}`;
}

export function WindyMapCard({ cityName, lat, lon }: WindyMapCardProps) {
  const [overlay, setOverlay] = useState<WindyOverlayId>("wind");
  const [zoom, setZoom] = useState<number>(8);
  const [expanded, setExpanded] = useState(false);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);

  const embedUrl = useMemo(
    () => buildWindyEmbedUrl({ lat, lon, overlay, zoom }),
    [lat, lon, overlay, zoom]
  );

  const frameLoaded = loadedUrl === embedUrl;

  const externalUrl = useMemo(
    () => buildWindyExternalUrl({ lat, lon, overlay, zoom }),
    [lat, lon, overlay, zoom]
  );

  const activeLayer =
    WINDY_LAYERS.find((l) => l.id === overlay) ?? WINDY_LAYERS[0];

  return (
    <section
      aria-label="Bản đồ thời tiết trực quan Windy"
      className="ui-card overflow-hidden"
    >
      {/* Header & Layer Switcher */}
      <div className="space-y-3 border-b border-[var(--border)] p-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]">
              <Compass className="h-4 w-4" strokeWidth={1.7} />
            </div>
            <div>
              <h2 className="font-editorial text-base font-semibold tracking-tight text-[var(--text)]">
                Bản đồ thời tiết trực quan
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Luồng gió, mưa, radar &amp; nhiệt độ thời gian thực quanh{" "}
                <strong className="font-medium text-[var(--text)]">
                  {cityName}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div
              role="group"
              aria-label="Mức thu phóng bản đồ"
              className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-0.5"
            >
              {ZOOM_PRESETS.map((preset) => {
                const selected = zoom === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setZoom(preset.value)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                      selected
                        ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? "Thu gọn bản đồ" : "Mở rộng bản đồ"}
              title={expanded ? "Thu gọn bản đồ" : "Mở rộng bản đồ"}
              className="ui-btn-outline h-8 w-8 p-0"
            >
              {expanded ? (
                <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
            </button>

            <a
              href={externalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-btn-outline h-8 px-2.5 text-xs"
            >
              <span>Mở Windy</span>
              <ExternalLink className="h-3.5 w-3.5 opacity-70" strokeWidth={1.75} />
            </a>
          </div>
        </div>

        {/* Layer Filter Pills */}
        <div
          role="group"
          aria-label="Chọn lớp bản đồ thời tiết"
          className="flex flex-wrap items-center gap-1.5"
        >
          {WINDY_LAYERS.map((layer) => {
            const Icon = layer.icon;
            const selected = overlay === layer.id;
            return (
              <button
                key={layer.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setOverlay(layer.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  selected
                    ? "border-transparent bg-[var(--accent)] text-[var(--accent-fg)]"
                    : "border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>{layer.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Windy Map Frame */}
      <div
        className={`relative w-full bg-[var(--surface-muted)] transition-[height] duration-200 ${
          expanded ? "h-[560px] sm:h-[640px]" : "h-[380px] sm:h-[460px]"
        }`}
      >
        {!frameLoaded && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[var(--surface-muted)] text-xs text-[var(--text-muted)]">
            Đang tải bản đồ lớp {activeLayer.label.toLowerCase()}...
          </div>
        )}
        <iframe
          key={embedUrl}
          src={embedUrl}
          title={`Bản đồ thời tiết Windy (${activeLayer.label}) — ${cityName}`}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          onLoad={() => setLoadedUrl(embedUrl)}
          className="h-full w-full border-0"
          allowFullScreen
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--surface-muted)]/40 px-4 py-2 text-[11px] text-[var(--text-subtle)] sm:px-5">
        <span>
          Kéo bản đồ để xem vùng lân cận, bấm thanh thời gian bên dưới bản đồ để
          xem dự báo chuyển động gió &amp; mưa theo giờ.
        </span>
        <span className="font-mono">Windy · ECMWF</span>
      </div>
    </section>
  );
}
