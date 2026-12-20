import { useState } from "react";
import { Button, ComboBox, Input, Label, ListBox, ListBoxItem, Popover, Tag, TagGroup, TagList, Text, useFilter } from "react-aria-components";
import type { Choice } from "../lib/places";

type Props = {
  label: string;
  hint: string;
  choices: Choice[];
  value: string[];
  onChange: (value: string[]) => void;
  /** A typed code that matches is offered as a choice of its own. */
  custom?: RegExp;
};

/** Type to find a choice; each chosen one becomes a tag with its own Remove button. */
export function PickMany({ label, hint, choices, value, onChange, custom }: Props) {
  const [typed, setTyped] = useState("");
  const { contains } = useFilter({ sensitivity: "base" }); // "aland" finds Åland Islands
  const code = typed.trim().toLowerCase();
  const extra = custom?.test(code) && !choices.some((c) => c.id === code) ? [{ id: code, name: `Use the code ${code}` }] : [];
  const nameOf = (id: string) => choices.find((c) => c.id === id)?.name ?? id;
  return (
    <div className="field pick-many">
      <ComboBox
        selectionMode="multiple"
        value={value}
        // Both are controlled, so the typed text must be cleared on a pick or Escape, or the list reopens.
        // Not on other commits: the list also closes when the page scrolls.
        onChange={(keys) => { if (keys.length !== value.length) setTyped(""); onChange(keys.map(String)); }}
        inputValue={typed}
        onInputChange={setTyped}
        items={[...choices.filter((c) => contains(c.name, typed)), ...extra]}
      >
        <Label>{label}</Label>
        <Text slot="description" className="hint">{hint}</Text>
        <Input onKeyDown={(event) => { if (event.key === "Escape") setTyped(""); }} />
        <Popover className="pick-popover" placement="bottom start">
          <ListBox<Choice> className="pick-list" renderEmptyState={() => <p className="muted">Nothing matches.</p>}>
            {(choice) => <ListBoxItem id={choice.id} textValue={choice.name}>{choice.name}</ListBoxItem>}
          </ListBox>
        </Popover>
      </ComboBox>
      <ChosenTags label={label} value={value} nameOf={nameOf} onChange={onChange} />
    </div>
  );
}

type Chosen = { label: string; value: string[]; nameOf: (id: string) => string; onChange: (value: string[]) => void };

/** The chosen ones as tags, each with its own Remove button. */
export function ChosenTags({ label, value, nameOf, onChange }: Chosen) {
  if (!value.length) return null;
  return (
    <TagGroup aria-label={`Chosen ${label.toLowerCase()}`} onRemove={(keys) => { onChange(value.filter((v) => !keys.has(v))); }}>
      <TagList className="tags">
        {value.map((id) => (
          <Tag key={id} id={id} textValue={nameOf(id)}>
            {nameOf(id)}
            <Button slot="remove" className="link-button" aria-label={`Remove ${nameOf(id)}`}>Remove</Button>
          </Tag>
        ))}
      </TagList>
    </TagGroup>
  );
}
