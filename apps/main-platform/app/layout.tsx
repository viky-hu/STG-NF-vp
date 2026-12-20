import "./globals.css";
import "./styles/window-1-login.css";
import "./styles/window-3-main.css";
import "./styles/window-3-evaluation.css";
import "cn-fontsource-ding-talk-jin-bu-ti-regular/font.css";
import "./styles/local.css";
import type { ReactNode } from "react";

export const metadata = {
  title: "STG-NF | 人体姿态异常检测",
  description: "人体姿态异常检测与论文复现"
};

type RootLayoutProps = {
  children: ReactNode;
};

export default function RootLayout({ children }: RootLayoutProps) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}