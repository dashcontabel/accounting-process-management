import type { Metadata } from "next";
import "./original.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Barros e Sá — Gestão de Processos Contábeis e Fiscais",
  description:
    "Sistema integrado de controle operacional e conformidade fiscal.",
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  // Extensões podem adicionar atributos ao html antes da hidratação.
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
