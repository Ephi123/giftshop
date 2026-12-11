"use client";

import { useId, useState } from "react";
import { translator } from "../lib/i18n";

// A search box with a list under it to pick from, one after another. Finds words in any
// order, in English or Amharic. What was picked is shown by the form that uses it.

export type SearchListOption = {
  id: string;
  name: string;
  /** Shown on the right, e.g. the price. */
  note?: React.ReactNode;
  /** Other words it can be found by, e.g. the product's category. */
  keywords?: string;
};

const amharic = translator("am");

export default function SearchList({ label, placeholder, options, emptyText, onPick }: {
  label: string;
  placeholder: string;
  options: SearchListOption[];
  /** Shown when there is nothing left to pick. */
  emptyText: string;
  onPick: (id: string) => void;
}) {
  const id = useId();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = options.filter((option) => {
    const text = [option.name, amharic(option.name), option.keywords, option.keywords && amharic(option.keywords)].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });

  function pick(optionId: string) {
    onPick(optionId);
    setSearch("");
  }

  return (
    <div
      className="search-list"
      onFocus={() => setOpen(true)}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // The browser would clear the search box itself, which opens the list again.
        event.preventDefault();
        setSearch("");
        setOpen(false);
      }}
    >
      <label className="field-label" htmlFor={id}>{label}</label>
      <input
        id={id}
        type="search"
        autoComplete="off"
        value={search}
        placeholder={placeholder}
        onClick={() => setOpen(true)}
        onChange={(event) => { setSearch(event.target.value); setOpen(true); }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          // Enter picks the first match instead of saving the form.
          event.preventDefault();
          if (words.length && found[0]) pick(found[0].id);
        }}
      />
      {open && (
        // Keeps the search box active, so several can be picked in a row.
        <ul onMouseDown={(event) => event.preventDefault()}>
          {found.map((option) => (
            <li key={option.id}>
              <button type="button" onClick={() => pick(option.id)}>
                <span>{option.name}</span>
                {option.note && <small>{option.note}</small>}
              </button>
            </li>
          ))}
          {!found.length && <li className="search-list-empty">{options.length ? `Nothing found for “${search.trim()}”.` : emptyText}</li>}
        </ul>
      )}
    </div>
  );
}
