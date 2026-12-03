import type { Metadata } from "next";
import Link from "next/link";
import ToolFooter from "@/components/ToolFooter";
import CircleTool from "./CircleTool";

export const metadata: Metadata = {
  title: "Generator koła i kuli Minecraft: schemat blok po bloku",
  description: "Schemat koła, okręgu, kuli i kopuły w Minecraft: blok po bloku, warstwa po warstwie, z liczbą bloków. Średnica do 128.",
  alternates: { canonical: "/narzedzia/generator-kola" },
};

export default function Page() {
  return (
    <main className="legal guide" lang="pl">
      <p className="guide-crumbs muted small">
        <Link href="/narzedzia">Narzędzia</Link> / Koło i kula
      </p>
      <h1>Generator koła i kuli</h1>
      <p className="lead">Wpisz średnicę, a dostaniesz schemat blok po bloku. Przy kuli przesuwaj suwak, żeby zobaczyć kolejne warstwy od dołu.</p>
      <CircleTool />
      
      <ToolFooter current="generator-kola" />
    </main>
  );
}
