/**
 * Construction des requêtes SOAP et lecture des réponses de l'API marchand
 * Moov Money. Port du `SoapRequestBuilder` / `SoapResponseParser` du SDK PHP,
 * avec échappement XML systématique des valeurs (le SDK interpole en clair).
 * Aucune dépendance : le XML renvoyé par Moov est plat et prévisible.
 */

const SOAP_ENV_NS = "http://schemas.xmlsoap.org/soap/envelope/";
const API_NS = "http://api.merchant.tlc.com/";

export function escapeXml(value: string | number): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function soapEnvelope(body: string): string {
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<soapenv:Envelope xmlns:soapenv="${SOAP_ENV_NS}" xmlns:api="${API_NS}">` +
    `<soapenv:Header/><soapenv:Body>${body}</soapenv:Body></soapenv:Envelope>`
  );
}

function fields(entries: Array<[string, string | number]>): string {
  return entries.map(([name, value]) => `<${name}>${escapeXml(value)}</${name}>`).join("");
}

export type PushFields = { token: string; msisdn: string; amount: number; message: string; data1?: string; data2?: string; fee?: number };

function pushBody(operation: "Push" | "PushWithPending", p: PushFields): string {
  return soapEnvelope(
    `<api:${operation}>` +
      fields([
        ["token", p.token],
        ["msisdn", p.msisdn],
        ["message", p.message],
        ["amount", p.amount],
        ["externaldata1", p.data1 ?? ""],
        ["externaldata2", p.data2 ?? ""],
        ["fee", p.fee ?? 0],
      ]) +
      `</api:${operation}>`,
  );
}

export function buildPushTransactionRequest(p: PushFields): string {
  return pushBody("Push", p);
}

export function buildPushWithPendingRequest(p: PushFields): string {
  return pushBody("PushWithPending", p);
}

export function buildTransactionStatusRequest(token: string, referenceId: string): string {
  return soapEnvelope(`<api:getTransactionStatus>${fields([["token", token]])}<request>${fields([["transid", referenceId]])}</request></api:getTransactionStatus>`);
}

export type TransferFloozFields = { token: string; destination: string; amount: number; referenceId: string; walletId?: string; data?: string };

export function buildTransferFloozRequest(p: TransferFloozFields): string {
  return soapEnvelope(
    `<api:transferFlooz>${fields([["token", p.token]])}<request>` +
      fields([
        ["destination", p.destination],
        ["amount", p.amount],
        ["referenceid", p.referenceId],
        ["walletid", p.walletId ?? "0"],
        ["extendeddata", p.data ?? ""],
      ]) +
      `</request></api:transferFlooz>`,
  );
}

export function buildGetBalanceRequest(token: string, msisdn: string): string {
  return soapEnvelope(`<api:getBalance>${fields([["token", token]])}<request>${fields([["msisdn", msisdn]])}</request></api:getBalance>`);
}

export function buildGetMobileStatusRequest(token: string, msisdn: string): string {
  return soapEnvelope(`<api:getMobileAccountStatus>${fields([["token", token]])}<request>${fields([["msisdn", msisdn]])}</request></api:getMobileAccountStatus>`);
}

export type SubscriberTransactionFields = { token: string; destination: string; amount: number; referenceId: string; remarks?: string };

function subscriberTransactionBody(operation: "cashintrans" | "airtimetrans", p: SubscriberTransactionFields): string {
  return soapEnvelope(
    `<api:${operation}>${fields([["token", p.token]])}<request>` +
      fields([
        ["amount", p.amount],
        ["destination", p.destination],
        ["referenceid", p.referenceId],
        ["remarks", p.remarks ?? ""],
      ]) +
      `</request></api:${operation}>`,
  );
}

export function buildCashInRequest(p: SubscriberTransactionFields): string {
  return subscriberTransactionBody("cashintrans", p);
}

export function buildAirtimeRequest(p: SubscriberTransactionFields): string {
  return subscriberTransactionBody("airtimetrans", p);
}

/* ------------------------------------------------------------------ */
/* Lecture des réponses                                                */
/* ------------------------------------------------------------------ */

export type XmlNode = { name: string; children: XmlNode[]; text: string };

export class SoapParseError extends Error {
  constructor(message: string, public body: string) {
    super(message);
    this.name = "SoapParseError";
  }
}

function decodeEntities(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function localName(qualified: string): string {
  const index = qualified.indexOf(":");
  return index >= 0 ? qualified.slice(index + 1) : qualified;
}

/**
 * Analyseur XML minimal (éléments, texte, CDATA, commentaires, prologue).
 * Suffisant pour les enveloppes SOAP plates de Moov ; refuse tout document
 * mal imbriqué au lieu de deviner.
 */
export function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: "#document", children: [], text: "" };
  const stack: XmlNode[] = [root];
  const tokenizer = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/\s*([^\s>]+)\s*>|<([^\s/>]+)([^>]*?)(\/?)>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenizer.exec(source)) !== null) {
    const [token, closing, opening, , selfClosing, text] = match;
    const current = stack[stack.length - 1];
    if (token.startsWith("<!--") || token.startsWith("<?")) continue;
    if (token.startsWith("<![CDATA[")) {
      current.text += decodeEntities(token);
      continue;
    }
    if (closing) {
      if (stack.length < 2 || localName(stack[stack.length - 1].name) !== localName(closing)) {
        throw new SoapParseError(`Balise fermante inattendue : ${closing}`, source);
      }
      stack.pop();
      continue;
    }
    if (opening) {
      const node: XmlNode = { name: localName(opening), children: [], text: "" };
      current.children.push(node);
      if (!selfClosing) stack.push(node);
      continue;
    }
    if (text !== undefined) current.text += decodeEntities(text);
  }
  if (stack.length !== 1) throw new SoapParseError("Document XML incomplet.", source);
  if (root.children.length === 0) throw new SoapParseError("Aucun élément XML trouvé.", source);
  return root;
}

function child(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node?.children.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase());
}

function soapBody(source: string): XmlNode {
  const document = parseXml(source);
  const envelope = document.children[0];
  const body = child(envelope, "Body");
  if (!envelope || envelope.name !== "Envelope" || !body) {
    throw new SoapParseError("Réponse SOAP sans enveloppe exploitable.", source);
  }
  return body;
}

export type SoapFault = { code: string; message: string };

export function isSoapFault(source: string): boolean {
  try {
    return Boolean(child(soapBody(source), "Fault"));
  } catch {
    return false;
  }
}

/**
 * Lit un `<soap:Fault>` ; valeurs par défaut lorsque le corps est vide ou n'est
 * pas du SOAP (page HTML d'erreur du serveur d'applications, par exemple).
 */
export function parseSoapFault(source: string): SoapFault {
  let fault: XmlNode | undefined;
  try {
    fault = child(soapBody(source), "Fault");
  } catch {
    fault = undefined;
  }
  const code = child(fault, "faultcode")?.text.trim();
  const message = child(fault, "faultstring")?.text.trim();
  return { code: code || "Error", message: message || "Une erreur est survenue côté opérateur." };
}

export type SoapPayload = { operation: string; data: Record<string, string> };

/**
 * Extrait le premier élément de réponse (`ns2:xxxResponse`) puis son unique
 * enfant (`return`, `result` ou `response` selon l'opération) sous forme de
 * dictionnaire clé → texte. Un élément vide donne un dictionnaire vide.
 */
export function parseSoapPayload(source: string): SoapPayload {
  const body = soapBody(source);
  if (child(body, "Fault")) {
    const fault = parseSoapFault(source);
    throw new SoapParseError(`[${fault.code}] : ${fault.message}`, source);
  }
  const response = body.children[0];
  if (!response) throw new SoapParseError("Corps SOAP vide.", source);
  const holder = response.children[0];
  const data: Record<string, string> = {};
  for (const field of holder?.children ?? []) {
    if (field.children.length > 0) continue;
    data[field.name.toLowerCase()] = field.text.trim();
  }
  return { operation: response.name, data };
}
