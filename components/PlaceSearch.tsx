"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import type { PlaceSearchResult } from "@/lib/place-search";

export default function PlaceSearch({ onChoose }: { onChoose: (place: PlaceSearchResult) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [status, setStatus] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  function dismissResults() {
    pending.current?.abort();
    setResults([]);
    setStatus("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setStatus("Searching…");
    setResults([]);
    try {
      const response = await fetch(`/api/places/search?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal });
      const reply = await response.json() as { results?: PlaceSearchResult[]; error?: string };
      if (controller.signal.aborted) return;
      if (!response.ok || !reply.results) throw new Error(reply.error ?? "Place search is temporarily unavailable.");
      setResults(reply.results);
      setStatus(reply.results.length ? "" : "No places found. Try adding a state or country.");
    } catch (error) {
      if (!controller.signal.aborted) setStatus(error instanceof Error ? error.message : "Place search is temporarily unavailable.");
    }
  }

  return (
    <section className="place-search" aria-label="Place search" onKeyDown={(event) => {
      if (event.key !== "Escape" || (!status && !results.length)) return;
      event.stopPropagation();
      dismissResults();
      input.current?.focus();
    }}>
      <form onSubmit={submit} role="search" aria-label="City and town search">
        <input ref={input} type="search" autoComplete="off" enterKeyHint="search" required minLength={2} maxLength={100}
          aria-label="City or town" placeholder="City or town" value={query} onChange={(event) => {
            setQuery(event.target.value);
            dismissResults();
          }} />
        <button type="submit">Search</button>
      </form>
      {status && <p className="summary" role="status">{status}</p>}
      {!!results.length && <ul aria-label="Matching places">
        {results.map((place) => <li key={place.id}>
          <button type="button" onClick={() => { dismissResults(); onChoose(place); }}>{place.label}</button>
        </li>)}
      </ul>}
    </section>
  );
}
