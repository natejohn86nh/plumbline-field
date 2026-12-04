/** Phone-only hooks. In the browser each call reports that the feature is unavailable. */

const PASS_KEY = "plumbline-passphrase";
const VAULT_FILE = "plumbline-vault.json";

async function native(): Promise<boolean> {
  try {
    const { Capacitor } = await import("@capacitor/core");
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function unlockWithBiometric(): Promise<"ok" | "unavailable" | "failed"> {
  try {
    if (!(await native())) return "unavailable";
    const { BiometricAuth } = await import("@aparajita/capacitor-biometric-auth");
    await BiometricAuth.authenticate({ reason: "Unlock Plumbline: Origin Point", allowDeviceCredential: true });
    return "ok";
  } catch {
    return "failed";
  }
}

/** Ciphertext only. The browser keeps using localStorage. */
export async function hydrateNativeVault(): Promise<void> {
  try {
    if (!(await native())) return;
    const { Directory, Encoding, Filesystem } = await import("@capacitor/filesystem");
    const file = await Filesystem.readFile({ path: VAULT_FILE, directory: Directory.Data, encoding: Encoding.UTF8 });
    if (typeof file.data === "string" && file.data.includes("\"data\"")) localStorage.setItem("plumbline-field-v1", file.data);
  } catch {
    /* No native file yet. */
  }
}

export async function mirrorVault(json: string): Promise<void> {
  try {
    if (!(await native())) return;
    const { Directory, Encoding, Filesystem } = await import("@capacitor/filesystem");
    await Filesystem.writeFile({ path: VAULT_FILE, data: json, directory: Directory.Data, encoding: Encoding.UTF8 });
  } catch {
    /* Browser, or the file plugin is not in this build. */
  }
}

export async function rememberPassphrase(phrase: string): Promise<void> {
  try {
    if (!(await native())) return;
    const { SecureStoragePlugin } = await import("capacitor-secure-storage-plugin");
    await SecureStoragePlugin.set({ key: PASS_KEY, value: phrase });
  } catch {
    /* Keychain is not available in the browser. */
  }
}

export async function loadPassphrase(): Promise<string | null> {
  try {
    if (!(await native())) return null;
    const { SecureStoragePlugin } = await import("capacitor-secure-storage-plugin");
    const result = await SecureStoragePlugin.get({ key: PASS_KEY });
    return result.value || null;
  } catch {
    return null;
  }
}

export async function deviceLocation(): Promise<{ lat: number; lon: number; accuracy: number } | null> {
  try {
    if (!(await native())) return null;
    const { Geolocation } = await import("@capacitor/geolocation");
    const pos = await Geolocation.getCurrentPosition({ enableHighAccuracy: true, timeout: 12000 });
    return { lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy: pos.coords.accuracy };
  } catch {
    return null;
  }
}

export async function takeRearPhoto(): Promise<{ bytes: ArrayBuffer; type: string } | null> {
  try {
    if (!(await native())) return null;
    const { Camera, CameraDirection, CameraResultType, CameraSource } = await import("@capacitor/camera");
    const photo = await Camera.getPhoto({
      quality: 85,
      allowEditing: false,
      resultType: CameraResultType.DataUrl,
      source: CameraSource.Camera,
      direction: CameraDirection.Rear,
    });
    if (!photo.dataUrl) return null;
    const response = await fetch(photo.dataUrl);
    return { bytes: await response.arrayBuffer(), type: photo.format === "png" ? "image/png" : "image/jpeg" };
  } catch {
    return null;
  }
}

export async function shareFile(title: string, filename: string, base64: string): Promise<boolean> {
  try {
    if (!(await native())) return false;
    const { Directory, Filesystem } = await import("@capacitor/filesystem");
    const { Share } = await import("@capacitor/share");
    await Filesystem.writeFile({ path: filename, data: base64, directory: Directory.Cache });
    const uri = await Filesystem.getUri({ path: filename, directory: Directory.Cache });
    await Share.share({ title, url: uri.uri, dialogTitle: title });
    return true;
  } catch {
    return false;
  }
}
