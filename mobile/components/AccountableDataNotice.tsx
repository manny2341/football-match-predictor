import { Pressable, StyleSheet, Text, View } from "react-native";

export function AccountableDataNotice({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <View accessibilityRole="alert" style={styles.card}>
      <Text style={styles.title}>Verified picks are unavailable</Text>
      <Text style={styles.message}>{message}</Text>
      <Pressable
        accessibilityLabel="Retry loading verified picks"
        accessibilityRole="button"
        onPress={onRetry}
        style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
      >
        <Text style={styles.buttonText}>Try again</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#161b22",
    borderColor: "#f0c34a",
    borderRadius: 10,
    borderWidth: 1,
    padding: 14,
  },
  title: { color: "#fff", fontSize: 15, fontWeight: "700" },
  message: { color: "#c9d1d9", fontSize: 13, lineHeight: 18, marginTop: 5 },
  button: {
    alignSelf: "flex-start",
    backgroundColor: "#008751",
    borderRadius: 8,
    marginTop: 12,
    minHeight: 44,
    paddingHorizontal: 16,
    justifyContent: "center",
  },
  buttonPressed: { opacity: 0.8 },
  buttonText: { color: "#fff", fontWeight: "700" },
});
