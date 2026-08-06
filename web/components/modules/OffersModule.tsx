"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronRight, Sparkles } from "lucide-react";
import { api } from "../../lib/api-client";
import SandboxBadge from "../SandboxBadge";
import { EmptyState, ErrorState, LoadingState } from "../StateViews";

type Notify = (message: string) => void;

type Offer = {
  id: string;
  title: string;
  description: string;
  price: string;
  priceAmount: number | null;
  color: string;
  category: string;
  subscribed: boolean;
  recommended: boolean;
};

const CATEGORY_LABELS: Record<string, string> = {
  forfait: "Forfait",
  data: "Internet",
  "moov-money": "Moov Money",
  epargne: "Épargne",
  facture: "Facture",
  assistance: "Assistance",
};

export default function OffersModule({ notify }: { notify: Notify }) {
  const [offers, setOffers] = useState<Offer[]>([]);
  const [segment, setSegment] = useState<string>();
  const [simulated, setSimulated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState<string>();

  const load = useCallback(async () => {
    const result = await api.get<{ items: Offer[]; segment?: string; simulated?: boolean }>("/api/offers");
    if (result.ok) {
      setOffers(result.data.items ?? []);
      setSegment(result.data.segment);
      setSimulated(Boolean(result.data.simulated));
      setError(undefined);
    } else {
      setError(result.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const subscribe = async (offer: Offer) => {
    setPending(offer.id);
    const result = await api.post("/api/offers", { offerId: offer.id });
    setPending(undefined);
    if (!result.ok) return notify(result.error);
    notify(`${offer.title} activée.`);
    void load();
  };

  if (loading) return <LoadingState label="Chargement de vos offres…" />;
  if (error) return <ErrorState message={error} onRetry={load} />;

  return (
    <div className="workflow">
      {simulated && <SandboxBadge detail="catalogue Moov Africa simulé, personnalisé selon votre segment client." />}
      <div className="page-heading">
        <div>
          <p className="eyebrow">OFFRES PERSONNALISÉES</p>
          <h2>Des avantages adaptés à vos usages.</h2>
          <p>{segment ? `Sélection établie pour le segment « ${segment} ».` : "Chaque recommandation peut être expliquée."}</p>
        </div>
      </div>

      {offers.length === 0 ? (
        <EmptyState title="Aucune offre disponible" detail="Revenez plus tard, le catalogue est mis à jour chaque semaine." />
      ) : (
        <div className="offer-grid">
          {offers.map((offer) => (
            <section className={`glass offer ${offer.color}`} key={offer.id}>
              <span>
                {CATEGORY_LABELS[offer.category] ?? offer.category}
                {offer.recommended && (
                  <b className="offer-flag">
                    <Sparkles size={12} /> Recommandée
                  </b>
                )}
              </span>
              <h3>{offer.title}</h3>
              <p>{offer.description}</p>
              <strong className="offer-price">{offer.price}</strong>
              {offer.subscribed ? (
                <button type="button" disabled className="subscribed">
                  <Check size={15} /> Déjà active
                </button>
              ) : (
                <button type="button" disabled={pending === offer.id} onClick={() => subscribe(offer)}>
                  {pending === offer.id ? "Activation…" : "Activer"} <ChevronRight />
                </button>
              )}
              <button
                className="why"
                type="button"
                onClick={() =>
                  notify(
                    offer.recommended
                      ? "Cette offre est proposée en réponse à l’état actuel de votre compte, sans décision automatisée opposable."
                      : "Cette offre correspond à votre segment client et à vos usages Moov Money.",
                  )
                }
              >
                Pourquoi cette recommandation ?
              </button>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
