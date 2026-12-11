"use client";

import { useEffect, useState } from "react";
import { get } from "@/lib/api";
import type { DocumentDetail, Item } from "@/lib/books/types";

/** Active items used on a document's lines (see `useNoteItems`). Never rejects. */
export async function loadActiveItems(doc: DocumentDetail): Promise<Map<string, Item>> {
  const wanted = [...new Set(doc.lines.map((l) => l.item_id).filter((x): x is string => !!x))];
  const results = await Promise.allSettled(wanted.map((id) => get<Item>(`/app/items/${id}`)));
  const items = new Map<string, Item>();
  results.forEach((r, i) => { if (r.status === "fulfilled" && r.value.is_active) items.set(wanted[i], r.value); });
  return items;
}

/**
 * The items used on a document's lines, so the item pickers of a note can show their names. Only items that could be loaded
 * AND are still active are returned: a line whose item is gone, inactive or not visible to the user is shown as a described
 * line (all its values are explicit anyway), so a note is never blocked by an item that was deactivated after the sale.
 * Returns null while loading. Loads once per document.
 */
export function useNoteItems(doc: DocumentDetail | undefined): Map<string, Item> | null {
  const [loaded, setLoaded] = useState<{ docId: string; items: Map<string, Item> } | null>(null);
  const docId = doc?.id;
  useEffect(() => {
    if (!doc || !docId) return;
    let cancelled = false;
    void loadActiveItems(doc).then((items) => { if (!cancelled) setLoaded({ docId, items }); });
    return () => { cancelled = true; };
  }, [docId]); // once per document, not on every revalidation of the same one
  return loaded && loaded.docId === docId ? loaded.items : null;
}
