import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "nook. — Không gian cá nhân & Luyện TOEIC",
    short_name: "nook.",
    description:
      "Ghi chú, lịch trình, tiện ích hàng ngày và lộ trình luyện thi TOEIC cá nhân.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "vi",
    background_color: "#fafafa",
    theme_color: "#18181b",
    categories: ["productivity", "education"],
    shortcuts: [
      {
        name: "Hôm nay",
        short_name: "Hôm nay",
        description: "Mở tổng quan công việc, đồ án và TOEIC hôm nay",
        url: "/?view=work-today",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Ghi chú & Lịch",
        short_name: "Ghi chú",
        description: "Tạo ghi chú tự nhận lịch và checklist hàng ngày",
        url: "/?view=work-notes",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Ngữ pháp & Đọc hiểu TOEIC",
        short_name: "TOEIC Đọc",
        description: "Luyện công thức Part 5–6 và đọc hiểu đa đoạn Part 7",
        url: "/?view=toeic-reading",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
      {
        name: "Từ vựng TOEIC",
        short_name: "Từ vựng",
        description: "Ôn 300 từ vựng TOEIC theo thẻ SRS",
        url: "/?view=toeic-vocab",
        icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
      },
    ],
    icons: [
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
    ],
  };
}
