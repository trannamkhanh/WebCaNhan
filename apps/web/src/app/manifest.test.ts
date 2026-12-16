import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "./manifest";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = fs.readFileSync(filePath);
  expect(buf.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  expect(buf.subarray(12, 16).toString("ascii")).toBe("IHDR");
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe("PWA manifest", () => {
  it("exposes expected metadata and monochrome app configuration without locking orientation", () => {
    const m = manifest();

    expect(m.name).toBe("nook. — Không gian cá nhân & Luyện TOEIC");
    expect(m.short_name).toBe("nook.");
    expect(m.description).toBe(
      "Ghi chú, lịch trình, tiện ích hàng ngày và lộ trình luyện thi TOEIC cá nhân."
    );
    expect(m.start_url).toBe("/");
    expect(m.display).toBe("standalone");
    expect(m.orientation).toBeUndefined();
    expect(m.lang).toBe("vi");
    expect(m.background_color).toBe("#fafafa");
    expect(m.theme_color).toBe("#18181b");

    expect(m.icons).toEqual([
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
      },
    ]);
  });

  it("references valid PNG icon files with exact expected dimensions", () => {
    const publicDir = path.resolve(__dirname, "../../public");
    const expectedPngs: Array<{ relPath: string; width: number; height: number }> = [
      { relPath: "icons/icon-192.png", width: 192, height: 192 },
      { relPath: "icons/icon-512.png", width: 512, height: 512 },
      { relPath: "icons/icon-maskable-512.png", width: 512, height: 512 },
    ];

    for (const item of expectedPngs) {
      const fullPath = path.join(publicDir, item.relPath);
      expect(fs.existsSync(fullPath)).toBe(true);
      const dims = readPngDimensions(fullPath);
      expect(dims).toEqual({ width: item.width, height: item.height });
    }
  });

  it("ships service worker, offline fallback page, and Digital Asset Links for Android TWA", () => {
    const publicDir = path.resolve(__dirname, "../../public");
    expect(fs.existsSync(path.join(publicDir, "sw.js"))).toBe(true);
    expect(fs.existsSync(path.join(publicDir, "offline.html"))).toBe(true);

    const assetLinksPath = path.join(publicDir, ".well-known/assetlinks.json");
    expect(fs.existsSync(assetLinksPath)).toBe(true);
    const parsed = JSON.parse(fs.readFileSync(assetLinksPath, "utf8")) as Array<{
      relation: string[];
      target: {
        namespace: string;
        package_name: string;
        sha256_cert_fingerprints: string[];
      };
    }>;
    expect(parsed).toHaveLength(1);
    expect(parsed[0].target.namespace).toBe("android_app");
    expect(parsed[0].target.package_name).toBe("app.nookdesk.twa");
    expect(parsed[0].target.sha256_cert_fingerprints[0]).toMatch(
      /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/
    );
  });
});
