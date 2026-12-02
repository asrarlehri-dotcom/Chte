export interface EnrolledFingerprintCandidate {
  subjectId: string;
  name: string;
  code?: string;
  credentialId?: string | null;
  fingerprintTemplateId?: string | null;
}

export interface FingerprintEnrollResult {
  ok: boolean;
  credentialId?: string;
  publicKey?: string;
  error?: string;
}

export interface FingerprintVerifyResult {
  ok: boolean;
  subjectId?: string;
  name?: string;
  code?: string;
  credentialId?: string;
  fingerprintTemplateId?: string;
  clientDataJSON?: string;
  mode?: "WEBAUTHN_SENSOR" | "USB_BRIDGE";
  error?: string;
}

export function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function isWebAuthnBiometricAvailable(): Promise<{
  supported: boolean;
  platformSensor: boolean;
}> {
  if (typeof window === "undefined" || !window.PublicKeyCredential || !navigator.credentials) {
    return { supported: false, platformSensor: false };
  }
  try {
    const platformSensor =
      typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable === "function"
        ? await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
        : false;
    return { supported: true, platformSensor };
  } catch {
    return { supported: true, platformSensor: false };
  }
}

export async function registerFingerprintCredential(params: {
  subjectId: string;
  subjectName: string;
  subjectCode: string;
}): Promise<FingerprintEnrollResult> {
  const avail = await isWebAuthnBiometricAvailable();
  if (!avail.supported) {
    return {
      ok: false,
      error: "WebAuthn biometric authentication is not supported on this browser/context (HTTPS or localhost required).",
    };
  }

  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);
    const userIdBytes = new TextEncoder().encode(params.subjectId.slice(0, 64));

    const rpName = typeof window !== "undefined" ? window.location.hostname : "hemis-cms";

    const createOptions: CredentialCreationOptions = {
      publicKey: {
        challenge,
        rp: {
          name: "HEMIS Balochistan Attendance Biometrics",
          id: rpName === "localhost" || rpName.includes(".") ? rpName : undefined,
        },
        user: {
          id: userIdBytes,
          name: params.subjectCode || params.subjectId,
          displayName: params.subjectName,
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: avail.platformSensor
          ? {
              authenticatorAttachment: "platform",
              userVerification: "required",
              residentKey: "preferred",
            }
          : {
              userVerification: "required",
            },
        timeout: 45000,
        attestation: "none",
      },
    };

    const cred = (await navigator.credentials.create(createOptions)) as PublicKeyCredential | null;
    if (!cred) {
      return { ok: false, error: "Fingerprint registration cancelled or timed out." };
    }

    const rawIdB64 = uint8ArrayToBase64Url(new Uint8Array(cred.rawId));
    const response = cred.response as AuthenticatorAttestationResponse;
    const pubKeyBytes =
      typeof response.getPublicKey === "function" ? response.getPublicKey() : null;
    const publicKeyB64 = pubKeyBytes
      ? uint8ArrayToBase64Url(new Uint8Array(pubKeyBytes))
      : undefined;

    return {
      ok: true,
      credentialId: cred.id || rawIdB64,
      publicKey: publicKeyB64,
    };
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "Biometric sensor failed or permission was denied.";
    return { ok: false, error: msg };
  }
}

export async function verifyFingerprintAssertion(
  enrolled: EnrolledFingerprintCandidate[]
): Promise<FingerprintVerifyResult> {
  const validCandidates = enrolled.filter((c) => Boolean(c.credentialId));
  if (validCandidates.length === 0) {
    return {
      ok: false,
      error: "No registered WebAuthn fingerprint credentials exist in this roster. Enroll a fingerprint first or use USB Scanner Bridge.",
    };
  }

  const avail = await isWebAuthnBiometricAvailable();
  if (!avail.supported) {
    return {
      ok: false,
      error: "WebAuthn biometric reader is unavailable in this browser context.",
    };
  }

  try {
    const challenge = new Uint8Array(32);
    crypto.getRandomValues(challenge);

    const allowCredentials: PublicKeyCredentialDescriptor[] = validCandidates.map((c) => ({
      type: "public-key",
      id: base64UrlToUint8Array(c.credentialId!),
    }));

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials,
        userVerification: "required",
        timeout: 45000,
      },
    })) as PublicKeyCredential | null;

    if (!assertion) {
      return { ok: false, error: "Fingerprint scan cancelled." };
    }

    const scannedId = assertion.id || uint8ArrayToBase64Url(new Uint8Array(assertion.rawId));
    const matched = validCandidates.find(
      (c) =>
        c.credentialId === scannedId ||
        uint8ArrayToBase64Url(base64UrlToUint8Array(c.credentialId!)) === scannedId
    );

    if (!matched) {
      return {
        ok: false,
        error: "Scanned fingerprint does not match any enrolled profile in the current list.",
      };
    }

    const assertionResponse = assertion.response as AuthenticatorAssertionResponse;
    const clientDataJSON = assertionResponse?.clientDataJSON
      ? uint8ArrayToBase64Url(new Uint8Array(assertionResponse.clientDataJSON))
      : undefined;

    return {
      ok: true,
      subjectId: matched.subjectId,
      name: matched.name,
      code: matched.code,
      credentialId: matched.credentialId || scannedId,
      clientDataJSON,
      mode: "WEBAUTHN_SENSOR",
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Fingerprint verification failed.",
    };
  }
}

export async function scanExternalUsbFingerprint(
  bridgeUrl: string,
  enrolled: EnrolledFingerprintCandidate[]
): Promise<FingerprintVerifyResult> {
  const cleanUrl = (bridgeUrl || "").replace(/\/+$/, "");
  if (!cleanUrl) {
    return { ok: false, error: "External USB scanner bridge URL is not configured." };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${cleanUrl}/capture`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        ok: false,
        error: `USB fingerprint device responded with HTTP ${res.status}.`,
      };
    }

    const payload = (await res.json()) as { templateId?: string; fingerId?: string; id?: string };
    const scannedTemplate = (payload.templateId || payload.fingerId || payload.id || "").trim();
    if (!scannedTemplate) {
      return {
        ok: false,
        error: "USB fingerprint scanner returned an empty template.",
      };
    }

    const matched = enrolled.find(
      (c) => c.fingerprintTemplateId && c.fingerprintTemplateId.trim() === scannedTemplate
    );

    if (!matched) {
      return {
        ok: false,
        error: `Scanner template "${scannedTemplate}" is not bound to any enrolled Student/Staff member.`,
      };
    }

    return {
      ok: true,
      subjectId: matched.subjectId,
      name: matched.name,
      code: matched.code,
      credentialId: scannedTemplate,
      fingerprintTemplateId: scannedTemplate,
      mode: "USB_BRIDGE",
    };
  } catch {
    return {
      ok: false,
      error: `Could not reach USB Fingerprint Bridge at ${cleanUrl}. Use WebAuthn device sensor or launch your local scanner service.`,
    };
  }
}
