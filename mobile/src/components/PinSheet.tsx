import { useEffect, useRef, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { formatDate, formatXaf } from "../lib/format";
import { executeWithPin, type Receipt } from "../lib/money";
import { OPERATION_LABELS, newIdempotencyKey, recap, type Operation } from "../lib/operations";
import { colors, radius } from "../theme";
import { Button } from "./ui";

type Props = {
  operation: Operation | null;
  onClose: () => void;
  onDone?: (receipt: Receipt) => void;
};

type ConfirmProps = {
  operation: Operation;
  onClose: () => void;
  onDone?: (receipt: Receipt) => void;
  /** Code envoyé, réponse attendue (la fenêtre Ayem joue alors son signal). */
  onProcessing?: () => void;
  onFailed?: (message: string) => void;
  /** Croix de fermeture du pavé (la fenêtre Ayem a déjà la sienne). */
  showClose?: boolean;
};

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"];

/** Pavé *555# en feuille, au-dessus de l'écran de l'application. */
export default function PinSheet({ operation, onClose, onDone }: Props) {
  if (!operation) return null;
  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <PinConfirm operation={operation} onClose={onClose} onDone={onDone} />
        </View>
      </View>
    </Modal>
  );
}

/**
 * Confirmation *555# : récapitulatif, code à quatre chiffres, reçu. Le code n'est
 * jamais affiché ni transmis à Ayem ; il part seulement vers la route de confirmation.
 * Partagée par la feuille de l'application et la fenêtre Ayem hors de l'application.
 */
export function PinConfirm({ operation, onClose, onDone, onProcessing, onFailed, showClose = true }: ConfirmProps) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const key = useRef(newIdempotencyKey());

  useEffect(() => {
    // Nouvelle opération : nouvel écran et nouvelle clé d'idempotence.
    setPin("");
    setError("");
    setReceipt(null);
    key.current = newIdempotencyKey();
  }, [operation]);

  const press = (k: string) => {
    if (busy || receipt) return;
    if (k === "⌫") setPin((p) => p.slice(0, -1));
    else if (k && pin.length < 4) setPin((p) => p + k);
  };

  const validate = async () => {
    setBusy(true);
    setError("");
    onProcessing?.();
    const res = await executeWithPin(operation, pin, key.current);
    setBusy(false);
    setPin("");
    if (!res.ok) {
      setError(res.error);
      onFailed?.(res.error);
      return;
    }
    setReceipt(res.data);
    onDone?.(res.data);
  };

  return (
    <>
      <View style={styles.head}>
        <Text style={styles.ussd}>*555#</Text>
        {showClose ? (
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Fermer" hitSlop={10}>
            <Ionicons name="close" size={26} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>

      <Text style={styles.title}>
        {operation.type === "airtime" && operation.product === "pass-data" ? "Forfait data" : OPERATION_LABELS[operation.type]}
      </Text>
      <Text style={styles.amount}>{formatXaf(operation.amount)}</Text>
      {recap(operation).map((r) => (
        <Text key={r.label} style={styles.recap}>
          {r.label} : {r.value}
        </Text>
      ))}

      {receipt ? (
        <View style={styles.done}>
          <Ionicons name="checkmark-circle" size={48} color={colors.success} />
          <Text style={styles.doneText}>Opération confirmée{receipt.simulated ? " (démonstration)" : ""}</Text>
          <Text style={styles.recap}>Référence {receipt.reference}</Text>
          <Text style={styles.recap}>{formatDate(receipt.createdAt)}</Text>
          <Button label="Terminer" onPress={onClose} style={{ alignSelf: "stretch", marginTop: 12 }} />
        </View>
      ) : (
        <>
          <View style={styles.dots} accessibilityLabel={`${pin.length} chiffre(s) saisi(s) sur 4`}>
            {[0, 1, 2, 3].map((i) => (
              <View key={i} style={[styles.dot, i < pin.length && styles.dotOn]} />
            ))}
          </View>
          {error ? (
            <Text style={styles.error} accessibilityRole="alert">
              {error}
            </Text>
          ) : null}
          <View style={styles.pad}>
            {KEYS.map((k, i) =>
              k ? (
                <Pressable
                  key={i}
                  onPress={() => press(k)}
                  style={({ pressed }) => [styles.key, pressed && { backgroundColor: colors.line }]}
                  accessibilityRole="button"
                  accessibilityLabel={k === "⌫" ? "Effacer" : k}
                >
                  <Text style={styles.keyText}>{k}</Text>
                </Pressable>
              ) : (
                <View key={i} style={styles.key} />
              ),
            )}
          </View>
          <Button label="Valider" onPress={() => void validate()} loading={busy} disabled={pin.length !== 4} />
          <Text style={styles.hint}>Code secret Moov Money. Ayem ne le voit jamais.</Text>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(7,21,36,0.45)" },
  sheet: { backgroundColor: colors.white, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: 24, gap: 6 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  ussd: { color: colors.blue, fontWeight: "900", fontSize: 16 },
  title: { color: colors.muted, fontWeight: "700", marginTop: 8 },
  amount: { color: colors.navy, fontSize: 32, fontWeight: "900" },
  recap: { color: colors.text, fontSize: 15 },
  dots: { flexDirection: "row", justifyContent: "center", gap: 16, marginVertical: 18 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.navy },
  dotOn: { backgroundColor: colors.navy },
  error: { color: colors.danger, fontWeight: "700", textAlign: "center", marginBottom: 6 },
  pad: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", marginBottom: 12 },
  key: { width: "33.33%", height: 58, alignItems: "center", justifyContent: "center", borderRadius: radius.md },
  keyText: { fontSize: 26, fontWeight: "700", color: colors.navy },
  hint: { color: colors.muted, fontSize: 12, textAlign: "center", marginTop: 6 },
  done: { alignItems: "center", gap: 6, marginTop: 16 },
  doneText: { fontSize: 18, fontWeight: "800", color: colors.navy },
});
