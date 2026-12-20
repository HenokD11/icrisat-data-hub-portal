import { useState } from "react";
import { ComboBox, Input, Label, ListBox, ListBoxItem, Popover, Text } from "react-aria-components";
import { ChosenTags } from "../components/pick-many";
import type { Concept, Subject } from "../lib/api-types";
import { useVocab } from "./use-vocab";

type Props = { value: Subject[]; onChange: (value: Subject[]) => void };

/** Subjects from AGROVOC, FAO's farming thesaurus: type to search, each chosen one becomes a tag. Each keeps the name it was picked by. */
export function PickSubjects({ value, onChange }: Props) {
  const [typed, setTyped] = useState("");
  const { items, note } = useVocab<Concept>("agrovoc", typed.trim());
  const concepts = items.filter((c, i) => items.findIndex((d) => d.uri === c.uri) === i); // FAO can repeat a concept
  const uris = value.map((s) => s.uri);
  const nameOf = (uri: string) => value.find((s) => s.uri === uri)?.label ?? uri;
  function pick(keys: string[]) {
    if (keys.length !== value.length) setTyped(""); // as in PickMany: a pick or a removal clears the typed text
    const known = [...value, ...concepts.map(({ uri, label }) => ({ uri, label }))];
    onChange(keys.map((uri) => known.find((s) => s.uri === uri)).filter((s) => s !== undefined));
  }
  return (
    <div className="field pick-many">
      <ComboBox selectionMode="multiple" value={uris} onChange={(keys) => { pick(keys.map(String)); }} inputValue={typed} onInputChange={setTyped} items={concepts} allowsEmptyCollection>
        <Label>Subjects</Label>
        <Text slot="description" className="hint">Terms from AGROVOC, FAO&apos;s farming thesaurus, that help people find the data. Type to search.</Text>
        <Input onKeyDown={(event) => { if (event.key === "Escape") setTyped(""); }} />
        <Popover className="pick-popover" placement="bottom start">
          <ListBox<Concept> className="pick-list" renderEmptyState={() => <p className="muted">{note}</p>}>
            {(c) => <ListBoxItem id={c.uri} textValue={c.label}>{c.also ? `${c.label} (also: ${c.also})` : c.label}</ListBoxItem>}
          </ListBox>
        </Popover>
      </ComboBox>
      <ChosenTags label="Subjects" value={uris} nameOf={nameOf} onChange={pick} />
    </div>
  );
}
