"use client";

import {
  ArrowDownToLine,
  Banknote,
  KeyRound,
  Receipt,
  Send,
  ShieldAlert,
  Smartphone,
  TriangleAlert,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { TileIcon, TileView } from "../../lib/assist-tiles";

const ICONS: Record<TileIcon, LucideIcon> = {
  wallet: Wallet,
  send: Send,
  "cash-out": Banknote,
  deposit: ArrowDownToLine,
  bill: Receipt,
  pin: KeyRound,
  "phone-lost": Smartphone,
  fraud: ShieldAlert,
  failed: TriangleAlert,
};

type Props = {
  tiles: readonly TileView[];
  disabled?: boolean;
  onPick: (tile: TileView) => void;
};

/**
 * Grille de grandes tuiles pictogrammes : elles fonctionnent sans micro et
 * sans savoir lire (l'image suffit), et chacune envoie une question déjà
 * reconnue par l'assistante. Icône d'au moins 48 px, libellé d'au moins 18 px,
 * cible tactile d'au moins 72 px.
 */
export default function SimpleTiles({ tiles, disabled = false, onPick }: Props) {
  return (
    <ul className="assist-tiles" aria-label="Questions fréquentes">
      {tiles.map((tile, index) => {
        const Icon = ICONS[tile.icon];
        return (
          <li key={tile.id} style={{ ["--i" as string]: index }}>
            <button type="button" className="assist-tile" disabled={disabled} onClick={() => onPick(tile)}>
              <span className="assist-tile-icon" aria-hidden>
                <Icon size={52} strokeWidth={1.9} />
              </span>
              <span className="assist-tile-label">{tile.label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
