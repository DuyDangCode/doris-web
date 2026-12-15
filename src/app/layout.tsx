import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DORIS · Trạm Đèn Cảnh Báo Ngập & Chiếu Sáng Dự Phòng",
  description:
    "Web Demo & API hợp nhất cho hệ thống DORIS Station, Sensor và Lamp với môi trường 3D tương tác.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi">
      <body className="bg-white text-slate-900 antialiased selection:bg-sky-200/70">
        {children}
      </body>
    </html>
  );
}
