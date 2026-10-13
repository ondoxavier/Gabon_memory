import type { Metadata } from "next";
import { Outfit } from "next/font/google";
import OboneStorySlider from "../../../components/OboneStorySlider";
import "./histoire.css";

const outfit = Outfit({
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "L’histoire d’Obone · Moov Assist — Moov Money",
  description:
    "De Bitam à Cocotier : comment Ayem, l’assistante de Moov Assist, aide Obone à acheter de la data, prendre un taxi sécurisé et joindre sa famille.",
};

/** Récit client Obone — slider au format pitch Kimba Connect 2026. */
export default function HistoirePage() {
  return <OboneStorySlider fontClass={outfit.className} />;
}
