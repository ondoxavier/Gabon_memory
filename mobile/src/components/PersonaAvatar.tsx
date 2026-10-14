import { Image, StyleSheet, View, type ImageSourcePropType } from "react-native";
import type { PersonaId } from "../lib/personas";
import { colors } from "../theme";

/** Portraits servis par le web (`web/public/avatars`, `web/public/brand/ahyeme-avatar.png`). */
const PORTRAITS: Record<PersonaId, ImageSourcePropType> = {
  ayem: require("../../assets/avatars/ayem.png"),
  obiang: require("../../assets/avatars/obiang.png"),
  moussavou: require("../../assets/avatars/moussavou.png"),
  igondjo: require("../../assets/avatars/igondjo.png"),
};

type Props = { id: PersonaId; size: number; ring?: boolean; dimmed?: boolean };

export default function PersonaAvatar({ id, size, ring = false, dimmed = false }: Props) {
  const border = ring ? Math.max(2, Math.round(size / 24)) : 0;
  return (
    <View
      style={[
        styles.wrap,
        { width: size, height: size, borderRadius: size / 2, borderWidth: border, opacity: dimmed ? 0.55 : 1 },
      ]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image source={PORTRAITS[id]} style={{ width: size - border * 2, height: size - border * 2, borderRadius: size / 2 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderColor: colors.orange,
    backgroundColor: colors.orangeSoft,
  },
});
