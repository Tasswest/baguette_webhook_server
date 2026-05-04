"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { buildPayload, parseCsv, type Bakery } from "./lib/csv";

type SingleState =
  | { status: "idle" }
  | { status: "sending" }
  | { status: "ok"; statusCode: number; response: string }
  | { status: "error"; message: string; response?: string };

type RowResult = { name: string; ok: boolean; runId?: string; error?: string };

type BatchState =
  | { status: "idle" }
  | { status: "running"; current: number; total: number; currentName: string }
  | { status: "done"; results: RowResult[] }
  | { status: "stopped"; results: RowResult[]; stoppedAt: number };

async function dispatchRow(row: Bakery): Promise<{ ok: boolean; runId?: string; error?: string }> {
  const res = await fetch("/api/dispatch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(row),
  });
  const data = (await res.json()) as { ok: boolean; status: number; response: string };
  if (!res.ok || !data.ok) {
    let msg = `HTTP ${data.status}`;
    try { msg = (JSON.parse(data.response) as { error: string }).error ?? msg; } catch {}
    return { ok: false, error: msg };
  }
  let runId: string | undefined;
  try { runId = (JSON.parse(data.response) as { run_id: string }).run_id; } catch {}
  return { ok: true, runId };
}

export default function Home() {
  const inputRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef(false);

  const [fileName, setFileName] = useState<string | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Bakery[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [single, setSingle] = useState<SingleState>({ status: "idle" });
  const [batch, setBatch] = useState<BatchState>({ status: "idle" });

  const firstRow = rows[0];
  const firstPayload = useMemo(
    () => (firstRow ? buildPayload(firstRow) : null),
    [firstRow],
  );

  const previewKeys = useMemo(() => {
    if (!firstPayload) return [];
    const preferred = ["Bakery Name", "Phone", "City", "Arrondissement", "Bakery Address"];
    const present = preferred.filter((k) => k in firstPayload);
    return present.length > 0 ? present : Object.keys(firstPayload).slice(0, 5);
  }, [firstPayload]);

  const handleFile = useCallback(async (file: File) => {
    setSingle({ status: "idle" });
    setBatch({ status: "idle" });
    setParseError(null);
    setFileName(file.name);
    try {
      const text = await file.text();
      const { headers, rows } = parseCsv(text);
      if (rows.length === 0) {
        setParseError("Aucune ligne détectée dans le CSV.");
        setHeaders([]);
        setRows([]);
        return;
      }
      setHeaders(headers);
      setRows(rows);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : "Impossible de lire le fichier.");
      setHeaders([]);
      setRows([]);
    }
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent<HTMLLabelElement>) => {
      e.preventDefault();
      setDragActive(false);
      const file = e.dataTransfer.files?.[0];
      if (file) void handleFile(file);
    },
    [handleFile],
  );

  const onSendFirst = useCallback(async () => {
    if (!firstRow) return;
    setSingle({ status: "sending" });
    try {
      const result = await dispatchRow(firstRow);
      if (result.ok) {
        setSingle({ status: "ok", statusCode: 200, response: result.runId ?? "" });
      } else {
        setSingle({ status: "error", message: result.error ?? "Erreur inconnue." });
      }
    } catch (err) {
      setSingle({ status: "error", message: err instanceof Error ? err.message : "Erreur réseau." });
    }
  }, [firstRow]);

  const onSendAll = useCallback(async () => {
    if (rows.length === 0) return;
    stopRef.current = false;
    const results: RowResult[] = [];

    for (let i = 0; i < rows.length; i++) {
      if (stopRef.current) {
        setBatch({ status: "stopped", results, stoppedAt: i });
        return;
      }
      const row = rows[i];
      const name = (buildPayload(row)["Bakery Name"] as string) || `Ligne ${i + 1}`;
      setBatch({ status: "running", current: i + 1, total: rows.length, currentName: name });

      try {
        const result = await dispatchRow(row);
        results.push({ name, ok: result.ok, runId: result.runId, error: result.error });
      } catch (err) {
        results.push({ name, ok: false, error: err instanceof Error ? err.message : "Erreur réseau." });
      }

      // Small pause between calls to avoid flooding HappyRobot
      if (i < rows.length - 1 && !stopRef.current) {
        await new Promise((r) => setTimeout(r, 500));
      }
    }

    setBatch({ status: "done", results });
  }, [rows]);

  const onStop = () => { stopRef.current = true; };

  const reset = () => {
    setFileName(null);
    setHeaders([]);
    setRows([]);
    setParseError(null);
    setSingle({ status: "idle" });
    setBatch({ status: "idle" });
    stopRef.current = false;
    if (inputRef.current) inputRef.current.value = "";
  };

  const isBusy = single.status === "sending" || batch.status === "running";

  return (
    <div className="min-h-full flex flex-col">
      <header className="h-16 px-8 flex items-center justify-between border-b border-[var(--color-hairline)]">
        <div className="flex items-center gap-2">
          <SpikeMark />
          <span className="font-display text-[20px] tracking-[-0.3px] text-[var(--color-ink)]">
            Baguette
          </span>
          <span className="ml-2 inline-flex items-center px-3 py-1 rounded-full bg-[var(--color-surface-card)] text-[13px] font-medium text-[var(--color-ink)]">
            HappyRobot dispatcher
          </span>
        </div>
        <a
          href="https://workflows.platform.happyrobot.ai/hooks/development/4lxtpdoxs4wq"
          target="_blank"
          rel="noreferrer"
          className="text-[14px] font-medium text-[var(--color-primary)] hover:text-[var(--color-primary-active)]"
        >
          Voir le webhook ↗
        </a>
      </header>

      <main className="flex-1 px-8 py-16 max-w-[960px] w-full mx-auto">
        {/* Step 1 */}
        <section className="mb-12">
          <p className="text-[12px] font-medium tracking-[1.5px] uppercase text-[var(--color-muted)] mb-4">
            Étape 1 · Upload
          </p>
          <h1 className="font-display text-[48px] leading-[1.1] tracking-[-1px] text-[var(--color-ink)] mb-5">
            Importez votre liste de boulangeries
          </h1>
          <p className="text-[16px] leading-[1.55] text-[var(--color-body)] max-w-[640px]">
            Déposez un CSV au format{" "}
            <code className="font-mono text-[14px] bg-[var(--color-surface-card)] px-1.5 py-0.5 rounded">
              Bakery Name, Phone, …
            </code>
            . Envoyez la première ligne en test, ou tout le CSV d&apos;un coup.
          </p>
        </section>

        {/* Upload zone */}
        <section className="mb-10">
          <label
            htmlFor="csv-input"
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={onDrop}
            className={`block cursor-pointer rounded-xl border-2 border-dashed px-8 py-14 text-center transition-colors ${
              dragActive
                ? "border-[var(--color-primary)] bg-[var(--color-surface-soft)]"
                : "border-[var(--color-hairline)] bg-[var(--color-canvas)] hover:bg-[var(--color-surface-soft)]"
            }`}
          >
            <input
              ref={inputRef}
              id="csv-input"
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
              }}
            />
            <div className="flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-full bg-[var(--color-surface-card)] flex items-center justify-center text-[var(--color-ink)]">
                <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden>
                  <path d="M10 13V3M10 3L6 7M10 3L14 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="M3 13v3a1 1 0 001 1h12a1 1 0 001-1v-3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </div>
              <p className="font-display text-[22px] leading-[1.3] tracking-[-0.3px] text-[var(--color-ink)]">
                {fileName ?? "Glissez un .csv ici, ou cliquez pour parcourir"}
              </p>
              <p className="text-[14px] text-[var(--color-muted)]">
                {fileName
                  ? `${rows.length} ligne${rows.length > 1 ? "s" : ""} · ${headers.length} colonnes`
                  : "En-têtes en première ligne, encodage UTF-8."}
              </p>
            </div>
          </label>
          {parseError && (
            <p className="mt-3 text-[14px] text-[var(--color-error)]">{parseError}</p>
          )}
        </section>

        {/* Preview */}
        {firstRow && (
          <section className="mb-10">
            <p className="text-[12px] font-medium tracking-[1.5px] uppercase text-[var(--color-muted)] mb-4">
              Étape 2 · Aperçu de la première ligne
            </p>
            <div className="rounded-xl bg-[var(--color-surface-card)] p-8">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
                {previewKeys.map((key) => (
                  <div key={key}>
                    <div className="text-[12px] font-medium tracking-[1.5px] uppercase text-[var(--color-muted)] mb-1">{key}</div>
                    <div className="text-[16px] text-[var(--color-ink)] break-words">
                      {firstPayload?.[key] || <span className="text-[var(--color-muted-soft)] italic">—</span>}
                    </div>
                  </div>
                ))}
              </div>
              <details className="mt-6">
                <summary className="cursor-pointer text-[14px] text-[var(--color-primary)] hover:text-[var(--color-primary-active)]">
                  Voir le payload JSON complet
                </summary>
                <pre className="mt-3 p-4 rounded-lg bg-[var(--color-surface-dark)] text-[var(--color-on-dark)] text-[13px] leading-[1.6] font-mono overflow-auto">
                  {JSON.stringify(firstPayload, null, 2)}
                </pre>
              </details>
            </div>
          </section>
        )}

        {/* Dispatch */}
        {firstRow && (
          <section className="mb-10">
            <p className="text-[12px] font-medium tracking-[1.5px] uppercase text-[var(--color-muted)] mb-4">
              Étape 3 · Envoi à HappyRobot
            </p>

            <div className="flex flex-wrap items-center gap-3 mb-6">
              {/* First row only */}
              <button
                onClick={onSendFirst}
                disabled={isBusy}
                className="h-10 px-5 rounded-lg text-[14px] font-medium text-[var(--color-on-primary)] bg-[var(--color-primary)] hover:bg-[var(--color-primary-active)] disabled:bg-[var(--color-primary-disabled)] disabled:text-[var(--color-muted)] transition-colors"
              >
                {single.status === "sending" ? "Envoi en cours…" : "Envoyer la 1re ligne"}
              </button>

              {/* All rows */}
              {batch.status !== "running" ? (
                <button
                  onClick={onSendAll}
                  disabled={isBusy}
                  className="h-10 px-5 rounded-lg text-[14px] font-medium text-[var(--color-ink)] bg-[var(--color-surface-dark)] text-[var(--color-on-dark)] hover:bg-[var(--color-surface-dark-elevated)] disabled:opacity-40 transition-colors"
                >
                  Envoyer tout le CSV · {rows.length} lignes
                </button>
              ) : (
                <button
                  onClick={onStop}
                  className="h-10 px-5 rounded-lg text-[14px] font-medium border border-[var(--color-error)] text-[var(--color-error)] hover:bg-red-50 transition-colors"
                >
                  Arrêter
                </button>
              )}

              <button
                onClick={reset}
                disabled={isBusy}
                className="h-10 px-5 rounded-lg text-[14px] font-medium text-[var(--color-ink)] bg-[var(--color-canvas)] border border-[var(--color-hairline)] hover:bg-[var(--color-surface-soft)] disabled:opacity-40 transition-colors"
              >
                Réinitialiser
              </button>
            </div>

            {/* Single row result */}
            {single.status === "ok" && (
              <div className="mb-5 rounded-lg border border-[var(--color-hairline)] bg-[var(--color-canvas)] p-5">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[var(--color-success)]" />
                  <span className="text-[14px] font-medium text-[var(--color-ink)]">
                    1re ligne envoyée · run_id {single.response}
                  </span>
                </div>
              </div>
            )}
            {single.status === "error" && (
              <div className="mb-5 rounded-lg border border-[var(--color-error)] bg-[var(--color-canvas)] p-5">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[var(--color-error)]" />
                  <span className="text-[14px] font-medium text-[var(--color-error)]">{single.message}</span>
                </div>
                {single.response && (
                  <pre className="mt-2 p-3 rounded-md bg-[var(--color-surface-dark)] text-[var(--color-on-dark)] text-[13px] font-mono overflow-auto">
                    {single.response}
                  </pre>
                )}
              </div>
            )}

            {/* Batch progress */}
            {batch.status === "running" && (
              <BatchProgress current={batch.current} total={batch.total} name={batch.currentName} />
            )}

            {/* Batch done / stopped */}
            {(batch.status === "done" || batch.status === "stopped") && (
              <BatchResults
                results={batch.results}
                stopped={batch.status === "stopped"}
                stoppedAt={batch.status === "stopped" ? batch.stoppedAt : undefined}
                total={rows.length}
              />
            )}
          </section>
        )}
      </main>

      <footer className="bg-[var(--color-surface-dark)] text-[var(--color-on-dark-soft)] px-8 py-10">
        <div className="max-w-[960px] mx-auto flex items-center justify-between text-[14px]">
          <div className="flex items-center gap-2">
            <SpikeMark light />
            <span className="text-[var(--color-on-dark)]">Baguette</span>
          </div>
          <span>Dispatch via HappyRobot · prototype</span>
        </div>
      </footer>
    </div>
  );
}

function BatchProgress({ current, total, name }: { current: number; total: number; name: string }) {
  const pct = Math.round((current / total) * 100);
  return (
    <div className="rounded-xl bg-[var(--color-surface-card)] p-6">
      <div className="flex items-center justify-between mb-3">
        <span className="text-[14px] font-medium text-[var(--color-ink)]">
          {current} / {total} · {name}
        </span>
        <span className="text-[13px] text-[var(--color-muted)]">{pct}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-[var(--color-hairline)] overflow-hidden">
        <div
          className="h-full rounded-full bg-[var(--color-primary)] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function BatchResults({
  results,
  stopped,
  stoppedAt,
  total,
}: {
  results: RowResult[];
  stopped: boolean;
  stoppedAt?: number;
  total: number;
}) {
  const ok = results.filter((r) => r.ok).length;
  const err = results.filter((r) => !r.ok).length;

  return (
    <div className="rounded-xl border border-[var(--color-hairline)] overflow-hidden">
      {/* Summary bar */}
      <div className="flex items-center gap-6 px-6 py-4 bg-[var(--color-surface-card)]">
        {stopped ? (
          <span className="text-[14px] font-medium text-[var(--color-muted)]">
            Arrêté à {stoppedAt} / {total}
          </span>
        ) : (
          <span className="text-[14px] font-medium text-[var(--color-ink)]">
            Terminé · {results.length} lignes traitées
          </span>
        )}
        <span className="flex items-center gap-1.5 text-[13px] text-[var(--color-success)]">
          <span className="w-2 h-2 rounded-full bg-[var(--color-success)]" />
          {ok} ok
        </span>
        {err > 0 && (
          <span className="flex items-center gap-1.5 text-[13px] text-[var(--color-error)]">
            <span className="w-2 h-2 rounded-full bg-[var(--color-error)]" />
            {err} erreur{err > 1 ? "s" : ""}
          </span>
        )}
      </div>
      {/* Row log */}
      <div className="max-h-72 overflow-y-auto divide-y divide-[var(--color-hairline-soft)]">
        {results.map((r, i) => (
          <div key={i} className="flex items-center gap-3 px-6 py-3 bg-[var(--color-canvas)]">
            <span
              className="w-2 h-2 rounded-full flex-shrink-0"
              style={{ background: r.ok ? "var(--color-success)" : "var(--color-error)" }}
            />
            <span className="text-[14px] text-[var(--color-ink)] flex-1 truncate">{r.name}</span>
            <span className="text-[13px] font-mono text-[var(--color-muted)] flex-shrink-0">
              {r.ok ? r.runId ?? "ok" : r.error ?? "erreur"}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function SpikeMark({ light = false }: { light?: boolean }) {
  const color = light ? "var(--color-on-dark)" : "var(--color-ink)";
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 2 L13.2 10.8 L22 12 L13.2 13.2 L12 22 L10.8 13.2 L2 12 L10.8 10.8 Z"
        fill={color}
      />
    </svg>
  );
}
