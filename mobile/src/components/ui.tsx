import { ActivityIndicator, Image, Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius } from "../theme";

export function MoovLogo({ height = 40 }: { height?: number }) {
  // Proportions du logo officiel (306 × 276).
  return (
    <Image
      source={require("../../assets/brand/moov_money_logo.png")}
      style={{ height, width: (height * 306) / 276 }}
      accessibilityLabel="Moov Money"
      resizeMode="contain"
    />
  );
}

type ButtonProps = {
  label: string;
  onPress: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  variant?: "primary" | "secondary" | "ghost";
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function Button({ label, onPress, icon, variant = "primary", loading, disabled, style }: ButtonProps) {
  const primary = variant === "primary";
  const tint = primary ? colors.white : colors.orangeStrong;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        primary && styles.primary,
        variant === "secondary" && styles.secondary,
        variant === "ghost" && styles.ghost,
        (disabled || loading) && { opacity: 0.6 },
        pressed && { opacity: 0.85 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={tint} /> : null}
      <Text style={[styles.buttonText, { color: tint }]}>{label}</Text>
      {icon && !loading ? <Ionicons name={icon} size={18} color={tint} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 52,
    borderRadius: radius.md,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primary: { backgroundColor: colors.orangeStrong },
  secondary: { backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.orangeStrong },
  ghost: { backgroundColor: "transparent" },
  buttonText: { fontSize: 16, fontWeight: "800" },
});
