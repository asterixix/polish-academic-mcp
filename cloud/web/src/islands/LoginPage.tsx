import { safeNext } from "../../../src/safe-next";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  b64urlToBuf,
  bufToB64url,
  loginEmail,
  registerEmail,
} from "@/lib/api";
import { KeyRound, KeySquare, LogIn } from "lucide-react";
import { useEffect, useState } from "react";

async function coseFromCredential(cred: PublicKeyCredential) {
  const response = cred.response as AuthenticatorAttestationResponse;
  if (!response.getPublicKey) {
    throw new Error("Przeglądarka nie udostępnia klucza publicznego passkey.");
  }
  const keyBuf = response.getPublicKey();
  if (!keyBuf) {
    throw new Error("Pusty klucz publiczny passkey.");
  }
  const spki = new Uint8Array(keyBuf);
  if (spki.length < 91 || spki[26] !== 0x04) {
    throw new Error("Nieobsługiwany format klucza passkey.");
  }
  return {
    "1": 2,
    "3": -7,
    "-1": 1,
    "-2": bufToB64url(spki.slice(27, 59)),
    "-3": bufToB64url(spki.slice(59, 91)),
  };
}

function LoginPage() {
  // null until hydrated: the page is prerendered, so ?next= is only known in the browser.
  const [next, setNext] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setBusy] = useState(false);
  const busy = pending || next === null;
  const orcidHref = `/api/auth/orcid/start?next=${encodeURIComponent(next ?? "/account")}`;

  useEffect(() => {
    setNext(safeNext(new URLSearchParams(location.search).get("next"), location.origin));
  }, []);

  const afterAuth = () => location.assign(next ?? "/account");

  return (
    <div className="mx-auto max-w-md">
      <div className="panel md:p-8">
        <img src="/apple-touch-icon.png" alt="" width="64" height="64" className="mx-auto mb-4 size-16 rounded-xl" />
        <h1 className="text-center text-2xl font-semibold tracking-tight">
          Zaloguj się
        </h1>
        <p className="mt-2 text-center text-sm leading-relaxed text-muted-foreground">
          Użyj ORCID, e-maila z hasłem albo klucza dostępu (passkey). Konto pozwala podłączyć konektor
          MCP w Claude, ChatGPT, Perplexity i innych aplikacjach.
        </p>

        {error && (
          <p className="mt-4 rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
            {error}
          </p>
        )}

        <a
          href={orcidHref}
          className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#A6CE39] font-semibold text-[#1a1a1a] transition hover:brightness-95"
        >
          Zaloguj przez ORCID iD
        </a>

        <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
          <div className="h-px flex-1 bg-border" />
          albo e-mail
          <div className="h-px flex-1 bg-border" />
        </div>

        <form
          className="grid gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            try {
              await loginEmail(email, password);
              afterAuth();
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="email">E-mail</Label>
            <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="password">Hasło</Label>
            <Input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} />
          </div>
          <div className="mt-1 flex gap-2">
            <Button type="submit" className="flex-1" disabled={busy}>
              <LogIn aria-hidden="true" /> Zaloguj
            </Button>
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await registerEmail(email, password);
                  afterAuth();
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Załóż konto
            </Button>
          </div>
        </form>

        <div className="mt-4 grid gap-2">
          <Button
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const optRes = await fetch("/api/auth/passkey/login-options", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ email: email || undefined }),
                });
                const optData = await optRes.json();
                if (!optRes.ok) throw new Error(optData.error || "Nie udało się zalogować kluczem dostępu.");
                const o = optData.options;
                o.challenge = b64urlToBuf(o.challenge);
                if (o.allowCredentials) {
                  o.allowCredentials = o.allowCredentials.map(
                    (c: { id: string; type: string }) => ({
                      ...c,
                      id: b64urlToBuf(c.id),
                    }),
                  );
                }
                const cred = (await navigator.credentials.get({
                  publicKey: o,
                })) as PublicKeyCredential;
                const assert = cred.response as AuthenticatorAssertionResponse;
                const verify = await fetch("/api/auth/passkey/login-verify", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    id: cred.id,
                    response: {
                      clientDataJSON: bufToB64url(assert.clientDataJSON),
                      authenticatorData: bufToB64url(assert.authenticatorData),
                      signature: bufToB64url(assert.signature),
                      userHandle: assert.userHandle
                        ? bufToB64url(assert.userHandle)
                        : undefined,
                    },
                  }),
                });
                const v = await verify.json();
                if (!verify.ok) throw new Error(v.error || "Weryfikacja się nie powiodła.");
                afterAuth();
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <KeyRound aria-hidden="true" /> Zaloguj się kluczem dostępu
          </Button>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const optRes = await fetch("/api/auth/passkey/register-options", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ email }),
                });
                const optData = await optRes.json();
                if (!optRes.ok) throw new Error(optData.error || "Nie udało się utworzyć klucza dostępu.");
                const o = optData.options;
                o.challenge = b64urlToBuf(o.challenge);
                o.user.id = b64urlToBuf(o.user.id);
                if (o.excludeCredentials) {
                  o.excludeCredentials = o.excludeCredentials.map(
                    (c: { id: string; type: string }) => ({
                      ...c,
                      id: b64urlToBuf(c.id),
                    }),
                  );
                }
                const cred = (await navigator.credentials.create({
                  publicKey: o,
                })) as PublicKeyCredential;
                const att = cred.response as AuthenticatorAttestationResponse;
                const cosePublicKey = await coseFromCredential(cred);
                const verify = await fetch("/api/auth/passkey/register-verify", {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    user_id: optData.user_id,
                    id: cred.id,
                    rawId: bufToB64url(cred.rawId),
                    response: {
                      clientDataJSON: bufToB64url(att.clientDataJSON),
                      attestationObject: bufToB64url(att.attestationObject),
                      transports: att.getTransports?.() ?? [],
                    },
                    cosePublicKey,
                  }),
                });
                const v = await verify.json();
                if (!verify.ok) throw new Error(v.error || "Weryfikacja się nie powiodła.");
                afterAuth();
              } catch (err) {
                setError(err instanceof Error ? err.message : String(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <KeySquare aria-hidden="true" /> Utwórz klucz dostępu
          </Button>
        </div>

        <p className="mt-6 text-center text-sm text-muted-foreground">
          <a href="/" className="link">
            Wróć na stronę główną
          </a>
        </p>
      </div>
    </div>
  );
}

export function LoginIsland() {
  return (
    <ErrorBoundary>
      <LoginPage />
    </ErrorBoundary>
  );
}
