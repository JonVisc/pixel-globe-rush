"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import { formatPixelCount } from "@/lib/pixel-paint";
import { MAX_DRAWING_PIXELS } from "@/lib/drawing";
import { STATEMENT_LIMIT, WEBSITE_LIMIT } from "@/lib/pixel-content";
import type { OwnedPixelSelection } from "@/lib/pixel-content";

type Props = {
  selection: OwnedPixelSelection;
  indices: number[];
  onChoose: (indices: number[]) => void;
  onCancel: () => void;
  onSaved: () => void;
};

export default function PixelContentEditor({ selection, indices, onChoose, onCancel, onSaved }: Props) {
  const [statement, setStatement] = useState(selection.content?.statement ?? "");
  const [websiteUrl, setWebsiteUrl] = useState(selection.content?.websiteUrl ?? "");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const ownedCount = selection.matching.length + selection.other.length;
  const clearing = !statement.trim() && !websiteUrl.trim();

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setProblem("");
    try {
      const response = await fetch("/api/pixels/content", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ indices, statement, websiteUrl })
      });
      if (!response.ok) {
        const result = await response.json();
        setProblem(result.error || "Pixel content could not be saved.");
        return;
      }
      onSaved();
    } catch {
      setProblem("Pixel content could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="pixel-content-editor" onSubmit={save} aria-label="Edit pixel content">
      <p className="summary">Click pixels you own to add or remove them from this edit.</p>
      <div className="pixel-content-actions">
        {selection.matching.length > 1 && (
          <button type="button" disabled={saving || selection.matching.length > MAX_DRAWING_PIXELS}
            onClick={() => onChoose(selection.matching)}>Select matching pixels</button>
        )}
        {selection.other.length > 0 && (
          <button type="button" disabled={saving || ownedCount > MAX_DRAWING_PIXELS}
            onClick={() => onChoose([...selection.matching, ...selection.other])}>Select all my pixels</button>
        )}
      </div>
      <label>Statement
        <textarea rows={3} maxLength={STATEMENT_LIMIT} value={statement} onChange={(event) => setStatement(event.target.value)} />
      </label>
      <label>Website URL
        <input type="url" maxLength={WEBSITE_LIMIT} value={websiteUrl} onChange={(event) => setWebsiteUrl(event.target.value)} />
      </label>
      {selection.content && <p className="summary">Clear both fields to remove content from the selected pixels.</p>}
      {problem && <p className="summary" role="alert">{problem}</p>}
      <div className="pixel-content-actions">
        <button type="submit" disabled={saving || !indices.length}>
          {clearing ? "Clear content on" : "Save to"} {formatPixelCount(indices.length)}
        </button>
        <button type="button" disabled={saving} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
