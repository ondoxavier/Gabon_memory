"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, ChevronRight, Clock3, FileText, ScanLine, Upload, UserCheck, XCircle } from "lucide-react";
import { api, formatDateTime } from "../../lib/api-client";
import { DOCUMENT_TYPES, DOCUMENT_TYPE_LABELS, kycActionLabel } from "../../lib/schemas/identity";
import SandboxBadge from "../SandboxBadge";
import { ErrorState, LoadingState } from "../StateViews";

type Notify = (message: string) => void;

type KycEvent = { status: string; note: string | null; createdAt: string };
type KycApplication = {
  reference: string;
  status: string;
  documentType: string;
  confidence: number | null;
  reviewNote: string | null;
  createdAt: string;
  documents: { kind: string; fileName: string }[];
  events: KycEvent[];
  simulated: boolean;
};

type OcrResult = { text: string; confidence: number; sha256: string; fields: Record<string, string>; uploadId?: string; fileName: string; mimeType: string };

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  OCR_COMPLETE: "Pièce analysée",
  PENDING_REVIEW: "En cours de vérification",
  APPROVED: "Identité vérifiée",
  REJECTED: "Dossier refusé",
  ACTION_REQUIRED: "Complément demandé",
};

const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
  <label className="field">
    <span>{label}</span>
    {children}
    {hint && <small>{hint}</small>}
  </label>
);

const Steps = ({ current, labels }: { current: number; labels: string[] }) => (
  <div className="stepper">
    {labels.map((label, index) => (
      <div className={index <= current ? "done" : ""} key={label}>
        <i>{index < current ? <Check size={14} /> : index + 1}</i>
        <span>{label}</span>
      </div>
    ))}
  </div>
);

export default function IdentityModule({ notify }: { notify: Notify }) {
  const [application, setApplication] = useState<KycApplication | null>(null);
  const [loading, setLoading] = useState(true);
  const [restart, setRestart] = useState(false);

  const [step, setStep] = useState(0);
  const [documentType, setDocumentType] = useState<(typeof DOCUMENT_TYPES)[number]>("CNI");
  const [identityFile, setIdentityFile] = useState<File>();
  const [addressFile, setAddressFile] = useState<File>();
  const [ocr, setOcr] = useState<OcrResult>();
  const [busy, setBusy] = useState(false);
  const [stepError, setStepError] = useState<{ message: string; retryAfterMs?: number }>();

  const load = useCallback(async () => {
    setLoading(true);
    const result = await api.get<{ application: KycApplication | null }>("/api/kyc");
    if (result.ok) setApplication(result.data.application);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const analyze = async () => {
    if (!identityFile) return notify("Ajoutez une pièce d’identité.");
    setBusy(true);
    setStepError(undefined);
    const form = new FormData();
    form.append("document", identityFile);
    const result = await api.upload<OcrResult>("/api/ocr", form);
    setBusy(false);
    if (!result.ok) {
      if (result.retryable) setStepError({ message: result.error, retryAfterMs: result.retryAfterMs });
      else notify(result.error);
      return;
    }
    setOcr(result.data);
    setStep(2);
  };

  const submit = async () => {
    if (!addressFile || !ocr) return notify("Ajoutez un justificatif de domicile.");
    setBusy(true);
    setStepError(undefined);
    const form = new FormData();
    form.append("document", addressFile);
    const stored = await api.upload<{ uploadId: string; mimeType: string; sha256: string }>("/api/uploads", form);
    if (!stored.ok) {
      setBusy(false);
      if (stored.retryable) setStepError({ message: stored.error, retryAfterMs: stored.retryAfterMs });
      else notify(stored.error);
      return;
    }
    const result = await api.post<KycApplication>("/api/kyc", {
      documentType,
      identityUploadId: ocr.uploadId,
      identityFileName: ocr.fileName || identityFile?.name,
      identityMimeType: ocr.mimeType,
      addressUploadId: stored.data.uploadId,
      addressFileName: addressFile.name,
      addressMimeType: stored.data.mimeType,
      addressSha256: stored.data.sha256,
      ocrText: ocr.text,
      confidence: ocr.confidence,
      sha256: ocr.sha256,
      extractedData: ocr.fields,
    });
    setBusy(false);
    if (!result.ok) {
      if (result.retryable) setStepError({ message: result.error, retryAfterMs: result.retryAfterMs });
      else notify(result.error);
      return;
    }
    notify(`Dossier ${result.data.reference} transmis.`);
    setApplication(result.data);
    setRestart(false);
    setStep(0);
    setIdentityFile(undefined);
    setAddressFile(undefined);
    setOcr(undefined);
  };

  if (loading) return <LoadingState label="Chargement de votre dossier d’identité…" />;

  if (application && !restart) {
    const approved = application.status === "APPROVED";
    const rejected = application.status === "REJECTED";
    return (
      <div className="workflow narrow">
        {application.simulated && <SandboxBadge detail="l’analyse OCR est réelle, la validation conformité est simulée." />}
        <section className="glass form-card">
          <span className={`success ${rejected ? "danger" : ""}`}>{approved ? <Check /> : rejected ? <XCircle /> : <Clock3 />}</span>
          <p className="eyebrow">DOSSIER {application.reference}</p>
          <h2>{STATUS_LABELS[application.status] ?? application.status}</h2>
          <p>
            {DOCUMENT_TYPE_LABELS[application.documentType as keyof typeof DOCUMENT_TYPE_LABELS] ?? application.documentType} déposée le{" "}
            {formatDateTime(application.createdAt)}
            {application.confidence !== null ? ` · lisibilité ${Math.round(application.confidence * 100)} %` : ""}
          </p>
          {application.reviewNote && <p className="review-note">{application.reviewNote}</p>}
          <div className="timeline compact">
            {application.events.map((event, index) => (
              <div className={index < application.events.length - 1 || approved ? "complete" : ""} key={`${event.createdAt}-${index}`}>
                <i>{index < application.events.length - 1 || approved ? <Check /> : <Clock3 />}</i>
                <div>
                  <b>{STATUS_LABELS[event.status] ?? event.status}</b>
                  <small>
                    {event.note} · {formatDateTime(event.createdAt)}
                  </small>
                </div>
              </div>
            ))}
            {!approved && !rejected && (
              <div>
                <i>
                  <Clock3 />
                </i>
                <div>
                  <b>Validation conformité</b>
                  <small>Délai estimé : 24 heures</small>
                </div>
              </div>
            )}
          </div>
          {application.documents.length > 0 && (
            <ul className="document-list">
              {application.documents.map((document) => (
                <li key={`${document.kind}-${document.fileName}`}>
                  <FileText size={15} /> {document.kind === "identity" ? "Pièce d’identité" : "Justificatif de domicile"} · {document.fileName}
                </li>
              ))}
            </ul>
          )}
          <button className="primary full" type="button" onClick={() => setRestart(true)}>
            {kycActionLabel(application.status)}
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="workflow narrow">
      <SandboxBadge detail="l’analyse OCR est exécutée localement, la validation conformité est simulée." />
      <Steps current={step} labels={["Identité", "Analyse OCR", "Domicile"]} />
      <section className="glass form-card">
        {step === 0 && (
          <>
            <span className="form-icon">
              <UserCheck />
            </span>
            <h2>Vérifiez votre identité</h2>
            <p>Les documents servent uniquement à l’ouverture et à la conformité du compte Moov Money.</p>
            <Field label="Type de pièce">
              <select value={documentType} onChange={(event) => setDocumentType(event.target.value as typeof documentType)}>
                {DOCUMENT_TYPES.map((entry) => (
                  <option key={entry} value={entry}>
                    {DOCUMENT_TYPE_LABELS[entry]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Photo du document">
              <label className="file-drop">
                <Upload />
                <b>{identityFile?.name || "Choisir une photo"}</b>
                <small>JPG, PNG ou WebP · 10 Mo maximum</small>
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setIdentityFile(event.target.files?.[0])} />
              </label>
            </Field>
            <button className="primary full" type="button" disabled={!identityFile} onClick={() => setStep(1)}>
              Analyser le document <ChevronRight />
            </button>
          </>
        )}

        {step === 1 && (
          <div className="ocr">
            <span className="scan-frame">
              <ScanLine />
            </span>
            <h2>Contrôle OCR sécurisé</h2>
            <p>Nous vérifions la lisibilité de la pièce et extrayons les informations nécessaires à la conformité.</p>
            {stepError && <ErrorState message={stepError.message} onRetry={analyze} retryAfterMs={stepError.retryAfterMs} />}
            <button className="primary full" type="button" onClick={analyze} disabled={busy}>
              {busy ? "Analyse en cours…" : "Lancer l’analyse"}
            </button>
          </div>
        )}

        {step === 2 && (
          <>
            <span className="form-icon">
              <FileText />
            </span>
            <h2>Justificatif de domicile</h2>
            {ocr && (
              <div className="check-list">
                <span>
                  <Check /> Document lisible ({Math.round(ocr.confidence * 100)} %)
                </span>
                {Object.entries(ocr.fields).slice(0, 3).map(([key, value]) => (
                  <span key={key}>
                    <Check /> {key} : {value}
                  </span>
                ))}
              </div>
            )}
            <Field label="Justificatif" hint="Facture ou attestation de moins de trois mois.">
              <label className="file-drop">
                <Upload />
                <b>{addressFile?.name || "Choisir le justificatif"}</b>
                <small>JPG, PNG ou PDF</small>
                <input type="file" accept="image/jpeg,image/png,application/pdf" onChange={(event) => setAddressFile(event.target.files?.[0])} />
              </label>
            </Field>
            {stepError && <ErrorState message={stepError.message} onRetry={submit} retryAfterMs={stepError.retryAfterMs} />}
            <button className="primary full" type="button" disabled={!addressFile || busy} onClick={submit}>
              {busy ? "Envoi sécurisé…" : "Soumettre le dossier"}
            </button>
          </>
        )}
      </section>
    </div>
  );
}
